import { app } from './app.js'
import { createServer } from 'node:http'
import { attachSockets } from './sockets.js'
import { connectDatabase } from './database.js'

const port = Number(process.env.PORT ?? 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535')
}

const server = createServer(app)
attachSockets(server)
const host = process.env.RAILWAY_PROJECT_ID ? '0.0.0.0' : '127.0.0.1'
server.listen(port, host, () => {
  console.log(`Krikbuzz Live listening on port ${port}`)
})

if (process.env.MONGODB_URI) {
  connectDatabase(process.env.MONGODB_URI).catch(error => {
    console.error('Database startup failed', error.name, error.code)
  })
} else {
  console.warn('Database not configured')
}
