import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import jwt from 'jsonwebtoken'
import express from 'express'
import bcrypt from 'bcryptjs'
import { credentials, createUser } from './users.js'
import { authRouter } from './auth.js'
import { fixture, requests, verifyAdmin, verifyFan } from '../tools/auth-contract.js'

async function setup(t, secret = randomBytes(32).toString('hex')) {
  const records = new Map()
  const store = {
    ready: () => true,
    byEmail: email => records.get(email),
    byId: id => [...records.values()].find(row => row._id === id),
    insert(row) {
      if (records.has(row.emailNormalized)) throw Object.assign(new Error(), { code: 11000 })
      const saved = { ...row, _id: randomBytes(12).toString('hex') }
      records.set(row.emailNormalized, saved)
      return saved
    }
  }
  const status = () => ({ matchId: 'demo', running: true, lastSeq: 7 })
  const server = express().use('/api', authRouter(store, secret, status)).listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  return { store, secret, call: requests('http://127.0.0.1:' + server.address().port) }
}

test('fan signup, normalized collision, login, role injection, 401 and 403', async t => {
  const { call, store } = await setup(t)
  const fan = fixture()
  await verifyFan(call, fan)
  const row = store.byEmail(fan.email)
  assert.equal(row.password, undefined)
  assert.equal(bcrypt.getRounds(row.passwordHash), 12)
  assert.ok(await bcrypt.compare(fan.password, row.passwordHash))
})

test('admin gate uses the current database role and rejects expired or untrusted tokens', async t => {
  const { call, store, secret } = await setup(t)
  const admin = fixture()
  const row = await createUser(store, credentials(admin, true), 'admin')
  const token = await verifyAdmin(call, admin)
  row.role = 'fan'
  await call('matches/demo/simulate', 403, {}, token)
  const options = { issuer: 'krikbuzz-live', audience: 'krikbuzz-api', subject: row._id }
  await call('auth/me', 401, undefined, jwt.sign({}, secret, { ...options, expiresIn: -1 }))
  await call('auth/me', 401, undefined, jwt.sign({}, 'different-key', { ...options, expiresIn: 60 }))
  store.byId = () => null
  await call('auth/me', 401, undefined, token)
})

test('validation checks types, length, UTF-8 byte limit and invalid login', async t => {
  const { call } = await setup(t)
  const fan = fixture()
  for (const patch of [{ name: ' ' }, { name: 'x'.repeat(61) }, { email: 'bad' }, { email: {} },
    { password: 'short' }, { password: '😀'.repeat(19) }, { password: [] }, { isAdmin: true }]) {
    await call('auth/signup', 400, { ...fan, ...patch })
  }
  assert.ok(credentials({ ...fan, password: '😀'.repeat(18) }, true))
  await call('auth/login', 400, { email: fan.email, password: fan.password, role: 'admin' })
  await call('auth/login', 401, { email: fan.email, password: fan.password })
})

test('missing signing key and unavailable storage fail closed', async t => {
  const { call } = await setup(t, '')
  await call('auth/signup', 503, fixture())
  const other = await setup(t)
  other.store.ready = () => false
  await other.call('auth/signup', 503, fixture())
})
