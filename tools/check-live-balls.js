import assert from 'node:assert/strict'
import { once } from 'node:events'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { setTimeout as wait } from 'node:timers/promises'
import WebSocket from 'ws'

const remote = process.argv.includes('--public')
const socketFamily = process.argv.includes('--ipv6') ? 6 : 4
const origin = remote ? 'https://krikbuzz-live-production-7ddbf1ef.up.railway.app' : 'http://127.0.0.1:38148'
if (!remote) {
  process.env.PORT = '38148'
  await import('../server/index.js')
}

async function readJson(path) {
  for (let attempt = 1; ; attempt++) {
    const started = Date.now()
    try {
      const response = await fetch(origin + path, {
        signal: AbortSignal.timeout(10000),
      })
      const body = await response.json()
      return { status: response.status, body, started, received: Date.now(), serverTime: response.headers.get('x-server-time') }
    } catch (error) {
      if (!remote || attempt >= 3) {
        throw new Error(`${path}: ${error.cause?.code ?? error.message}`, { cause: error })
      }
      await wait(250)
    }
  }
}

// The snapshot serverTime was sampled between local request and response.
// The offset interval bounds server time minus client time.
async function clockBounds() {
  if (!remote) return { low: 0, high: 0 }
  let low = -Infinity, high = Infinity
  for (let i = 0; i < 5; i++) {
    const { status, serverTime: raw, started, received } = await readJson('/api/health')
    assert.equal(status, 200, 'Clock probe did not reach the server')
    assert.ok(raw && Number.isSafeInteger(Number(raw)), 'Missing precise server clock')
    const serverTime = Number(raw)
    low = Math.max(low, serverTime - received - 1)
    high = Math.min(high, serverTime - started + 1)
  }
  assert.ok(low <= high, 'Inconsistent clock samples')
  return { low, high }
}
const peers = []
function hasCommentary({ commentary: c }) {
  return c?.status === 'ready' && c.source === 'ai-generated-template' &&
    c.model === 'gemini-3.1-flash-lite' && typeof c.text === 'string' &&
    c.text.trim().length > 0 && !/commentary pending|\bPLAYER\b/i.test(c.text)
}
async function until(check, timeout = 30000) {
  const start = performance.now()
  while (!check()) {
    if (performance.now() - start > timeout) throw Error('Timed out: ' + check.toString())
    await wait(50)
  }
}
function join(since) {
  const ws = new WebSocket(origin.replace(/^http/, 'ws') + '/ws?matchId=demo&since=' + since,
    remote ? { family: socketFamily, handshakeTimeout: 20000 } : undefined)
  const peer = { ws, rows: [], synced: false, id: peers.length + 1 }
  ws.on('upgrade', response => { peer.requestId = response.headers['x-railway-request-id'] })
  ws.on('ping', payload => { peer.lastPing = Date.now(); peer.serverSeq = payload.toString().slice(0, 16) })
  ws.on('pong', () => {
    peer.lastPong = Date.now()
    if (peer.probeAt) peer.rtt = peer.lastPong - peer.probeAt
  })
  peers.push(peer)
  ws.on('message', raw => {
    const row = JSON.parse(raw)
    if (row.type === 'connected') peer.instance = row.instance
    if (row.type === 'synced') { peer.synced = true; peer.head = row.lastSeq }
    if (row.type === 'ball') peer.rows.push({ row, received: Date.now(), live: peer.synced, rtt:peer.rtt })
  })
  ws.on('error', error => { peer.issue = error.code ?? error.message })
  ws.on('close', code => { peer.issue ??= `closed (${code})` })
  return peer
}

async function joinFan(since) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const peer = join(since)
    await until(() => peer.synced || peer.issue, 25000).catch(() => {
      peer.issue ??= 'sync timed out'
    })
    if (peer.synced && peer.ws.readyState === WebSocket.OPEN) return peer
    peer.ws.terminate()
    if (attempt === 3) throw new Error(`Unable to sync a fan: ${peer.issue}`)
  }
}

