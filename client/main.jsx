import React, { useEffect, useRef, useState } from 'react'
import { Utilities } from './Extras'
import { Summaries } from './Summaries'
import { createRoot } from 'react-dom/client'
import { Login, useAccount } from './Account'
import { Analysis } from './Analysis.jsx'
import { Predict, Rank, Chat, Ask } from './Features'
import { useMatch } from './useMatch'
import { teams, playerName } from '../shared/teams.js'
import './style.css'

const tabs = ['Live','Scorecard','Analysis','Chat','Rank','Ask']

function Ball({ ball }) {
  let mark = String(ball.batRuns)
  let label = ball.batRuns + (ball.batRuns === 1 ? ' run' : ' runs')
  if (ball.wicket) {
    mark = 'W'
    label = 'Wicket'
  } else if (ball.extras.type === 'wide') {
    mark = 'Wd'
    label = 'Wide'
  } else if (ball.extras.type === 'noBall') {
    mark = ball.batRuns ? 'Nb+' + ball.batRuns : 'Nb'
    label = 'No-ball, ' + label + ' off the bat'
  }
  return <span className="chip" data-result={mark} title={label}>
    <span aria-hidden="true">{mark}</span><span className="sr-only">{label}</span>
  </span>
}

function commentary(ball) {
  const line = typeof ball.commentary === 'string' ? ball.commentary : ball.commentary?.text
  const name = playerName(ball.strikerId)
  if (line) return line.replace(ball.strikerId, name)
  if (ball.wicket) return name + ' is out (' + ball.dismissal + ').'
  if (ball.extras.type === 'wide') return 'Wide. One extra run.'
  if (ball.extras.type === 'noBall') return 'No-ball. One extra run' +
    (ball.batRuns ? ' plus ' + ball.batRuns + ' off the bat.' : '.')
  if (!ball.batRuns) return 'Dot ball to ' + name + '.'
  return name + ' scores ' + ball.batRuns + (ball.batRuns === 1 ? ' run.' : ' runs.')
}

function Score({ m, status, retry }) {
  const score = m?.score
  const latest = m?.recentBalls.at(-1)
  const current = m?.recentBalls.filter(b => b.cycle === m.cycle && b.innings === m.innings && b.over === latest.over) ?? []
  const remaining = 6 - current.filter(ball => ball.legal).length
  const bowler = m?.bowling[m.bowlerId]
  const chasing = m?.target != null && m.phase === 'live'
  return <article className="hero">
    <div className="fixture">
      <h1>{m ? <>{teams[m.battingTeam]?.name ?? m.battingTeam} <span className="versus">vs</span> {teams[m.bowlingTeam]?.name ?? m.bowlingTeam}</> : 'Match centre'}</h1>
      <div className="match-meta"><span className="status" data-state={status} role="status">{status}</span>
        <span>Simulated T20</span>{m && <span>Innings {m.innings}</span>}</div>
    </div>
    {m && <><div className="score-grid">
    <div className="totals">
    <p className="team-label">{m.battingTeam} batting</p>
    <div className="scoreline"><strong className="score">{score.runs}<small>/{score.wickets}</small></strong>
      <dl className="rates">
        <div><dt>Overs</dt><dd>{score.overs}</dd></div>
        <div><dt>Run rate</dt><dd>{score.runRate?.toFixed(2) ?? '–'}</dd></div>
      </dl></div>
    <span className="sr-only" role="status">{m.battingTeam}, {score.runs} for {score.wickets} after {score.overs} overs.</span>
    <p className="equation">{m.result ? (m.result.winner ? m.result.winner + ' won by ' + m.result.margin + ' ' + m.result.by : 'Match tied')
      : m.phase === 'inningsBreak' ? 'Innings break · Target '+(score.runs+1)
      : chasing ? <><b>{Math.max(0,m.target-score.runs)} needed from {120-score.legalBalls} balls</b> · Target {m.target}
        {score.legalBalls < 120 && ' · RRR ' + (6*Math.max(0,m.target-score.runs)/(120-score.legalBalls)).toFixed(2)}</>
      : <>{120-score.legalBalls} balls left · {10-score.wickets} wickets in hand</>}</p>
    </div>
    <div className="players">
      <table aria-label="Current batters">
      <thead><tr><th>Batters</th><th>Runs</th><th>Balls</th><th aria-label="Strike rate">SR</th></tr></thead>
      <tbody>
      {[m.strikerId,m.nonStrikerId].map((id,index) => {
        const {runs=0,balls=0} = m.batting[id] ?? {}
        return <tr key={id}><th scope="row">{playerName(id)}{index === 0 && m.phase === 'live' && <em title="On strike">*<span className="sr-only">On strike</span></em>}</th>
          <td><b>{runs}</b></td><td>{balls}</td><td>{balls ? (100*runs/balls).toFixed(1) : '–'}</td></tr>
      })}
      </tbody></table>
      <table aria-label="Current bowler">
        <thead><tr><th>Bowler</th><th aria-label="Wickets">Wkts</th><th>Runs</th><th aria-label="Economy">Econ</th></tr></thead>
        <tbody><tr><th scope="row">{playerName(m.bowlerId)}</th><td><b>{bowler?.wickets ?? 0}</b></td>
          <td>{bowler?.runs ?? 0}</td>
          <td>{bowler?.legalBalls ? (6*bowler.runs/bowler.legalBalls).toFixed(2) : '–'}</td>
        </tr></tbody>
      </table>
    </div></div>
    <div className="over"><h2>Over {current.length ? latest.over : m.over.number}</h2>
      <div className="strip">{current.map(b => <Ball key={b.seq} ball={b}/>)}
        {Array.from({length:remaining},(_,i)=><span key={'next'+i} aria-hidden="true" className="unbowled"/>)}</div>
      <b>{current.reduce((sum,b) => sum + b.totalRuns, 0)} runs</b>
    </div>
    {!!current.length && <div className="latest-line"><strong>{latest.commentary?.source === 'ai-generated-template' ? 'AI commentary' : 'Ball update'}</strong> {commentary(latest)}</div>}</>}
    {status !== 'Live' && <p role="status">{m ? 'Last confirmed score. Recovering live updates…' : status === 'Connecting' ? 'Loading match…' : 'Score unavailable. Retrying…'}
      {status === 'Reconnecting' && <button onClick={retry}>Retry now</button>}</p>}
  </article>
}

