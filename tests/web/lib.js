// Headless Edge on the exported web app against a fake server. h(u, q, body, json, r) may answer an /api call (return true).
const { spawn } = require('child_process'),
  fs = require('fs'),
  http = require('http'),
  path = require('path');
module.exports = async ({ port, h, size = [390, 844], run, args = [], file }) => {
  const OUT = require('../paths').WEB,
    zz = (ms) => new Promise((r) => setTimeout(r, ms));
  let bad = 0;
  // Held to the server's page policy, which only reports in real life (server/src/csp.ts).
  const policy = require('../../server/src/csp.ts').contentPolicy(OUT);
  const srv = http.createServer((q, r) => {
    const ch = [];
    q.on('data', (d) => ch.push(d)).on('end', () => {
      const b = Buffer.concat(ch).toString();
      const u = q.url.split('?')[0],
        j = (o, s = 200) => {
          r.writeHead(s, { 'content-type': 'application/json' });
          r.end(JSON.stringify(o));
        };
      if (u === '/api/csp') {
        bad++;
        const c = JSON.parse(b)['csp-report'];
        console.log('FAIL not in the page policy:', c['effective-directive'], c['blocked-uri'], c['source-file'] ?? '');
        return r.writeHead(204).end();
      }
      if (u.startsWith('/api/')) {
        if (h && h(u, q, b, j, r)) return;
        if (u === '/api/admin')
          return j({
            watching: [],
            kept: { ready: true, free: 9e10, size: 1e12, titles: 0, saving: 0, stuck: 0 },
            accounts: 2,
            devices: [],
          });
        if (u === '/api/profiles/active') return j({ id: 'default' });
        if (u === '/api/profiles') return j([{ id: 'default', name: 'Jamie' }]);
        if (u.startsWith('/api/watch/')) return j({ list: [], progress: {} });
        if (u === '/api/auth/session') return j({ state: 'authenticated', username: 'sam', role: 'admin' });
        if (u.startsWith('/api/config/')) return j({ isConfigured: true, baseUrl: 'http://10.0.0.2', hasApiKey: true });
        if (u.startsWith('/api/tab-order/')) return j({ order: ['library', 'shows', 'movies', 'infinidysk'] });
        if (/proxy.*tmdb$/.test(u)) return j({ results: [], genres: [] });
        return j({});
      }
      let f = path.join(OUT, decodeURIComponent(u));
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = fs.existsSync(f + '.html') ? f + '.html' : OUT + '/index.html';
      f = file?.(q.url) ?? f;
      r.setHeader(
        'content-type',
        { '.js': 'text/javascript', '.html': 'text/html', '.ttf': 'font/ttf', '.css': 'text/css', '.json': 'application/json' }[
          path.extname(f)
        ] ?? 'application/octet-stream',
      );
      r.setHeader('content-security-policy', policy);
      r.end(fs.readFileSync(f));
    });
  });
  srv.listen(port);
  const p = spawn(
    require('../paths').browser(),
    [
      '--headless=new',
      `--remote-debugging-port=${port + 1}`,
      '--no-first-run',
      '--user-data-dir=' + require('../paths').temp('browser'),
      ...args,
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
      t = (await (await fetch(`http://127.0.0.1:${port + 1}/json`)).json()).find((x) => x.type === 'page');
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
      zz(15000),
    ]);
  await S('Runtime.enable');
  await S('Page.enable');
  // SLOW=6 makes the browser six times slower, like a busy machine.
  if (process.env.SLOW) await S('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SLOW) });
  const view = (width, height) =>
    S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
  await view(...size);
  const ev = async (e) => {
    const r = await S('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true });
    if (r?.exceptionDetails) console.log('EVAL', r.exceptionDetails.exception?.description);
    return r?.result?.value;
  };
  const text = () => ev('document.body.innerText');
  const at = (s) =>
    ev(
      `(()=>{const v=e=>{const r=e.getBoundingClientRect();if(!r.width||!r.height)return false;const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return h&&e.contains(h)};const q=()=>[...document.querySelectorAll('[aria-label],div[dir=auto],button,input')].filter(e=>(e.getAttribute('aria-label')??e.textContent).trim()===${JSON.stringify(s)}||(e.getAttribute('dir')&&e.textContent.trim()===${JSON.stringify(s)}));let e=q().filter(v).pop();if(!e){const x=q().pop();x?.scrollIntoView({block:'center'});e=q().filter(v).pop();}if(!e)return null;const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    );
  const click = async (s, wait = 500) => {
    let b;
    for (let i = 0; i < 12 && !(b = await at(s)); i++) await zz(200);
    // An answer that's just come in may still be moving it: press once it stays put.
    for (let i = 0; i < 10 && b; i++) {
      await zz(50);
      const now = await at(s);
      if (now && now.x === b.x && now.y === b.y) break;
      b = now ?? b;
    }
    if (!b) {
      bad++;
      console.log('NOT FOUND', s, '|', ((await text()) ?? '').replace(/\s+/g, ' ').slice(0, 300));
      return false;
    }
    for (const type of ['mousePressed', 'mouseReleased'])
      await S('Input.dispatchMouseEvent', { type, ...b, button: 'left', clickCount: 1 });
    await zz(wait);
    return true;
  };
  const see = async (s, ms = 4000) => {
    for (let i = 0; i < ms / 200; i++) {
      if (((await text()) ?? '').includes(s)) return true;
      await zz(200);
    }
    bad++;
    console.log('NOT SEEN', s, '|', ((await text()) ?? '').replace(/\s+/g, ' ').slice(0, 400));
    return false;
  };
  const type = async (s) => {
    await S('Input.insertText', { text: s });
    await zz(150);
  };
  const shot = async (name) =>
    fs.writeFileSync(require('../paths').shot(name), Buffer.from((await S('Page.captureScreenshot')).data, 'base64'));
  const go = async (u, wait = 1500) => {
    await S('Page.navigate', { url: `http://localhost:${port}${u}` });
    await zz(wait);
  };
  const ok = (n, c, x = '') => {
    if (!c) bad++;
    console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 400));
  };
  try {
    await run({ srv, S, ev, text, click, see, type, shot, go, ok, zz, view });
  } catch (e) {
    bad++;
    console.log(e);
  }
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  p.kill();
  process.exit(bad ? 1 : 0);
};
