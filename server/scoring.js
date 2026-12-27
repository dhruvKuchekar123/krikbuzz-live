const ballsPerOver = 6
const inningsLimit = 120
const wicketLimit = 10
const shots = [0, 1, 2, 3, 4, 6]
const dismissals = ['bowled', 'caught', 'lbw']

function player(team, position) {
  return team + '-' + String(position).padStart(2, '0')
}

// Five bowlers alternate in a fixed rotation, four overs each in a full innings.
function bowler(team, over) {
  return player(team, 7 + (over - 1) % 5)
}

function openOver(number) {
  return { number, runs: 0, legalBalls: 0, firstSeq: null, status: 'open' }
}

export function predictionWindow(state, now = Date.now()) {
  const { phase, innings, cycle, over } = state
  if ((phase === 'inningsBreak' || over.firstSeq == null) && state.nextBallAt <= now) return null
  if (phase === 'inningsBreak') return { cycle, innings: 2, over: 1 }
  if (phase !== 'live') return null
  const number = over.firstSeq == null ? over.number : over.number + 1
  return number <= inningsLimit / ballsPerOver ? { cycle, innings, over: number } : null
}

function startInnings(matchId, cycle, lastSeq, battingTeam, bowlingTeam, target) {
  return {
    matchId, cycle, lastSeq, battingTeam, bowlingTeam, target,
    innings: target === null ? 1 : 2, phase: 'live', result: null,
    runs: 0, wickets: 0, legalBalls: 0, wides: 0, noBalls: 0, freeHit: false,
    strikerId: player(battingTeam, 1), nonStrikerId: player(battingTeam, 2),
    bowlerId: bowler(bowlingTeam, 1), batting: {}, bowling: {},
    partnership: { runs: 0, legalBalls: 0 },
    over: openOver(1)
  }
}

export function createMatch({ matchId = 'demo', cycle = 1, lastSeq = 0,
  battingTeam = 'IND', bowlingTeam = 'AUS' } = {}) {
  if (!Number.isSafeInteger(lastSeq) || lastSeq < 0 || !Number.isSafeInteger(cycle) || cycle < 1 ||
      ![matchId, battingTeam, bowlingTeam].every(id => typeof id === 'string' && id.trim()) ||
      battingTeam === bowlingTeam) throw new RangeError('Invalid match setup')
  return startInnings(matchId, cycle, lastSeq, battingTeam, bowlingTeam, null)
}

export function startChase(state) {
  if (state.phase !== 'inningsBreak') throw new Error('First innings must be complete')
  return startInnings(state.matchId, state.cycle, state.lastSeq, state.bowlingTeam,
    state.battingTeam, state.runs + 1)
}

function rate(runs, balls) {
  return balls ? Math.round(runs * ballsPerOver * 100 / balls) / 100 : null
}

export function scorecard({ runs, wickets, legalBalls }) {
  const overs = Math.floor(legalBalls / ballsPerOver) + '.' + (legalBalls % ballsPerOver)
  return { runs, wickets, legalBalls, overs, runRate: rate(runs, legalBalls) }
}

export function chaseInfo(state) {
  if (state.target === null || state.phase !== 'live') return null
  const needed = state.target - state.runs
  const remaining = inningsLimit - state.legalBalls
  return { needed, remaining, requiredRate: rate(needed, remaining) }
}

function validate(state, delivery) {
  if (state.phase !== 'live') throw new Error('Innings is closed')
  if (!Number.isSafeInteger(state.lastSeq + 1)) throw new RangeError('Sequence limit reached')
  if (!delivery || typeof delivery !== 'object' || Array.isArray(delivery) || !Object.hasOwn(delivery, 'type')) {
    throw new TypeError('Expected one delivery')
  }
  const { type, runs, dismissal } = delivery
  const fields = Object.keys(delivery)
  if (type === 'wide' && fields.length === 1) return
  if (type === 'wicket' && fields.length === 2 && fields.includes('dismissal') && dismissals.includes(dismissal)) {
    if (state.freeHit) throw new Error('Dismissal not allowed on a free hit')
    return
  }
  if ((type === 'shot' || type === 'noBall') && fields.length === 2 && fields.includes('runs') && shots.includes(runs)) return
  throw new RangeError('Unsupported delivery or conflicting fields')
}

