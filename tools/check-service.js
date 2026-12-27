import assert from 'node:assert/strict'
import { once } from 'node:events'
import WebSocket from 'ws'

const origin = new URL(process.argv[2] || 'http://127.0.0.1:3000')
const response = await fetch(new URL('/api/health', origin), { signal: AbortSignal.timeout(15000) })
assert.equal(response.status, 200)
assert.equal(await response.text(), '{"status":"ok"}')
console.log('PASS health', response.url)

const snapshot = await fetch(new URL('/api/matches/demo', origin), { signal: AbortSignal.timeout(15000) })
assert.equal(snapshot.status, 200)
const { lastSeq } = await snapshot.json()
for (const since of [Math.max(0, lastSeq - 1), lastSeq]) {
  const url = new URL('/ws?matchId=demo&since=' + since, origin)
  url.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url, { handshakeTimeout: 15000 })
  const signal = AbortSignal.timeout(20000)
  try {
    const [message] = await once(socket, 'message', { signal })
    const hello = JSON.parse(message)
    assert.equal(hello.type, 'connected')
    assert.equal(hello.matchId, 'demo')
    assert.ok(['1', '2', 'single'].includes(hello.instance))
    const pong = once(socket, 'pong', { signal })
    socket.ping('krikbuzz')
    assert.equal((await pong)[0].toString(), 'krikbuzz')
    socket.close(1000)
    assert.equal((await once(socket, 'close', { signal }))[0], 1000)
    console.log('PASS handshake, ping and close', url.href)
  } finally {
    socket.terminate()
  }
}
