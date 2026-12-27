import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import express from 'express'
import mongoose from 'mongoose'
import { ballEvents } from './ball-events.js'
import { createMatch, predictionWindow, scoreDelivery } from './scoring.js'
import { pickPoints, registerPredictions, settlementWrites, winningBucket } from './predictions.js'
import { matchRoutes } from './matches.js'
import { prepareSimulation, tick } from './simulator.js'

const wide = { type: 'wide' }
const dot = { type: 'shot', runs: 0 }
const buckets = ['0-5', '6-10', '11+']

test('windows follow the first delivery, sixth legal ball and innings transitions', () => {
  let state = createMatch()
  const window = (innings, over) => ({ cycle: 1, innings, over })
  assert.deepEqual(predictionWindow(state), window(1, 1))
  assert.equal(predictionWindow({ ...state, nextBallAt: new Date(100) }, 100), null)
  state = scoreDelivery(state, wide).state
  assert.deepEqual(predictionWindow(state), window(1, 2))
  for (let i = 0; i < 6; i++) state = scoreDelivery(state, dot).state
  assert.deepEqual(predictionWindow(state), window(1, 2))
  for (let i = 0; i < 113; i++) state = scoreDelivery(state, dot).state
  assert.equal(predictionWindow(state), null)
  assert.deepEqual(predictionWindow(scoreDelivery(state, dot).state), window(2, 1))
  assert.equal(predictionWindow({ ...state, phase: 'finished' }), null)
})

test('bucket boundaries and every exact, adjacent and distant award', () => {
  assert.deepEqual([0, 5, 6, 10, 11, 30].map(winningBucket), ['0-5', '0-5', '6-10', '6-10', '11+', '11+'])
  assert.deepEqual(buckets.map(pick => buckets.map(winner => pickPoints(pick, winner))),
    [[10, 3, 0], [3, 10, 3], [0, 3, 10]])
})

test('tick uses one bulk delivery write, settles only at boundaries and publishes after commit', async t => {
  let state = createMatch()
  let deadline = new Date()
  const session = {}
  const operations = []
  const events = []
  let committed = false
  const pendingUpdates = []
  const db = { databaseName: 'fixture', collection(name) {
    if (name === 'matches') return { findOne: async () => ({ ...state, nextBallAt: deadline }) }
    assert.equal(name, 'predictions')
    return {
      aggregate: () => ({ toArray: async () => [{ _id: 'a', name: 'Alice', points: 10, correctPicks: 1 }] })
    }
  } }
  const connection = { db, getClient: () => ({ async bulkWrite(batch, options) {
    assert.equal(options.session, session)
    assert.deepEqual(batch.slice(0,4).map(op => op.namespace), ['fixture.matches', 'fixture.balls', 'fixture.innings', 'fixture.overs'])
    const updateResults = new Map([[0,{ matchedCount:1 }]])
    for (const op of batch.slice(4)) {
      assert.equal(options.verboseResults,true)
      assert.equal(op.namespace,'fixture.predictions')
      assert.equal(op.filter.status,'pending')
      pendingUpdates.push(op)
      updateResults.set(batch.indexOf(op),{modifiedCount:1})
    }
    operations.push(batch)
    return { matchedCount: 1, upsertedCount: 2, insertedCount: 1, updateResults }
  } }), async transaction(work) {
    committed = false
    const result = await work(session)
    committed = true
    return result
  } }
  const receive = event => {
    assert.ok(committed)
    events.push(event)
  }
  for (const type of ['ball', 'update']) {
    ballEvents.on(type, receive)
    t.after(() => ballEvents.off(type, receive))
  }
  for (const delivery of [wide, ...Array(6).fill(dot)]) {
    deadline = await tick(connection, 'demo', () => delivery, deadline)
    state = operations.at(-1)[0].replacement
  }
  assert.equal(operations.length, 7)
  assert.equal(pendingUpdates.length, 1)
  const savedOver = operations.at(-1)[3].update.$set
  assert.equal(savedOver.runs, 1)
  assert.equal(savedOver.settlementStatus, 'settled')
  assert.equal(savedOver.winningBucket, '0-5')
  assert.deepEqual(events.map(e => e.type), [...Array(7).fill('ball'), 'leaderboard'])
  assert.deepEqual(events.at(-1), { type: 'leaderboard', matchId: 'demo', cycle: 1,
    leaderboard: [{ rank: 1, userId: 'a', name: 'Alice', points: 10, correctPicks: 1 }] })

  connection.transaction = async work => { await work(session); throw new Error('aborted') }
  await assert.rejects(tick(connection, 'demo', () => dot, deadline), /aborted/)
  assert.equal(events.length, 8)
})