async function verify() {
  let snapshot
  for (let i = 0; i < 60; i++) {
    const { status, body } = await readJson('/api/matches/demo')
    if (status === 200) { snapshot = body; break }
    assert.equal(status, 503, 'Unexpected match API response')
    await wait(500)
  }
  assert.ok(snapshot)
  if (remote) console.log('Public WebSocket address family', socketFamily)
  const fans = []
  for (let batch = 0; batch < 10; batch++) {
    const latest = fans.at(-1)
    const since = latest?.rows.at(-1)?.row.seq ?? latest?.head ?? snapshot.lastSeq
    fans.push(...await Promise.all(Array.from({ length: 5 }, () => joinFan(since))))
    if (fans.length % 10 === 0) console.log('Public fans synced', fans.length)
  }
  assert.ok(fans.every(fan => fan.ws.readyState === WebSocket.OPEN), 'A fan disconnected during warmup')
  const hubs = new Set(fans.map(f=>f.instance))
  console.log('Fan distribution',Array.from(hubs,id=>[id,fans.filter(f=>f.instance===id).length]))
  if (remote) assert.equal(hubs.size,2,'Expected two live WebSocket instances')
  const before = await clockBounds()
  console.log('All 50 sockets synced at starting snapshot', snapshot.lastSeq)
  const extra = await joinFan((await readJson('/api/matches/demo')).body.lastSeq)
  await until(() => extra.synced && extra.rows.length > 0)
  const last = extra.rows.at(-1).row.seq
  const closed = once(extra.ws, 'close')
  extra.ws.close()
  await closed
  const replayDeadline = Date.now() + 45000
  while ((await readJson('/api/matches/demo')).body.lastSeq < last + 3) {
    assert.ok(Date.now() < replayDeadline, 'Simulator did not advance during reconnect test')
    await wait(500)
  }
  let returning = await joinFan(last)
  for (let i=0;remote && i<3 && returning.instance===extra.instance;i++) {
    returning.ws.close()
    returning = await joinFan(last)
  }
  console.log('Reconnect instances',extra.instance,returning.instance)
  if (remote) assert.notEqual(returning.instance,extra.instance)
  await until(() => returning.rows.at(-1)?.row.seq > returning.head)
  const { status, body: history } = await readJson('/api/matches/demo/balls?since=' + last)
  assert.equal(status, 200, 'Replay API did not return the saved balls')
  assert.ok(returning.head >= last + 3)
  const replay = returning.rows.filter(r => !r.live).map(r => r.row)
  const facts = ({ commentary, ...delivery }) => delivery
  assert.deepEqual(replay.map(facts), history.balls.filter(row => row.seq <= returning.head).map(facts))
  assert.deepEqual(replay.map(row => row.seq), Array.from({ length: returning.head - last }, (_, i) => last + i + 1))
  assert.equal(returning.rows.find(r => r.live)?.row.seq, returning.head + 1)
  assert.deepEqual(returning.rows.slice(0, replay.length + 1).map(r => r.row.seq),
    Array.from({ length: replay.length + 1 }, (_, i) => last + i + 1))
  console.log('Replay with AI commentary', replay.filter(hasCommentary).length, 'of', replay.length)
  console.log('PASS reconnect:', replay.length, 'consecutive replay balls through', returning.head,
    'then live seq', returning.head + 1)
  returning.ws.close()
  const start = (await readJson('/api/matches/demo')).body.lastSeq + 1
  const end = start + 99
  const reportCoverage = () => {
    const counts = fans.map(fan => new Set(fan.rows.filter(r => r.live && r.row.seq >= start && r.row.seq <= end)
      .map(r => r.row.seq)).size)
    console.log({ start, end, completeFans: counts.filter(count => count === 100).length,
      minBallsPerFan: Math.min(...counts), maxBallsPerFan: Math.max(...counts),
      receivedPairs: counts.reduce((total, count) => total + count, 0) })
    const latest = Math.max(...fans.map(fan => fan.rows.at(-1)?.row.seq ?? fan.head))
    console.log('Lagging connections', fans.filter(fan => latest - (fan.rows.at(-1)?.row.seq ?? fan.head) > 2).map(fan => ({
      id: fan.id, seq: fan.rows.at(-1)?.row.seq ?? fan.head, serverSeq: fan.serverSeq, requestId: fan.requestId,
      serverPingAgeMs: fan.lastPing ? Date.now() - fan.lastPing : null,
      pongAgeMs: fan.lastPong ? Date.now() - fan.lastPong : null, close: fan.issue
    })))
  }
  const loop = monitorEventLoopDelay({resolution:10})
  loop.enable()
  const probes = setInterval(() => {
    for (const fan of fans) if (fan.ws.readyState === WebSocket.OPEN) {
      fan.probeAt = Date.now()
      fan.ws.ping()
    }
  }, 10000)
  const progress = setInterval(reportCoverage, 30000)
  try {
    await until(() => fans.every(fan => fan.rows.at(-1)?.row.seq >= end), 300000)
      .catch(error => console.warn('Collection window ended:', error.message))
  } finally {
    clearInterval(probes)
    loop.disable()
    console.log('Maximum client event loop interval ms',loop.max/1e6)
    clearInterval(progress)
    reportCoverage()
  }
  const delays = []
  const lines = new Map()
  let withAI = 0, fastWithAI = 0
  const commitMs = new Map()
  const transportUpperMs = []
  const after = await clockBounds()
  const offset = Math.max(before.high, after.high)
  const uncertainty = offset - Math.min(before.low, after.low)
  const arrivals = new Map()
  const outliers = []
  for (const fan of fans) {
    const rows = fan.rows.filter(r => r.row.seq >= start && r.row.seq < start + 100)
    assert.deepEqual(rows.map(r => r.row.seq), [...new Set(rows.map(r => r.row.seq))].sort((a,b) => a-b))
    assert.ok(rows.every(r => r.live))
    for (const { row, received, rtt } of rows) {
      const created = Date.parse(row.createdAt)
      const upperMs = received + offset - created
      if (hasCommentary(row)) {
        withAI++
        if (upperMs < 1000) fastWithAI++
        const variants = lines.get(row.seq) ?? new Set()
        variants.add(row.commentary.text)
        lines.set(row.seq, variants)
      }
      if (upperMs >= 1000) outliers.push({
        instance: fan.instance, fan: fan.id, seq: row.seq, lowerMs: upperMs - uncertainty, upperMs,
        received, priorPingRttMs:rtt, requestId:fan.requestId,
        beforeFanoutMs: row.fanoutAt - created, afterFanoutUpperMs: received + offset - row.fanoutAt
      })
      if (Number.isFinite(row.fanoutAt)) {
        commitMs.set(row.seq, Math.max(commitMs.get(row.seq) ?? 0, row.fanoutAt - created))
        transportUpperMs.push(received + offset - row.fanoutAt)
      }
      const times = arrivals.get(row.seq) ?? []
      times.push(received)
      arrivals.set(row.seq, times)
    }
    delays.push(...rows.map(r => r.received + offset - Date.parse(r.row.createdAt)))
  }
  delays.sort((a,b) => a-b)
  const inconsistent = [...lines.values()].filter(set => set.size > 1).length
  console.log({ withAI, fastWithAI, sequencesWithAI: lines.size, inconsistent })
  if (outliers.length) console.log('Slowest delivery bounds by worker',
    outliers.sort((a,b) => b.upperMs-a.upperMs).slice(0,10).map(item=>({
      ...item, behindFirstFanMs:item.received-Math.min(...arrivals.get(item.seq))
    })))
  if (commitMs.size) console.log('Latency components', {
    measuredBalls: commitMs.size, maxBeforeFanoutMs: Math.max(...commitMs.values()),
    maxAfterFanoutUpperMs: Math.max(...transportUpperMs)
  })
  const spreads = [...arrivals.values()].map(times => Math.max(...times) - Math.min(...times)).sort((a,b) => a-b)
  console.log('Same-ball arrival spread across fans (independent of clock offset or database commit)', {
    p95Ms: spreads[Math.ceil(spreads.length * 0.95) - 1], maxMs: spreads.at(-1),
    ballsWithSpreadOverOneSecond: spreads.filter(ms => ms >= 1000).length
  })
  console.log({
    origin, start, end, before, after, pairs: delays.length,
    p95UpperMs: delays[Math.ceil(delays.length * .95) - 1], maxUpperMs: delays.at(-1),
    confirmedUnderOneSecond: delays.filter(d => d < 1000).length,
    confirmedAtLeastOneSecond: delays.filter(d => d - uncertainty >= 1000).length,
    uncertain: delays.filter(d => d >= 1000 && d - uncertainty < 1000).length
  })
  assert.equal(delays.length, 5000, 'Missing deliveries in the 50-fan live window')
  if (remote) {
    assert.equal(withAI, 5000, 'Missing inline Gemini commentary')
    assert.equal(inconsistent, 0, 'Different lines for the same sequence')
    assert.ok(replay.every(hasCommentary), 'Missing replay commentary')
  }
  assert.ok(delays.at(-1) < 1000)
}
try { await verify() } catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await Promise.all(peers.map(async ({ws}) => {
    if (ws.readyState !== WebSocket.OPEN) return
    const closed = once(ws,'close').catch(()=>{})
    ws.close(1000,'Check finished')
    const force = setTimeout(()=>ws.terminate(),3000)
    await closed
    clearTimeout(force)
  }))
  process.exit(process.exitCode ?? 0)
}
