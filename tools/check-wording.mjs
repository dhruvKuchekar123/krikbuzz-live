// Run with the loopback llama.cpp server from Test-Capacity.ps1.
// The model generates text within a grammar built from one delivery.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'

function wording(ball) {
  const { batter, runs, extra, wicket } = ball
  if (extra) return [
    extra === 'wide' ? ['Wide', 'Wide ball'] : ['No-ball'],
    ['. ', '! '], ['One extra', 'One run added', 'One extra run'], ['.']
  ]
  if (wicket === 'bowled') return [[batter], [' is bowled', ' is out bowled'], ['!', '.']]
  if (runs === 0) return [['Dot ball', 'No run'], [' for ', ' to '], [batter], ['.']]
  if (runs === 4 || runs === 6) return [
    [batter], [' hits ', ' scores ', ' gets '],
    runs === 4 ? ['four', 'a four'] : ['six', 'a six'], ['!', '.']
  ]
  return [[batter], [' takes ', ' adds ', ' gets '], runs === 1 ? ['a single', 'one run'] : ['two runs', 'a couple'], ['.']]
}

const outcomes = [{runs:0},{runs:1},{runs:4,boundary:true},{runs:2},{runs:6,boundary:true},{wicket:'bowled'},{extra:'wide'},{extra:'no-ball'}]
const results = []
for (let i = 0; i < 64; i++) {
  const ball = { ...outcomes[i % 8] }
  if (!ball.extra) ball.batter = ['Rao', 'Sen', 'Das', 'Roy'][Math.floor(i / 8) % 4]
  const slots = wording(ball)
  const grammar = 'root ::= ' + slots.map(slot => '(' + slot.map(s => JSON.stringify(s)).join(' | ') + ')').join(' ') + '\n'
  const allowed = slots.reduce((prefixes, slot) => prefixes.flatMap(p => slot.map(s => p + s)), [''])
  const start = performance.now()
  try {
    const response = await fetch('http://127.0.0.1:18764/completion', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      signal: AbortSignal.timeout(5000), redirect: 'error',
      body: JSON.stringify({ grammar, n_predict: 32, temperature: 0.9, seed: 100 + i,
        prompt: 'Write one short cricket commentary line for ' + JSON.stringify(ball) + '\nCommentary:' })
    })
    const { content } = await response.json()
    results.push({ ball, ms: Math.round(performance.now() - start), line: content, ok: response.ok && allowed.includes(content) })
  } catch (error) { results.push({ ball, ok: false, error: error.name }) }
  if (i === 0 && !results[0].ok) break
  await sleep(1050)
}
writeFileSync(join(homedir(), '.krikbuzz', 'capacity', 'phrases.json'), JSON.stringify(results))
const good = results.filter(r => r.ok)
const times = good.map(r => r.ms).sort((a,b) => a-b)
console.log({ attempted: results.length, valid: good.length, distinct: new Set(good.map(r => r.line)).size,
  p95: times[Math.ceil(times.length * 0.95) - 1], sample: results.slice(0,8).map(r => r.line || r.error) })
if (good.length !== 64) process.exitCode = 1