// Use a dedicated database on the supplied MongoDB 8 replica set.
test('HTTP picks, duplicate race, locking, settlement, voids and cycle isolation', {
  skip: !process.env.PREDICTIONS_TEST_URI && 'set PREDICTIONS_TEST_URI to a MongoDB 8 replica set'
}, async t => {
  const dbName = 'm4_test_' + randomUUID().replaceAll('-', '')
  await mongoose.connect(process.env.PREDICTIONS_TEST_URI, { dbName })
  const connection = mongoose.connection
  const db = connection.db
  t.after(async () => {
    try { await db.dropDatabase() } finally { await mongoose.disconnect() }
  })
  await prepareSimulation(db, 'demo')
  let now = new Date(Date.now() + 120000)
  await db.collection('matches').updateOne({ _id: 'demo' }, { $set: { nextBallAt: now } })
  const app = express()
  const router = express.Router()
  registerPredictions(router, (req, res, next) => {
    const id = req.get('x-test-user')
    if (!id) return res.sendStatus(401)
    req.user = { id, name: id.toUpperCase() }
    next()
  }, express.json())
  app.use('/api', router)
  app.use('/api/matches', matchRoutes)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/matches/'
  const request = (path, user, body) => fetch(base + path, {
    method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(user && { 'x-test-user': user }) },
    body: body && JSON.stringify(body)
  })
  const pick = (user, fields = {}) => request('demo/predictions', user, { innings: 1, over: 1, bucket: '0-5', ...fields })
  async function deliver(delivery) { now = await tick(connection, 'demo', () => delivery, now) }
  assert.equal((await pick(null)).status, 401)
  assert.equal((await request('missing/leaderboard')).status, 404)
  for (const fields of [{ over: 0 }, { over: 21 }, { innings: '1' }, { bucket: '11' }, { userId: 'b' }]) {
    assert.equal((await pick('a', fields)).status, 400)
  }
  assert.equal((await pick('a', { cycle: 2 })).status, 409)
  const duplicates = await Promise.all([pick('a'), pick('a')])
  assert.deepEqual(duplicates.map(r => r.status).sort(), [201, 409])
  assert.equal((await pick('c', { bucket: '6-10' })).status, 201)
  assert.equal((await pick('b', { bucket: '6-10' })).status, 201)
  await deliver(wide)
  assert.equal((await pick('d')).status, 409)
  assert.equal((await pick('a', { over: 2 })).status, 201)
  const wicket = { type: 'wicket', dismissal: 'bowled' }
  for (let i = 0; i < 6; i++) await deliver(wicket)
  const board = async () => (await request('demo/leaderboard')).json()
  const ranked = await board()
  assert.deepEqual(ranked.leaderboard.map(r => [r.rank, r.userId, r.points, r.correctPicks]),
    [[1, 'a', 10, 1], [2, 'b', 3, 0], [3, 'c', 3, 0]])
  const identity = { matchId: 'demo', cycle: 1, innings: 1 }
  const over = await db.collection('overs').findOne({ ...identity, over: 1 })
  const [repeat] = settlementWrites(identity, over, false, now)
  assert.equal((await db.collection('predictions').updateMany(repeat.filter, repeat.update)).modifiedCount, 0)
  assert.deepEqual(await board(), ranked)
  await deliver(wicket)
  assert.equal((await pick('a', { over: 3 })).status, 201)
  for (let i = 0; i < 3; i++) await deliver(wicket)
  const mine = await (await request('demo/predictions/me', 'a')).json()
  assert.deepEqual(mine.predictions.map(p => [p.status, p.actualRuns]), [['scored', 1], ['void', 0], ['void', null]])
  assert.equal((await pick('a', { innings: 2 })).status, 201)
  await deliver({ type: 'shot', runs: 4 })
  assert.deepEqual(await board(), ranked)
  const chase = await (await request('demo/analysis')).json()
  const summaries = await (await request('demo/summaries')).json()
  assert.deepEqual(summaries.summaries.map(r => [r.innings,r.highlights.length]), [[2,3],[1,3]])
  assert.match(summaries.summaries[0].summary, /AUS won by 10 wickets/)
  assert.match(summaries.summaries[1].summary, /AUS need 2 to win/)
  assert.equal(chase.balls.length, 12)
  assert.equal(chase.balls.at(-1).innings, 2)
  await deliver(wide)
  assert.deepEqual(await board(), { cycle: 2, leaderboard: [] })
  const total = await (await request('demo/leaderboard?scope=all')).json()
  assert.deepEqual(total.leaderboard, ranked.leaderboard)
  const next = await (await request('demo/analysis')).json()
  assert.deepEqual(await (await request('demo/summaries')).json(), summaries)
  assert.deepEqual(next.balls.map(b => b.seq), [13])
  assert.deepEqual((await (await request('demo/predictions/me', 'a')).json()).predictions, [])
  assert.equal((await pick('a', { cycle: 2, over: 2 })).status, 201)
})
