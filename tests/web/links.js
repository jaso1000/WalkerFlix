// Opening the app at a page's own address, and choosing who's watching on the way.
const { spawn } = require('child_process'),
  fs = require('fs'),
  http = require('http'),
  path = require('path'),
  zlib = require('zlib');
const OUT = require('../paths').WEB,
  zz = (ms) => new Promise((r) => setTimeout(r, ms));
const now = Date.now(),
  wheels = {},
  kids = process.argv[2] === 'kids';
const svg = (i) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${i * 47},55%,45%)"/><text x="100" y="170" font-size="60" fill="white" text-anchor="middle">${i}</text></svg>`)}`;
const list = Array.from({ length: 9 }, (_, i) => ({
  tmdbId: 100 + i,
  type: i % 3 ? 'movie' : 'tv',
  title: `Title ${i}`,
  poster: svg(i),
  year: '2020',
  addedAt: now - i,
}));
let profiles = [
  { id: 'default', name: 'Jamie' },
  { id: 'jk', name: 'J&K♥️' },
  { id: 'ken', name: 'Kit' },
  { id: 'ra', name: 'Robin', kids: 'preteens' },
  { id: 'ri', name: 'Rory', kids: 'older' },
];
const srv = http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d)).on('end', () => {
      const u = q.url.split('?')[0],
        j = (o) => {
          r.setHeader('content-type', 'application/json');
          r.end(JSON.stringify(o));
        };
      if (u.startsWith('/api/')) {
        if (u.startsWith('/api/wheels/')) {
          const id = u.split('/')[4];
          if (q.method === 'PUT') wheels[id] = JSON.parse(b);
          if (q.method === 'DELETE') delete wheels[id];
          return j(q.method === 'GET' ? Object.values(wheels) : { ok: true });
        }
        if (/proxy.*tmdb$/.test(u)) return j({ results: [{ id: 900, media_type: 'movie', title: 'Found film' }], genres: [] });
        if (u === '/api/profiles/active') return j({ id: 'default' });
        if (u === '/api/profiles') {
          if (q.method === 'PUT') profiles = JSON.parse(b);
          return j(profiles);
        }
        if (u.startsWith('/api/player-prefs/')) {
          if (q.method === 'PUT') (global.puts ??= []).push(JSON.parse(b));
          return j({ prefs: { matchFps: true, subSize: 'large' } });
        }
        if (u === '/api/watch/default/move') {
          global.sent = JSON.parse(b);
          return j({ moved: 2, copied: 1 });
        }
        if (u.startsWith('/api/watch/')) return j({ list, progress: {} });
        if (u === '/api/auth/login') {
          global.inn = true;
          return j({ username: 'sam' });
        }
        if (u === '/api/auth/device/waiting') {
          global.asked = q.url;
          return j({ name: 'Sony BRAVIA' });
        }
        if (u === '/api/auth/device/approve') {
          global.appr = b;
          return j({ ok: true });
        }
        if (u === '/api/startup-screen/default') return j({ id: 'movies' });
        if (u === '/api/auth/session' && !global.inn) return j({ state: 'needs-login' });
        if (u === '/api/auth/session') return j({ state: 'authenticated', username: 'sam', role: 'admin' });
        if (u.startsWith('/api/config/')) return j({ isConfigured: true, baseUrl: 'http://10.0.0.2', hasApiKey: true });
        if (u.startsWith('/api/tab-order/')) return j({ order: ['library', 'shows', 'movies', 'infinidysk'] });
        return j({});
      }
      let f = path.join(OUT, decodeURIComponent(u));
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = fs.existsSync(f + '.html') ? f + '.html' : OUT + '/index.html';
      r.setHeader(
        'content-type',
        { '.js': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf', '.css': 'text/css' }[path.extname(f)] ??
          'application/octet-stream',
      );
      r.end(fs.readFileSync(f));
    });
  })
  .listen(9514);
(async () => {
  const p = spawn(
    require('../paths').browser(),
    [
      '--headless=new',
      '--remote-debugging-port=9515',
      '--no-first-run',
      '--user-data-dir=' + require('../paths').temp('browser'),
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  setTimeout(() => {
    console.log('timeout');
    p.kill();
    process.exit(1);
  }, 125000);
  let t;
  for (let i = 0; i < 160 && !t; i++) {
    await zz(250);
    try {
      t = (await (await fetch('http://127.0.0.1:9515/json')).json()).find((x) => x.type === 'page');
    } catch {}
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  const w = {};
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown')
      console.log('PAGE ERROR', d.params.exceptionDetails.exception?.description?.slice(0, 300));
    if (w[d.id]) w[d.id](d.result ?? d.error);
  };
  const S = (method, params = {}) =>
    Promise.race([
      new Promise((r) => {
        w[++n] = r;
        ws.send(JSON.stringify({ id: n, method, params }));
      }),
      zz(5000),
    ]);
  await S('Runtime.enable');
  const ev = async (e) => (await S('Runtime.evaluate', { expression: e, returnByValue: true }))?.result?.value;
  const shot = async (name) =>
    fs.writeFileSync(require('../paths').shot(name), Buffer.from((await S('Page.captureScreenshot')).data, 'base64'));
  const at = (s) =>
    ev(
      `(()=>{const v=e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&r.x<innerWidth&&r.x>=0&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)&&(e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))};const e=[...document.querySelectorAll('[aria-label]')].filter(e=>e.getAttribute('aria-label')===${JSON.stringify(s)}&&v(e)).concat([...document.querySelectorAll('div[dir=auto]')].filter(e=>e.textContent.trim()===${JSON.stringify(s)}&&v(e))).pop();if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    );
  const click = async (s, wait = 600) => {
    const b = await at(s);
    if (!b) {
      console.log(
        'NOT FOUND',
        s,
        (await ev('location.pathname+" | "+document.body.innerText')).replace(/\s+/g, ' ').slice(0, 160),
      );
      return false;
    }
    for (const type of ['mousePressed', 'mouseReleased'])
      await S('Input.dispatchMouseEvent', { type, ...b, button: 'left', clickCount: 1 });
    await zz(wait);
    return true;
  };
  const text = () => ev('document.body.innerText');
  const go = async (u) => {
    await S('Page.navigate', { url: 'http://localhost:9514' + u });
    await zz(3500);
  };
  const say = (w) => console.log(w, JSON.stringify(profiles.map((p) => [p.name, p.color, p.kids, p.servicesFrom])));
  await S('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: false });
  await go('/settings');
  await go('/link?code=ABCD-EFGH');
  console.log('asks to sign in first', !(await text()).includes('BRAVIA'));
  await shot('link0');
  const type = async (i, v) => {
    await ev(`document.querySelectorAll('input')[${i}].focus()`);
    await S('Input.insertText', { text: v });
  };
  await type(0, 'sam');
  await type(1, 'password');
  for (const t of ['keyDown', 'keyUp'])
    await S('Input.dispatchKeyEvent', {
      type: t,
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      text: t === 'keyDown' ? '\r' : undefined,
    });
  await zz(3000);
  console.log('then the TV', (await text()).includes('Sign in to Sony BRAVIA?'), await ev('location.pathname'), global.asked);
  await shot('link1');
  await click('Sign in TV', 1200);
  console.log('approved', global.appr, (await text()).includes('Sony BRAVIA is signed in'));
  await shot('link2');
  await S('Browser.close');
  p.kill();
  process.exit();
})();
