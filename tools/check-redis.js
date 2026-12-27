import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import WebSocket from 'ws'
import { attachRedisHubs } from '../server/redis-hubs.js'
import { ballEvents } from '../server/ball-events.js'

// Used only with the disposable replica set in check-release.js.
export async function checkRedis(server, uri, start, deliver) {
  await attachRedisHubs(server, uri, process.env.TEST_REDIS_URL)
  const peers = []
  function join(since) {
    const socket = new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws?matchId=demo&since='+since)
    const peer = { socket, rows:[], updates:[] }
    peers.push(peer)
    socket.on('error', err => { peer.error = err.message })
    socket.on('message', data => {
      const msg = JSON.parse(data)
      if (msg.type === 'connected') peer.instance = msg.instance
      if (msg.type === 'synced') peer.synced = msg.lastSeq
      if (msg.type === 'ball') peer.rows.push({seq:msg.seq, live:peer.synced != null, time:Date.now()})
      if (msg.type === 'chat') peer.updates.push(msg)
    })
    return peer
  }
  async function until(condition) {
    const limit = Date.now()+15000
    while (!condition()) {
      const issue = peers.find(p=>p.error)
      if (issue) throw Error(issue.error)
      if (Date.now()>limit) throw Error('Timed out waiting for '+condition)
      await wait(10)
    }
  }
  try {
    const fans = Array.from({length:50},()=>join(start))
    await until(()=>fans.every(f=>f.synced===start))
    assert.equal(fans.filter(f=>f.instance==='1').length,25)
    assert.equal(fans.filter(f=>f.instance==='2').length,25)
    const extra = join(start)
    await until(()=>extra.synced===start)
    const closed = once(extra.socket,'close')
    extra.socket.close()
    await closed
    const times = []
    let returning
    for (let i=0;i<100;i++) {
      times.push(Date.now())
      await deliver()
      if (i===2) {
        returning = join(start)
        await until(()=>returning.synced===start+3)
        assert.notEqual(returning.instance,extra.instance)
      }
    }
    ballEvents.emit('update',{type:'chat',matchId:'demo',message:{text:'Redis check'}})
    await until(()=>fans.every(f=>f.updates.length) && returning.rows.length>=100)
    const delays = []
    for (const fan of [...fans,returning]) {
      assert.equal(fan.rows.length,100)
      fan.rows.forEach((row,i)=>{
        assert.equal(row.seq,start+i+1)
        assert.equal(row.live,fan!==returning || i>=3)
        if (fan!==returning) delays.push(row.time-times[i])
      })
    }
    console.log('Redis hubs 25+25 fans, pairs',delays.length,'max ms',Math.max(...delays),
      'replay',extra.instance,'to',returning.instance,'3 missed before 97 live')
    assert.ok(Math.max(...delays)<1000)
  } finally {
    await Promise.all(peers.map(async ({socket}) => {
      if (socket.readyState !== WebSocket.OPEN) return
      const closed = once(socket,'close')
      socket.close(1000,'Check finished')
      await closed
    }))
  }
}
