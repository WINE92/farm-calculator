self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', event => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { body: event.data?.text() }
  }
  const title = payload.title || '农场任务提醒'
  event.waitUntil(self.registration.showNotification(title, {
    body: payload.body || '提醒时间到了',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.reminderId || 'farm-reminder',
    renotify: false,
    data: {
      reminderId: payload.reminderId,
      eventId: payload.eventId,
      url: payload.url || '/',
    },
  }))
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const data = event.notification.data || {}
  const targetUrl = new URL(data.url || '/', self.location.origin)
  if (data.reminderId) targetUrl.searchParams.set('reminderId', data.reminderId)
  if (data.eventId) targetUrl.searchParams.set('eventId', data.eventId)

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.navigate(targetUrl.href)
        return client.focus()
      }
    }
    return self.clients.openWindow(targetUrl.href)
  })())
})
