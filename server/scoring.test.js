import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, scoreDelivery, scorecard, startChase, chaseInfo } from './scoring.js'

const shot = runs => ({ type: 'shot', runs })
const noBall = runs => ({ type: 'noBall', runs })
const wide = { type: 'wide' }
const wicket = { type: 'wicket', dismissal: 'bowled' }
const dots = n => Array(n).fill(shot(0))
const play = (state, deliveries) => deliveries.reduce((s, d) => scoreDelivery(s, d).state, state)
const innings = deliveries => play(createMatch(), deliveries)
const allOut = Array(10).fill(wicket)
const chase = deliveries => startChase(innings([...deliveries, ...allOut]))

test('fresh score has no run rate and no target', () => {
  const state = createMatch()
  assert.deepEqual(scorecard(state), { runs: 0, wickets: 0, legalBalls: 0, overs: '0.0', runRate: null })
  assert.equal(chaseInfo(state), null)
  assert.throws(() => startChase(state))
})

test('all supported shots credit the right batter and rotate only on odd runs', () => {
  for (const runs of [0, 1, 2, 3, 4, 6]) {
    const { state, ball } = scoreDelivery(createMatch(), shot(runs))
    assert.equal(ball.strikerId, 'IND-01')
    assert.equal(ball.totalRuns, runs)
    assert.equal(state.strikerId, runs % 2 ? 'IND-02' : 'IND-01')
    assert.equal(state.runs, runs)
    assert.deepEqual(state.batting['IND-01'], {
      runs, balls: 1, fours: Number(runs === 4), sixes: Number(runs === 6), dismissal: null
    })
    assert.equal(ball.scoreAfter.runRate, runs * 6)
  }
})

test('reference over preserves all eight deliveries, labels, scores and over totals', () => {
  const outcomes = [shot(1), wide, shot(0), shot(1), shot(6), wide, shot(4), shot(1)]
  let state = createMatch()
  const balls = []
  let over
  for (const outcome of outcomes) {
    const next = scoreDelivery(state, outcome)
    state = next.state
    over = next.over
    balls.push(next.ball)
  }
  assert.deepEqual(balls.map(b => b.seq), [1,2,3,4,5,6,7,8])
  assert.deepEqual(balls.map(b => b.deliveryLabel), ['0.1','0.2','0.2','0.3','0.4','0.5','0.5','0.6'])
  assert.deepEqual(balls.map(b => b.scoreAfter.runs), [1,2,2,3,9,10,14,15])
  assert.deepEqual(balls.map(b => b.scoreAfter.legalBalls), [1,1,2,3,4,4,5,6])
  assert.deepEqual(over, { number: 1, firstSeq: 1, lastSeq: 8, legalBalls: 6, runs: 15, status: 'complete' })
  assert.deepEqual(scorecard(state), { runs: 15, wickets: 0, legalBalls: 6, overs: '1.0', runRate: 15 })
  assert.equal(state.over.number, 2)
  assert.equal(state.over.status, 'open')
  assert.equal(state.wides, 2)
  assert.equal(state.strikerId, 'IND-01')
  assert.deepEqual(state.partnership, { runs: 15, legalBalls: 6 })
  assert.deepEqual(state.bowling['AUS-07'], { runs: 15, wickets: 0, legalBalls: 6 })
})

test('a first-ball wide starts the over without changing strike or balls faced', () => {
  const { ball, state, over } = scoreDelivery(createMatch(), wide)
  assert.equal(over.status, 'started')
  assert.equal(ball.legal, false)
  assert.deepEqual(ball.extras, { type: 'wide', runs: 1 })
  assert.equal(state.strikerId, ball.strikerId)
  assert.equal(state.batting[ball.strikerId].balls, 0)
  assert.equal(ball.scoreAfter.runRate, null)
})

test('no-ball combines penalty and bat runs without rotating on the penalty', () => {
  for (const runs of [0,1,2,3,4,6]) {
    const { state, ball } = scoreDelivery(createMatch(), noBall(runs))
    assert.equal(state.noBalls, 1)
    assert.equal(ball.legal, false)
    assert.equal(state.legalBalls, 0)
    assert.equal(state.runs, 1 + runs)
    assert.equal(state.batting[ball.strikerId].runs, runs)
    assert.equal(state.strikerId, runs % 2 ? 'IND-02' : 'IND-01')
    assert.equal(state.freeHit, true)
  }
})

