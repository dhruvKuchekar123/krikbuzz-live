import express from 'express'
import { fileURLToPath } from 'node:url'

export const app = express()
app.disable('x-powered-by')

app.get('/api/health', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({ status: 'ok' })
})

app.use('/api', (_request, response) => {
  response.status(404).json({ error: 'Route not found' })
})

app.use(express.static(fileURLToPath(new URL('../client/dist/', import.meta.url))))
