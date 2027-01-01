// The stats page and its filters.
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
let profiles = [{ id: 'default', name: 'Sam' }];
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
        if (u === '/api/stats/access') return j({ profiles: global.acc ?? ['default'] });
        if (u === '/api/stats/viewers') {
          global.vw ??= [
            { key: 'u|jk', name: 'J&K', on: false },
            { key: 'u|ken', name: 'Kit', on: false },
          ];
          if (q.method === 'PUT') {
            const x = JSON.parse(b);
            global.vw.find((y) => y.key === x.key).on = x.on;
          }
          return j(global.vw);
        }
        if (u === '/api/stats') {
          (global.asked ??= []).push(q.url);
          return j(global.ST(new URL('http://x' + q.url).searchParams));
        }
        if (u === '/api/admin')
          return j({
            watching: [],
            kept: { ready: true, free: 9e10, size: 1e12, titles: 0, saving: 0, stuck: 0 },
            accounts: 2,
            devices: [],
          });
        if (u === '/api/profiles/active') return j({ id: 'default' });
        if (u === '/api/profiles') {
          if (q.method === 'PUT') profiles = JSON.parse(b);
          return j(profiles);
        }
        if (u.startsWith('/api/player-prefs/')) {
          if (q.method === 'PUT') (global.puts ??= []).push(JSON.parse(b));
          return setTimeout(() => j({ prefs: global.pp }), 700);
        }
        if (u.startsWith('/api/watch/')) return j({ list, progress: {} });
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
  .listen(9389);
