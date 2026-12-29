// Opens the Downloads page (offline.html) when WalkerFlix itself can't be reached, and sends what was
// watched offline once it can. Only installed after the first download in this browser. It keeps no
// other page: with a connection everything comes from the server as usual.
importScripts('/offline-lib.js?v=41');
const CACHE = 'wf-offline';
const FILES = ['/offline.html', '/offline-lib.js', '/dl-worker.js', '/icon-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const saved = (path) => caches.open(CACHE).then((c) => c.match(path));
async function ours(req, path) {
  try {
    const r = await fetch(req);
    if (!r.ok) throw new Error();
    const copy = r.clone();
    caches.open(CACHE).then((c) => c.put(path, copy)).catch(() => {});
    return r;
  } catch (e) {
    return (await saved(path)) ?? Response.error();
  }
}
async function page(req) {
  const slow = new Promise((r) => setTimeout(r, 12000, null));
  const r = await Promise.race([fetch(req).catch(() => null), slow]);
  // A tunnel answers 502/530 for a server that's off.
  return r && r.status < 500 ? r : ((await saved('/offline.html')) ?? Response.error());
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || e.request.method !== 'GET') return;
  if (FILES.includes(u.pathname)) e.respondWith(ours(e.request, u.pathname));
  else if (e.request.mode === 'navigate' && !u.pathname.startsWith('/api/')) e.respondWith(page(e.request));
});
self.addEventListener('sync', (e) => {
  if (e.tag === 'wf-sync') e.waitUntil(WF.flush().then((ok) => { if (!ok) throw new Error('not yet'); }));
});
