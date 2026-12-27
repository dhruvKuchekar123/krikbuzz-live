import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Login, useAccount } from './Account'
import { Predict, Rank, Chat, Ask } from './Features'
import { useMatch } from './useMatch'
import './style.css'

const tabs = ['Live','Scorecard','Chat','Rank','Ask']

function outcome(b) {
  if (b.wicket) return 'Wicket'
  if (b.extras?.type === 'wide') return 'Wide'
  if (b.extras?.type === 'noBall') return 'No-ball' + (b.batRuns ? ' +' + b.batRuns : '')
  return ({0:'Dot',4:'Four',6:'Six'})[b.batRuns] ?? b.batRuns + (b.batRuns === 1 ? ' run' : ' runs')
}

function Score({ m, status, retry }) {
  const score = m?.score
  const current = m?.recentBalls.filter(b => b.cycle === m.cycle && b.innings === m.innings && b.over === (m.phase === 'live' ? Math.floor(score.legalBalls / 6) + 1 : m.over.number)) ?? []
  return <article className="hero">
    <div className="heading"><p className="eyebrow">Simulated live match</p><span className="status" role="status">{status}</span></div>
    <h1>{m ? m.battingTeam + ' vs ' + m.bowlingTeam : 'Match centre'}</h1>
    {m && <><p>Innings {m.innings} · {m.battingTeam} batting · T20</p>
    <div className="scoreline"><strong className="score">{score.runs}<small>/{score.wickets}</small></strong>
      <div><b>{score.overs}</b> overs<br/><b>{score.runRate ?? '–'}</b> run rate</div></div>
    <span className="sr-only" role="status">{m.battingTeam}, {score.runs} for {score.wickets} after {score.overs} overs.</span>
    {m.target != null && <p>Target {m.target} · {Math.max(0,m.target-score.runs)} needed from {120-score.legalBalls} balls
      {score.legalBalls < 120 && ' · Required rate ' + (6*Math.max(0,m.target-score.runs)/(120-score.legalBalls)).toFixed(2)}</p>}
    {m.phase === 'inningsBreak' && <p>Innings break</p>}
    {m.result && <p>{m.result.winner ? m.result.winner + ' won by ' + m.result.margin + ' ' + m.result.by : 'Match tied'}</p>}
    <div className="over"><h2>This over</h2><div className="strip">{current.length ? current.map(b => <span key={b.seq} className="chip">{outcome(b)}</span>) : 'Awaiting first delivery'}</div></div>
    <p>Batters {m.strikerId} / {m.nonStrikerId} · Bowler {m.bowlerId}</p></>}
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
        <div><strong>{outcome(b)}</strong> · {b.scoreAfter.runs}/{b.scoreAfter.wickets}<p>{b.strikerId} facing {b.bowlerId}</p>
        <p>{(typeof b.commentary === 'string' ? b.commentary : b.commentary?.text) || 'Commentary pending'}</p></div></li>
    })}</ol></section>
}

function Scorecard({ m }) {
  return <section><h2>Scorecard</h2><p>Innings {m.innings} · {m.battingTeam}</p>
    {m.detailsPending && <p>Updating player figures…</p>}
    {[['Batting',m.batting,['Runs','Balls','4s','6s'],['runs','balls','fours','sixes']],
      ['Bowling',m.bowling,['Balls','Runs','Wkts'],['legalBalls','runs','wickets']]].map(([label,stats,columns,fields]) =>
        <div key={label}><h3>{label}</h3>{Object.keys(stats ?? {}).length ? <table><thead><tr><th>Player</th>{columns.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{Object.entries(stats).map(([player,s]) => <tr key={player}><th scope="row">{player}</th>{fields.map(f => <td key={f}>{s[f]}</td>)}</tr>)}</tbody></table> : <p>No figures yet.</p>}</div>)}</section>
}

function App() {
  const [events] = useState(() => new EventTarget())
  const { match, status, retry } = useMatch(events)
  const account = useAccount()
  const [tab, setTab] = useState('Live')
  const [selection, select] = useState(null)
  const [draftKey, resetDrafts] = useState(0)
  const privateKey = account.user?.id ?? 'guest'
  return <main><a className="skip" href="#panels">Skip to match panels</a>
    <header><strong>Krikbuzz <i>Live</i></strong><div>{account.user?.name} {account.token ?
      <><button onClick={() => account.setOpen(true)}>Recovery code</button>{' '}
      <button onClick={() => {account.logout(); resetDrafts(n => n+1); select(null)}}>Log out</button></> :
      <button className="primary" onClick={() => account.setOpen(true)}>Log in</button>}</div></header>
    {account.checking && <p role="status">{account.notice || 'Checking session…'} {account.notice && <button onClick={account.retry}>Retry</button>}</p>}
    <Score m={match} status={status} retry={retry}/>
    <div className="dock">{match && <div className="compact">{match.battingTeam} <b>{match.score.runs}/{match.score.wickets}</b> · {match.score.overs} ov · {status}</div>}
    <nav aria-label="Match views">{tabs.map(t => <button key={t} aria-current={tab === t ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>)}</nav></div>
    <div id="panels" tabIndex={-1} className={'panels view-' + tab.toLowerCase()}>
      {match ? <React.Fragment key={match.cycle}>
        <div className="live"><Feed balls={match.recentBalls}/></div>
        <div className="predict"><Predict key={privateKey} {...{match,status,account,events,selection,select}}/></div>
        <div className="scorecard"><Scorecard m={match}/></div>
        <div className="rank"><Rank cycle={match.cycle} {...{account,events}}/></div>
        <div className="chat"><Chat key={draftKey} cycle={match.cycle} {...{account,events}}/></div>
        <div className="ask"><Ask key={draftKey} account={account}/></div>
      </React.Fragment> : <p>{status === 'Reconnecting' ? 'Waiting for match data.' : 'Loading match panels…'}</p>}
    </div>
    {account.loginOpen && <Login account={account}/>}
  </main>
}
createRoot(document.getElementById('root')).render(<App />)
