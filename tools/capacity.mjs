import { setTimeout as sleep } from 'node:timers/promises'
import { writeFileSync } from 'node:fs'

const local = process.argv.includes('--local')
const short = process.argv.includes('--sample')
const freeText = process.argv.includes('--write')
if (freeText && !short) throw new Error('Use --sample for the manual writing check')
const model = local ? 'SmolLM2-135M-Instruct-Q4_K_M' : 'gemini-3.1-flash-lite'
const key = process.env.KB_GEMINI
delete process.env.KB_GEMINI
if (!local && !key) throw new Error('Missing Gemini credential')
const batch = local || short ? 1 : 3
const period = short ? (local ? 2000 : 4500) : batch * 2000
const total = short ? 6 : 300
const events = [
  [{ runs: 0 }, 'faces a dot ball.', 'scores no run.'],
  [{ runs: 1 }, 'takes a single.', 'adds one run.'],
  [{ runs: 4, boundary: true }, 'hits a four!', 'scores four runs!'],
  [{ runs: 2 }, 'takes two runs.', 'adds a pair of runs.'],
  [{ runs: 6, boundary: true }, 'hits a six!', 'scores six runs!'],
  [{ wicket: 'bowled' }, 'is bowled!', 'is out bowled.'],
  [{ wide: 1 }, 'Wide! One extra.', 'One run from a wide.'],
  [{ noBall: 1, runs: 0 }, 'No-ball! One extra.', 'One extra from a no-ball.']
]
function ball(i) {
  const [facts, ...phrases] = events[i % events.length]
  const batter = ['Rao','Sen','Das','Roy'][Math.floor((i + 5) / 3) % 4]
  const extra = facts.wide || facts.noBall
  return { facts: extra ? facts : { batter, ...facts },
    options: phrases.map(p => extra ? p : batter + ' ' + p) }
}
const records = []
const started = performance.now()
let peak = 0
const sampleMemory = () => { peak = Math.max(peak, process.memoryUsage.rss()) }
const monitor = setInterval(sampleMemory, 500)
const now = () => Math.round(performance.now() - started)
let blocked = false
const file = process.env.KB_REPORT
function save() {
  if (file) writeFileSync(file, JSON.stringify({ model, batch, elapsed: now(), peak, records }))
}

async function run(kind, seq, items) {
  const row = { kind, seq, start: now(), count: items.length, valid: 0 }
  const task = freeText ? 'Write a short cricket commentary sentence using ONLY facts supplied. Include the batter name and exact outcome in words. Never infer shot type, placement, technique, timing, match context or ball flight. No more than 12 words.' : {
    ball: 'Choose one short accurate cricket commentary sentence per independent delivery from the allowed wording. Use only that delivery.',
    ask: 'Classify the match question. Use TOP for top scorer, UNKNOWN for unsupported topics.',
    chat: 'BLOCK personal abuse. ALLOW praise or criticism of play.'
  }[kind]
  const ids = items.map((_, i) => 'v' + i)
  const facts = Object.fromEntries(items.map((item, i) => [ids[i], item.facts]))
  const properties = Object.fromEntries(items.map((item, i) => [ids[i], freeText ? {type:'string'} : { type: 'string', enum: item.options }]))
  const schema = { type: 'object', properties, required: ids }
  const url = local ? 'http://127.0.0.1:18764/completion' :
    'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent'
  const body = local ? {
    prompt: '<|im_start|>user\n' + task + '\n' + JSON.stringify(facts) + '<|im_end|>\n<|im_start|>assistant\n',
    json_schema: { ...schema, additionalProperties: false }, n_predict: 48, temperature: 0.6, cache_prompt: true
  } : {
    systemInstruction: { parts: [{ text: task }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(facts) }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema }
  }
  try {
    const response = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', ...(local ? {} : { 'x-goog-api-key': key }) },
      body: JSON.stringify(body) })
    row.http = response.status
    if ([401,403,429].includes(row.http)) blocked = true
    if (response.ok) {
      const data = await response.json()
      row.tokens = data.usageMetadata?.totalTokenCount ?? data.tokens_predicted
      const result = JSON.parse(local ? data.content : data.candidates[0].content.parts.at(-1).text)
      if (Object.keys(result).length === ids.length) {
        row.answers = ids.map(id => result[id])
        row.valid = freeText ? null : items.filter((item, i) => item.expected ? item.expected === row.answers[i] :
          item.options.includes(row.answers[i])).length
      }
    }
  } catch (error) { row.error = error.name }
  row.end = now()
  records.push(row)
  save()
  if (short || row.valid !== row.count) console.log(JSON.stringify(row))
}

const jobs = []
for (let i = 0; i < total; i += batch) {
  await sleep(Math.max(0, (i / batch) * period - now()))
  if (blocked) break
  jobs.push(run('ball', i, Array.from({ length: batch }, (_, j) => ball(i + j))))
  if (!short && !local && i % 30 === 0) {
    const even = i % 60 === 0
    jobs.push(run('ask', i, [{ facts: even ? 'Top scorer?' : 'Who will win?', options: ['TOP','UNKNOWN'], expected: even ? 'TOP' : 'UNKNOWN' }]))
    jobs.push(run('chat', i, [{ facts: even ? 'Bhai bad bowling' : 'You disgusting idiot', options: ['ALLOW','BLOCK'], expected: even ? 'ALLOW' : 'BLOCK' }]))
  }
}
if (!short && !blocked) await sleep(Math.max(0, 600000 - now()))
await Promise.all(jobs)
clearInterval(monitor)
sampleMemory()
save()
console.log({ model, elapsed: now(), peak, blocked, calls: records.length, validBalls: freeText ? 'manual review' : records.filter(r => r.kind === 'ball').reduce((n,r) => n + r.valid, 0) })
