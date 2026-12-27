import mongoose from 'mongoose'
import { predictionWindow } from './scoring.js'

const buckets = ['0-5', '6-10', '11+']

export function winningBucket(runs) {
  return buckets[runs <= 5 ? 0 : runs <= 10 ? 1 : 2]
}

export function pickPoints(pick, winner) {
  const distance = Math.abs(buckets.indexOf(pick) - buckets.indexOf(winner))
  return [10, 3, 0][distance]
}

function validPick(body) {
  return body && Object.keys(body).every(k => ['innings', 'over', 'bucket', 'cycle'].includes(k)) &&
    [1, 2].includes(body.innings) && Number.isInteger(body.over) && body.over >= 1 && body.over <= 20 &&
    buckets.includes(body.bucket) && (body.cycle === undefined || Number.isSafeInteger(body.cycle) && body.cycle > 0)
}

function fail(status, code, message) {
  throw Object.assign(new Error(message), { predictionError: true, status, code })
}

async function matchState(db, id, options) {
  const state = await db.collection('matches').findOne({ _id: id }, options)
  if (!state) fail(404, 'MATCH_NOT_FOUND', 'Match not found.')
  return state
}

async function submit(connection, matchId, user, body) {
  if (!validPick(body)) fail(400, 'INVALID_PREDICTION', 'Use a valid innings, over and bucket.')
  const db = connection.db
  return connection.transaction(async session => {
    const state = await matchState(db, matchId, { session })
    if (body.cycle !== undefined && body.cycle !== state.cycle) fail(409, 'STALE_CYCLE', 'The match cycle has changed.')
    const window = predictionWindow(state)
    const locked = () => fail(409, 'OVER_LOCKED', 'This over is closed for predictions.')
    if (!window || body.innings !== window.innings || body.over !== window.over) locked()

    // A real write to the simulator snapshot serializes submission with the first delivery.
    const guard = { _id: matchId, lastSeq: state.lastSeq, cycle: state.cycle }
    if (state.phase === 'inningsBreak' || state.over.firstSeq == null) guard.$expr = { $gt: ['$nextBallAt', '$$NOW'] }
    const lock = await db.collection('matches').updateOne(guard, { $inc: { stateVersion: 1 } }, { session })
    if (!lock.matchedCount) locked()
    const prediction = { matchId, ...window, userId: user.id, name: user.name, bucket: body.bucket,
      status: 'pending', points: 0, createdAt: new Date() }
    await db.collection('predictions').insertOne({ ...prediction }, { session })
    return prediction
  }, { writeConcern: { w: 'majority' } })
}

export async function settleOver(db, identity, over, ended, settledAt, session) {
  const complete = over.status === 'complete'
  const winner = complete ? winningBucket(over.runs) : null
  const points = complete ? { $switch: { branches: buckets.map(bucket => ({
    case: { $eq: ['$bucket', bucket] }, then: pickPoints(bucket, winner)
  })), default: 0 } } : 0
  const picks = db.collection('predictions')
  const pending = { ...identity, status: 'pending' }
  const current = await picks.updateMany({ ...pending, over: over.number }, [{ $set: {
    status: complete ? 'scored' : 'void', points,
    winningBucket: winner, actualRuns: over.runs, settledAt
  } }], { session })
  let changed = current.modifiedCount
  if (ended && over.number < 20) {
    const unused = await picks.updateMany({ ...pending, over: { $gt: over.number } }, {
      $set: { status: 'void', points: 0, winningBucket: null, actualRuns: null, settledAt }
    }, { session })
    changed += unused.modifiedCount
  }
  return changed
}

export async function readLeaderboard(db, matchId, cycle) {
  const rows = await db.collection('predictions').aggregate([
    { $match: { matchId, ...(cycle === null ? {} : { cycle }), status: 'scored' } },
    { $group: { _id: '$userId', name: { $first: '$name' }, points: { $sum: '$points' },
      correctPicks: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } } } },
    { $sort: { points: -1, correctPicks: -1, _id: 1 } }
  ]).toArray()
  return rows.map(({ _id, ...row }, i) => ({ rank: i + 1, userId: _id, ...row }))
}

export function registerPredictions(router, signedIn, parse) {
  const base = '/matches/:id'
  function route(handler) {
    return async (req, res) => {
      res.set('Cache-Control', 'no-store')
      try {
        const connection = mongoose.connection
        if (connection.readyState !== 1) throw new Error('Database unavailable')
        await handler(req, res, connection)
      } catch (error) {
        if (error.code === 11000) return res.status(409).json({ error: { code: 'DUPLICATE_PICK', message: 'Pick already submitted.' } })
        if (error.predictionError) return res.status(error.status).json({ error: { code: error.code, message: error.message } })
        res.status(503).json({ error: { code: 'PREDICTIONS_UNAVAILABLE', message: 'Prediction data is temporarily unavailable.' } })
      }
    }
  }
  router.post(base + '/predictions', signedIn, parse, route(async (req, res, connection) => {
    const prediction = await submit(connection, req.params.id, req.user, req.body)
    res.status(201).json({ prediction })
  }))
  router.get(base + '/predictions/me', signedIn, route(async (req, res, { db }) => {
    const matchId = req.params.id
    const { cycle } = await matchState(db, matchId)
    const predictions = await db.collection('predictions').find({ matchId, cycle, userId: req.user.id },
      { projection: { _id: 0 } }).sort({ innings: 1, over: 1 }).toArray()
    res.json({ cycle, predictions })
  }))
  router.get(base + '/leaderboard', route(async (req, res, { db }) => {
    const matchId = req.params.id
    const { cycle } = await matchState(db, matchId)
    if (req.query.scope === 'all') {
      return res.json({ scope: 'all', leaderboard: await readLeaderboard(db, matchId, null) })
    }
    res.json({ cycle, leaderboard: await readLeaderboard(db, matchId, cycle) })
  }))
}
