import { useEffect, useState } from 'react'
import { matchPath, request } from './api'

export const scoreKey = 'krikbuzz.public-score.v1'
function savedScore() {
  try {
    const m = JSON.parse(localStorage.getItem(scoreKey))
    if (m?.id === 'demo' && m.score && Array.isArray(m.recentBalls)) return {...m, cached:true}
  } catch { /* Storage may be disabled. */ }
  return null
}

export function useMatch(events) {
  const [match, setMatch] = useState(savedScore)
  const [status, setStatus] = useState('Connecting')
  const [generation, retryNow] = useState(0)
  useEffect(() => {
    let closed = false, socket, timer, deadline, retry = 500, cursor = 0, snapshot
    const controller = new AbortController()
    const read = () => request(matchPath, { signal: controller.signal })
    const publish = () => {
      if (!snapshot.detailsPending) {
        try { localStorage.setItem(scoreKey, JSON.stringify(snapshot)) } catch { /* Live view still works. */ }
      }
      setMatch(snapshot)
    }
    async function connect() {
      if (closed) return
      try {
        if (!snapshot) {
          snapshot = await read()
          if (closed) return
          publish()
          cursor = snapshot.lastSeq
        }
        const url = new URL('/ws', location.href)
        url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
        url.search = '?matchId=demo&since=' + cursor
        socket = new WebSocket(url)
        const active = socket
        let synced = false, revision = 0
        const current = () => !closed && socket === active
        function restart() {
          if (!current()) return
          clearTimeout(deadline)
          socket = null
          active.onmessage = active.onclose = null
          active.close()
          reconnect()
        }
        function expectFrame(timeout) {
          clearTimeout(deadline)
          deadline = setTimeout(restart, timeout)
        }
        async function refreshDetails() {
          const version = revision
          try {
            const data = await read()
            if (!current() || data.lastSeq !== cursor || revision !== version) return
            const stored = new Map(data.recentBalls.map(ball => [ball.seq, ball]))
            snapshot = { ...data, recentBalls: snapshot.recentBalls.map(ball => ({
              ...ball, commentary: stored.get(ball.seq)?.commentary?.text ? stored.get(ball.seq).commentary : ball.commentary
            })) }
            publish()
          } catch { /* The next delivery retries the scorecard read. */ }
        }
        expectFrame(20000)
        socket.onmessage = event => {
          if (!current() || active.readyState !== WebSocket.OPEN) return
          let b
          try { b = JSON.parse(event.data) } catch { restart(); return }
          if (!b || (b.matchId && b.matchId !== 'demo')) return
          if (b.type === 'synced' || b.type === 'ball') expectFrame(9000)
          if (b.type === 'synced') {
            if (b.lastSeq !== cursor) { restart(); return }
            synced = true
            retry = 500
            setStatus('Live')
            events.dispatchEvent(new Event('refresh'))
            refreshDetails()
            return
          }
          if (b.type === 'commentary') {
            snapshot = { ...snapshot, recentBalls: snapshot.recentBalls.map(ball =>
              ball.seq === b.ballSeq ? { ...ball, commentary: { text: b.text, source: b.source, model: b.model } } : ball) }
            publish()
            return
          }
          if (b.type === 'match') {
            if (b.cycle !== snapshot.cycle || b.innings !== snapshot.innings) {
              snapshot = null
              restart()
              return
            }
            revision++
            snapshot = { ...snapshot, phase: b.phase, openPrediction: b.openPrediction }
            publish()
            return
          }
          if (b.type === 'chat' || b.type === 'leaderboard' || b.type === 'summary') {
            events.dispatchEvent(new CustomEvent(b.type, { detail: b }))
            return
          }
          if (b.type !== 'ball' || b.seq <= cursor) return
          if (b.seq !== cursor + 1) { restart(); return }
          if (b.cycle !== snapshot.cycle || b.innings !== snapshot.innings) {
            snapshot = null
            restart()
            return
          }
          cursor = b.seq
          const window = snapshot.openPrediction
          snapshot = { ...snapshot, lastSeq: cursor, score: b.scoreAfter, detailsPending: true,
            openPrediction: window?.innings === b.innings && window.over <= b.over ? null : window,
            recentBalls: [...snapshot.recentBalls, b].slice(-24) }
          publish()
          if (synced) refreshDetails()
        }
        socket.onclose = e => { if (e.code === 1008) snapshot = null; restart() }
      } catch { reconnect() }
    }
    function reconnect() {
      if (closed) return
      setStatus('Reconnecting')
      timer = setTimeout(connect, retry)
      retry = Math.min(retry * 2, 8000)
    }
    connect()
    return () => { closed = true; controller.abort(); clearTimeout(timer); clearTimeout(deadline); socket?.close() }
  }, [events, generation])
  return { match, status, retry: () => { setStatus('Connecting'); retryNow(n => n + 1) } }
}
