import mongoose from 'mongoose'
import * as webpush from 'web-push'
import { ballEvents } from './ball-events.js'
import { playerName } from '../shared/teams.js'

// Only browser push services can be destinations. Never forward arbitrary URLs.
export function validSubscription(sub) {
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 2048) return false
  if (!/^https:\/\/(?:fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.notify\.live\.net)\/[A-Za-z0-9_:.~%/=?&+-]+$/.test(sub.endpoint)) return false
  const { p256dh, auth } = sub.keys ?? {}
  return typeof p256dh === 'string' && /^B[A-Za-z0-9_-]{86}$/.test(p256dh) &&
    typeof auth === 'string' && /^[A-Za-z0-9_-]{22}$/.test(auth)
}

async function signingKeys(db) {
  // One application identity across restarts and deployments.
  const store = db.collection('push_config')
  const filter = { _id:'demo' }
  return await store.findOne(filter) ?? store.findOneAndUpdate(filter,
    { $setOnInsert:webpush.generateVAPIDKeys() }, { upsert:true, returnDocument:'after' })
}

export function registerPush(router, signedIn, parse) {
  router.get('/push/key', signedIn, async (req,res) => {
    const { publicKey } = await signingKeys(mongoose.connection.db)
    res.set('Cache-Control','no-store').json({ publicKey })
  })
  router.post('/push/subscription', signedIn, parse, async (req,res) => {
    const { subscription, enabled } = req.body ?? {}
    if (!validSubscription(subscription) || typeof enabled !== 'boolean') {
      return res.status(400).json({ error:{ message:'Invalid push subscription.' } })
    }
    const { endpoint, keys:{ p256dh, auth } } = subscription
    const store = mongoose.connection.db.collection('wicket_alerts')
    const userId = req.user.id
    if (enabled) {
      if (await store.countDocuments({userId, _id:{$ne:endpoint}}, {limit:5}) >= 5) {
        return res.status(429).json({error:{message:'Five devices already receive alerts.'}})
      }
      await store.updateOne({ _id:endpoint }, { $set:{ userId, keys:{p256dh, auth} } }, { upsert:true })
    } else {
      await store.deleteOne({ _id:endpoint, 'keys.auth':auth })
    }
    res.json({ enabled })
  })
}

export async function sendWickets(db, ball, send = webpush.sendNotification.bind(webpush)) {
  if (ball.matchId !== 'demo' || !ball.wicket) return
  const store = db.collection('wicket_alerts')
  const message = JSON.stringify({
    seq:ball.seq,
    body:playerName(ball.strikerId)+' out · '+ball.scoreAfter.runs+'/'+ball.scoreAfter.wickets+
      ' in '+ball.scoreAfter.overs+' overs · '+playerName(ball.bowlerId)+' takes the wicket.'
  })
  let options
  const pending = []
  for await (const { _id:endpoint, keys } of store.find()) {
    if (!options) {
      const { publicKey, privateKey } = await signingKeys(db)
      options = { TTL:60, timeout:8000, vapidDetails:{
        subject:'https://krikbuzz-live-production-7ddbf1ef.up.railway.app', publicKey, privateKey
      } }
    }
    pending.push(send({endpoint,keys}, message, options).catch(async err => {
      if ([404,410].includes(err.statusCode)) await store.deleteOne({ _id:endpoint,'keys.auth':keys.auth })
      else console.warn('Wicket alert delivery failed', err.statusCode ?? 'network')
    }))
    if (pending.length === 12) await Promise.all(pending.splice(0))
  }
  await Promise.all(pending)
}

export function startPush() {
  ballEvents.on('ball', ball => {
    if (ball.wicket) void sendWickets(mongoose.connection.db, ball).catch(() => console.warn('Wicket alerts unavailable'))
  })
}
