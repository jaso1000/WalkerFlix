// Shows WalkerFlix's notifications (server/src/notices.ts) while it's closed, and opens the title when one
// is pressed. Registered under /push/ by src/lib/notifications.ts, so it never handles any page: sw.js does that.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('push', (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch (e) {}
  // iPhones turn notifications off for a site that gets one and shows nothing.
  event.waitUntil(show(m));
});
async function show(m) {
  let who = m.who ? [m.who] : [];
  let body = m.body || '';
  if (m.who && m.tag) {
    // The same news from another profile's list is still there: one notification with both names.
    const had = (await self.registration.getNotifications({ tag: m.tag }).catch(() => []))[0]?.data;
    if (had?.who?.length && had.text === m.text) {
      who = [...had.who.filter((n) => n !== m.who), m.who];
      body = `${who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}` : who[0]} · ${m.text}`;
    }
  }
  await self.registration.showNotification(m.title || 'WalkerFlix', { body, icon: m.icon || '/icon-192.png', badge: '/badge.png', tag: m.tag, data: { url: m.url || '/', who, text: m.text } });
}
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