function swapEnds(state) {
  const previous = state.strikerId
  state.strikerId = state.nonStrikerId
  state.nonStrikerId = previous
}

function finish(state) {
  state.freeHit = false
  if (state.innings === 1) {
    state.phase = 'inningsBreak'
    return
  }
  state.phase = 'finished'
  if (state.runs >= state.target) {
    state.result = { winner: state.battingTeam, by: 'wickets', margin: wicketLimit - state.wickets }
  } else if (state.runs === state.target - 1) {
    state.result = { winner: null, by: 'tie', margin: 0 }
  } else {
    state.result = { winner: state.bowlingTeam, by: 'runs', margin: state.target - 1 - state.runs }
  }
}

// Pure transition. The caller persists the ball, over and next state together.
export function scoreDelivery(previous, delivery) {
  validate(previous, delivery)
  const state = structuredClone(previous)
  const { strikerId, nonStrikerId, bowlerId, batting, bowling } = state
  const wide = delivery.type === 'wide'
  const noBall = delivery.type === 'noBall'
  const wicket = delivery.type === 'wicket'
  const legal = !wide && !noBall
  const extras = { type: legal ? null : delivery.type, runs: legal ? 0 : 1 }
  // A winning no-ball penalty ends the chase before the bat can score.
  const penaltyWins = noBall && state.runs + 1 === state.target
  const attempted = noBall || delivery.type === 'shot' ? delivery.runs : 0
  const needed = state.target === null ? Infinity : state.target - state.runs - extras.runs
  // Completed runs stop at the target. A boundary earns its full value.
  let batRuns = attempted
  if (penaltyWins) batRuns = 0
  else if (attempted < 4) batRuns = Math.min(attempted, needed)
  const totalRuns = batRuns + extras.runs
  const seq = ++state.lastSeq
  const over = state.over
  over.firstSeq ??= seq
  over.lastSeq = seq
  over.runs += totalRuns
  const deliveryLabel = (over.number - 1) + '.' + (over.legalBalls + 1)
  const batter = batting[strikerId] ??= { runs: 0, balls: 0, fours: 0, sixes: 0, dismissal: null }
  const bowlerStats = bowling[bowlerId] ??= { runs: 0, wickets: 0, legalBalls: 0 }
  state.runs += totalRuns
  state.partnership.runs += totalRuns
  bowlerStats.runs += totalRuns
  batter.runs += batRuns
  if (!wide && !penaltyWins) batter.balls++
  if (batRuns === 4) batter.fours++
  if (batRuns === 6) batter.sixes++
  if (wide) state.wides++
  if (noBall) state.noBalls++
  state.freeHit = noBall || (wide && previous.freeHit)
  if (legal) {
    state.legalBalls++
    state.partnership.legalBalls++
    over.legalBalls++
    bowlerStats.legalBalls++
  }
  if (wicket) {
    state.wickets++
    bowlerStats.wickets++
    batter.dismissal = delivery.dismissal
  }

  const ended = state.wickets === wicketLimit || state.legalBalls === inningsLimit ||
    (state.target !== null && state.runs >= state.target)
  const complete = over.legalBalls === ballsPerOver
  over.status = complete ? 'complete' : ended ? 'void' : 'started'
  if (ended) {
    finish(state)
  } else {
    if (wicket) {
      state.strikerId = player(state.battingTeam, state.wickets + 2)
      state.partnership = { runs: 0, legalBalls: 0 }
    }
    if (batRuns % 2) swapEnds(state)
    if (complete) {
      swapEnds(state)
      state.bowlerId = bowler(state.bowlingTeam, over.number + 1)
      state.over = openOver(over.number + 1)
    }
  }
  const ball = {
    type: 'ball', matchId: state.matchId, cycle: state.cycle, seq, innings: state.innings,
    over: over.number, deliveryLabel, legal, strikerId, nonStrikerId, bowlerId,
    batRuns, extras, totalRuns, wicket, dismissal: wicket ? delivery.dismissal : null,
    freeHit: previous.freeHit, scoreAfter: scorecard(state), commentary: null
  }
  return { state, ball, over: { ...over } }
}
