import express from 'express'
import { matchRoutes } from './matches.js'
import { demoStatus } from './simulator.js'
import { authRouter } from './auth.js'
import { users } from './users.js'
import { registerAI } from './ai.js'
import { registerPredictions } from './predictions.js'
import { registerPush } from './push.js'
import { fileURLToPath } from 'node:url'

export const app = express()
app.disable('x-powered-by')

app.get('/api/health', (_request, response) => {
  response.set('Cache-Control', 'no-store').set('X-Server-Time', String(Date.now())).json({ status: 'ok' })
})

app.use('/api', authRouter(users, process.env.JWT_SECRET?.trim(), demoStatus, (router, signedIn, parse) => {
  registerPredictions(router, signedIn, parse)
  registerPush(router, signedIn, parse)
  registerAI(router, signedIn, parse)
}))
app.use('/api/matches', matchRoutes)
app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'Route not found' })
})

app.use(express.static(fileURLToPath(new URL('../client/dist/', import.meta.url))))
