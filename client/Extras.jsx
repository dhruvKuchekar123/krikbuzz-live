import React, { useEffect, useRef, useState } from 'react'
import { request } from './api'
import { scoreKey } from './useMatch'

const worker = 'serviceWorker' in navigator
  ? navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).catch(() => null)
  : Promise.resolve(null)

export function Utilities({ account, status, match }) {
  const [reg, setReg] = useState(null)
  const [sub, setSub] = useState(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const supported = 'PushManager' in window && 'Notification' in window && 'serviceWorker' in navigator
  useEffect(() => {
    worker.then(r => {
      setReg(r)
      if (supported && r) r.pushManager.getSubscription().then(setSub).catch(() => {})
    })
  }, [supported])
  async function toggle() {
    if (!sub && !account.user) return account.setOpen(true)
    setBusy(true)
    setNote('')
    const save = (subscription, enabled) => request('/api/push/subscription', {
      token:account.token, body:{subscription:subscription.toJSON(), enabled}
    })
    try {
      if (sub) {
        await sub.unsubscribe()
        setSub(null)
        if (account.token) await save(sub, false).catch(() => {})
        setNote('Alerts off on this device.')
        return
      }
      if (await Notification.requestPermission() !== 'granted') {
        setNote('Allow notifications in browser settings to receive wicket alerts.')
        return
      }
      const {publicKey} = await request('/api/push/key', {token:account.token})
      const next = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey:publicKey})
      try { await save(next, true) }
      catch (err) { await next.unsubscribe(); throw err }
      setSub(next)
      setNote('Alerts stay on for this device until you turn them off.')
    } catch (err) {
      if (err.status === 401) account.expire(account.token)
      setNote(err.status ? err.message : 'Could not change alerts. Check network and browser permissions.')
    } finally { setBusy(false) }
  }
  let saved = false
  try { saved = !!localStorage.getItem(scoreKey) } catch { /* Storage disabled */ }
  return <div className="heading utilities">
    <small role="status">{status !== 'Live'
      ? match ? 'Last sync · '+new Date(match.serverTime).toLocaleString() : 'Waiting for a saved scorecard.'
      : reg && saved ? 'Scorecard available offline' : 'Live scorecard'}</small>
    {status !== 'Offline' && (supported ? <button aria-pressed={!!sub} disabled={!reg || busy} onClick={toggle}>
      {busy ? 'Updating…' : sub ? 'Wicket alerts on' : 'Enable wicket alerts'}
    </button> : <small>Push unavailable in this browser.</small>)}
    {note && <small role="status">{note}</small>}
  </div>
}

export function Voice({ setQuestion, answer, busy }) {
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition
  const active = useRef(null)
  const [listening, setListening] = useState(false)
  const [note, setNote] = useState('')
  useEffect(() => () => {
    active.current?.abort()
    window.speechSynthesis?.cancel()
  }, [])
  function listen() {
    if (active.current) { active.current.stop(); return }
    window.speechSynthesis?.cancel()
    try {
      const mic = active.current = new Recognition()
      mic.lang = 'en-IN'
      mic.onresult = event => {
        setQuestion(event.results[0][0].transcript.trim())
        setNote('Review your question, then tap Ask question.')
      }
      mic.onerror = event => setNote(event.error === 'not-allowed'
        ? 'Microphone access denied. Allow it in browser settings or type instead.'
        : 'Voice input unavailable. Try again or type your question.')
      mic.onend = () => { active.current = null; setListening(false) }
      mic.start()
      setListening(true)
      setNote('')
    } catch {
      active.current = null
      setNote('Voice input unavailable. Type your question instead.')
    }
  }
  return <div>
    <div className="choices">
      {Recognition && <button disabled={busy} aria-pressed={listening} onClick={listen}>
        {listening ? 'Listening… Stop' : 'Ask by voice'}
      </button>}
      {answer && window.speechSynthesis && <button disabled={listening} onClick={() => {
        window.speechSynthesis.cancel()
        const speech = new SpeechSynthesisUtterance(answer.text)
        speech.lang = 'en-IN'
        window.speechSynthesis.speak(speech)
      }}>Read answer aloud</button>}
    </div>
    <p className="hint" role="status">{note || (Recognition
      ? 'English (India) · Your browser may send audio to its speech service.'
      : 'Voice unavailable in this browser. You can still type.')}</p>
  </div>
}
