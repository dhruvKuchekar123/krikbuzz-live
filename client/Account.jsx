import React, { useCallback, useEffect, useRef, useState } from 'react'
import { request } from './api'

const key = 'krikbuzz.session'

export function useAccount() {
  const [token, setToken] = useState(() => localStorage.getItem(key))
  const [user, setUser] = useState(null)
  const [notice, setNotice] = useState('')
  const [loginOpen, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const logout = useCallback(() => {
    localStorage.removeItem(key)
    setToken(null)
    setUser(null)
    setNotice('')
  }, [])
  const expire = useCallback(old => {
    if (localStorage.getItem(key) !== old) return
    logout()
    setNotice('Your session expired. Please log in again.')
    setOpen(true)
  }, [logout])
  useEffect(() => {
    if (!token || user) return
    const controller = new AbortController()
    request('/api/auth/me', { token, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) { setUser(data.user); setNotice('') }
    }).catch(error => {
      if (controller.signal.aborted) return
      if (error.status === 401) expire(token)
      else setNotice('Could not verify your session.')
    })
    return () => controller.abort()
  }, [token, user, expire, attempt])
  useEffect(() => {
    function sync(event) {
      if (event.key === key || event.key === null) {
        setUser(null)
        setToken(localStorage.getItem(key))
        setNotice('')
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return { token: user ? token : null, user, notice, loginOpen, setOpen, logout, expire,
    checking: !!token && !user, retry: () => setAttempt(n => n + 1),
    accept(data) {
      localStorage.setItem(key, data.token)
      setToken(data.token)
      setUser(data.user)
      setNotice('')
      setOpen(false)
    }
  }
}

export function Login({ account }) {
  const dialog = useRef(null)
  const [signup, setSignup] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(null)
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { pending.current?.abort(); el.close() }
  }, [])
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const body = Object.fromEntries(new FormData(event.currentTarget))
    setError('')
    setBusy(true)
    pending.current = new AbortController()
    try {
      const data = await request('/api/auth/' + (signup ? 'signup' : 'login'), { body, signal: pending.current.signal })
      if (!pending.current.signal.aborted) account.accept(data)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  return <dialog ref={dialog} aria-labelledby="auth-title" onCancel={() => account.setOpen(false)}>
    <div className="heading"><h2 id="auth-title">{signup ? 'Create an account' : 'Log in'}</h2>
      <button onClick={() => account.setOpen(false)}>Close</button></div>
    {account.notice && <p>{account.notice}</p>}
    <form key={signup} onSubmit={submit}>
      {signup && <label>Name<input autoComplete="name" name="name" required maxLength={60}/></label>}
      <label>Email<input name="email" type="email" autoComplete="email" required/></label>
      <label>Password<input name="password" type="password" autoComplete={signup ? 'new-password' : 'current-password'} required minLength={signup ? 8 : undefined}/></label>
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Sign up' : 'Log in'}</button>
      <p role="alert">{error}</p>
    </form>
    <button disabled={busy} onClick={() => { setSignup(!signup); setError('') }}>{signup ? 'Use an existing account' : 'Create an account'}</button>
  </dialog>
}
