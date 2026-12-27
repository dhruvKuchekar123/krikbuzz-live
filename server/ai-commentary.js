import { randomUUID } from 'node:crypto'
import { playerName } from '../shared/teams.js'
import { ballEvents } from './ball-events.js'
import { generate, model } from './ai-provider.js'

const runPhrases = new Map([
  [0, ['faces a dot ball', 'gets no run']], [1, ['takes a single', 'adds one run']],
  [2, ['adds two runs', 'takes a couple']], [3, ['scores three runs', 'adds three']],
  [4, ['scores four', 'adds four runs']], [6, ['scores six', 'adds six runs']]
])

// The generated text must parse as a sentence about this outcome alone.
// PLAYER is a literal placeholder. The model never supplies a name or score.
export function outcome(ball) {
  const { type, runs } = ball.extras
  const phrases = runPhrases.get(ball.batRuns)
  if (!phrases || ball.totalRuns !== ball.batRuns + runs) throw new Error('Invalid delivery')
  const subject = ['PLAYER ']
  const ending = ['.', '!']
  if (ball.wicket && type === null && runs === 0 && ball.batRuns === 0 &&
      ['bowled', 'caught', 'lbw'].includes(ball.dismissal)) {
    return { key: ball.dismissal, slots: [subject, ['is ', 'is out '], [ball.dismissal], ending] }
  }
  if (ball.wicket || ball.dismissal) throw new Error('Invalid dismissal')
  if (type === 'wide' && runs === 1 && ball.batRuns === 0) {
    return { key: 'wide', slots: [['Wide', 'Wide ball'], ['! ', '. '], ['One extra run', 'One extra'], ending] }
  }
  if (type === 'noBall' && runs === 1) {
    const slots = [['No-ball', 'No ball'], ['! ', '. '], ['One extra', 'One extra run']]
    if (ball.batRuns) slots.push(['. '], subject, phrases)
    return { key: 'noBall-' + ball.batRuns, slots: [...slots, ending] }
  }
  if (type !== null || runs !== 0) throw new Error('Invalid extras')
  return { key: 'shot-' + ball.batRuns, slots: [subject, phrases, ending] }
}

function validLine(slots, text) {
  const lines = slots.reduce((partial, words) => partial.flatMap(prefix => words.map(word => prefix + word)), [''])
  return lines.includes(text)
}

// Only outcome templates are cached. Names and totals always come from this ball.
const templates = new WeakMap()
function forDatabase(db) {
  if (!templates.has(db)) templates.set(db, new Map())
  return templates.get(db)
}

export async function warmCommentary(db) {
  const rows = await db.collection('commentaryTemplates')
    .find({ _id: /^v1\//, model, text: { $type: 'string' } }).toArray()
  for (const row of rows) forDatabase(db).set(row._id.slice(3), row.text)
}

function render(ball, key, template) {
  let text = template.replace('PLAYER', () => playerName(ball.strikerId))
  const bowler = playerName(ball.bowlerId)
  if (ball.wicket) text += ' A wicket for ' + bowler + '.'
  else if (ball.legal && ball.scoreAfter.legalBalls % 6 === 0) {
    text += ' End of over ' + ball.over + ', ' + ball.scoreAfter.runs + '/' + ball.scoreAfter.wickets + '.'
  } else if (ball.freeHit) text = 'Free hit. ' + text
  else if (ball.totalRuns === 0 && ball.seq % 2 === 0) text = 'From ' + bowler + ', ' + text
  return { status: 'ready', text, source: 'ai-generated-template', model, outcome: key }
}

export function instantCommentary(db, ball) {
  const { key, slots } = outcome(ball)
  const template = templates.get(db)?.get(key)
  return template && validLine(slots, template) ? render(ball, key, template) : null
}

async function templateFor(cache, delivery) {
  const { key, slots } = delivery
  const _id = 'v1/' + key
  const existing = await cache.findOne({ _id })
  if (existing?.text && validLine(slots, existing.text)) return existing.text
  const now = new Date()
  if (existing?.retryAt > now) return null
  const owner = randomUUID()
  try {
    const claim = await cache.updateOne({ _id, text: { $exists: false },
      $or: [{ retryAt: { $exists: false } }, { retryAt: { $lte: now } }]
    }, { $set: { owner, retryAt: new Date(+now + 60000) } }, { upsert: !existing })
    if (!claim.modifiedCount && !claim.upsertedCount) return null
  } catch (error) {
    if (error.code === 11000) return null
    throw error
  }
  try {
    const text = await generate('Compose one cricket commentary line for this outcome by concatenating one fragment from each successive slot, preserving spaces, punctuation and the literal PLAYER. Return only the resulting JSON string.', { outcome: key, slots }, { type: 'string' })
    if (!validLine(slots, text)) throw new Error('Ungrounded commentary')
    const saved = await cache.updateOne({ _id, owner }, {
      $set: { text, model }, $unset: { owner: '', retryAt: '', failures: '' }
    })
    return saved.modifiedCount ? text : null
  } catch (error) {
    const failures = Math.min(7, (existing?.failures ?? 0) + 1)
    const retryAt = new Date(Date.now() + 60000 * 2 ** (failures - 1))
    await cache.updateOne({ _id, owner }, { $set: { failures, retryAt }, $unset: { owner: '' } })
    throw error
  }
}

export async function processBall(db) {
  const balls = db.collection('balls')
  const owner = randomUUID()
  const now = new Date()
  const ball = await balls.findOneAndUpdate({
    'commentary.text': null,
    $or: [{ 'commentary.nextAttemptAt': null }, { 'commentary.nextAttemptAt': { $lte: now } }]
  }, { $set: { commentary: { status: 'pending', owner, nextAttemptAt: new Date(+now + 30000) } } },
  { sort: { seq: -1 }, returnDocument: 'after' })
  if (!ball) return false
  const filter = { _id: ball._id, 'commentary.owner': owner }
  try {
    const delivery = outcome(ball)
    const template = await templateFor(db.collection('commentaryTemplates'), delivery)
    if (!template) throw new Error('Template pending')
    forDatabase(db).set(delivery.key, template)
    const commentary = render(ball, delivery.key, template)
    const saved = await balls.updateOne(filter, { $set: { commentary } })
    if (saved.modifiedCount) ballEvents.emit('update', {
      type: 'commentary', matchId: ball.matchId, cycle: ball.cycle, ballSeq: ball.seq, ...commentary
    })
  } catch {
    await balls.updateOne(filter, { $set: { commentary: { status: 'pending', nextAttemptAt: new Date(Date.now() + 60000) } } })
  }
  return true
}

export function runWorker(connection) {
  void warmCommentary(connection.db).catch(() => console.warn('Commentary cache cold. Using background worker.'))
  if (!process.env.GEMINI_API_KEY && !process.env.KB_GEMINI) return () => {}
  let running = false
  let stopped = false
  let timer
  async function drain() {
    if (running || stopped) return
    running = true
    clearTimeout(timer)
    let delay = 2000
    try {
      // Yield periodically during restart catch-up.
      for (let i = 0; i < 3 && !stopped; i++) {
        if (!await processBall(connection.db)) break
      }
    } catch { delay = 5000 }
    finally {
      running = false
      if (!stopped) timer = setTimeout(drain, delay).unref()
    }
  }
  ballEvents.on('ball', drain)
  void drain()
  return () => {
    stopped = true
    clearTimeout(timer)
    ballEvents.off('ball', drain)
  }
}
