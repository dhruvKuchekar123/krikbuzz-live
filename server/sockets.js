import { WebSocketServer } from 'ws'

export function attachSockets(server) {
  const hub = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 })
  hub.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate())
    const query = new URLSearchParams(request.url.split('?')[1])
    const since = query.get('since')
    if (query.get('matchId') !== 'demo' ||
        (since !== null && (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))))) {
      socket.close(1008, 'Invalid subscription')
      return
    }
    socket.send(JSON.stringify({ type: 'connected', matchId: 'demo' }))
  })
  return hub
}
