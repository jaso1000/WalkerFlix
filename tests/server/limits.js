// An account the admin limits: the real server, a fake InfiniDysk and indexer.
const LAN = Object.values(require('os').networkInterfaces())
  .flat()
  .find((i) => i.family === 'IPv4' && !i.internal).address;
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'lt'));
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 500));
};
const items = [
  ['Film.2024.2160p.UHD.BluRay.Remux.HEVC-A', 60e9],
  ['Film.2024.1080p.BluRay.Remux.AVC-B', 30e9],
  ['Film.2024.1080p.WEB-DL.H.264-C', 6e9],
  ['Film.2024.720p.WEB-DL.H.264-D', 2e9],
].map(([t, s]) => ({ t, s }));
const hist = [];
let id = 0,
  dyskCalls = [];
const xml = () =>
  `<?xml version="1.0"?><rss><channel>${items.map((i) => `<item><title>${i.t}</title><guid>${i.t}</guid><link>http://127.0.0.1:9472/get/${i.t}?apikey=KEY1</link><enclosure url="http://127.0.0.1:9472/get/${i.t}?apikey=KEY1" length="${i.s}" type="application/x-nzb"/><newznab:attr name="size" value="${i.s}"/></item>`).join('')}</channel></rss>`;
http
  .createServer((q, r) => {
    const ch = [];
    q.on('data', (d) => ch.push(d)).on('end', () => {
      const b = Buffer.concat(ch).toString('latin1'),
        u = new URL(q.url, 'http://x');
      const j = (o) => {
        r.writeHead(200, { 'content-type': 'application/json' });
        r.end(JSON.stringify(o));
      };
      if (u.pathname === '/api') return r.end(xml());
      if (u.pathname.startsWith('/get/')) return r.end('<nzb>' + u.pathname.slice(5) + '</nzb>');
      dyskCalls.push(u.pathname);
      if (u.pathname === '/api/v1/queue' && q.method === 'POST') {
        const t = /<nzb>(.*?)<\/nzb>/.exec(b)[1],
          n = String(++id);
        hist.unshift({ id: n, name: t, status: 'completed', path: '/content/uncategorized/' + t });
        return j({ id: n });
      }
      if (u.pathname === '/api/v1/queue') return j([]);
      if (u.pathname === '/api/v1/history') return j(hist);
      if (u.pathname === '/api/v1/files') {
        const p = u.searchParams.get('path'),
          t = p.split('/').pop();
        return j({
          entries:
            t === 'uncategorized'
              ? []
              : [{ name: t + '.mkv', path: p + '/' + t + '.mkv', kind: 'file', size: items.find((i) => i.t === t)?.s ?? 5e9 }],
        });
      }
      if (u.pathname === '/api/v1/links') return j({ url: '/v/film' });
      if (u.pathname === '/v/film') {
        const n = 6e6;
        r.writeHead(200, { 'content-length': n, 'content-type': 'video/x-matroska' });
        return r.end(Buffer.alloc(n));
      }
      j({});
    });
  })
  .listen(9472);
const P = 'http://127.0.0.1:9473';
const caps = { maxHeight: 2160, hdr10: true, hevc: true, av1: true, audio: { trueHd: true, dts: true } };
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9473',
    WALKERLAB_DATA_DIR: D,
    WALKERLAB_ADMIN_USERNAME: 'boss',
    WALKERLAB_ADMIN_PASSWORD: 'password1',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
