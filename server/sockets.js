import { WebSocketServer, WebSocket } from 'ws'
import mongoose from 'mongoose'
import { ballEvents } from './ball-events.js'
import { parseSince } from './matches.js'

const atlas = {
  async head(matchId) {
    const row = await mongoose.connection.db.collection('matches').findOne({ _id: matchId }, { projection: { lastSeq: 1 } })
    if (!row) throw new Error('Match unavailable')
    return row.lastSeq
  },
  history(matchId, since, head) {
    return mongoose.connection.db.collection('balls').find({ matchId, seq: { $gt: since, $lte: head } },
      { projection: { _id: 0 } }).sort({ seq: 1 }).batchSize(128)
  }
}

export function attachSockets(server, store = atlas, events = ballEvents, instance = 'single') {
  const hub = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const rooms = new Map()
  let pingSlot = 0
  server.on('upgrade', (req, stream, buffer) => {
    if (!URL.canParse(req.url, 'http://localhost')) {
      stream.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
      return
    }
    const url = new URL(req.url, 'http://localhost')
    const id = url.searchParams.get('matchId')
    const values = url.searchParams.getAll('since')
    const since = values.length ? parseSince(values[0]) : undefined
    let error
    if (url.pathname !== '/ws' || id !== 'demo') error = '404 Not Found'
    else if (values.length > 1 || since === null || url.searchParams.getAll('matchId').length !== 1) error = '400 Bad Request'
    if (error) {
      stream.end('HTTP/1.1 ' + error + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
      return
    }
    stream.setKeepAlive(true, 10000)
    hub.handleUpgrade(req, stream, buffer, socket =>
      hub.emit('connection', socket, id, since, req.headers['x-railway-request-id']))
  })

  function sendLive(peer, seq, data) {
    if (seq <= peer.last || peer.socket.readyState !== WebSocket.OPEN) return
    if (seq !== peer.last + 1 || peer.socket.bufferedAmount > 256 * 1024) {
      peer.socket.close(1013, 'Reconnect with your last sequence')
      return
    }
    const started = Date.now()
    peer.socket.send(data, error => {
      const writeMs = Date.now() - started
      if (error || writeMs >= 50) console.warn('WebSocket write delay', {
        instance, seq, writeMs, requestId:peer.requestId, code:error?.code
      })
    })
    peer.last = seq
  }

  function publish(ball) {
    const room = rooms.get(ball.matchId)
    if (!room) return
    const data = JSON.stringify({ ...ball, fanoutAt: Date.now() })
    for (const peer of room) {
      if (peer.socket.readyState !== WebSocket.OPEN) continue
      if (!peer.pending) sendLive(peer, ball.seq, data)
      else if (peer.pending.size >= 256) peer.socket.close(1013, 'Replay again')
      else peer.pending.set(ball.seq, data)
    }
  }
  events.on('ball', publish)
  function publishUpdate(frame) {
    const room = rooms.get(frame.matchId)
    if (!room) return
    const data = JSON.stringify(frame)
    for (const peer of room) {
      if (peer.socket.readyState === WebSocket.OPEN && peer.socket.bufferedAmount < 256 * 1024) {
        peer.socket.send(data)
      }
    }
  }
  events.on('update', publishUpdate)
  hub.on('connection', async (socket, id, since, requestId) => {
    const room = rooms.get(id) ?? new Set()
    rooms.set(id, room)
    const peer = { socket, requestId, last: since, pending: new Map(), lastPongAt: Date.now(),
      nextPing:Date.now()+1000*(1+pingSlot++%10) }
    room.add(peer)
    socket.on('error', error => {
      console.warn('WebSocket transport error', { requestId, code: error.code, lastSeqSent: peer.last })
      socket.terminate()
    })
    socket.on('pong', () => { peer.lastPongAt = Date.now() })
    socket.once('close', code => {
      if (code === 1006) console.warn('Abnormal WebSocket close', {
        requestId, lastSeqSent: peer.last, pongAgeMs: Date.now() - peer.lastPongAt
      })
      room.delete(peer)
      if (!room.size) rooms.delete(id)
    })
    socket.send(JSON.stringify({ type: 'connected', matchId: id, instance }))
    try {
      const head = await store.head(id)
      if (socket.readyState !== WebSocket.OPEN) return
      if (since > head) {
        socket.close(1008, 'Fetch a fresh snapshot')
        return
      }
      peer.last ??= head
      if (peer.last < head) {
        for await (const ball of store.history(id, peer.last, head)) {
          if (socket.readyState !== WebSocket.OPEN) return
          if (ball.seq !== peer.last + 1) throw new Error('Replay gap')
          await new Promise((resolve, reject) => socket.send(JSON.stringify(ball), err => err ? reject(err) : resolve()))
          peer.last = ball.seq
        }
      }
      if (peer.last !== head) throw new Error('Incomplete replay')
      if (socket.readyState !== WebSocket.OPEN) return
      socket.send(JSON.stringify({ type: 'synced', matchId: id, lastSeq: head }))
      for (const [seq, data] of peer.pending) sendLive(peer, seq, data)
      peer.pending = null
    } catch {
      socket.close(1013, 'Reconnect with your last sequence')
    }
  })
  // Spread control frames over the interval instead of pinging the room in one burst.
  const heartbeat = setInterval(() => {
    const now = Date.now()
    for (const room of rooms.values()) for (const peer of room) {
      if (peer.socket.readyState !== WebSocket.OPEN) continue
      if (Date.now() - peer.lastPongAt >= 30000) {
        console.warn('WebSocket pong timeout', { requestId: peer.requestId, lastSeqSent: peer.last, queuedBytes: peer.socket.bufferedAmount })
        peer.socket.close(1013, 'Heartbeat timed out; reconnect from last sequence')
      } else if (peer.nextPing <= now) {
        peer.nextPing = now + 10000
        peer.socket.ping(String(peer.last ?? 0))
      }
    }
  }, 1000).unref()
  hub.once('close', () => {
    clearInterval(heartbeat)
    events.off('ball', publish)
    events.off('update', publishUpdate)
  })
  server.once('close', () => hub.close())
  return hub
}
