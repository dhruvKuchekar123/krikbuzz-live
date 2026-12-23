import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSince } from './matches.js'

test('since accepts whole nonnegative safe integers and defaults to zero', () => {
  for (const [raw, expected] of [[undefined,0],['0',0],['012',12],['9007199254740991',Number.MAX_SAFE_INTEGER]]) {
    assert.equal(parseSince(raw), expected)
  }
  for (const raw of ['', '-1', '1.5', '9e2', ' 1', 'Infinity', ['1','2'], '9007199254740992']) {
    assert.equal(parseSince(raw), null)
  }
})
