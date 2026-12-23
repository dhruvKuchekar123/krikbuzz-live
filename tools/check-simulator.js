import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { prepareSimulation, tick } from '../server/simulator.js'

const matchId = 'probe-' + randomUUID()
const connect = () => mongoose.connect(process.env.MONGODB_URI, { dbName: 'krikbuzz', serverSelectionTimeoutMS: 12000 })
const pick = state => state.innings === 1 ? { type: 'wicket', dismissal: 'bowled' } : { type: 'wide' }
try {
  await connect()
  await prepareSimulation(mongoose.connection.db, matchId)
  let due = new Date()
  for (let seq = 1; seq <= 23; seq++) {
    if (seq === 6) {
      await mongoose.disconnect()
      await connect()
      await prepareSimulation(mongoose.connection.db, matchId)
    }
    const calls = seq === 6 ? 2 : 1
    const results = await Promise.all(Array.from({ length: calls }, () => tick(mongoose.connection, matchId, pick, due)))
    due = results[0]
    assert.ok(due instanceof Date)
    const db = mongoose.connection.db
    const saved = await db.collection('matches').findOne({ _id: matchId })
    assert.equal(saved.lastSeq, seq)
    if (seq === 10 || seq === 21) assert.equal(saved.phase, 'inningsBreak')
    if (seq === 11 || seq === 22) assert.equal(saved.phase, 'finished')
  }
  const db = mongoose.connection.db
  const balls = await db.collection('balls').find({ matchId }).sort({ seq: 1 }).toArray()
  assert.deepEqual(balls.map(b => b.seq), Array.from({length:23}, (_,i) => i+1))
  assert.equal(balls.at(-1).cycle, 3)
  assert.equal(await db.collection('innings').countDocuments({ matchId }), 5)
  assert.equal(await db.collection('overs').countDocuments({ matchId }), 7)
  console.log('PASS two cycles, final ball history, fresh connection, concurrent retry and sequence continuity')
} finally {
  if (mongoose.connection.readyState === 1) {
    for (const name of ['balls','overs','innings','matches']) {
      await mongoose.connection.db.collection(name).deleteMany({ matchId })
    }
  }
  await mongoose.disconnect()
}
