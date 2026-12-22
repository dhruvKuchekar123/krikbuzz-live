import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import { connectDatabase } from '../server/database.js'
import { users } from '../server/users.js'
import { fixture, requests, verifyAdmin, verifyFan } from './auth-contract.js'

const remote = process.argv.includes('--live')
const fan = fixture()
const admin = fixture()
let server
let collection
function seed(account) {
  return promisify(execFile)(process.execPath, ['tools/seed-admin.js'], {
    env: { ...process.env, ADMIN_EMAIL: account.email, ADMIN_NAME: account.name, ADMIN_PASSWORD: account.password }
  })
}
try {
  await connectDatabase(process.env.MONGODB_URI)
  collection = mongoose.connection.db.collection('users')
  let origin = 'https://krikbuzz-live-production-7ddbf1ef.up.railway.app'
  if (!remote) {
    process.env.JWT_SECRET = randomBytes(48).toString('hex')
    const { app } = await import('../server/app.js')
    server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + server.address().port
  }
  const call = requests(origin)
  await verifyFan(call, fan)
  const stored = await users.byEmail(fan.email)
  assert.ok(stored && !stored.password && await bcrypt.compare(fan.password, stored.passwordHash))
  console.log('PASS fan contract, concurrent signup, stored bcrypt hash and access checks')
  await assert.rejects(seed(fan), error => error.stderr.includes('Existing account unchanged.'))
  assert.equal((await users.byEmail(fan.email)).role, 'fan')
  await seed(admin)
  await verifyAdmin(call, admin)
  console.log('PASS seeded admin login and permission gate')
} catch (error) {
  const status = error.message.match(/^(?:Concurrent signup|\S+) returned \d{3}(?:,\d{3})?/)?.[0]
  console.error('Check failed', error.name, error.code, status || '')
  process.exitCode = 1
} finally {
  server?.close()
  if (collection) {
    const filter = { emailNormalized: { $in: [fan.email, admin.email] } }
    await collection.deleteMany(filter)
    assert.equal(await collection.countDocuments(filter), 0)
    console.log('PASS temporary account cleanup')
  }
  await mongoose.disconnect()
}
