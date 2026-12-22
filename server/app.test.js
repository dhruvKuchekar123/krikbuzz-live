import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { app } from './app.js'

async function startServer(t) {
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}

test('GET /api/health returns the exact public contract', async t => {
  const origin = await startServer(t)
  const response = await fetch(origin + '/api/health')
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^application\/json/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(await response.text(), '{"status":"ok"}')
})

test('unknown API routes return a JSON 404', async t => {
  const origin = await startServer(t)
  const response = await fetch(origin + '/api/missing')
  assert.equal(response.status, 404)
  assert.deepEqual(await response.json(), { error: 'Route not found' })
})
