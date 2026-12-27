import { fork, spawn } from 'node:child_process'
import { Redis } from 'ioredis'
import { ballEvents } from './ball-events.js'

const channel = 'krikbuzz:v1:events'

// Run Redis on the private loopback interface only. MongoDB owns durable replay.
export function localRedis() {
  const start = () => {
    const child = spawn('redis-server', ['--bind','127.0.0.1','--port','6379','--save','',
      '--appendonly','no','--loglevel','warning'], { stdio:'inherit' })
    child.once('exit', () => setTimeout(start, 1000).unref())
  }
  start()
}

export async function attachRedisHubs(server, mongoUri, redisUrl, events = ballEvents) {
  const publisher = new Redis(redisUrl, { maxRetriesPerRequest:1, enableOfflineQueue:false })
  publisher.on('error', () => console.warn('Redis publisher unavailable'))
  const slots = [null,null]
  const workers = []
  let closing = false
  let next = 0
  function reset() {
    for (const child of slots) {
      if (child?.isConnected()) child.send({type:'reset'})
    }
  }
  function publish(frame) {
    if (publisher.status !== 'ready') return
    void publisher.publish(channel, JSON.stringify(frame)).catch(reset)
  }
  function launch(index, ready) {
    if (closing) return
    const child = fork(new URL('./ws-instance.js',import.meta.url), [], {
      execArgv:[], env:{ MONGODB_URI:mongoUri, REDIS_URL:redisUrl, HUB_ID:String(index+1), CHANNEL:channel },
      windowsHide:true
    })
    workers[index] = child
    child.on('error', () => console.warn('WebSocket worker communication failed',index+1))
    child.on('message', state => {
      if (state === 'ready') {
        slots[index] = child
        ready()
      } else if (state === 'offline') slots[index] = null
    })
    child.on('exit', () => {
      slots[index] = null
      if (!closing) setTimeout(() => launch(index, ready), 1000).unref()
    })
  }
  const started = slots.map((_,index) => new Promise(resolve => {
    launch(index, resolve)
  }))
  publisher.on('close', reset)
  events.on('ball', publish)
  events.on('update', publish)

  // Transfer ownership of each TCP socket once. No application frames travel via IPC.
  server.on('upgrade', (req, socket, head) => {
    const index = next++ % slots.length
    const child = slots[index] ?? slots[1-index]
    if (!child?.isConnected() || publisher.status !== 'ready') {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
      return
    }
    socket.pause()
    socket.on('error', () => socket.destroy())
    const { method, url } = req
    const headers = Object.fromEntries(Object.entries(req.headers).filter(([key]) =>
      key.startsWith('sec-websocket-') || key === 'upgrade' || key === 'x-railway-request-id'))
    child.send({ type:'upgrade', method, url, headers, head:head.toString('base64') }, socket,
      err => { if (err) socket.destroy() })
  })
  server.once('close', () => {
    closing = true
    events.off('ball',publish)
    events.off('update',publish)
    publisher.disconnect()
    for (const child of workers) child.kill()
  })
  // Do not advertise a new deployment until both subscriptions are active.
  if (publisher.status !== 'ready') await new Promise(resolve => publisher.once('ready',resolve))
  await Promise.all(started)
  console.log('Redis Pub/Sub ready with two WebSocket instances')
}
