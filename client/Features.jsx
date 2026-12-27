import React, { useEffect, useRef, useState } from 'react'
import { matchPath, request } from './api'
import { playerName } from '../shared/teams.js'
import { Voice } from './Extras'

const id = item => item.id ?? item._id
function addMessage(rows, message) {
  if (rows.some(row => id(row) === id(message))) return rows
  return [...rows, message].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
}

function useRows(kind, events, cycle, account) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const retry = () => setVersion(n => n + 1)
  const token = kind === 'predictions' ? account.token : null
  useEffect(() => {
    if (!cycle || (kind === 'predictions' && !token)) return
    let controller, updates
    function frame({ detail }) {
      const frameCycle = detail.cycle ?? detail.message?.cycle
      if (frameCycle != null && frameCycle !== cycle) return
      if (kind === 'predictions' || kind === 'allTime') { load(); return }
      const apply = rows => kind === 'chat' ? addMessage(rows, detail.message) : detail.leaderboard
      updates?.push(apply)
      setRows(apply)
    }
    async function load() {
      controller?.abort()
      const active = controller = new AbortController()
      updates = []
      setLoading(true)
      setError('')
      try {
        const path = { predictions:'predictions/me', allTime:'leaderboard?scope=all' }[kind] ?? kind
        const data = await request(matchPath + '/' + path, { token, signal: active.signal })
        if (active.signal.aborted) return
        const list = data[{ chat:'messages', allTime:'leaderboard' }[kind] ?? kind]
        if (!Array.isArray(list)) throw Error('Unexpected response from the match service.')
        setRows(updates.reduce((rows, apply) => apply(rows), list.filter(item => (item.cycle ?? data.cycle ?? cycle) === cycle)))
      } catch (err) {
        if (active.signal.aborted) return
        if (err.status === 401 && token) account.expire(token)
        setError(err.message)
      } finally { if (!active.signal.aborted) { updates = null; setLoading(false) } }
    }
    const channel = kind === 'chat' ? 'chat' : 'leaderboard'
    events.addEventListener(channel, frame)
    events.addEventListener('refresh', load)
    load()
    return () => { controller?.abort(); events.removeEventListener(channel, frame); events.removeEventListener('refresh', load) }
  }, [kind, cycle, token, events, version, account.expire])
  return { rows, loading, error, retry }
}

function ReadState({ list, empty }) {
  if (list.error) return <div role="status">{list.error} <button onClick={list.retry}>Retry</button></div>
  if (list.loading) return <p role="status">Loading…</p>
  return !list.rows.length && <p>{empty}</p>
}

function useWrite(account) {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])
  async function send(action) {
    if (pending.current) return
    if (!account.token) { account.setOpen(true); return }
    const controller = pending.current = new AbortController()
    setBusy(true)
    setFeedback('')
    try { await action(controller.signal) }
    catch (err) {
      if (controller.signal.aborted) return
      if (err.status === 401) account.expire(account.token)
      setFeedback(err.message + (err.status === 429 ? ' Try again in ' + err.retryAfter + ' seconds.' : ''))
    } finally { pending.current = null; setBusy(false) }
  }
  return { busy, feedback, setFeedback, send }
}

export function Predict({ match, status, account, events, selection, select }) {
  const list = useRows('predictions', events, match.cycle, account)
  const write = useWrite(account)
  const window = match.openPrediction
  const windowId = window && [match.cycle, window.innings, window.over].join('/')
  const bucket = selection?.windowId === windowId && selection?.bucket
  const saved = list.rows.find(p => window && p.over === window.over && p.innings === window.innings)
  const enabled = status === 'Live' && !!window && !saved && !write.busy
  async function submit(signal) {
    const fresh = await request(matchPath, { signal })
    if (fresh.cycle !== match.cycle || fresh.openPrediction?.innings !== window.innings || fresh.openPrediction?.over !== window.over) {
      select(null)
      throw Error('This prediction window has closed.')
    }
    try {
      await request(matchPath + '/predictions', { token: account.token, signal, body: { cycle: match.cycle, innings: window.innings, over: window.over, bucket } })
      write.setFeedback('Pick saved.')
      select(null)
    } finally { list.retry() }
  }
  return <section><h2>Predict the over</h2>
    <p>{window ? 'Innings ' + window.innings + ' · Over ' + window.over : 'No over is open for picks.'}</p>
    <fieldset disabled={!enabled}><legend>Runs in the over</legend><div className="choices">{['0-5','6-10','11+'].map(value =>
      <button key={value} aria-pressed={bucket === value} onClick={() => { select({windowId, bucket:value}); if (!account.token) account.setOpen(true) }}>{value}</button>)}</div></fieldset>
    <p className="hint">Exact pick earns 10 points, adjacent earns 3, otherwise 0. An unfinished over is void.</p>
    <button className="primary" disabled={!enabled || !bucket} onClick={() => write.send(submit)}>{saved ? 'Pick saved' : write.busy ? 'Saving…' : 'Submit pick'}</button>
    <p role="status">{write.feedback}</p>
    {account.token && <><h3>Your picks</h3><ReadState list={list} empty="No picks this cycle."/><ul>{list.rows.map(p =>
      <li key={[p.innings,p.over].join('-')}>Innings {p.innings} · Over {p.over} · {p.bucket} runs · {p.status === 'pending' && !(p.over === window?.over && p.innings === window?.innings) ? 'Locked' : p.status}
      {p.actualRuns != null && ' · Actual ' + p.actualRuns}{p.points != null && ' · ' + p.points + ' pts'}</li>)}</ul></>}
  </section>
}

