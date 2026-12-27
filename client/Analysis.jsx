import React, { useEffect, useState } from 'react'
import { playerName } from '../shared/teams.js'
import { request, matchPath } from './api'
import { inningsStats } from './analysis.js'

function Innings({ team, number, stats }) {
  const { score, overs, wickets, fours, sixes, wides, noBalls, dots, batters, bowlers } = stats
  const peak = Math.max(1, ...overs.map(o => o.runs))
  return <section>
    <div className="innings-head">
      <span className="eyebrow">Innings {number} · {team}</span>
      {score ? <><h3>{score.runs}/{score.wickets}</h3>
        <p>{score.overs} overs · Run rate {score.runRate ?? '–'}</p></> : <p>Yet to bat</p>}
    </div>
    {score && <>
      <dl className="metrics">{[['Fours',fours],['Sixes',sixes],['Dots',dots],['Extras',wides+noBalls]].map(([label,value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <p className="hint">{wides} wides · {noBalls} no-balls · {4*fours + 6*sixes} boundary runs</p>
      <h3>Runs per over</h3>
      <p className="hint"><span className="red-key"/> Wicket over · Dashed bar = partial over</p>
      <ol className="bars" aria-label="Runs by over">{overs.map(o =>
        <li key={o.number} aria-label={'Over '+o.number+', '+o.runs+' runs, '+o.wickets+' wickets, '+o.legal+' legal balls'}>
          <b>{o.runs}</b>
          <div className="bar" data-wicket={!!o.wickets} data-partial={o.legal < 6}
            style={{height:Math.max(3,90*o.runs/peak)}}/>
          <small>{o.number}</small>
        </li>)}</ol>
      <h3>Batting leaders</h3>
      <table><thead><tr><th>Batter</th><th>Runs</th><th>Balls</th><th>SR</th></tr></thead>
        <tbody>{batters.map(p => <tr key={p.id}><th scope="row">{playerName(p.id)}</th>
          <td>{p.runs}</td><td>{p.balls}</td><td>{p.balls ? (100*p.runs/p.balls).toFixed(1) : '–'}</td></tr>)}</tbody></table>
      <h3>Bowling leaders</h3>
      <table><thead><tr><th>Bowler</th><th>Overs</th><th>W/R</th><th>Econ</th></tr></thead>
        <tbody>{bowlers.map(p => <tr key={p.id}><th scope="row">{playerName(p.id)}</th>
          <td>{Math.floor(p.balls/6)}.{p.balls%6}</td><td>{p.wickets}/{p.runs}</td><td>{p.balls ? (6*p.runs/p.balls).toFixed(2) : '–'}</td></tr>)}</tbody></table>
      <h3>Fall of wickets</h3>
      {!wickets.length && <p>No wickets yet.</p>}
      <ol>{wickets.map(b => <li key={b.seq}><strong>{b.scoreAfter.runs}/{b.scoreAfter.wickets}</strong> · {playerName(b.strikerId)} · {b.deliveryLabel} ov</li>)}</ol>
    </>}
  </section>
}

export function Analysis({ match, status }) {
  const [history, setHistory] = useState(null)
  const [failed, setFailed] = useState(false)
  const [version, retry] = useState(0)
  const { cycle, recentBalls, lastSeq, innings, battingTeam, bowlingTeam, target } = match
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    request(matchPath + '/analysis', { signal:controller.signal }).then(data => {
      if (controller.signal.aborted) return
      if (data.cycle !== cycle) throw Error('Fixture changed')
      setHistory(data)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [cycle, version])

  useEffect(() => {
    if (!history || lastSeq <= history.lastSeq) return
    const next = recentBalls.filter(b => b.cycle === cycle && b.seq > history.lastSeq)
    if (next.length !== lastSeq - history.lastSeq) {
      // A long reconnect can exceed the recent delivery buffer.
      setHistory(null)
      retry(n => n + 1)
    } else setHistory({ lastSeq, balls:history.balls.concat(next) })
  }, [history, cycle, lastSeq, recentBalls])

  if (failed) return <section role="alert">Analysis unavailable. <button onClick={() => retry(n => n+1)}>Retry</button></section>
  if (!history) return <section role="status">Loading match analysis…</section>
  const first = inningsStats(history.balls.filter(b => b.innings === 1), null)
  const second = inningsStats(history.balls.filter(b => b.innings === 2), target)
  const remaining = 120 - (second.score?.legalBalls ?? 0)
  const needed = Math.max(0, target - (second.score?.runs ?? 0))
  return <>
    <div className="heading"><h2>Match analysis</h2><strong>{status} · Match {cycle}</strong></div>
    {match.result ? <p>{match.result.winner ? match.result.winner+' won by '+match.result.margin+' '+match.result.by : 'Match tied'}</p>
      : target != null && <p>Target {target} · {needed} needed from {remaining} balls
        {remaining > 0 && ' · Required rate '+(6*needed/remaining).toFixed(2)}</p>}
    <div className="innings-grid">
      <Innings team={battingTeam} number={innings} stats={innings === 1 ? first : second}/>
      <Innings team={bowlingTeam} number={3-innings} stats={innings === 1 ? second : first}/>
    </div>
  </>
}