function Feed({ balls }) {
  const scroll = useRef(null)
  const [reading, setReading] = useState(null)
  const visible = reading ?? balls
  return <section><div className="heading"><h2>Ball by ball</h2>{reading && <button onClick={() => {scroll.current.scrollTop = 0; setReading(null)}}>Jump to live</button>}</div>
    {!balls.length && <p>Waiting for the first delivery.</p>}
    <ol ref={scroll} tabIndex={0} aria-label="Recent deliveries, newest first" className="feed" onScroll={e => {
      if (e.currentTarget.scrollTop > 40 && !reading) setReading(balls)
      if (!e.currentTarget.scrollTop) setReading(null)
    }}>{[...visible].reverse().map(row => {
      const b = balls.find(ball => ball.seq === row.seq) ?? row
      return <li key={b.seq}><div className="delivery">{b.deliveryLabel}<small>Over {b.over}</small></div>
        <Ball ball={b}/>
        <div><strong>{playerName(b.bowlerId)} to {playerName(b.strikerId)}</strong>
        <p>{commentary(b)}</p><small>{b.scoreAfter.runs}/{b.scoreAfter.wickets} · Innings {b.innings}</small></div></li>
    })}</ol></section>
}

function Scorecard({ m }) {
  return <section><h2>Scorecard</h2><p>Innings {m.innings} · {m.battingTeam}</p>
    {m.detailsPending && <p>Updating player figures…</p>}
    {[['Batting',m.batting,['Runs','Balls','4s','6s'],['runs','balls','fours','sixes']],
      ['Bowling',m.bowling,['Balls','Runs','Wkts'],['legalBalls','runs','wickets']]].map(([label,stats,columns,fields]) =>
        <div key={label}><h3>{label}</h3>{Object.keys(stats ?? {}).length ? <table><thead><tr><th>Player</th>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{Object.entries(stats).map(([player,s]) => <tr key={player}><th scope="row">{playerName(player)}</th>{fields.map(f => <td key={f}>{s[f]}</td>)}</tr>)}</tbody></table> : <p>No figures yet.</p>}</div>)}</section>
}

