import { prepareChat, readText, registerChat } from './chat.js'
import { answerQuestion } from './ai-ask.js'
import { runWorker } from './ai-commentary.js'
import { startSummaries } from './innings-summary.js'

const starts = new WeakMap()
let active

export function startAI(connection) {
  if (starts.has(connection)) return starts.get(connection)
  const starting = (async () => {
    const db = connection.db
    await Promise.all([
      prepareChat(db),
      db.collection('balls').createIndex({ seq: -1 },
        { partialFilterExpression: { 'commentary.text': null }, name: 'recent_pending_commentary' })
    ])
    active = connection
    const stop = runWorker(connection)
    const stopSummaries = startSummaries(connection)
    connection.once('close', () => {
      stop()
      stopSummaries()
      starts.delete(connection)
      if (active === connection) active = undefined
    })
  })().catch(error => {
    starts.delete(connection)
    throw error
  })
  starts.set(connection, starting)
  return starting
}

export function registerAI(router, signedIn, parse) {
  const route = handler => async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      if (active?.readyState !== 1) throw new Error('Database unavailable')
      const db = active.db
      const match = await db.collection('matches').findOne({ _id: req.params.id })
      if (!match) return res.status(404).json({ error: { code: 'MATCH_NOT_FOUND', message: 'Match not found.' } })
      await handler(req, res, db, match)
    } catch {
      res.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Service temporarily unavailable.' } })
    }
  }
  registerChat(router, signedIn, parse, route)
  router.post('/matches/:id/ask', signedIn, parse, route(async (req, res, db, state) => {
    const question = readText(req, 'question', 500)
    if (!question) return res.status(400).json({ error: { code: 'INVALID_QUESTION', message: 'Enter a question of up to 500 characters.' } })
    res.json({ answer: await answerQuestion(db, state, question) })
  }))
}
