import mongoose from 'mongoose'
import { randomUUID } from 'node:crypto'

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { dbName: 'krikbuzz', serverSelectionTimeoutMS: 15000, maxPoolSize: 5 })
  const db = mongoose.connection.db
  await db.command({ ping: 1 })
  console.log('MongoDB ping passed')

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
