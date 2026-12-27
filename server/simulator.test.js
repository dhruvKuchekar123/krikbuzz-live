import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch } from './scoring.js'
import { advance } from './simulator.js'
import { teams, playerName } from '../shared/teams.js'

test('every pair plays once per rotation and keeps the same players through the chase', () => {
  const pairs = new Set()
  let state = createMatch()
  for (let cycle = 1; cycle <= 15; cycle++) {
    const start = state.lastSeq
    for (let i = 0; i < 10; i++) {
      state = advance(state, () => ({ type: 'wicket', dismissal: 'bowled' })).state
    }
    const { battingTeam, bowlingTeam } = state
    pairs.add([battingTeam, bowlingTeam].sort().join('/'))
    assert.equal(state.cycle, cycle)
    state = advance(state, () => ({ type: 'wide' })).state
    assert.equal(state.battingTeam, bowlingTeam)
    assert.equal(state.bowlingTeam, battingTeam)
    assert.equal(state.lastSeq, start + 11)
  }
  assert.equal(pairs.size, 15)
  assert.equal(new Set(Object.values(teams).flatMap(team => team.players)).size, 66)
  assert.equal(playerName('IND-01'), 'Arjun Mehta')
  assert.equal(playerName('CUSTOM-09'), 'CUSTOM-09')
  assert.equal(advance(state, () => ({ type: 'shot', runs: 1 })).ball.strikerId, 'IND-01')
})

test('two complete games and a restart preserve every sequence and final frame', () => {
  let state = createMatch()
  for (let cycle = 1; cycle <= 2; cycle++) {
    for (let i = 0; i < 11; i++) {
      const next = advance(JSON.parse(JSON.stringify(state)), before => before.innings === 1
        ? { type: 'wicket', dismissal: 'bowled' } : { type: 'wide' })
      assert.equal(next.ball.cycle, cycle)
      assert.equal(next.ball.seq, state.lastSeq + 1)
      state = next.state
      if (i === 9) assert.equal(state.phase, 'inningsBreak')
    }
    assert.equal(state.phase, 'finished')
    assert.equal(state.result.margin, 10)
  }
})