function App() {
  const [events] = useState(() => new EventTarget())
  const { match, status, retry } = useMatch(events)
  const account = useAccount()
  const logout = useRef(null)
  const prediction = useRef(null)
  const [tab, setTab] = useState('Live')
  const [pinned, setPinned] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setPinned(entry.boundingClientRect.bottom <= 0))
    observer.observe(document.querySelector('.hero'))
    return () => observer.disconnect()
  }, [])
  const [disconnected, setOffline] = useState(!navigator.onLine)
  const offline = disconnected || (match?.cached && status === 'Reconnecting')
  useEffect(() => {
    const lost = () => setOffline(true)
    const back = () => { setOffline(false); retry() }
    window.addEventListener('offline', lost)
    window.addEventListener('online', back)
    return () => {
      window.removeEventListener('offline', lost)
      window.removeEventListener('online', back)
    }
  }, [])
  const [selection, select] = useState(null)
  const [draftKey, resetDrafts] = useState(0)
  const privateKey = account.user?.id ?? 'guest'
  return <main><a className="skip" href="#panels">Skip to match panels</a>
    <header><strong className="brand">Krikbuzz <i>Live</i></strong><div>{account.user?.name} {account.token ?
      <><button onClick={() => account.setOpen(true)}>Recovery code</button>{' '}
      <button onClick={() => logout.current.showModal()}>Log out</button></> :
      <button className="primary" onClick={() => account.setOpen(true)}>Log in</button>}</div></header>
    {account.checking && <p role="status">{account.notice || 'Checking session…'} {account.notice && <button onClick={account.retry}>Retry</button>}</p>}
    <Score m={match} status={offline ? 'Offline' : status} retry={retry}/>
    <Utilities account={account} status={offline ? 'Offline' : status} match={match}/>
    {offline ? match && <Scorecard m={match}/> : <>
    <div className="dock">{match && pinned && <div className="compact">{match.battingTeam} <b>{match.score.runs}/{match.score.wickets}</b> · {match.score.overs} ov · RR {match.score.runRate ?? '–'} · {status}</div>}
    <nav aria-label="Match views">{tabs.map(t => <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>)}</nav></div>
    <div id="panels" tabIndex={-1} className={'panels view-' + tab.toLowerCase()}>
      {match ? <React.Fragment key={match.cycle}>
        <div className="live">
          <div className="deliveries"><Feed balls={match.recentBalls.filter(b => b.cycle === match.cycle)}/></div>
          <Summaries events={events} cycle={match.cycle}/>
        </div>
        <div className="predict" ref={prediction} tabIndex={-1}><Predict key={privateKey} {...{match,status,account,events,selection,select}}/></div>
        <div className="scorecard"><Scorecard m={match}/></div>
        {tab === 'Analysis' && <div className="analysis"><Analysis match={match} status={status}/></div>}
        <div className="rank"><Rank cycle={match.cycle} {...{account,events}} predict={() => {
          setTab('Live')
          requestAnimationFrame(() => {
            prediction.current?.focus({preventScroll:true})
            prediction.current?.scrollIntoView({block:'start'})
          })
        }}/></div>
        <div className="chat"><Chat key={draftKey} cycle={match.cycle} {...{account,events}}/></div>
        <div className="ask">{tab === 'Ask' && <Ask key={draftKey} account={account} match={match}/>}</div>
      </React.Fragment> : <p>{status === 'Reconnecting' ? 'Waiting for match data.' : 'Loading match panels…'}</p>}
    </div>
    </>}
    {account.loginOpen && <Login account={account}/>}
    {account.token && <dialog ref={logout} aria-labelledby="logout-title">
      <h2 id="logout-title">Log out of Krikbuzz?</h2>
      <p>Your saved picks and points will stay on your account. Unsent drafts will be cleared.</p>
      <div className="choices"><button onClick={() => logout.current.close()}>Cancel</button>
        <button className="confirm-out" onClick={() => {
          logout.current.close()
          account.logout()
          resetDrafts(n => n+1)
          select(null)
        }}>Log out</button></div>
    </dialog>}
  </main>
}
const intro = document.getElementById('kickoff')
if (intro) {
  const dismiss = () => {
    intro.remove()
    window.removeEventListener('keydown', dismiss)
  }
  intro.addEventListener('pointerdown', dismiss)
  window.addEventListener('keydown', dismiss)
  setTimeout(dismiss, 2100)
}
createRoot(document.getElementById('root')).render(<App />)
