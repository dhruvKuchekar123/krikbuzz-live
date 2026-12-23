import mongoose from 'mongoose'
import { ballEvents } from './ball-events.js'
import { createMatch, startChase, scoreDelivery } from './scoring.js'

const interval = 2500

function randomDelivery(state) {
  const n = Math.floor(Math.random() * 100)
  if (n < 3) return { type: 'wide' }
  if (n < 5) return { type: 'noBall', runs: 0 }
  if (n < 10 && !state.freeHit) return { type: 'wicket', dismissal: 'bowled' }
  const runs = n < 34 ? 0 : n < 62 ? 1 : n < 75 ? 2 : n < 77 ? 3 : n < 94 ? 4 : 6
  return { type: 'shot', runs }
}

export function advance(saved, choose = randomDelivery) {
  let before = saved
  if (saved.phase === 'finished') {
    before = createMatch({ ...saved, cycle: saved.cycle + 1, battingTeam: saved.bowlingTeam, bowlingTeam: saved.battingTeam })
  } else if (saved.phase === 'inningsBreak') before = startChase(saved)
  return scoreDelivery(before, choose(before))
}

export async function prepareSimulation(db, matchId) {
  await Promise.all([
    db.collection('balls').createIndex({ matchId: 1, seq: 1 }, { unique: true }),
    db.collection('innings').createIndex({ matchId: 1, cycle: 1, innings: 1 }, { unique: true }),
    db.collection('overs').createIndex({ matchId: 1, cycle: 1, innings: 1, over: 1 }, { unique: true })
  ])
  await db.collection('matches').updateOne({ _id: matchId }, {
    $setOnInsert: { ...createMatch({ matchId }), nextBallAt: new Date() }
  }, { upsert: true })
}

export async function tick(connection, matchId, choose, now = new Date()) {
  const db = connection.db
  const matches = db.collection('matches')
  const committed = await connection.transaction(async session => {
    const saved = await matches.findOne({ _id: matchId }, { session })
    if (!saved) throw new Error('Missing simulator snapshot')
    if (saved.nextBallAt > now) return { nextBallAt: saved.nextBallAt }
    const { state, ball, over } = advance(saved, choose)
    const scheduled = saved.nextBallAt.getTime() + interval
    const nextBallAt = new Date(scheduled > +now ? scheduled : +now + interval)
    const identity = { matchId, cycle: state.cycle, innings: state.innings }
    const { _id, nextBallAt: oldDeadline, ...snapshot } = state
    await matches.replaceOne({ _id: matchId, lastSeq: saved.lastSeq }, { ...snapshot, nextBallAt }, { session })
    const frame = { ...ball, createdAt: now }
    await db.collection('balls').insertOne({ ...frame }, { session })
    await db.collection('innings').replaceOne(identity, snapshot, { session, upsert: true })
    await db.collection('overs').updateOne({ ...identity, over: over.number }, { $set: over }, { session, upsert: true })
    return { nextBallAt, frame }
  }, { writeConcern: { w: 'majority' } })
  if (committed.frame) ballEvents.emit('ball', committed.frame)
  return committed.nextBallAt
}

let startup
export function ensureDemo() {
  startup ??= launch().catch(error => {
    startup = undefined
    throw error
  })
  return startup
}

async function launch() {
  const connection = mongoose.connection
  if (connection.readyState !== 1) throw new Error('Database unavailable')
  await prepareSimulation(connection.db, 'demo')
  async function loop() {
    let delay = 1000
    try {
      const deadline = await tick(connection, 'demo')
      delay = Math.max(1, deadline - Date.now())
    } catch (error) { console.error('Simulator tick failed', error.name, error.code) }
    setTimeout(loop, delay).unref()
  }
  void loop()
}

export async function demoStatus() {
  await ensureDemo()
  const saved = await mongoose.connection.db.collection('matches').findOne({ _id: 'demo' }, { projection: { lastSeq: 1 } })
  return { matchId: 'demo', running: true, lastSeq: saved.lastSeq }
}