test('free hit survives wides and repeated no-balls, expires on the next legal ball', () => {
  const before = innings([...dots(5), noBall(0), wide, noBall(1), wide])
  assert.equal(before.freeHit, true)
  assert.equal(before.legalBalls, 5)
  assert.throws(() => scoreDelivery(before, wicket), /free hit/)
  const next = scoreDelivery(before, shot(1))
  assert.equal(next.ball.freeHit, true)
  assert.equal(next.state.freeHit, false)
  assert.equal(next.state.strikerId, before.strikerId)
  assert.equal(next.over.status, 'complete')
  assert.equal(scoreDelivery(next.state, wicket).state.wickets, 1)
})

test('wicket replaces the striker, resets partnership and credits the bowler', () => {
  for (const dismissal of ['caught', 'bowled', 'lbw']) {
    const { state, ball } = scoreDelivery(innings([shot(1)]), { type: 'wicket', dismissal })
    assert.equal(state.wickets, 1)
    assert.equal(state.legalBalls, 2)
    assert.equal(state.strikerId, 'IND-03')
    assert.equal(state.nonStrikerId, 'IND-01')
    assert.equal(state.batting['IND-02'].dismissal, dismissal)
    assert.equal(state.bowling[ball.bowlerId].wickets, 1)
    assert.deepEqual(state.partnership, { runs: 0, legalBalls: 0 })
  }
})

test('sixth ball changes ends after runs or a wicket', () => {
  for (const [last, striker, partner] of [[shot(0),2,1], [shot(1),1,2], [wicket,2,3]]) {
    const state = innings([...dots(5), last])
    assert.equal(state.strikerId, 'IND-0' + striker)
    assert.equal(state.nonStrikerId, 'IND-0' + partner)
    assert.equal(state.bowlerId, 'AUS-08')
  }
})

test('145/4 off 93 balls gives 15.3 overs, 9.35 current and 9.33 required', () => {
  const first = innings([...Array(31).fill(shot(6)), ...allOut])
  const state = play(startChase(first), [...Array(24).fill(shot(6)), shot(1), ...allOut.slice(0,4), ...dots(64)])
  assert.deepEqual(scorecard(state), { runs: 145, wickets: 4, legalBalls: 93, overs: '15.3', runRate: 9.35 })
  assert.deepEqual(chaseInfo(state), { needed: 42, remaining: 27, requiredRate: 9.33 })
})

test('full innings uses five bowlers for four non-consecutive overs each', () => {
  let state = createMatch()
  for (let i = 1; i <= 20; i++) {
    const current = state.bowlerId
    state = play(state, [wide, ...dots(6)])
    if (i < 20) assert.notEqual(state.bowlerId, current)
  }
  assert.equal(state.phase, 'inningsBreak')
  assert.equal(scorecard(state).overs, '20.0')
  assert.equal(state.lastSeq, 140)
  assert.deepEqual(Object.values(state.bowling).map(b => b.legalBalls), [24,24,24,24,24])
  assert.throws(() => scoreDelivery(state, wide), /closed/)
})

test('ten wickets close the innings and the chase preserves the delivery cursor', () => {
  const first = innings([shot(6), ...allOut])
  assert.equal(first.wickets, 10)
  assert.equal(first.phase, 'inningsBreak')
  assert.equal(first.over.status, 'void')
  const second = startChase(first)
  assert.equal(second.target, 7)
  assert.equal(second.battingTeam, 'AUS')
  assert.equal(second.strikerId, 'AUS-01')
  assert.equal(second.runs + second.wickets + second.legalBalls, 0)
  assert.deepEqual(second.batting, {})
  assert.equal(scoreDelivery(second, shot(0)).ball.seq, 12)
  assert.throws(() => startChase(second))
})

test('winning extras can finish a chase at zero legal balls', () => {
  for (const delivery of [wide, noBall(6)]) {
    const { state, ball, over } = scoreDelivery(chase([]), delivery)
    assert.equal(ball.batRuns, 0)
    assert.equal(state.runs, 1)
    assert.equal(state.legalBalls, 0)
    assert.equal(over.status, 'void')
    assert.equal(chaseInfo(state), null)
    assert.deepEqual(state.result, { winner: 'AUS', by: 'wickets', margin: 10 })
  }
})

test('winning boundaries count fully, completed runs stop at the target', () => {
  const second = chase([shot(1)])
  assert.equal(scoreDelivery(second, shot(6)).state.runs, 6)
  assert.equal(scoreDelivery(second, noBall(4)).state.runs, 5)
  assert.equal(scoreDelivery(second, shot(3)).state.runs, 2)
  const end = play(second, [wicket, shot(2)])
  assert.deepEqual(end.result, { winner: 'AUS', by: 'wickets', margin: 9 })
  assert.throws(() => scoreDelivery(end, wide), /closed/)
})

