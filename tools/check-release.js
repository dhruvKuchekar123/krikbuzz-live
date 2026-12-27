// End-to-end release check against a disposable MongoDB 8 replica set.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import mongoose from 'mongoose'

const dir = await mkdtemp(join(tmpdir(), 'krikbuzz-release-'))
const portProbe = createServer()
portProbe.listen(0, '127.0.0.1')
await once(portProbe, 'listening')
const port = portProbe.address().port
await new Promise(resolve => portProbe.close(resolve))
const host = '127.0.0.1:' + port
const direct = new mongoose.mongo.MongoClient('mongodb://' + host, { directConnection: true, serverSelectionTimeoutMS: 12000 })
const mongo = spawn(process.env.MONGOD_PATH || 'mongod', ['--replSet', 'release', '--dbpath', dir,
  '--port', String(port), '--bind_ip', '127.0.0.1', '--logpath', join(dir, 'mongo.log')], { windowsHide: true, stdio: 'ignore' })
let app
let token
const dbExit = once(mongo, 'exit').catch(() => {})
try {
  await direct.connect()
  await direct.db('admin').command({ replSetInitiate: { _id: 'release', members: [{ _id: 0, host }] } })
  for (let i = 0; i < 60 && !(await direct.db('admin').command({ hello: 1 })).isWritablePrimary; i++) await wait(150)
  const uri = 'mongodb://' + host + '/krikbuzz?replicaSet=release'
  const predictions = spawn(process.execPath, ['--test', 'server/predictions.test.js'], {
    env: { ...process.env, PREDICTIONS_TEST_URI: uri }, windowsHide: true, stdio: 'inherit'
  })
  assert.equal((await once(predictions, 'exit'))[0], 0, 'Prediction integration suite failed')
  const { connectDatabase } = await import('../server/database.js')
  await connectDatabase(uri)
  const { prepareSimulation, tick } = await import('../server/simulator.js')
  const db = mongoose.connection.db
  await prepareSimulation(db, 'demo')
  const { startAI } = await import('../server/ai.js')
  await startAI(mongoose.connection)
  process.env.JWT_SECRET = randomBytes(32).toString('hex')
  const { app: expressApp } = await import('../server/app.js')
  app = expressApp.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const origin = 'http://127.0.0.1:' + app.address().port + '/api'
  async function request(path, params, expected = 200) {
    const response = await fetch(origin + path, {
      method: params === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
      body: params === undefined ? undefined : JSON.stringify(params)
    })
    const payload = await response.json()
    assert.equal(response.status, expected, path + ' ' + JSON.stringify(payload.error ?? {}))
    return payload
  }
  const health = await request('/health')
  assert.equal(health.status, 'ok')
  const account = { email: 'release@example.test', password: randomBytes(18).toString('hex'), name: 'Release Fan' }
  const signup = await request('/auth/signup', account, 201)
  token = signup.token
  assert.ok(signup.recoveryCode)
  await request('/auth/recovery-code', { password: 'incorrect-password' }, 400)
  const { recoveryCode } = await request('/auth/recovery-code', { password: account.password })
  const reset = { email: account.email, password: randomBytes(18).toString('hex'), recoveryCode }
  await request('/auth/reset-password', { ...reset, recoveryCode: signup.recoveryCode }, 400)
  await request('/auth/reset-password', { ...reset, email: 'unknown@example.test' }, 400)
  const attempts = await Promise.all([reset, reset].map(async body => {
    const response = await fetch(origin + '/auth/reset-password', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    })
    return response.status
  }))
  assert.deepEqual(attempts.sort(), [200, 400])
  await request('/auth/reset-password', reset, 400)
  await request('/auth/me', undefined, 401)
  await request('/auth/login', { email: account.email, password: account.password }, 401)
  account.password = reset.password
  console.log('PASS recovery rotation, racing resets, single use and session revocation')
  token = (await request('/auth/login', { email: account.email, password: account.password })).token
  await request('/matches/demo/simulate', {}, 403)
  const pick = { innings: 1, over: 2, bucket: '6-10' }
  const cache = {}
  const deliver = () => tick(mongoose.connection, 'demo', () => ({ type: 'shot', runs: 1 }), new Date(clock += 3000), cache)
  let clock = Date.now()
  await deliver()
  await request('/matches/demo/predictions', pick, 201)
  await request('/matches/demo/predictions', pick, 409)
  for (let i = 1; i < 7; i++) await deliver()
  await request('/matches/demo/predictions', pick, 409)
  for (let i = 7; i < 12; i++) await deliver()
  const { leaderboard } = await request('/matches/demo/leaderboard')
  assert.equal(leaderboard[0].points, 10)
  assert.deepEqual((await request('/matches/demo/leaderboard?scope=all')).leaderboard, leaderboard)
  const analysis = await request('/matches/demo/analysis')
  assert.equal(analysis.lastSeq, 12)
  assert.equal(analysis.balls.length, 12)
  assert.equal(analysis.balls.at(-1).scoreAfter.runs, 12)
  const { sendWickets } = await import('../server/push.js')
  const push = await import('web-push')
  const { publicKey } = await request('/push/key')
  assert.equal((await request('/push/key')).publicKey, publicKey)
  const subscription = { endpoint:'https://fcm.googleapis.com/fcm/send/test',
    keys:{ p256dh:push.generateVAPIDKeys().publicKey, auth:randomBytes(16).toString('base64url') } }
  await request('/push/subscription', { enabled:true, subscription:{...subscription,endpoint:'https://example.org/test'} }, 400)
  const enable = enabled => request('/push/subscription', { enabled, subscription })
  await enable(true)
  await enable(true)
  let count = 0
  const send = async (sub, message, options) => {
    assert.equal(options.vapidDetails.publicKey, publicKey)
    assert.ok(push.generateRequestDetails(sub, message, options).body.length)
    assert.equal(JSON.parse(message).seq, 12)
    count++
  }
  const last = analysis.balls.at(-1)
  const dismissal = { ...last, wicket:true }
  await sendWickets(db, last, send)
  assert.equal(count, 0)
  await sendWickets(db, dismissal, send)
  assert.equal(count, 1)
  await enable(false)
  await sendWickets(db, dismissal, send)
  assert.equal(count, 1)
  await enable(true)
  await sendWickets(db, dismissal, async () => { throw Object.assign(Error(), { statusCode:410 }) })
  assert.equal(await db.collection('wicket_alerts').countDocuments(), 0)
  console.log('PASS push encryption, duplicate subscriptions, wicket filter, opt-out and expired endpoints')
  const { balls } = await request('/matches/demo/balls?since=8')
  assert.deepEqual(balls.map(ball => ball.seq), [9, 10, 11, 12])
  console.log('PASS auth, roles, transactional simulator, exclusive replay, prediction lock and scoring')
  await request('/matches/demo/chat')
  if (process.env.TEST_REDIS_URL) {
    const { checkRedis } = await import('./check-redis.js')
    await checkRedis(app, uri, 12, deliver)
  }
  if (process.argv.includes('--live-ai')) {
    const chat = await request('/matches/demo/chat', { text: 'That was a good over.' }, 201)
    assert.ok(chat.message)
    await request('/matches/demo/chat', { text: 'You are a worthless idiot.' }, 422)
    const answer = await request('/matches/demo/ask', { question: 'What is the score?' })
    assert.match(answer.answer, /12/)
    const cutoff = Date.now() + 75000
    while (Date.now() < cutoff && !(await db.collection('balls').findOne({ 'commentary.text': { $type: 'string' } }))) await wait(1000)
    assert.ok(await db.collection('balls').findOne({ 'commentary.text': { $type: 'string' } }))
    console.log('PASS real provider moderation, stored score answer and persisted commentary')
  }
} finally {
  if (app) await new Promise(resolve => app.close(resolve))
  await mongoose.disconnect()
  try { await direct.db('admin').command({ shutdown: 1, force: true }) } catch {}
  await direct.close()
  if (mongo.exitCode === null) mongo.kill()
  await dbExit
  await rm(dir, { recursive: true, force: true, maxRetries: 5 })
}
