import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import WebSocket from 'ws'

// Start the normal backend locally. Both latency timestamps use the same host clock.
process.env.PORT = '38148'
await import('../server/index.js')
const origin = 'http://127.0.0.1:38148'
const peers = []
async function until(check, timeout = 30000) {
  const start = performance.now()
  while (!check()) {
    if (performance.now() - start > timeout) throw Error('Timed out: ' + check.toString())
    await wait(50)
  }
}
function join(since) {
  const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws?matchId=demo&since=' + since)
  const peer = { ws, rows: [], synced: false }
  peers.push(peer)
  ws.on('message', raw => {
    const row = JSON.parse(raw)
    if (row.type === 'synced') peer.synced = true
    if (row.type === 'ball') peer.rows.push({ row, received: Date.now() })
  })
  ws.on('error', () => {})
  return peer
}
async function verify() {
  let snapshot
  for (let i = 0; i < 60; i++) {
    const res = await fetch(origin + '/api/matches/demo')
    if (res.ok) { snapshot = await res.json(); break }
    await wait(500)
  }
  assert.ok(snapshot)
  const fans = Array.from({ length: 50 }, () => join(snapshot.lastSeq))
  await until(() => fans.every(f => f.synced))
  console.log('All 50 sockets synced at starting snapshot', snapshot.lastSeq)
  const extra = join(snapshot.lastSeq)
  await until(() => extra.synced && extra.rows.length > 0)
  const last = extra.rows.at(-1).row.seq
  const closed = once(extra.ws, 'close')
  extra.ws.close()
  await closed
  await until(() => fans[0].rows.at(-1)?.row.seq >= last + 3)
  const returning = join(last)
  await until(() => returning.synced && returning.rows.at(-1)?.row.seq >= last + 4)
  const history = await (await fetch(origin + '/api/matches/demo/balls?since=' + last)).json()
  assert.deepEqual(returning.rows.slice(0,4).map(r => r.row), history.balls.slice(0,4))
  console.log('PASS MongoDB reconnect and resumed live feed after', last)
  const start = fans[0].rows.at(-1).row.seq + 1
  const progress = setInterval(() => console.log('Live check', fans[0].rows.at(-1)?.row.seq, 'of', start + 99), 30000)
  try {
    await until(() => fans.every(f => f.rows.at(-1)?.row.seq >= start + 99), 360000)
  } finally { clearInterval(progress) }
  const delays = []
  for (const fan of fans) {
    const rows = fan.rows.filter(r => r.row.seq >= start && r.row.seq < start + 100)
    assert.deepEqual(rows.map(r => r.row.seq), Array.from({ length: 100 }, (_,i) => start + i))
    delays.push(...rows.map(r => r.received - Date.parse(r.row.createdAt)))
  }
  delays.sort((a,b) => a-b)
  console.log('MongoDB loopback pairs, p95 ms, max ms, late pairs', delays.length, delays[4749], delays.at(-1), delays.filter(d => d >= 1000).length)
  assert.ok(delays.at(-1) < 1000)
}
try { await verify() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  for (const peer of peers) peer.ws.terminate()
  process.exit(process.exitCode ?? 0)
}
