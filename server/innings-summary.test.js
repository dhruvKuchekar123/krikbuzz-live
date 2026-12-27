import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, scoreDelivery, startChase } from './scoring.js'
import { composeSummary, generateSummary } from './innings-summary.js'

const allOut = initial => Array.from({length:10}).reduce(card =>
  scoreDelivery(card, { type:'wicket', dismissal:'bowled' }).state, initial)
const first = allOut(createMatch())
const choice = ['bowling','batter','boundaries','extras']

test('all out, tie and winning wide have three grounded highlights', () => {
  const recap = composeSummary(first)
  assert.equal(recap.highlights.length,3)
  assert.match(recap.summary,/0\/10 in 1.4 overs.*AUS need 1 to win/)
  const second = startChase(first)
  assert.match(composeSummary(allOut(second)).summary, /ended in a tie/)
  const chase = scoreDelivery(second,{type:'wide'}).state
  const won = composeSummary(chase,choice)
  assert.match(won.summary,/1\/0 in 0.0 overs.*AUS won by 10 wickets/)
  assert.match(won.highlights[2], /1 wide and 0 no-balls/)
  assert.equal(new Set(won.highlights).size,3)
  assert.doesNotMatch(JSON.stringify(won),/NaN|Infinity|undefined/)
})

test('reject invented figures, duplicate or missing highlights', () => {
  for (const value of [[],choice.slice(1),[...choice,'rate'],[...choice.slice(1),'extras'],
    [...choice.slice(1),'999 runs'],[...choice.slice(1),'__proto__']]) {
    assert.throws(() => composeSummary(first,value),/Invalid summary/)
  }
})

test('one claim generates one saved AI edit from verified facts', async () => {
  let calls = 0, claimed = false, stored
  const db = {collection:() => ({ async updateOne(filter, update) {
    if (filter.recapLease) stored = update.$set.recap
    else if (claimed) return {modifiedCount:0}
    claimed = true
    return {modifiedCount:1}
  }})}
  const ask = async (_,data) => {
    calls++
    assert.match(data.score,/0\/10/)
    return choice
  }
  await Promise.all([generateSummary(db,first,ask),generateSummary(db,first,ask)])
  assert.equal(calls,1)
  assert.deepEqual(stored,composeSummary(first,choice))
  assert.match(stored.source,/gemini/)
})
