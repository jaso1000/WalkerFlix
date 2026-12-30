// Converting to fit a limit: the real server, a fake InfiniDysk and indexer.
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
  `<?xml version="1.0"?><rss><channel>${items.map((i) => `<item><title>${i.t}</title><guid>${i.t}</guid><link>http://127.0.0.1:9476/get/${i.t}?apikey=KEY1</link><enclosure url="http://127.0.0.1:9476/get/${i.t}?apikey=KEY1" length="${i.s}" type="application/x-nzb"/><newznab:attr name="size" value="${i.s}"/></item>`).join('')}</channel></rss>`;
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
  .listen(9476);
const P = 'http://127.0.0.1:9477';
const caps = { maxHeight: 2160, hdr10: true, hevc: true, av1: true, audio: { trueHd: true, dts: true } };
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9477',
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
    await A('PUT', '/api/config/default/' + s, { baseUrl: 'http://127.0.0.1:9476', apiKey: 'KEY1' });
  await A('PUT', '/api/config/default/tmdb', { baseUrl: '', apiKey: 'TMDBKEY' });
  const big = {
    service: 'indexer1',
    indexerName: 'x',
    title: items[0].t,
    size: items[0].s,
    link: 'http://127.0.0.1:9476/get/' + items[0].t + '?apikey=KEY1',
    guid: '',
  };
  const cell = { caps: { ...caps, maxHeight: 720 }, maxMbps: 5 };
  let a = await play(A, { release: big, fallback: true, ...cell });
  ok('without fit: carries on with last time’s', a.stream?.release.title === items[0].t, a);
  a = await play(A, { release: big, fallback: true, fit: true, ...cell });
  ok('fit: a smaller one instead', a.stream?.release.title === items[3].t, a);
  a = await play(A, { release: big, fit: true, ...cell });
  ok('fit: picked by hand still plays', a.stream?.release.title === items[0].t, a);
  a = await play(A, {
    release: { ...big, title: items[3].t, size: items[3].s, link: big.link.replace(items[0].t, items[3].t) },
    fallback: true,
    fit: true,
    ...cell,
  });
  ok('fit: last time’s is fine when it fits', a.stream?.release.title === items[3].t, a);
  let r = await A('PUT', '/api/player-prefs/default', { cellHeight: 720, cellMbps: -1, cellX: 1 });
  ok('settings saved', r.j.prefs?.cellHeight === 720 && r.j.prefs.cellMbps === -1 && !('cellX' in r.j.prefs), r);
  r = await A('PUT', '/api/player-prefs/default', { cellHeight: -2, cellMbps: 99999 });
  ok('silly ones ignored', r.j.prefs.cellHeight === 720 && r.j.prefs.cellMbps === -1, r);
  const tk = await login('boss', 'password1'),
    from = async (ip, h = { authorization: 'Bearer ' + tk }) => {
      const x = await fetch(P + '/api/where', { headers: { ...h, 'x-forwarded-for': ip } });
      return x.status === 200 ? (await x.json()).home : x.status;
    };
  ok(
    'where: home and away',
    (await from('192.168.1.50')) === true && (await from('1.2.3.4')) === false && (await from('1.2.3.4', {})) === 401,
  );
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
