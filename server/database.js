import mongoose from 'mongoose'
import { ensureDemo } from './simulator.js'
import { prepareUsers } from './users.js'
import { randomUUID } from 'node:crypto'
import { isIPv4 } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

// Only diagnose the outbound address in deployment logs on connection failure.
async function reportEgress() {
  try {
    const response = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) })
    const ip = (await response.text()).trim()
    if (response.ok && isIPv4(ip)) {
      console.log('Railway outbound IPv4', ip)
      return
    }
  } catch {
    // A failed diagnostic must not stop database retries.
  }
  console.warn('Outbound address unavailable')
}

export async function startDatabase(uri) {
  let attempts = 0
  while (true) {
    try {
      await connectDatabase(uri)
      await ensureDemo()
      return
    } catch (error) {
      console.error('Database startup failed', error.name, error.code)
      await mongoose.disconnect().catch(() => {})
      if (process.env.RAILWAY_PROJECT_ID && attempts < 3) await reportEgress()
      attempts++
      await delay(Math.min(60000, 10000 * attempts))
    }
  }
}

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { dbName: 'krikbuzz', serverSelectionTimeoutMS: 15000, maxPoolSize: 5 })
  const db = mongoose.connection.db
  await db.command({ ping: 1 })
  console.log('MongoDB ping passed')
  await prepareUsers()

  const checks = db.collection('deployment_checks')
  const probe = { _id: randomUUID() }
  await mongoose.connection.transaction(async session => {
    await checks.insertOne(probe, { session })
    const record = await checks.findOne(probe, { session })
    if (!record) throw new Error('Probe read failed')
    const result = await checks.deleteOne(probe, { session })
    if (result.deletedCount !== 1) throw new Error('Probe cleanup failed')
  })
  if (await checks.findOne(probe)) throw new Error('Probe still present')
  console.log('MongoDB transaction committed and cleanup verified')
}