test('tie, defending win and last-ball chase keep the final over status', () => {
  const second = chase([shot(4)])
  const loss = play(second, [shot(1), ...allOut])
  assert.deepEqual(loss.result, { winner: 'IND', by: 'runs', margin: 3 })
  assert.equal(loss.over.status, 'void')
  const final = play(second, [shot(4), ...dots(118)])
  assert.equal(final.phase, 'live')
  for (const outcome of [shot(0), shot(1)]) {
    const { state, over } = scoreDelivery(final, outcome)
    assert.equal(state.phase, 'finished')
    assert.equal(over.status, 'complete')
    assert.equal(over.number, 20)
    assert.equal(scorecard(state).overs, '20.0')
    assert.equal(state.result.by, outcome.runs ? 'wickets' : 'tie')
    assert.equal(chaseInfo(state), null)
  }
})

test('invalid or mixed outcomes cannot change a snapshot or consume sequence', () => {
  const before = createMatch()
  for (const d of [null, {}, shot(-1), shot(5), shot(1.5), noBall(7), { ...wide, runs: 1 },
    { ...wicket, runs: 1 }, { ...noBall(1), wide: true }, { ...wicket, dismissal: 'runOut' }]) {
    assert.throws(() => scoreDelivery(before, d))
  }
  assert.deepEqual(before, createMatch())
})

test('replaying the same deliveries from a serialized snapshot is deterministic', () => {
  const original = createMatch({ cycle: 3, lastSeq: 900 })
  const state = play(original, [wide, noBall(1)])
  const copy = JSON.parse(JSON.stringify(state))
  const next = scoreDelivery(state, shot(4))
  assert.deepEqual(state, copy)
  assert.equal(next.ball.seq, 903)
  assert.equal(next.ball.cycle, 3)
  assert.deepEqual(next, scoreDelivery(copy, shot(4)))
  assert.equal(original.lastSeq, 900)
})

test('a tenth wicket on ball six completes the over even when it ends the chase', () => {
  const first = innings([...dots(2), ...allOut])
  assert.equal(first.over.status, 'complete')
  const second = play(startChase(first), [...dots(2), ...allOut])
  assert.deepEqual(second.result, { winner: null, by: 'tie', margin: 0 })
  assert.equal(second.over.status, 'complete')
  assert.equal(second.lastSeq, 24)
})

test('119 legal balls plus illegal deliveries leave one legal ball to play', () => {
  const state = innings([...dots(119), wide, noBall(6), wide])
  assert.equal(state.phase, 'live')
  assert.equal(state.freeHit, true)
  assert.equal(scorecard(state).overs, '19.5')
  const last = scoreDelivery(state, shot(4))
  assert.equal(last.ball.deliveryLabel, '19.6')
  assert.equal(last.ball.scoreAfter.overs, '20.0')
  assert.equal(last.state.phase, 'inningsBreak')
  assert.equal(last.over.runs, 13)
  assert.equal(startChase(last.state).freeHit, false)
})

test('every ball reconciles team, player, bowler, extras and over totals across two innings', () => {
  const sum = (rows, key) => Object.values(rows).reduce((total, row) => total + row[key], 0)
  let state = createMatch()
  let seq = 0
  for (let inningsNo = 1; inningsNo <= 2; inningsNo++) {
    if (inningsNo === 2) state = startChase(state)
    let runs = 0
    let legal = 0
    let wickets = 0
    for (let over = 1; over <= 20; over++) {
      let overRuns = 0
      const deliveries = [wide, shot(1), noBall(2), shot(3), shot(4), shot(0), shot(6), over % 3 ? shot(2) : wicket]
      for (const delivery of deliveries) {
        const next = scoreDelivery(state, delivery)
        state = next.state
        const extra = Number(['wide', 'noBall'].includes(delivery.type))
        const scored = (delivery.runs ?? 0) + extra
        legal += 1 - extra
        wickets += Number(delivery.type === 'wicket')
        runs += scored
        overRuns += scored
        assert.equal(next.ball.seq, ++seq)
        assert.equal(next.ball.innings, inningsNo)
        assert.equal(next.over.number, over)
        assert.equal(next.over.runs, overRuns)
        assert.equal(next.ball.scoreAfter.runs, runs)
        assert.equal(state.legalBalls, legal)
        assert.equal(state.wickets, wickets)
        assert.equal(sum(state.batting, 'runs') + state.wides + state.noBalls, runs)
        assert.equal(sum(state.bowling, 'runs'), runs)
        assert.equal(sum(state.bowling, 'legalBalls'), legal)
        assert.equal(sum(state.bowling, 'wickets'), wickets)
      }
    }
  }
  assert.equal(seq, 320)
  assert.equal(state.result.by, 'tie')
})