const end = (c) => {
  srv.kill();
  process.exit(c);
};
setTimeout(() => {
  console.log('timeout');
  end(1);
}, 70000);
const call = (tok) => async (m, p, b) => {
  const r = await fetch(P + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
    body: b ? JSON.stringify(b) : undefined,
  });
  const t = await r.text();
  let j;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, j };
};
const login = async (u, p) => (await call()('POST', '/api/auth/login', { username: u, password: p })).j.sessionId;
const play = async (c, o = {}) => {
  const { j } = await c('POST', '/api/play/default/start', {
    target: { type: 'movie', title: 'Film', year: 2024, imdbId: 'tt1' },
    caps,
    runtimeMinutes: 120,
    ...o,
  });
  for (let i = 0; i < 100; i++) {
    const v = (await c('GET', '/api/play/default/start/' + j.id)).j;
    if (v.done) return v;
    await zz(50);
  }
};
(async () => {
  await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('listening') && r()));
  const A = call(await login('boss', 'password1'));
  for (const s of ['indexer1', 'infinidysk'])
    await A('PUT', '/api/config/default/' + s, {
      baseUrl: 'http://' + (s === 'infinidysk' ? LAN : '127.0.0.1') + ':9472',
      apiKey: 'KEY1',
    });
  await A('PUT', '/api/config/default/tmdb', { baseUrl: '', apiKey: 'TMDBKEY' });
  let r = await A('POST', '/api/auth/users', {
    username: 'pat',
    password: 'password2',
    shared: true,
    limits: { maxHeight: 1080, maxMbps: 20, maxStreams: 1, x: 1 },
  });
  ok(
    'added with limits',
    r.s === 200 && r.j.shared && JSON.stringify(r.j.limits) === '{"maxHeight":1080,"maxMbps":20,"maxStreams":1}',
    r,
  );
  const uid = r.j.id;
  const tok = await login('pat', 'password2'),
    U = call(tok);
  r = await U('GET', '/api/auth/session');
  ok('told about its limits', r.j.shared === true && r.j.limits.maxHeight === 1080, r);
  r = await U('GET', '/api/config/default/infinidysk');
  ok('set up, without the address', r.j.isConfigured && !JSON.stringify(r.j).includes('9472'), r);
  r = await U('GET', '/api/config/default/infinidysk/unredacted');
  ok('no keys', r.j === null, r);
  for (const m of ['PUT', 'DELETE'])
    ok(m + ' refused', (await U(m, '/api/config/default/infinidysk', { baseUrl: 'x' })).s === 403);
  r = await U('POST', '/api/proxy/default/infinidysk', { path: '/api/v1/files' });
  ok('InfiniDysk itself refused', r.s === 403, r);
  ok(
    'also with an override',
    (await U('POST', '/api/proxy/default/infinidysk', { path: '/x', configOverride: { baseUrl: 'http://127.0.0.1:9472' } })).s ===
      403,
  );
  ok('indexer test refused', (await U('POST', '/api/play/default/test-indexer', { service: 'indexer1' })).s === 403);
  for (const [m, p] of [
    ['GET', '/api/auth/users'],
    ['POST', '/api/auth/users'],
    ['PATCH', '/api/auth/users/' + uid],
  ])
    ok(m + ' users refused', (await U(m, p, m === 'GET' ? undefined : { limits: {} })).s === 403);
  let a = await play(A);
  ok('admin still gets the best, directly', a.stream?.release.title === items[0].t && a.stream.url.includes(':9472/'), a);
  let u = await play(U);
  ok(
    'limited: the best that fits, through the server',
    u.stream?.release.title === items[2].t && u.stream.url === 'http://127.0.0.1:9/film',
    u,
  );
  r = await U('POST', '/api/play/default/releases', {
    target: { type: 'movie', title: 'Film', year: 2024 },
    caps,
    runtimeMinutes: 120,
  });
  ok('Choose release has only those', r.j.releases?.length === 2 && !JSON.stringify(r.j).includes('KEY1'), r);
  const big = a.stream.release;
  u = await play(U, { release: big });
  ok('a bigger one by hand is refused', /above what this account/.test(u.error), u);
  u = await play(U, { release: big, fallback: true });
  ok('left over from before: plays another', u.stream?.release.title === items[2].t, u);
  {
    const all = [...items];
    u = await play(U, { converts: true });
    ok('converts: still the best that fits', u.stream?.release.title === items[2].t && !u.stream.convert, u);
    r = await U('POST', '/api/play/default/releases', {
      target: { type: 'movie', title: 'Film', year: 2024 },
      caps,
      runtimeMinutes: 120,
      converts: true,
    });
    ok(
      'converts: Choose release has all, those that fit first',
      r.j.releases?.length === 4 &&
        r.j.releases[0].release.title === items[2].t &&
        r.j.releases.slice(2).every((z) => /Converted on the server/.test(z.notes[0])) &&
        !JSON.stringify(r.j).includes('KEY1'),
      r,
    );
    u = await play(U, { release: big, converts: true });
    ok(
      'converts: a bigger one by hand is converted',
      u.stream?.convert === true && u.stream.release.title === all[0].t && u.stream.url === 'http://127.0.0.1:9/film',
      u,
    );
    items.splice(0, 4, all[0], all[1]);
    u = await play(U);
    ok('nothing fits, older app: says so', /above what this account/.test(u.error), u);
    u = await play(U, { converts: true });
    ok('nothing fits: converted, from the 1080p one', u.stream?.convert === true && u.stream.release.title === all[1].t, u);
    u = await play(A, { converts: true });
    ok('admin: never converted', u.stream?.release.title === all[0].t && !u.stream.convert, u);
    items.splice(0, 2, ...all);
  }
  const f = (c, p, q = '') =>
    fetch(P + '/api/stream/default/file?path=' + encodeURIComponent(p) + q, { headers: { authorization: 'Bearer ' + c } });
  const good = '/content/uncategorized/' + items[2].t + '/x.mkv';
  ok('4K file refused', (await f(tok, '/content/uncategorized/' + items[0].t + '/x.mkv')).status === 403);
  ok('rest of InfiniDysk refused', (await f(tok, '/content/tv/Show/x.mkv')).status === 403);
  ok('no way round it', (await f(tok, '/content/uncategorized/../tv/x.mkv')).status === 403);
  let t = Date.now();
  let x = await f(tok, good);
  let n = 0;
  const rd = x.body.getReader();
  const tok2 = await login('pat', 'password2');
  const y = await f(tok2, good);
  ok('second device refused', y.status === 429 && /one device at a time/.test((await y.json()).error));
  ok(
    'same device again is fine',
    await (async () => {
      const z = await f(tok, good);
      await z.body.cancel();
      return z.status === 200;
    })(),
  );
  ok(
    'saving isn’t watching',
    await (async () => {
      const z = await f(tok2, good, '&save=1');
      await z.body.cancel();
      return z.status === 200;
    })(),
  );
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    n += value.length;
  }
  ok('all of it arrives', n === 6e6, n);
  await A('PATCH', '/api/auth/users/' + uid, { limits: { maxMbps: 4, maxStreams: 3 } });
  r = (await A('GET', '/api/auth/users')).j.find((z) => z.id === uid);
  ok('limits changed, sharing kept', r.shared && !r.limits.maxHeight && r.limits.maxMbps === 4, r);
  t = Date.now();
  x = await f(tok2, good);
  await x.arrayBuffer();
  t = (Date.now() - t) / 1000;
  ok('held to 4 Mbps (12 s less the head start)', t > 6.5 && t < 10, t);
  const at = Date.now();
  x = await fetch(P + '/api/stream/default/file?path=' + encodeURIComponent(good), {
    headers: { authorization: 'Bearer ' + (await login('boss', 'password1')) },
  });
  await x.arrayBuffer();
  ok('admin isn’t held back', Date.now() - at < 1500);
  await A('PATCH', '/api/auth/users/' + uid, { password: 'newpassword' });
  ok('new password signs it out', (await U('GET', '/api/profiles')).s === 401 && !!(await login('pat', 'newpassword')));
  r = await A('POST', '/api/auth/users', { username: 'own', password: 'password3' });
  const O = call(await login('own', 'password3'));
  ok(
    'not shared: nothing set up, as before',
    (await O('GET', '/api/config/default/infinidysk')).j.isConfigured === false && /set up/.test((await play(O)).error),
  );
  const boss = (await A('GET', '/api/auth/users')).j.find((z) => z.role === 'admin').id;
  ok('admin can’t be limited', (await A('PATCH', '/api/auth/users/' + boss, { limits: { maxHeight: 720 } })).s === 400);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
