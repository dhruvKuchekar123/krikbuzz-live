import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'

export function fixture() {
  return { name: 'Test Fan', email: 'probe-' + randomUUID() + '@example.com', password: randomBytes(18).toString('hex') }
}

export function requests(origin) {
  return async (path, status, body, token) => {
    const response = await fetch(origin + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body)
    })
    const result = await response.json()
    if (status) assert.equal(response.status, status, path + ' returned ' + response.status)
    if (response.status >= 400) assert.ok(result.error.code)
    return { status: response.status, ...result }
  }
}

export async function verifyFan(call, fan) {
  const { email, password, name } = fan
  await call('auth/signup', 400, { ...fan, role: 'admin' })
  const results = await Promise.all([
    call('auth/signup', null, fan),
    call('auth/signup', null, { ...fan, email: ' ' + email.toUpperCase() + ' ', name: ' ' + name + ' ' })
  ])
  const statuses = results.map(r => r.status).sort()
  assert.deepEqual(statuses, [201, 409], 'Concurrent signup returned ' + statuses.join(','))
  const created = results.find(r => r.status === 201)
  assert.ok(created.token && created.user.id)
  const expected = { id: created.user.id, email, name, role: 'fan' }
  assert.deepEqual(created.user, expected)
  await call('auth/login', 401, { email, password: password + 'x' })
  const login = await call('auth/login', 200, { email: email.toUpperCase(), password })
  assert.deepEqual(login.user, expected)
  for (const token of [created.token, login.token]) {
    assert.deepEqual((await call('auth/me', 200, undefined, token)).user, expected)
  }
  await call('matches/demo/simulate', 401, {})
  await call('matches/demo/simulate', 401, {}, 'invalid')
  await call('matches/demo/simulate', 403, { role: 'admin' }, login.token)
  return login
}

export async function verifyAdmin(call, admin) {
  const { email, password } = admin
  const login = await call('auth/login', 200, { email, password })
  assert.equal(login.user.role, 'admin')
  const result = await call('matches/demo/simulate', 200, {}, login.token)
  assert.equal(result.matchId, 'demo')
  assert.equal(result.running, true)
  assert.ok(Number.isSafeInteger(result.lastSeq))
  return login.token
}
