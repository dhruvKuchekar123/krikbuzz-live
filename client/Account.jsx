import React, { useCallback, useEffect, useRef, useState } from 'react'
import { request } from './api'

const key = 'krikbuzz.session'

function readSession() {
  try { return localStorage.getItem(key) } catch { return null }
}

export function useAccount() {
  const [token, setToken] = useState(readSession)
  const [user, setUser] = useState(null)
  const [notice, setNotice] = useState('')
  const [loginOpen, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const retryCheck = () => setAttempt(n => n+1)
    window.addEventListener('online', retryCheck)
    return () => window.removeEventListener('online', retryCheck)
  }, [])
  const logout = useCallback(() => {
    try { localStorage.removeItem(key) } catch { /* Session is in memory only. */ }
    setToken(null)
    setUser(null)
    setNotice('')
  }, [])
  const expire = useCallback(old => {
    if (token !== old) return
    logout()
    setNotice('Your session expired. Please log in again.')
    setOpen(true)
  }, [logout, token])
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
        setToken(readSession())
        setOpen(false)
        setNotice('')
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  return { token: user ? token : null, user, notice, loginOpen, setOpen, logout, expire,
    checking: !!token && !user, retry: () => setAttempt(n => n + 1),
    accept(data, keepOpen = false) {
      try { localStorage.setItem(key, data.token) } catch { /* Keep this tab signed in. */ }
      setToken(data.token)
      setUser(data.user)
      setNotice('')
      setOpen(keepOpen)
    }
  }
}

const titles = {
  login: 'Welcome back',
  signup: 'Create an account',
  reset: 'Reset your password',
  manage: 'Account recovery',
  saved: 'Save your recovery code'
}

function PasswordField({ label, name, current, hint }) {
  const [visible, setVisible] = useState(false)
  return <div>
    <label htmlFor={name}>{label}</label>
    <div className="password-field">
      <input id={name} name={name} required type={visible ? 'text' : 'password'}
        autoComplete={current ? 'current-password' : 'new-password'}
        aria-describedby={hint ? 'password-help' : undefined}/>
      <button type="button" className="link" onClick={() => setVisible(!visible)}
        aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}>{visible ? 'Hide' : 'Show'}</button>
    </div>
    {hint && <small id="password-help">At least 8 characters, up to 72 bytes.</small>}
  </div>
}

export function Login({ account }) {
  const dialog = useRef(null)
  const title = useRef(null)
  const [mode, setMode] = useState(account.token ? 'manage' : 'login')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(account.token ? '' : account.notice)
  const pending = useRef(null)
  const signup = mode === 'signup'
  const reset = mode === 'reset'
  const manage = mode === 'manage'
  const close = () => account.setOpen(false)

  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => { pending.current?.abort(); el.close() }
  }, [])
  useEffect(() => {
    title.current.focus()
    dialog.current.scrollTop = 0
  }, [mode])

  function change(next, message = '') {
    setError('')
    setNotice(message)
    setMode(next)
  }

  async function submit(event) {
    event.preventDefault()
    if (pending.current) return
    const { confirm, ...body } = Object.fromEntries(new FormData(event.currentTarget))
    if (signup && !body.name.trim()) return setError('Enter your name.')
    if (signup || reset) {
      if (!body.password.trim() || [...body.password].length < 8) return setError('Choose a password with at least 8 characters.')
      if (new TextEncoder().encode(body.password).length > 72) return setError('Password exceeds 72 bytes. Try a shorter one.')
      if (body.password !== confirm) return setError('Passwords do not match. Check both fields.')
    }
    setError('')
    setNotice('')
    setBusy(true)
    const controller = pending.current = new AbortController()
    const route = { login: 'login', signup: 'signup', reset: 'reset-password', manage: 'recovery-code' }[mode]
    try {
      const data = await request('/api/auth/' + route, {
        body, token: manage ? account.token : null, signal: controller.signal
      })
      if (controller.signal.aborted) return
      if (reset) {
        change('login', 'Password updated. Log in and generate a new recovery code.')
      } else if (manage || signup) {
        if (signup) account.accept(data, true)
        setCode(data.recoveryCode)
        change('saved')
      } else account.accept(data)
    } catch (err) {
      if (controller.signal.aborted) return
      if (manage && err.status === 401) {
        account.expire(account.token)
        change('login', 'Your session expired. Please log in again.')
      } else setError(err.status ? err.message : 'Connection interrupted. Check your network and try again.')
    } finally {
      pending.current = null
      setBusy(false)
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setNotice('Code copied. Keep it in a safe place.')
    } catch { setNotice('Select the code and copy it manually.') }
  }

  return <dialog className="auth" ref={dialog} aria-labelledby="auth-title"
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <div className="auth-banner">
      <div className="heading"><strong>Krikbuzz <i>Live</i></strong>
        <button aria-label="Close" disabled={busy} onClick={close}>×</button></div>
      <h2 id="auth-title" ref={title} tabIndex={-1}>{titles[mode]}</h2>
      {(signup || mode === 'login') && <p>Predict overs, join fan chat and ask about the match.</p>}
    </div>
    <div className="auth-body">
      {mode === 'saved' ? <>
        <p>This single-use code is shown once. Save it privately to reset your password later.</p>
        <code className="recovery">{code}</code>
        <button onClick={copyCode}>Copy code</button>
        <button className="primary" onClick={close}>Continue to match</button>
      </> : <>
        {reset && <p>Enter the code saved at signup or from Account recovery. If you lost it, you need your current password to generate a new one.</p>}
        {manage && <p>Confirm your password to create a new one-time code. This replaces any previous code.</p>}
        <form key={mode} onSubmit={submit}>
          <fieldset disabled={busy}>
            {signup && <label>Name<input name="name" autoComplete="name" placeholder="Your display name" required maxLength={60}/></label>}
            {!manage && <label>Email<input name="email" type="email" autoComplete="username" value={email}
              placeholder="you@example.com" onChange={e => setEmail(e.target.value)} required/></label>}
            {reset && <label>Recovery code<input name="recoveryCode" autoComplete="off" spellCheck={false} required placeholder="Paste your saved code"/></label>}
            <PasswordField name="password" current={!signup && !reset} hint={signup || reset}
              label={manage ? 'Current password' : reset ? 'New password' : 'Password'}/>
            {(signup || reset) && <PasswordField name="confirm" label="Confirm password"/>}
            {mode === 'login' && <button type="button" className="link forgot" onClick={() => change('reset')}>Forgot password?</button>}
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button className="primary">{busy ? 'Please wait…' : { login: 'Log in', signup: 'Sign up', reset: 'Reset password', manage: 'Generate recovery code' }[mode]}</button>
          </fieldset>
        </form>
        {!manage && <div className="auth-switch">
          {signup ? 'Already a fan?' : reset ? '' : 'New to Krikbuzz?'}
          <button className="link" disabled={busy} onClick={() => change(mode === 'login' ? 'signup' : 'login')}>
            {signup ? 'Log in' : reset ? 'Back to login' : 'Create an account'}
          </button>
        </div>}
      </>}
      {notice && <p className="auth-notice" role="status">{notice}</p>}
    </div>
  </dialog>
}
