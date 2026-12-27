import { createServer } from 'node:http'
import { EventEmitter } from 'node:events'
import mongoose from 'mongoose'
import { Redis } from 'ioredis'
import { attachSockets } from './sockets.js'

const { MONGODB_URI, REDIS_URL, HUB_ID, CHANNEL } = process.env
const server = createServer()
const events = new EventEmitter()
const hub = attachSockets(server, undefined, events, HUB_ID)
let online = false
process.on('disconnect', () => process.exit(0))
function reset() {
  // Redis Pub/Sub has no backlog. Force clients to replay from MongoDB.
  for (const socket of hub.clients) socket.close(1013,'Reconnect from last sequence')
}
process.on('message', (msg, socket) => {
  if (msg.type === 'reset') return reset()
  if (!socket) return
  if (!online || msg.type !== 'upgrade') return socket.destroy()
  server.emit('upgrade', msg, socket, Buffer.from(msg.head,'base64'))
  socket.resume()
})

async function start() {
  await mongoose.connect(MONGODB_URI,{dbName:'krikbuzz', maxPoolSize:4, serverSelectionTimeoutMS:15000})
  const sub = new Redis(REDIS_URL, { autoResubscribe:false })
  sub.on('error', () => console.warn('Redis subscriber unavailable', HUB_ID))
  sub.on('close', () => {
    online = false
    process.send('offline')
    reset()
  })
  sub.on('message', (channel, raw) => {
    if (channel !== CHANNEL) return
    const frame = JSON.parse(raw)
    events.emit(frame.type === 'ball' ? 'ball' : 'update', frame)
  })
  sub.on('ready', async () => {
    try {
      await sub.subscribe(CHANNEL)
      online = true
      process.send('ready')
    } catch { process.exit(1) }
  })
}
start().catch(() => {
  console.error('WebSocket instance startup failed', HUB_ID)
  process.exit(1)
})
