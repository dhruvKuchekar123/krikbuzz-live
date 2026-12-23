import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function useMatch() {
  const [match, setMatch] = useState(null)
  const [status, setStatus] = useState('Connecting')
  useEffect(() => {
    let closed = false, socket, timer, retry = 500, cursor = 0, snapshot
    const controller = new AbortController()
    async function connect() {
      if (closed) return
      try {
        if (!snapshot) {
          const res = await fetch('/api/matches/demo', { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) })
          if (!res.ok) throw Error()
          snapshot = await res.json()
          if (closed) return
          setMatch(snapshot)
          cursor = snapshot.lastSeq
        }
        const url = new URL('/ws', location.href)
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        url.search = '?matchId=demo&since=' + cursor
        socket = new WebSocket(url)
        socket.onmessage = event => {
          if (closed || socket.readyState !== WebSocket.OPEN) return
          const b = JSON.parse(event.data)
          if (b.type === 'synced') { setStatus('Live'); retry = 500; return }
          if (b.type !== 'ball' || b.seq <= cursor) return
          if (b.seq !== cursor + 1) { socket.close(); return }
          if (b.cycle !== snapshot.cycle || b.innings !== snapshot.innings) {
            snapshot = null
            socket.close()
            return
          }
          cursor = b.seq
          snapshot = { ...snapshot, lastSeq: cursor, score: b.scoreAfter, recentBalls: [...snapshot.recentBalls, b].slice(-24) }
          setMatch(snapshot)
        }
        socket.onclose = e => { if (e.code === 1008) snapshot = null; reconnect() }
      } catch { reconnect() }
    }
    function reconnect() {
      if (closed) return
      setStatus('Reconnecting')
      timer = setTimeout(connect, retry)
      retry = Math.min(retry * 2, 8000)
    }
    connect()
    return () => { closed = true; controller.abort(); clearTimeout(timer); socket?.close() }
  }, [])
  return { match, status }
}

function outcome(b) {
  if (b.wicket) return 'W'
  if (b.extras.type === 'wide') return 'Wd'
  if (b.extras.type === 'noBall') return 'Nb' + (b.batRuns ? '+' + b.batRuns : '')
  return String(b.batRuns)
}
function App() {
  const { match, status } = useMatch()
  const balls = match?.recentBalls ?? []
  const latest = balls.at(-1)
  const current = balls.filter(b => b.cycle === match.cycle && b.innings === match.innings && b.over === Math.floor(match.score.legalBalls / 6) + 1)
  return <main>
    <header><strong>Krikbuzz Live</strong><span role="status">{status}</span></header>
    <article>
      <p className="meta">Demo match · T20</p>
      <h1>{match ? match.battingTeam + ' vs ' + match.bowlingTeam : 'Match centre'}</h1>
      {match ? <>
        <p>Innings {match.innings} · {match.battingTeam} batting</p>
        <div className="score">{match.score.runs}<small>/{match.score.wickets}</small></div>
        <p>Overs <b>{match.score.overs}</b> · Run rate <b>{match.score.runRate ?? '–'}</b>{match.target && ' · Target ' + match.target}</p>
        <h2>This over</h2>
        <div className="strip">{current.length ? current.map(b => <span className="chip" key={b.seq}>{outcome(b)}</span>) : 'Waiting for the first delivery'}</div>
      </> : <p>{status === 'Reconnecting' ? 'Score unavailable. Retrying automatically.' : 'Loading score…'}</p>}
    </article>
    <section><h2>Ball by ball</h2>{!latest && <p>Waiting for deliveries</p>}
      <ol>{[...balls].reverse().map(b => <li key={b.seq}><b>{b.deliveryLabel}</b><span className="chip">{outcome(b)}</span><div><strong>{b.strikerId} · {b.scoreAfter.runs}/{b.scoreAfter.wickets}</strong><p>{typeof b.commentary === 'string' ? b.commentary : 'Commentary pending'}</p></div></li>)}</ol>
    </section>
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
