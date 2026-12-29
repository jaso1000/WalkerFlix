// Shows WalkerFlix's notifications (server/src/notices.ts) while it's closed, and opens the title when one
// is pressed. Registered under /push/ by src/lib/notifications.ts, so it never handles any page: sw.js does that.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('push', (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch (e) {}
  // iPhones turn notifications off for a site that gets one and shows nothing.
  event.waitUntil(self.registration.showNotification(m.title || 'WalkerFlix', { body: m.body || '', icon: m.icon || '/icon-192.png', tag: m.tag, data: { url: m.url || '/' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
      const c = open.find((x) => new URL(x.url).pathname !== '/offline.html');
      if (!c) return self.clients.openWindow(url);
      c.postMessage({ wfOpen: url });
      return c.focus().catch(() => undefined);
    })
  );
});
