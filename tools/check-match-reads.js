import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import mongoose from 'mongoose'
import { app } from '../server/app.js'
import { createMatch } from '../server/scoring.js'
import { advance } from '../server/simulator.js'

const matchId = 'read-check-' + randomUUID()
await mongoose.connect(process.env.MONGODB_URI, { dbName: 'krikbuzz', serverSelectionTimeoutMS: 12000 })
const db = mongoose.connection.db
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + '/api/matches'
async function get(path, status = 200) {
  const response = await fetch(base + path)
  assert.equal(response.status, status)
  return response.json()
}
async function verify(id) {
  const snapshot = await get('/' + id)
  const { balls } = await get('/' + id + '/balls?since=0')
  const saved = await db.collection('balls').find({ matchId: id, seq: { $lte: snapshot.lastSeq } },
    { projection: { _id: 0 } }).sort({ seq: 1 }).toArray()
  const prefix = balls.filter(b => b.seq <= snapshot.lastSeq)
  assert.deepEqual(prefix, JSON.parse(JSON.stringify(saved)))
  assert.deepEqual(prefix.map(b => b.seq), Array.from({ length: snapshot.lastSeq }, (_, i) => i + 1))
  assert.deepEqual(snapshot.recentBalls, prefix.slice(-12))
  const innings = prefix.filter(b => b.cycle === snapshot.cycle && b.innings === snapshot.innings)
  const runs = innings.reduce((n,b) => n + b.batRuns + b.extras.runs, 0)
  const wickets = innings.filter(b => b.wicket).length
  const legalBalls = innings.filter(b => b.legal).length
  assert.deepEqual(snapshot.score, { runs, wickets, legalBalls, overs: Math.floor(legalBalls/6) + '.' + legalBalls%6,
    runRate: legalBalls ? Math.round(runs * 600 / legalBalls) / 100 : null })
  console.log('PASS stored replay and recalculated score', id === 'demo' ? 'demo' : 'fixture', snapshot.lastSeq, snapshot.score)
  return prefix
}
try {
  const list = await get('')
  assert.ok(list.matches.some(m => m.id === 'demo'))
  await verify('demo')
  let state = createMatch({ matchId })
  await db.collection('matches').insertOne({ ...state, _id: matchId })
  await verify(matchId)
  const rows = []
  for (let i = 0; i < 150; i++) {
    const next = advance(state, s => {
      if (s.cycle === 1 && s.innings === 1) return { type: 'shot', runs: 0 }
      if (s.innings === 2 || s.lastSeq % 7 === 0) return { type: 'wide' }
      return s.lastSeq % 4 === 0 ? { type: 'wicket', dismissal: 'bowled' } : { type: 'shot', runs: 1 }
    })
    state = next.state
    rows.push({ ...next.ball, createdAt: new Date() })
  }
  await db.collection('balls').insertMany(rows)
  await db.collection('matches').replaceOne({ _id: matchId }, state)
  const all = await verify(matchId)
  assert.equal(state.cycle, 2)
  const path = '/' + matchId + '/balls'
  assert.deepEqual((await get(path)).balls, all)
  for (const i of [1, 77, 119, 120, 121, 128, 149, 150]) {
    assert.deepEqual((await get(path + '?since=' + i)).balls, all.slice(i))
  }
  for (const q of ['since=-1','since=1.1','since=','since=1&since=2','since=9007199254740992']) {
    assert.equal((await get(path + '?' + q, 400)).error.code, 'INVALID_CURSOR')
  }
  assert.equal((await get(path + '?since=151', 409)).lastSeq, 150)
  await get('/missing-' + matchId, 404)
  await get('/missing-' + matchId + '/balls', 404)
  console.log('PASS list, exclusive cursors, full multi-batch history, innings and cycle boundaries, empty and error cases')
} finally {
  await new Promise(resolve => server.close(resolve))
  await db.collection('balls').deleteMany({ matchId })
  await db.collection('matches').deleteOne({ _id: matchId })
  await mongoose.disconnect()
}