(async () => {
  const p = spawn(
    require('../paths').browser(),
    [
      '--headless=new',
      '--remote-debugging-port=9379',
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
      t = (await (await fetch('http://127.0.0.1:9379/json')).json()).find((x) => x.type === 'page');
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
      console.log('NOT FOUND', s, (await ev('location.pathname+" | "+document.body.innerText')).slice(0, 400));
      return false;
    }
    for (const type of ['mousePressed', 'mouseReleased'])
      await S('Input.dispatchMouseEvent', { type, ...b, button: 'left', clickCount: 1 });
    await zz(wait);
    return true;
  };
  const text = () => ev('document.body.innerText');
  const go = async (u) => {
    await S('Page.navigate', { url: 'http://localhost:9389' + u });
    await zz(3500);
  };
  const names = ['The Long Way Round', 'Northern Lights', 'Quiet Harbour', 'Paper Kingdom', 'Last Train Home'];
  const V = (i, who, at) => ({
    who,
    type: i % 2 ? 'movie' : 'tv',
    id: i,
    title: names[i % 5],
    ...(i % 2 ? {} : { season: 2, episode: i }),
    poster: svg(i),
    start: at,
    end: at + 3e6,
    played: 600 + i * 400,
    percent: i % 3 ? 40 : 100,
    finished: i % 3 === 0,
    device: i % 2 ? 'Chrome on Windows' : 'TV app - Sony BRAVIA 4K',
    away: i % 4 === 1,
    quality: '4K',
  });
  const T = (type, l) =>
    l.map((name, i) => ({
      key: type ? `${type}:${i}` : `u|${i}`,
      name,
      seconds: Math.round(40000 / (i + 1)),
      plays: 9 - i,
      finished: 7 - i,
      last: Date.now() - 1e8,
      people: 1 + (i % 2),
      ...(type ? { type, id: i + 1, poster: svg(i) } : {}),
    }));
  global.ST = (p) => {
    const t = Date.now(),
      b = +p.get('before'),
      empty = p.get('days') === '7';
    return {
      now: empty ? [] : [{ ...V(2, 'Kit', t - 16e5), position: 1500, duration: 5400 }],
      people: [
        { key: 'u|0', name: 'Jamie (jamie)' },
        { key: 'u|1', name: 'Kit (jamie)' },
      ],
      accounts: [
        {
          key: 'u',
          name: 'jamie',
          people: [
            { key: 'u|0', name: 'Jamie' },
            { key: 'u|1', name: 'Kit' },
          ],
        },
        { key: 'v', name: 'lou', people: [{ key: 'v|0', name: 'Lou' }] },
      ],
      byAccount: p.get('who')
        ? []
        : [
            { key: 'u', name: 'jamie', seconds: 60000, plays: 16, finished: 1, people: 2, last: t },
            { key: 'v', name: 'lou', seconds: 9000, plays: 1, finished: 0, people: 1, last: t },
          ],
      dates: Array.from({ length: 9 }, (_, i) => ({ day: Math.floor((t + 660 * 6e4) / 864e5) - i, plays: i + 1 })),
      total: empty ? { plays: 0, seconds: 0, away: 0 } : { plays: 48, seconds: 151200, away: 12 },
      movies: T('movie', names),
      shows: T('tv', names.slice(1)),
      active: T('', ['Jamie', 'Kit']),
      devices: T('', ['TV app - Sony BRAVIA 4K', 'Chrome on Windows']),
      peak: { streams: empty ? 0 : 3, at: t },
      daily: Array.from({ length: 30 }, (_, i) => (i * 7919) % 9000),
      weekday: [500, 900, 300, 800, 2000, 4000, 3300],
      hour: Array.from({ length: 24 }, (_, i) => (i < 7 ? 0 : i * 100)),
      history: b
        ? [V(21, 'Jamie', b - 9e7)]
        : Array.from({ length: 12 }, (_, i) => V(i + 1, i % 2 ? 'Kit' : 'Jamie', t - (i + 1) * 2e7)),
      more: !b,
      storage: { viewings: 48, bytes: 39000, max: 20000, since: t },
    };
  };
  global.pp = null;
  await S('Emulation.setDeviceMetricsOverride', { width: 420, height: 2900, deviceScaleFactor: 1, mobile: false });
  await go('/settings/admin');
  for (let i = 0; i < 20 && !(await text()).includes('WATCHING NOW'); i++) await zz(200);
  await click('Who Can See Stats', 1200);
  await click('Kit', 700);
  console.log('turned on', JSON.stringify(global.vw));
  await shot('stats-access');
  await go('/settings/navigation');
  console.log('order', (await text()).includes('The first 5 show'), (await text()).includes('Stats'));
  global.acc = [];
  await go('/stats');
  console.log('not allowed: goes to', await ev('location.pathname'));
  await go('/settings/navigation');
  console.log('hidden', (await text()).includes('The first 4 show'), !(await text()).includes('Stats'));
  global.acc = undefined;
  await go('/library');
  await S('Emulation.setDeviceMetricsOverride', { width: 420, height: 800, deviceScaleFactor: 1, mobile: false });
  await zz(500);
  await shot('stats-bar');
  await S('Emulation.setDeviceMetricsOverride', { width: 420, height: 2900, deviceScaleFactor: 1, mobile: false });
  await go('/stats');
  const tx = await text();
  for (const x of [
    'WATCHING NOW',
    '25m of 1h 30m',
    '42h 0m',
    'MOST ACTIVE PEOPLE',
    'BY TIME OF DAY',
    'HISTORY',
    'Show more',
    '39 KB',
  ])
    console.log(tx.includes(x) ? 'ok  ' : 'MISSING', x);
  await shot('stats-phone');
  console.log('accounts', (await text()).includes('USAGE BY ACCOUNT'), (await text()).includes('1 profile watched'));
  await click('Who', 700);
  await shot('stats-pick');
  await click('lou', 900);
  console.log(
    'account',
    global.asked.at(-1),
    (await text()).includes('LOU, BY PROFILE'),
    !(await text()).includes('USAGE BY ACCOUNT'),
  );
  await shot('stats-account');
  await click('Who', 700);
  await click('Kit', 900);
  console.log('person', global.asked.at(-1));
  await click('7 days', 900);
  console.log((await text()).includes('Nothing watched in this time') ? 'ok   empty' : 'MISSING empty');
  await click('30 days', 900);
  await click('Day', 700);
  await shot('stats-pick');
  await click('Yesterday · 2 plays', 900);
  console.log('day', /day=\d+&/.test(global.asked.at(-1)), (await text()).includes('Yesterday'));
  await click('30 days', 900);
  console.log('day off', !global.asked.at(-1).includes('day='));
  await ev("document.querySelector('input').focus()");
  await S('Input.insertText', { text: 'northern' });
  await zz(1300);
  console.log('search', global.asked.at(-1));
  await shot('stats-search');
  await ev(`[...document.querySelectorAll('div')].filter(d=>d.textContent==='Show more').pop().scrollIntoView({block:'center'})`);
  await zz(300);
  await click('Show more', 900);
  console.log(
    'older',
    global.asked.some((a) => a.includes('before=')),
    !(await text()).includes('Show more'),
  );
  const sw = async (a, b) => {
    await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: a, y: 500 }] });
    for (let i = 1; i <= 6; i++) {
      await S('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a + ((b - a) * i) / 6, y: 502 }] });
      await zz(16);
    }
    await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await zz(900);
  };
  await S('Emulation.setTouchEmulationEnabled', { enabled: true });
  await go('/stats');
  const sel = () => ev("document.querySelector('[role=tab][aria-selected=true]')?.textContent");
  const b0 = await sel();
  await sw(350, 80);
  const b1 = await sel();
  await sw(80, 350);
  await sw(80, 350);
  const b2 = await sel();
  await sw(80, 350);
  console.log('swipe', b0, '->', b1, '->', b2, '-> end', await sel());
  await S('Emulation.setTouchEmulationEnabled', { enabled: false });
  await click('30 days', 700);
  await S('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1500, deviceScaleFactor: 1, mobile: false });
  await zz(800);
  await shot('stats-desk');
  await S('Emulation.setDeviceMetricsOverride', { width: 1200, height: 1900, deviceScaleFactor: 1, mobile: false });
  await zz(800);
  await shot('stats-wide');
  profiles = [
    { id: 'default', name: 'Jamie' },
    { id: 'ken', name: 'Kit' },
  ];
  await ev('Object.keys(localStorage).filter(k=>/active/i.test(k)).join()').then((k) => console.log('active key', k));
  await S('Browser.close');
  p.kill();
  process.exit();
})();
