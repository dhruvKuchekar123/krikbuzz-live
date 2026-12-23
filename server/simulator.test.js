import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch } from './scoring.js'
import { advance } from './simulator.js'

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
