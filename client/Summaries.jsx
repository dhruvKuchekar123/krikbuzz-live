import React, { useEffect, useState } from 'react'
import { matchPath, request } from './api'

function merge(previous, incoming) {
  const rows = new Map(previous.map(row => [row.lastSeq, row]))
  for (const row of incoming) {
    // A slow snapshot must not overwrite a newer Gemini edit.
    if (!rows.has(row.lastSeq) || row.source !== 'scorecard') rows.set(row.lastSeq, row)
  }
  return [...rows.values()].sort((a,b) => b.lastSeq-a.lastSeq).slice(0,4)
}

export function Summaries({ events, cycle }) {
  const [rows, setRows] = useState([])
  const [selected, select] = useState(null)
  const [failed, setFailed] = useState(false)
  const [version, retry] = useState(0)
  useEffect(() => {
    let controller
    async function load() {
      controller?.abort()
      const active = controller = new AbortController()
      try {
        const data = await request(matchPath+'/summaries', {signal:active.signal})
        if (active.signal.aborted) return
        setRows(old => merge(old, data.summaries))
        setFailed(false)
      } catch { if (!active.signal.aborted) setFailed(true) }
    }
    function update({detail}) {
      setRows(old => merge(old, [detail.recap]))
      setFailed(false)
    }
    events.addEventListener('summary', update)
    events.addEventListener('refresh', load)
    load()
    return () => {
      controller?.abort()
      events.removeEventListener('summary', update)
      events.removeEventListener('refresh', load)
    }
  }, [cycle, events, version])
  const available = rows.filter(row => row.cycle >= cycle-1 && row.cycle <= cycle)
  const latest = available[0]
  const current = (selected && selected.latest === latest?.lastSeq && available.find(row => row.lastSeq === selected.seq)) || latest
  if (!current && !failed) return null
  return <section className="recap">
    {failed && <p role="status">Could not refresh summaries. <button onClick={() => retry(n=>n+1)}>Retry</button></p>}
    {current && <>
      <div className="heading">
        <h2>Innings summary</h2>
        <span>{current.source === 'scorecard' ? 'Scorecard recap' : 'AI recap · Gemini'}</span>
      </div>
      {available.length > 1 && <select aria-label="Completed innings" value={current.lastSeq}
        onChange={e => select({latest:latest.lastSeq, seq:Number(e.target.value)})}>
        {available.map(row => <option key={row.lastSeq} value={row.lastSeq}>
          Match {row.cycle} · Innings {row.innings} · {row.battingTeam}
        </option>)}
      </select>}
      <div aria-live="polite" aria-atomic="true">
        <p className="hint">{current.cycle === cycle ? 'This match' : 'Previous match'} · Match {current.cycle} · Innings {current.innings}</p>
        <p>{current.summary}</p>
        <h3>3 highlights</h3>
        <ol>{current.highlights.map((line,i) => <li key={line}><b aria-hidden="true">{i+1}</b>{line}</li>)}</ol>
      </div>
    </>}
  </section>
}
