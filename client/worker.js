// The build prepends the version and exact public asset paths.
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(files)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('krikbuzz-') && key !== version) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || !files.includes(url.pathname)) return
  event.respondWith((async () => {
    const cache = await caches.open(version)
    if (request.mode === 'navigate') {
      try {
        const response = await fetch(request)
        if (response.ok) return response
      } catch { /* Use the last complete build offline. */ }
    }
    return await cache.match(url.pathname) ?? fetch(request)
  })())
})
self.addEventListener('push', event => {
  const data = event.data?.json()
  if (!data?.body || !Number.isSafeInteger(data.seq)) return
  event.waitUntil(self.registration.showNotification('Wicket! · Krikbuzz Live', {
    body:data.body, icon:'/icon-192.png', tag:'wicket-'+data.seq
  }))
})
self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type:'window', includeUncontrolled:true })
    if (tabs.length) return tabs[0].focus()
    return self.clients.openWindow('/')
  })())
})
