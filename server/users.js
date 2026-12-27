import mongoose from 'mongoose'
import bcrypt from 'bcryptjs'
import isEmail from 'validator/lib/isEmail.js'

const schema = new mongoose.Schema({
  name: { type: String, required: true },
  emailNormalized: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  recoveryHash: { type: String, select: false },
  sessionVersion: { type: Number, default: 0 },
  role: { type: String, enum: ['fan', 'admin'], default: 'fan', required: true },
  createdAt: { type: Date, default: Date.now }
}, { bufferCommands: false, autoIndex: false, autoCreate: false })

const User = mongoose.model('User', schema)
let indexed = false

export async function prepareUsers() {
  indexed = false
  await User.createIndexes()
  indexed = true
}

export const users = {
  ready: () => indexed && mongoose.connection.readyState === 1,
  insert: fields => User.create(fields),
  byEmail: emailNormalized => User.findOne({ emailNormalized }).select('+passwordHash').lean(),
  byId: id => User.findById(id).lean(),
  replaceCode: (id, passwordHash, recoveryHash) =>
    User.updateOne({ _id: id, passwordHash }, { $set: { recoveryHash } }),
  findRecovery: (emailNormalized, recoveryHash) =>
    User.exists({ emailNormalized, recoveryHash }),
  reset: (emailNormalized, recoveryHash, passwordHash) =>
    User.updateOne({ emailNormalized, recoveryHash }, {
      $set: { passwordHash }, $unset: { recoveryHash: 1 }, $inc: { sessionVersion: 1 }
    })
}

export function credentials(body, signup) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const allowed = signup ? ['email', 'password', 'name'] : ['email', 'password']
  if (Object.keys(body).some(key => !allowed.includes(key))) return null
  if (typeof body.email !== 'string' || typeof body.password !== 'string') return null
  const emailNormalized = body.email.trim().toLowerCase()
  const password = body.password
  if (!isEmail(emailNormalized) || !password.isWellFormed() ||
      [...password].length < 8 || Buffer.byteLength(password) > 72) return null
  if (!signup) return { emailNormalized, password }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || [...name].length > 60 || !name.isWellFormed()) return null
  return { emailNormalized, password, name }
}

export async function createUser(store, data, role, recoveryHash) {
  const passwordHash = await bcrypt.hash(data.password, 12)
  return store.insert({ emailNormalized: data.emailNormalized, name: data.name, passwordHash, role, recoveryHash })
}
