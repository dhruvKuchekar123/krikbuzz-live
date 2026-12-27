export function inningsStats(balls, target) {
  const overs = [], wickets = [], batters = new Map(), bowlers = new Map()
  let fours = 0, sixes = 0, dots = 0, wides = 0, noBalls = 0
  for (const b of balls) {
    const over = overs[b.over - 1] ??= { number:b.over, runs:0, wickets:0, legal:0 }
    over.runs += b.totalRuns
    if (b.legal) over.legal++
    if (b.wicket) {
      over.wickets++
      wickets.push(b)
    }
    if (b.batRuns === 4) fours++
    if (b.batRuns === 6) sixes++
    if (b.legal && !b.totalRuns) dots++
    const wide = b.extras.type === 'wide'
    const noBall = b.extras.type === 'noBall'
    if (wide) wides += b.extras.runs
    if (noBall) noBalls += b.extras.runs
    const batter = batters.get(b.strikerId) ?? { id:b.strikerId, runs:0, balls:0 }
    batter.runs += b.batRuns
    if (!wide && !(noBall && b.scoreAfter.runs - b.batRuns === target)) batter.balls++
    batters.set(b.strikerId, batter)
    const bowler = bowlers.get(b.bowlerId) ?? { id:b.bowlerId, wickets:0, runs:0, balls:0 }
    bowler.runs += b.totalRuns
    if (b.legal) bowler.balls++
    if (b.wicket) bowler.wickets++
    bowlers.set(b.bowlerId, bowler)
  }
  return { score:balls.at(-1)?.scoreAfter, overs, wickets, fours, sixes, dots, wides, noBalls,
    batters:[...batters.values()].sort((a,b) => b.runs-a.runs),
    bowlers:[...bowlers.values()].sort((a,b) => b.wickets-a.wickets || a.runs-b.runs) }
}
