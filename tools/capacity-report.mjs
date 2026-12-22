import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const mode = process.argv.includes('--local') ? 'local' : 'gemini'
const report = JSON.parse(readFileSync(join(homedir(), '.krikbuzz', 'capacity', mode + '.json'), 'utf8'))
const { records, elapsed, batch, peak, model } = report
const balls = records.filter(row => row.kind === 'ball')
const valid = rows => rows.reduce((sum, row) => sum + row.valid, 0)
function latency(times) {
  times.sort((a, b) => a - b)
  const percentile = p => times[Math.ceil(p * times.length) - 1]
  return { p50: percentile(0.50), p95: percentile(0.95), max: times.at(-1) }
}
const results = {}
for (const kind of ['ball', 'ask', 'chat']) {
  const rows = records.filter(r => r.kind === kind)
  if (!rows.length) continue
  const outcomes = {}
  for (const row of rows) {
    const key = row.error ?? row.http
    outcomes[key] = (outcomes[key] ?? 0) + 1
  }
  const success = rows.filter(r => r.valid === r.count)
  results[kind] = {
    calls: rows.length, outcomes, valid: valid(rows),
    successfulCallMs: latency(success.map(r => r.end - r.start))
  }
}
const good = balls.filter(r => r.valid === batch)
const byMinute = Array.from({length: 10}, (_, i) =>
  valid(balls.filter(row => Math.floor(row.end / 60000) === i)))
// The first ball in a three-ball batch waits two intervals before dispatch.
const ages = good.flatMap(r => Array.from({length: batch}, (_, j) => r.end - r.start + j * 2000))
console.log(JSON.stringify({
  model, batch, seconds: elapsed / 1000, nodePeakMiB: Math.round(peak / 1048576),
  results, completedPerMinute: byMinute,
  validPerMinute: +(valid(balls) * 60000 / elapsed).toFixed(2),
  estimatedDeliveryAgeMs: latency(ages), uniqueLines: new Set(good.flatMap(r => r.answers)).size,
  failures: balls.filter(r => r.valid !== batch).map(r => r.seq),
  fullCoverage: balls.length * batch === 300 && valid(balls) === 300
}, null, 2))
