// Settings > Notifications in a real browser: the page, the service worker's own scope, and a pressed notification.
const prefs = { episodes: true, seasons: true, home: true, cinema: true },
  puts = [],
  calls = [];
let on = false;
const key = require('../../server/node_modules/web-push').generateVAPIDKeys().publicKey;
require('./lib')({
  port: 9637,
  size: [420, 1000],
  h: (u, q, b, j) => {
    if (u === '/api/notices/default') {
      if (q.method === 'PUT') {
        const x = JSON.parse(b);
        puts.push(x);
        Object.assign(prefs, x.prefs);
      }
      return (j({ prefs, key }), true);
    }
    if (u.startsWith('/api/notices/default/')) {
      const x = JSON.parse(b || '{}');
      calls.push([q.method, u.split('/').slice(4).join('/'), x]);
      if (/browser$/.test(u) && q.method === 'PUT') on = true;
      if (/off$/.test(u)) on = false;
      return (j({ on, ok: true }), true);
    }
    if (/proxy.*tmdb$/.test(u) && /^\/movie\/4$/.test(JSON.parse(b).path))
      return (
        j({
          id: 4,
          title: 'Some Film',
          release_date: '2020-01-01',
          runtime: 50,
          genres: [],
          credits: { cast: [], crew: [] },
          external_ids: {},
          results: [],
        }),
        true
      );
  },
  run: async ({ S, ev, see, shot, go, ok, zz, click, text }) => {
    await go('/settings', 300);
    const origin = 'http://127.0.0.1:9637';
    await S('Browser.grantPermissions', {
      origin: await ev('location.origin').then((o) => (o === 'null' ? origin : o)),
      permissions: ['notifications'],
    });
    // The push service itself is a stand-in: signing up needs the internet.
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `{let s=null;const mk=(o)=>({endpoint:'https://fcm.googleapis.com/fcm/send/abc',options:{applicationServerKey:o.applicationServerKey.buffer},toJSON(){return{endpoint:this.endpoint,keys:{p256dh:'p',auth:'a'}}},unsubscribe:async()=>{s=null;return true}});PushManager.prototype.subscribe=async function(o){window.__key=o.applicationServerKey.length;window.__visible=o.userVisibleOnly;return s=mk(o)};PushManager.prototype.getSubscription=async()=>s;Notification.requestPermission=async()=>window.__deny?'denied':'granted';Object.defineProperty(Notification,'permission',{get:()=>'granted'});}`,
    });
    await go('/settings', 2200);
    await click('Notifications', 1500);
    await see('TELL ME ABOUT');
    await see('Digital releases');
    ok('off to begin with', !(await text()).includes('Send a test'));
    await ev('window.__deny=true');
    await click('Notifications on this device', 900);
    ok('blocked: says so', (await text()).includes('blocked for WalkerFlix'), await text());
    await ev('window.__deny=false');
    await click('Notifications on this device', 2500);
    await see('Send a test');
    await shot('notices79');
    const put = calls.find((c) => c[0] === 'PUT');
    ok(
      'signed up',
      put?.[2].subscription.endpoint.includes('abc') && (await ev('window.__key===65&&window.__visible===true')),
      calls,
    );
    ok('region sent along', /^[A-Z]{2}$/.test(puts[0]?.region), puts);
    ok(
      'worker keeps to its own corner',
      await ev(
        `(async()=>{const r=await navigator.serviceWorker.getRegistrations();return r.length===1&&new URL(r[0].scope).pathname==='/push/'&&/notification-sw/.test(r[0].active.scriptURL)&&!navigator.serviceWorker.controller&&!(await navigator.serviceWorker.getRegistration('/'))})()`,
      ),
    );
    await click('Cinema releases', 700);
    ok('kind saved', puts.at(-1).prefs.cinema === false && puts.at(-1).prefs.home === true, puts.at(-1));
    await click('Send a test', 900);
    ok('test asked for', calls.at(-1)[1] === 'test' && (await text()).includes('Sent.'), calls.at(-1));
    // Shown by the worker for real, and pressed while the app is open.
    const shown = await ev(
      `(async()=>{const r=await navigator.serviceWorker.getRegistration('/push/');await r.showNotification('x',{tag:'t'});return (await r.getNotifications()).length})()`,
    );
    ok('the worker can show them', shown === 1, shown);
    await ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{wfOpen:'//evil.com'}}))`);
    await zz(500);
    ok('only pages of ours', (await ev('location.pathname')) === '/settings/notifications');
    await ev(`navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{wfOpen:'/discover/movie/4'}}))`);
    await zz(2000);
    ok('pressed: opens the title', (await ev('location.pathname')) === '/discover/movie/4', await ev('location.pathname'));
    await ev('history.back()');
    await zz(1500);
    await click('Notifications on this device', 900);
    ok('off again', calls.at(-1)[1] === 'browser/off' && !(await text()).includes('Send a test'), calls.at(-1));
    await S('Emulation.setUserAgentOverride', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });
    await S('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.PushManager' });
    await go('/settings/notifications', 2000);
    await see('Add to Home Screen');
    await shot('notices79-iphone');
  },
});
