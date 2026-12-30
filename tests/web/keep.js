// Keep on server, from a title's page.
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
        if (u === '/api/profiles/active') return j({ id: 'default' });
        if (u === '/api/profiles') {
          if (q.method === 'PUT') profiles = JSON.parse(b);
          return j(profiles);
        }
        if (u.startsWith('/api/player-prefs/')) {
          if (q.method === 'PUT') (global.puts ??= []).push(JSON.parse(b));
          return setTimeout(() => j({ prefs: global.pp }), 700);
        }
        if (u.endsWith('/failed') && q.method === 'POST') {
          global.rep = JSON.parse(b);
          return j({ ok: true });
        }
        if (u.endsWith('/probe'))
          return j({
            duration: 1500,
            bitrate: 8e6,
            video: { codec: 'hevc', width: 3840, height: 2160, hdr: true },
            audio: [{ index: 0, codec: 'truehd', language: 'eng', channels: 8 }],
            subs: [],
            chapters: [],
            gpu: false,
          });
        if (/hls|transcode|convert|segment/.test(u)) {
          r.writeHead(500);
          return r.end('{}');
        }
        if (u.endsWith('/releases'))
          return j({
            errors: [],
            releases: [1, 2, 3].map((i) => ({
              release: {
                service: 'indexer1',
                indexerName: 'x',
                title: `Title.0.S02E03.1080p.WEB-DL.H.264-GRP${i}`,
                size: 3e9 - i * 1e8,
                link: 'l' + i,
                guid: 'g' + i,
                pubDate: now - 9e8,
              },
              problems: [],
              notes: [],
              mbps: 9,
              failed: i === 1 && 'keep' === 'keep' ? { reason: 'Missing pieces', at: now - 3 * 864e5 } : undefined,
            })),
          });
        if (u.endsWith('/search'))
          return j(
            [1, 2, 3].map((i) => ({
              service: 'indexer1',
              indexerName: 'x',
              title: `Title.0.S02E03.1080p.WEB-DL.H.264-GRP${i}`,
              size: 3e9 - i * 1e8,
              link: 'l' + i,
              guid: 'g' + i,
              pubDate: now - 9e8,
            })),
          );
        if (u.endsWith('/failed'))
          return j({ 'title.0.s02e03.1080p.web-dl.h.264-grp1|2900': { reason: 'Missing pieces', at: now - 3 * 864e5 } });
        if (u.endsWith('/start')) {
          (global.starts ??= []).push(JSON.parse(b));
          global.polls = 0;
          return j({ id: 'job1' });
        }
        if (u.endsWith('/start/job1')) {
          if (q.method === 'DELETE') {
            global.deleted = true;
            return j({ ok: true });
          }
          if (global.starts.length > 2)
            return j({
              step: 'linking',
              attempt: 1,
              title: 'x',
              stream: {
                url: 'http://127.0.0.1:1/x',
                fileName: 'x.mkv',
                size: 3e9,
                path: '/x.mkv',
                release: { service: 'indexer1', title: 'Title.0.S02E03', size: 3e9, link: 'l', indexerName: 'x', guid: 'g' },
              },
            });
          if (global.starts.length > 1) return j({ step: 'importing', attempt: 2, total: 9, title: 'Again' });
          if (++global.polls === 2) {
            r.writeHead(502);
            return r.end('x');
          }
          return j(
            global.polls < 5
              ? { step: 'importing', attempt: 4, total: 23, title: 'Some.Release' }
              : { error: 'Tried 23 releases and none worked:\n23 × Missing pieces', done: true },
          );
        }
        if (u.startsWith('/api/watch/'))
          return j({
            list,
            progress: {
              'tv:100:2:3': {
                tmdbId: 100,
                type: 'tv',
                title: 'Title 0',
                poster: svg(0),
                season: 2,
                episode: 3,
                position: 300,
                duration: 1500,
                watched: false,
                updatedAt: now,
              },
            },
          });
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
  .listen(9528);
(async () => {
  const p = spawn(
    require('../paths').browser(),
    [
      '--headless=new',
      '--remote-debugging-port=9529',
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
      t = (await (await fetch('http://127.0.0.1:9529/json')).json()).find((x) => x.type === 'page');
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
    await S('Page.navigate', { url: 'http://localhost:9528' + u });
    await zz(3500);
  };
  const row = async () => {
    const t = (await text())
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
    return t.filter((x) => /^(Off|Foreign parts only|On \(.*\))$/.test(x)).join(' | ');
  };
  await S('Emulation.setDeviceMetricsOverride', { width: 900, height: 1200, deviceScaleFactor: 1, mobile: false });
  await go('/');
  const b = await at('Title 0');
  console.log('card', !!b);
  await S('Input.dispatchMouseEvent', { type: 'mousePressed', ...b, button: 'left', clickCount: 1 });
  await zz(900);
  await S('Input.dispatchMouseEvent', { type: 'mouseReleased', ...b, button: 'left', clickCount: 1 });
  await zz(500);
  await shot('choose');
  console.log('menu', (await text()).includes('Episode details'));
  await click('Choose release', 2500);
  console.log(await ev('location.pathname'), (await text()).slice(0, 200));
  await shot('releases');
  console.log(
    'marked:',
    (await text())
      .split('\n')
      .filter((x) => /Didn’t work|Best for/.test(x))
      .join(' | '),
  );
  const row1 = await ev(
    `(()=>{const e=[...document.querySelectorAll('div[dir=auto]')].find(e=>/GRP2$/.test(e.textContent.trim()));const r=e.getBoundingClientRect();return{x:r.x+20,y:r.y+5}})()`,
  );
  for (const type of ['mousePressed', 'mouseReleased'])
    await S('Input.dispatchMouseEvent', { type, ...row1, button: 'left', clickCount: 1 });
  await zz(2200);
  console.log(
    'while trying:',
    (await text())
      .split('\n')
      .filter((x) => /Trying/.test(x))
      .join(''),
  );
  const s0 = global.starts[0];
  console.log(
    'asked:',
    s0.release?.title,
    'fallback',
    s0.fallback,
    'retry',
    s0.retry,
    !!s0.caps?.maxHeight,
    s0.target.season,
    s0.target.episode,
  );
  await zz(3000);
  console.log('gave up:', (await text()).includes('23 × Missing pieces'));
  await shot('keep-none');
  await click('Try again', 1500);
  console.log('again: retry', global.starts[1]?.retry, (await text()).includes('(2 of 9)'));
  await ev('history.back()');
  await zz(1500);
  console.log('left: cancelled', !!global.deleted);
  await go('/');
  const c = await at('Title 0');
  await S('Input.dispatchMouseEvent', { type: 'mousePressed', ...c, button: 'left', clickCount: 1 });
  await S('Input.dispatchMouseEvent', { type: 'mouseReleased', ...c, button: 'left', clickCount: 1 });
  await zz(1800);
  await ev(
    `(()=>{const x=document.createElement('style');x.textContent='video{background:linear-gradient(90deg,#fff,#dfe9f2)!important}';document.head.append(x)})()`,
  );
  await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 500 });
  await zz(400);
  console.log('player', await ev('location.pathname'));
  await shot('bright');
  for (let i = 0; i < 16 && !(await text()).includes('Try another release'); i++) await zz(1000);
  await shot('stopped');
  if (await click('Try another release', 1500))
    console.log(
      'reported',
      JSON.stringify(global.rep).slice(0, 160),
      'asked again',
      global.starts.length,
      global.starts.at(-1).release ?? 'none',
    );
  await S('Browser.close');
  p.kill();
  process.exit();
})();
