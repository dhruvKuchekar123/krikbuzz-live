import mongoose from 'mongoose'
import { credentials, createUser, prepareUsers, users } from '../server/users.js'

const data = credentials({
  email: process.env.ADMIN_EMAIL,
  name: process.env.ADMIN_NAME,
  password: process.env.ADMIN_PASSWORD
}, true)
delete process.env.ADMIN_PASSWORD
if (!data || !process.env.MONGODB_URI) {
  throw new Error('Set MONGODB_URI and valid ADMIN_EMAIL, ADMIN_NAME and ADMIN_PASSWORD.')
}
try {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'krikbuzz', serverSelectionTimeoutMS: 15000 })
  await prepareUsers()
  await createUser(users, data, 'admin')
  console.log('Admin created.')
} catch (error) {
  console.error(error.code === 11000 ? 'Existing account unchanged.' : 'Admin creation failed.')
  process.exitCode = 1
} finally {
  await mongoose.disconnect()
}
