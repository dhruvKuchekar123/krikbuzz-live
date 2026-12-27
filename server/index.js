import { app } from './app.js'
import { createServer } from 'node:http'
import { attachSockets } from './sockets.js'
import { startDatabase } from './database.js'
import { startPush } from './push.js'
import { attachRedisHubs, localRedis } from './redis-hubs.js'

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535')
}

const server = createServer(app)
if (process.env.EMBEDDED_REDIS === '1') localRedis()
startPush()
const host = process.env.RAILWAY_PROJECT_ID ? '0.0.0.0' : '127.0.0.1'
// Railway checks the HTTP listener before routing traffic to a new replica.
// Keep the working release active while the new address awaits Atlas access.
if (process.env.MONGODB_URI) {
  const startup = startDatabase(process.env.MONGODB_URI.trim())
  if (process.env.RAILWAY_PROJECT_ID) await startup
} else {
  console.warn('Database not configured')
}
if (process.env.REDIS_URL && process.env.MONGODB_URI) {
  await attachRedisHubs(server, process.env.MONGODB_URI.trim(), process.env.REDIS_URL)
} else attachSockets(server)
server.listen(port, host, () => {
  console.log(`Krikbuzz Live listening on port ${port}`)
})