export function Rank({ account, events, cycle, predict }) {
  const current = useRows('leaderboard', events, cycle, account)
  const history = useRows('allTime', events, cycle, account)
  const [scope, setScope] = useState(null)
  const all = scope ?? (!current.loading && !current.error && !current.rows.length && history.rows.length > 0)
  const list = all ? history : current
  const mine = list.rows.find(row => row.userId === account.user?.id)
  return <section><h2>Leaderboard</h2>
    <div className="choices"><button aria-pressed={!all} onClick={() => setScope(false)}>This match</button>
      <button aria-pressed={all} onClick={() => setScope(true)}>All time</button></div>
    <p className="hint">{all ? 'Total points across all demo matches.' : 'Match ' + cycle + ' · Points update after each completed over.'}</p>
    {mine && <p className="my-rank">Your rank #{mine.rank} · {mine.points} pts</p>}
    <ReadState list={list} empty="No scored picks yet. Predict an over to join the rankings."/>
    {!!list.rows.length && <table><caption className="sr-only">{all ? 'All-time' : 'Current match'} rankings</caption><thead><tr>{['Rank','Fan','Points','Correct'].map(s => <th key={s}>{s}</th>)}</tr></thead>
    <tbody>{list.rows.map(r => <tr key={r.userId} className={r === mine ? 'my-rank' : ''}><td>#{r.rank}</td><th scope="row">{r.name}</th><td>{r.points}</td><td>{r.correctPicks}</td></tr>)}</tbody></table>}
    <button className="primary" onClick={predict}>Make a prediction</button></section>
}

export function Chat({ account, events, cycle }) {
  const list = useRows('chat', events, cycle, account)
  const [text, setText] = useState('')
  const write = useWrite(account)
  async function submit(signal) {
    const data = await request(matchPath + '/chat', { token:account.token, body:{ text:text.trim() }, signal })
    if (signal.aborted) return
    events.dispatchEvent(new CustomEvent('chat', {detail:{cycle, message:data.message}}))
    setText('')
    write.setFeedback('Message posted.')
  }
  return <section><h2>Fan chat</h2><ReadState list={list} empty="No messages yet. Start the conversation."/>
    <ul className="messages">{list.rows.map(m => <li key={id(m)}><strong>{m.displayName ?? m.name}</strong><p>{m.text}</p></li>)}</ul>
    <form onSubmit={e => { e.preventDefault(); write.send(submit) }}><label>Message<textarea required maxLength={300} value={text} disabled={write.busy} onChange={e => setText(e.target.value)}/></label>
    <button className="primary" disabled={!text.trim() || write.busy}>{!account.token ? 'Log in to post' : write.busy ? 'Posting…' : 'Post message'}</button></form><p role="status">{write.feedback}</p></section>
}

export function Ask({ account, match }) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState(null)
  const write = useWrite(account)
  async function submit(signal) {
    setAnswer(null)
    const data = await request(matchPath + '/ask', { token:account.token, body:{ question:question.trim() }, signal })
    if (!signal.aborted) setAnswer({ question, text:data.answer })
  }
  const suggestions = ['Who is the top scorer?', 'Who took the most wickets?',
    'How many runs did ' + playerName(match.strikerId) + ' score?']
  if (match.innings === 2 && match.phase === 'live') suggestions.push('How many runs are needed?')
  return <section><h2>Ask about the match</h2><div className="suggestions">{suggestions.map(q =>
    <button key={q} disabled={write.busy} onClick={() => setQuestion(q)}>{q}</button>)}</div>
    <Voice setQuestion={setQuestion} answer={answer} busy={write.busy}/>
    <form onSubmit={e => { e.preventDefault(); write.send(submit) }}><label>Your question<textarea required maxLength={500} value={question} disabled={write.busy} onChange={e => setQuestion(e.target.value)}/></label>
    <button className="primary" disabled={!question.trim() || write.busy}>{!account.token ? 'Log in to ask' : write.busy ? 'Asking…' : 'Ask question'}</button></form>
    <div role="status">{write.feedback}{answer && <blockquote><strong>{answer.question}</strong><p>{answer.text}</p></blockquote>}</div></section>
}
