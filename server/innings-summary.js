import { playerName } from '../shared/teams.js'
import { scorecard } from './scoring.js'
import { ballEvents } from './ball-events.js'
import { generate, model } from './ai-provider.js'

const completed = { $in:['inningsBreak','finished'] }
const count = (value, unit) => value + ' ' + unit + (value === 1 ? '' : unit === 'six' ? 'es' : 's')

export function inningsFacts(card) {
  const { battingTeam, bowlingTeam, result, runs, wickets, wides, noBalls } = card
  const { overs, runRate } = scorecard(card)
  const batters = Object.entries(card.batting).sort((a,b) => b[1].runs - a[1].runs)
  const bowlers = Object.entries(card.bowling).sort((a,b) =>
    b[1].wickets - a[1].wickets || a[1].runs - b[1].runs)
  const [bowler, spell] = bowlers[0]
  const total = key => batters.reduce((sum,[,stats]) => sum + stats[key], 0)
  const fours = total('fours'), sixes = total('sixes')
  const score = battingTeam+' finished on '+runs+'/'+wickets+' in '+overs+' overs.'
  const outcome = !result ? bowlingTeam+' need '+(runs+1)+' to win.'
    : result.winner ? result.winner+' won by '+count(result.margin, result.by.slice(0,-1))+'.'
      : 'The match ended in a tie.'
  const battingLine = ([id, stats]) => playerName(id)+' scored '+stats.runs+' off '+count(stats.balls,'ball')+'.'
  const facts = {
    batter: battingLine(batters[0]),
    bowling: playerName(bowler)+' took '+count(spell.wickets,'wicket')+' for '+spell.runs+'.',
    boundaries: battingTeam+' hit '+count(fours,'four')+' and '+count(sixes,'six')+
      ' for '+count(4*fours+6*sixes,'boundary run')+'.',
    extras: bowlingTeam+' conceded '+count(wides,'wide')+' and '+count(noBalls,'no-ball')+'.'
  }
  if (batters[1]?.[1].runs) facts.support = battingLine(batters[1])
  if (runRate != null) facts.rate = battingTeam+' scored at '+runRate+' runs per over.'
  return { score, outcome, facts }
}

export function composeSummary(card, selection) {
  const { score, outcome, facts } = inningsFacts(card)
  const choices = selection ?? ['batter','bowling','boundaries',facts.rate ? 'rate' : 'extras']
  if (!Array.isArray(choices) || choices.length !== 4 || new Set(choices).size !== 4 ||
      !choices.every(id => typeof id === 'string' && Object.hasOwn(facts,id))) {
    throw Error('Invalid summary selection')
  }
  const [lead,...highlights] = choices.map(id => facts[id])
  return {
    cycle:card.cycle, innings:card.innings, battingTeam:card.battingTeam, lastSeq:card.lastSeq,
    summary:score+' '+lead+' '+outcome, highlights,
    source:selection ? model : 'scorecard'
  }
}

export async function readSummaries(db, matchId, cycle) {
  const cards = await db.collection('innings').find({
    matchId, cycle:{ $gte:cycle-1, $lte:cycle }, phase:completed
  }).sort({cycle:-1, innings:-1}).toArray()
  return cards.map(card => card.recap ?? composeSummary(card))
}

// Claim the completed snapshot once, regardless of how many fans are connected.
export async function generateSummary(db, card, ask = generate) {
  const { matchId, cycle, innings, lastSeq } = card
  const filter = { matchId, cycle, innings, lastSeq, phase:completed, recap:null }
  const store = db.collection('innings')
  const lease = new Date(Date.now()+30000)
  const claim = await store.updateOne({ ...filter, $or:[{recapLease:null},{recapLease:{$lte:new Date()}}] },
    { $set:{recapLease:lease} })
  if (!claim.modifiedCount) return
  const data = inningsFacts(card)
  const ids = await ask(
    'Edit a cricket innings recap using only the supplied facts. Return four distinct fact IDs in order. '+
    'The first completes the headline between score and outcome. The other three are the most noteworthy '+
    'highlights. Prioritize important player performances and avoid trivial zero figures when possible.',
    data, { type:'array', minItems:4, maxItems:4, items:{type:'string', enum:Object.keys(data.facts)} })
  const recap = composeSummary(card, ids)
  const saved = await store.updateOne({ ...filter, recapLease:lease },
    { $set:{recap}, $unset:{recapLease:''} })
  if (saved.modifiedCount) ballEvents.emit('update', {type:'summary', matchId, recap})
  return recap
}

export function startSummaries(connection) {
  const db = connection.db
  const enabled = !!(process.env.GEMINI_API_KEY || process.env.KB_GEMINI)
  const timers = new Set()
  let stopped = false
  async function schedule(card, retry = true) {
    if (!enabled || stopped) return
    try {
      if (await generateSummary(db, card)) return
    } catch { console.warn('AI recap unavailable. Using stored figures.') }
    if (retry && !stopped) {
      const timer = setTimeout(() => {
        timers.delete(timer)
        void schedule(card, false)
      }, 45000).unref()
      timers.add(timer)
    }
  }
  function ended(card) {
    ballEvents.emit('update', {type:'summary', matchId:card.matchId, recap:composeSummary(card)})
    void schedule(card)
  }
  ballEvents.on('inningsEnd', ended)
  async function recover() {
    const match = await db.collection('matches').findOne({_id:'demo'})
    if (!match || !enabled) return
    const cards = await db.collection('innings').find({
      matchId:'demo', cycle:{$gte:match.cycle-1}, phase:completed, recap:null
    }).sort({cycle:-1, innings:-1}).toArray()
    for (const card of cards) await schedule(card)
  }
  void recover().catch(() => console.warn('Could not recover previous innings summaries'))
  return () => {
    stopped = true
    ballEvents.off('inningsEnd', ended)
    for (const timer of timers) clearTimeout(timer)
  }
}
