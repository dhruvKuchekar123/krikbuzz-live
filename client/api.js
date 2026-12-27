export const matchPath = '/api/matches/demo'

export async function request(path, { token, body, signal } = {}) {
  const response = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(token && { Authorization: 'Bearer ' + token }),
      ...(body !== undefined && { 'Content-Type': 'application/json' })
    },
    body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000)
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.error?.message || 'This feature is temporarily unavailable.')
    error.status = response.status
    error.retryAfter = Number(response.headers.get('Retry-After')) || 10
    throw error
  }
  if (!data) throw new Error('The server returned an empty response.')
  return data
}
