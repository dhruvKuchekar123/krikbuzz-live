import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { EventEmitter, once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import WebSocket from 'ws'
import { attachSockets } from './sockets.js'

const frame = seq => ({ type: 'ball', matchId: 'demo', seq, createdAt: new Date() })
async function setup(t, store) {
  const server = createServer()
  const events = new EventEmitter()
  const hub = attachSockets(server, store, events)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    for (const socket of hub.clients) socket.terminate()
    await new Promise(resolve => server.close(resolve))
  })
  function fan(query = 'matchId=demo') {
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws?' + query)
    const messages = []
    socket.on('message', raw => messages.push({ ...JSON.parse(raw), received: Date.now() }))
    return { messages, socket }
  }
  return { fan, events }
}
async function until(check) {
  const deadline = Date.now() + 5000
  while (!check()) {
    if (Date.now() > deadline) throw Error('Timed out waiting for socket frames')
    await wait(5)
  }
}

test('reconnect buffers live balls during replay and deduplicates overlap', async t => {
  let head = 100
  let release
  let reading = false
  const gate = new Promise(resolve => { release = resolve })
  const { fan, events } = await setup(t, {
    head: () => head,
    async *history(id, since, end) {
      assert.equal(since, 100)
      yield frame(101)
      reading = true
      await gate
      for (let i = 102; i <= end; i++) yield frame(i)
    }
  })
  const first = fan()
  await until(() => first.messages.at(-1)?.lastSeq === 100)
  const closed = once(first.socket, 'close')
  first.socket.close()
  await closed
  head = 105
  const second = fan('matchId=demo&since=100')
  await until(() => reading)
  for (const seq of [105,106,107]) events.emit('ball', frame(seq))
  release()
  await until(() => second.messages.at(-1)?.seq === 107)
  assert.deepEqual(second.messages.map(m => m.seq ?? m.type), ['connected',101,102,103,104,105,'synced',106,107])
})

test('50 fans receive 100 consecutive live balls within one second', async t => {
  const { fan, events } = await setup(t, { head: () => 0 })
  const fans = Array.from({ length: 50 }, () => fan())
  await until(() => fans.every(f => f.messages.at(-1)?.type === 'synced'))
  for (let seq = 1; seq <= 100; seq++) {
    events.emit('ball', frame(seq))
    await wait(10)
  }
  await until(() => fans.every(f => f.messages.at(-1)?.seq === 100))
  const delays = []
  for (const f of fans) {
    const balls = f.messages.filter(m => m.type === 'ball')
    assert.deepEqual(balls.map(m => m.seq), Array.from({ length: 100 }, (_,i) => i + 1))
    delays.push(...balls.map(b => b.received - Date.parse(b.createdAt)))
  }
  delays.sort((a,b) => a-b)
  console.log('Loopback fan-out pairs, p95 ms, max ms', delays.length, delays[4749], delays.at(-1))
  assert.ok(delays.at(-1) < 1000)
})

test('bad subscriptions fail before upgrade and future cursors request a snapshot', async t => {
  const { fan } = await setup(t, { head: () => 3 })
  for (const query of ['matchId=other','matchId=demo&since=-1','matchId=demo&since=2&since=2']) {
    const [err] = await once(fan(query).socket, 'error')
    assert.match(err.message, /40[04]/)
  }
  const [code, reason] = await once(fan('matchId=demo&since=4').socket, 'close')
  assert.equal(code, 1008)
  assert.match(reason.toString(), /snapshot/)
})

test('explicit zero replays all balls and a live sequence gap forces recovery', async t => {
  const { fan, events } = await setup(t, {
    head: () => 2,
    async *history() { yield frame(1); yield frame(2) }
  })
  const peer = fan('matchId=demo&since=0')
  await until(() => peer.messages.at(-1)?.type === 'synced')
  assert.deepEqual(peer.messages.map(m => m.seq ?? m.type), ['connected',1,2,'synced'])
  const closed = once(peer.socket, 'close')
  events.emit('ball', frame(4))
  assert.equal((await closed)[0], 1013)
})
