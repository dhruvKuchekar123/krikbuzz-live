import express from 'express'
import mongoose from 'mongoose'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { scorecard, chaseInfo, predictionWindow } from './scoring.js'
import { readSummaries } from './innings-summary.js'

const router = express.Router()
export { router as matchRoutes }

function summary(state) {
  return {
    id: state.matchId, battingTeam: state.battingTeam, bowlingTeam: state.bowlingTeam,
    phase: state.phase, cycle: state.cycle, innings: state.innings, lastSeq: state.lastSeq,
    score: scorecard(state), result: state.result, openPrediction: predictionWindow(state)
  }
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (mongoose.connection.readyState !== 1) return unavailable(res)
  next()
})

router.get('/', async (req, res) => {
  const rows = await mongoose.connection.db.collection('matches').find().sort({ _id: 1 }).toArray()
  res.json({ matches: rows.map(summary) })
})

router.param('id', async (req, res, next, id) => {
  const match = await mongoose.connection.db.collection('matches').findOne({ _id: id })
  if (!match) return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found.' } })
  res.locals.match = match
  next()
})

function history(state, since = 0) {
  return mongoose.connection.db.collection('balls').find({
    matchId: state.matchId, seq: { $gt: since, $lte: state.lastSeq }
  }, { projection: { _id: 0 } })
}

router.get('/:id', async (req, res) => {
  const state = res.locals.match
  const recent = await history(state).sort({ seq: -1 }).limit(12).toArray()
  res.json({
    ...summary(state), serverTime: new Date(), target: state.target, chase: chaseInfo(state),
    strikerId: state.strikerId, nonStrikerId: state.nonStrikerId, bowlerId: state.bowlerId,
    batting: state.batting, bowling: state.bowling, partnership: state.partnership,
    freeHit: state.freeHit, over: state.over, recentBalls: recent.reverse()
  })
})

router.get('/:id/summaries', async (req, res) => {
  const { matchId, cycle } = res.locals.match
  res.json({ summaries:await readSummaries(mongoose.connection.db, matchId, cycle) })
})

router.get('/:id/analysis', async (req, res) => {
  const state = res.locals.match
  const { matchId, cycle, lastSeq } = state
  if (!lastSeq) return res.json({ cycle, lastSeq, balls: [] })
  // Bound the indexed replay to this fixture, even after thousands of loops.
  const opening = await mongoose.connection.db.collection('overs').findOne({
    matchId, cycle, innings: 1, over: 1
  })
  if (!opening?.firstSeq) return unavailable(res)
  const balls = await history(state, opening.firstSeq - 1).sort({ seq: 1 })
    .project({ _id: 0, commentary: 0, createdAt: 0 }).toArray()
  if (balls.length !== lastSeq - opening.firstSeq + 1) return unavailable(res)
  res.json({ cycle, lastSeq, balls })
})

export function parseSince(raw = '0') {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) return null
  return Number(raw)
}

router.get('/:id/balls', async (req, res) => {
  const state = res.locals.match
  const since = parseSince(req.query.since)
  if (since === null) return res.status(400).json({ error: { code: 'INVALID_CURSOR', message: 'Use a non-negative integer.' } })
  if (since > state.lastSeq) return res.status(409).json({
    error: { code: 'CURSOR_AHEAD', message: 'Fetch a fresh match snapshot.' }, lastSeq: state.lastSeq
  })
  const cursor = history(state, since).sort({ seq: 1 }).batchSize(128)
  try {
    const first = await cursor.next()
    if (!first) return res.json({ balls: [] })
    async function* encode() {
      yield '{"balls":[' + JSON.stringify(first)
      for await (const ball of cursor) yield ',' + JSON.stringify(ball)
      yield ']}'
    }
    res.type('application/json')
    await pipeline(Readable.from(encode()), res)
  } finally {
    await cursor.close()
  }
})

function unavailable(res) {
  return res.status(503).json({ error: { code: 'MATCH_UNAVAILABLE', message: 'Match data is temporarily unavailable.' } })
}
router.use((err, req, res, next) => {
  if (res.headersSent || res.destroyed) return next(err)
  return unavailable(res)
})
