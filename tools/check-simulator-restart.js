import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'

// Run against an idle test deployment of demo. Both child processes use the normal entry point.
const connection = await mongoose.createConnection(process.env.MONGODB_URI, { dbName: 'krikbuzz' }).asPromise()
const matches = connection.db.collection('matches')
const balls = connection.db.collection('balls')
let child
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = once(child, 'exit')
    child.kill()
    await closed
  }
}
async function runUntil(seq) {
  child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: '38147' }, stdio: 'ignore', windowsHide: true
  })
  const deadline = Date.now() + 40000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Server exited early')
    const state = await matches.findOne({ _id: 'demo' })
    if (state?.lastSeq >= seq) return state
    await wait(200)
  }
  throw new Error('Timed out waiting for deliveries')
}
try {
  const initial = (await matches.findOne({ _id: 'demo' }))?.lastSeq ?? 0
  const first = await runUntil(initial + 5)
  await stop()
  await wait(3100)
  assert.equal((await matches.findOne({ _id: 'demo' })).lastSeq, first.lastSeq)
  const second = await runUntil(first.lastSeq + 4)
  await stop()
  const rows = await balls.find({ matchId: 'demo', seq: { $gt: initial, $lte: second.lastSeq } }).sort({ seq: 1 }).toArray()
  assert.equal(rows.length, second.lastSeq - initial)
  let max = 0
  for (const [index, row] of rows.entries()) {
    assert.equal(row.seq, initial + index + 1)
    if (index && row.seq !== first.lastSeq + 1) max = Math.max(max, row.createdAt - rows[index - 1].createdAt)
  }
  assert.ok(max <= 3000, 'Observed delivery gap exceeded three seconds')
  console.log('PASS no viewers, real process restart, sequence', initial, first.lastSeq, second.lastSeq, 'max active gap ms', max)
} finally {
  await stop()
  await connection.close()
}
