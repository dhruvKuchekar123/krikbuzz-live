import express from 'express'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { createHash, randomBytes } from 'node:crypto'
import { credentials, createUser } from './users.js'

const issuer = 'krikbuzz-live'
const audience = 'krikbuzz-api'
const dummyHash = bcrypt.hash(randomBytes(32).toString('hex'), 12)

function newCode() {
  return randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g).join('-')
}

function digest(code) {
  return createHash('sha256').update(code.replace(/[\s-]/g, '').toUpperCase()).digest('hex')
}

function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } })
}

function publicUser(user) {
  return { id: String(user._id), email: user.emailNormalized, name: user.name, role: user.role }
}

export function authRouter(store, secret, simulationStatus, registerFeatures) {
  const router = express.Router()
  const parse = express.json({ limit: '8kb' })
  function available(req, res, next) {
    res.set('Cache-Control', 'no-store')
    if (!secret || Buffer.byteLength(secret) < 32 || !store.ready()) {
      return fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.')
    }
    next()
  }

  function session(res, user, status, recoveryCode) {
    const token = jwt.sign({ version: user.sessionVersion ?? 0 }, secret, {
      subject: String(user._id), issuer, audience, algorithm: 'HS256', expiresIn: '24h'
    })
    return res.status(status).json({ token, user: publicUser(user), recoveryCode })
  }

  router.post('/auth/signup', available, parse, async (req, res) => {
    const data = credentials(req.body, true)
    if (!data?.password.trim()) return fail(res, 400, 'INVALID_SIGNUP', 'Check your name, email and password.')
    try {
      const code = newCode()
      const user = await createUser(store, data, 'fan', digest(code))
      return session(res, user, 201, code)
    } catch (error) {
      if (error.code === 11000) return fail(res, 409, 'EMAIL_TAKEN', 'Email already registered.')
      throw error
    }
  })

  router.post('/auth/login', available, parse, async (req, res) => {
    const data = credentials(req.body, false)
    if (!data) return fail(res, 400, 'INVALID_LOGIN', 'Check your email and password format.')
    const user = await store.byEmail(data.emailNormalized)
    const valid = await bcrypt.compare(data.password, user?.passwordHash ?? await dummyHash)
    if (!user || !valid) return fail(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.')
    return session(res, user, 200)
  })

  async function authenticate(req, res, next) {
    const token = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '')?.[1]
    let id, version
    try {
      const claims = jwt.verify(token, secret, { issuer, audience, algorithms: ['HS256'], maxAge: '24h' })
      version = claims.version ?? 0
      if (typeof claims.exp === 'number' && /^[a-f0-9]{24}$/.test(claims.sub)) id = claims.sub
    } catch {
      // All invalid tokens receive the same response.
    }
    const user = id && await store.byId(id)
    if (!user || version !== (user.sessionVersion ?? 0) || !['fan', 'admin'].includes(user.role)) {
      res.set('WWW-Authenticate', 'Bearer')
      return fail(res, 401, 'UNAUTHORIZED', 'Please sign in.')
    }
    req.user = publicUser(user)
    next()
  }

  const signedIn = [available, authenticate]
  router.post('/auth/recovery-code', signedIn, parse, async (req, res) => {
    const data = credentials({ email: req.user.email, password: req.body?.password }, false)
    const user = data && await store.byEmail(data.emailNormalized)
    if (!user || !await bcrypt.compare(data.password, user.passwordHash)) {
      return fail(res, 400, 'INVALID_PASSWORD', 'Check your current password.')
    }
    const recoveryCode = newCode()
    const result = await store.replaceCode(req.user.id, user.passwordHash, digest(recoveryCode))
    if (!result.matchedCount) return fail(res, 409, 'ACCOUNT_CHANGED', 'Log in again to continue.')
    res.json({ recoveryCode })
  })

  router.post('/auth/reset-password', available, parse, async (req, res) => {
    const { recoveryCode, ...body } = req.body ?? {}
    const data = credentials(body, false)
    if (!data?.password.trim()) return fail(res, 400, 'INVALID_RESET', 'Check your email and new password.')
    const invalid = () => fail(res, 400, 'INVALID_CODE', 'Check your email and recovery code. Used codes expire.')
    if (typeof recoveryCode !== 'string' || !/^[a-f0-9]{32}$/i.test(recoveryCode.replace(/[\s-]/g, ''))) return invalid()
    const hash = digest(recoveryCode)
    if (!await store.findRecovery(data.emailNormalized, hash)) return invalid()
    const passwordHash = await bcrypt.hash(data.password, 12)
    // Match the code again at write time so only one concurrent reset can win.
    const result = await store.reset(data.emailNormalized, hash, passwordHash)
    if (!result.modifiedCount) return invalid()
    res.json({ reset: true })
  })
  router.get('/auth/me', signedIn, (req, res) => res.json({ user: req.user }))
  router.post('/matches/:id/simulate', signedIn, async (req, res) => {
    if (req.user.role !== 'admin') return fail(res, 403, 'FORBIDDEN', 'Admin access required.')
    if (req.params.id !== 'demo') return fail(res, 404, 'NOT_FOUND', 'Match not found.')
    return res.json(await simulationStatus())
  })
  registerFeatures?.(router, signedIn, parse)
  router.use((error, req, res, next) => {
    if (error.type === 'entity.too.large') return fail(res, 413, 'TOO_LARGE', 'Body too large.')
    if (error.status >= 400 && error.status < 500) return fail(res, 400, 'INVALID_BODY', 'Invalid JSON body.')
    console.error('Authentication request failed', error.name)
    return fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.')
  })
  return router
}
