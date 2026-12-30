// Keep on server: the real server against a fake TMDB, indexer and InfiniDysk, saving to a temporary folder.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  http2 = require('http2'),
  crypto = require('crypto'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'ks')),
  M = D + '/movies',
  T = D + '/tv';
fs.mkdirSync(M);
fs.mkdirSync(T + '/The Show (2024)/Season 01', { recursive: true });
const mineAlready = T + '/The Show (2024)/Season 01/The.Show.S01E01.720p.mkv';
fs.writeFileSync(mineAlready, 'from sonarr');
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
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 700));
};
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let eps = [
  [1, -20],
  [2, -13],
  [3, -6],
  [4, 3],
];
const t2 = http2.createServer();
t2.on('stream', (st, h) => {
  st.on('error', () => {});
  const p = h[':path'].split('?')[0];
  const o =
    p === '/3/tv/7'
      ? {
          name: 'The Show',
          first_air_date: '2024-01-01',
          poster_path: '/p.jpg',
          external_ids: { tvdb_id: 77, imdb_id: 'tt7' },
          seasons: [{ season_number: 0 }, { season_number: 1 }],
        }
      : p === '/3/tv/7/season/1'
        ? {
            episodes: eps.map(([n, d]) => ({
              episode_number: n,
              name: n === 2 ? 'What: Now?' : 'Part ' + n,
              air_date: day(d),
              runtime: 45,
            })),
          }
        : { title: 'Film: The Return', release_date: '2024-05-05', runtime: 100, external_ids: { imdb_id: 'tt9' } };
  st.respond({ ':status': 200, 'content-type': 'application/json' });
  st.end(JSON.stringify(o));
});
t2.listen(9481);
const N = 3e6,
  body = (t) => {
    const b = crypto.createHash('sha256').update(t).digest();
    return Buffer.concat(Array(Math.ceil(N / 32)).fill(b)).subarray(0, N);
  };
const rel = (q) => {
  const s = q.get('season'),
    e = q.get('ep');
  if (q.get('t') === 'movie')
    return [
      ['Film.The.Return.2024.2160p.WEB-DL.HEVC-BIG', 40e9],
      ['Film.The.Return.2024.1080p.WEB-DL.H.264-OK', 5e9],
      ['Film.The.Return.2024.CAM.x264-NO', 1e9],
    ];
  const n = `The.Show.S0${s}E0${e}.1080p.WEB-DL.H.264`;
  return e === '3'
    ? [
        [n + '-HOLE', 3e9],
        [n + '-FINE', 2e9],
      ]
    : [[n + '-A', 2e9]];
};
const hist = [];
let id = 0,
  flaky = 1,
  huge = false,
  reads = [];
const asked = [];
http
  .createServer((q, r) => {
    const ch = [];
    q.on('data', (d) => ch.push(d)).on('end', () => {
      const b = Buffer.concat(ch).toString('latin1'),
        u = new URL(q.url, 'http://x'),
        p = decodeURIComponent(u.pathname);
      const j = (o) => {
        r.writeHead(200, { 'content-type': 'application/json' });
        r.end(JSON.stringify(o));
      };
      if (p === '/api') {
        asked.push(u.search);
        return r.end(
          `<rss><channel>${rel(u.searchParams)
            .map(
              ([t, s]) =>
                `<item><title>${t}</title><guid>${t}</guid><link>http://127.0.0.1:9482/get/${t}?apikey=KEY1</link><newznab:attr name="size" value="${s}"/></item>`,
            )
            .join('')}</channel></rss>`,
        );
      }
      if (p.startsWith('/get/')) return r.end('<nzb>' + p.slice(5) + '</nzb>');
      if (p === '/api/v1/queue' && q.method === 'POST') {
        const t = /<nzb>(.*?)<\/nzb>/.exec(b)[1],
          n = String(++id);
        hist.unshift({ id: n, name: t, status: 'completed', path: '/content/uncategorized/' + t });
        return j({ id: n });
      }
      if (p === '/api/v1/queue') return j([]);
      if (p === '/api/v1/history') return j(hist);
      if (p === '/api/v1/files') {
        const f = u.searchParams.get('path'),
          t = f.split('/').pop();
        return j({
          entries:
            t === 'uncategorized' ? [] : [{ name: t + '.mkv', path: f + '/' + t + '.mkv', kind: 'file', size: huge ? 9e17 : N }],
        });
      }
      if (p === '/api/v1/links') return j({ url: '/v/' + JSON.parse(b).path.split('/').pop() });
      if (p.startsWith('/v/')) {
        const t = p.slice(3).replace('.mkv', ''),
          all = body(t),
          m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''),
          from = m ? +m[1] : 0;
        reads.push([t, from]);
        r.writeHead(m ? 206 : 200, { 'content-length': N - from });
        if (t.endsWith('HOLE')) {
          if (from < 1.5e6) r.write(all.subarray(from, 1.5e6));
          return setTimeout(() => r.destroy(), 60);
        }
        if (t.includes('E02') && flaky-- > 0) {
          r.write(all.subarray(from, from + 2e6));
          return setTimeout(() => r.destroy(), 100);
        }
        return r.end(all.subarray(from));
      }
      j({});
    });
  })
  .listen(9482);
const P = 'http://127.0.0.1:9483';
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9483',
    WALKERLAB_DATA_DIR: D + '/data',
    WALKERLAB_ADMIN_USERNAME: 'boss',
    WALKERLAB_ADMIN_PASSWORD: 'password1',
    WALKERFLIX_MOVIES_DIR: M,
    WALKERFLIX_TV_DIR: T,
    WALKERFLIX_KEEP_FREE_GB: '0.001',
    WALKERFLIX_KEEP_WAIT_MS: '40',
    WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9481',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
const zz = (ms) => new Promise((r) => setTimeout(r, ms)),
  end = (c) => {
    srv.kill();
    process.exit(c);
  };
setTimeout(() => {
  console.log('timeout', log.slice(-600));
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
const caps = { maxHeight: 2160, hevc: true, audio: {} };
const play = async (c, e, o = {}) => {
  const { j } = await c('POST', '/api/play/default/start', {
    target: { type: 'tv', title: 'The Show', tvdbId: 77, season: 1, episode: e },
    caps,
    runtimeMinutes: 45,
    ...o,
  });
  for (let i = 0; i < 100; i++) {
    const v = (await c('GET', '/api/play/default/start/' + j.id)).j;
    if (v.done) return v;
    await zz(40);
  }
};
(async () => {
  while (!log.includes('listening')) await zz(50);
  const tok = await login('boss', 'password1'),
    A = call(tok);
  for (const s of ['indexer1', 'infinidysk'])
    await A('PUT', '/api/config/default/' + s, { baseUrl: 'http://127.0.0.1:9482', apiKey: 'KEY1' });
  await A('PUT', '/api/config/default/tmdb', { baseUrl: 'https://api.themoviedb.org', apiKey: 'K' });
  await A('POST', '/api/auth/users', { username: 'kid', password: 'password2', shared: true, limits: { maxHeight: 720 } });
  await A('POST', '/api/auth/users', { username: 'own', password: 'password3' });
  const kt = await login('kid', 'password2'),
    K = call(kt),
    ot = await login('own', 'password3');
  let r = await A('GET', '/api/keep');
  ok('drive found', r.j.ready?.tv && r.j.ready.movie && r.j.free > 0, r);
  ok(
    'only the admin chooses',
    (await K('PUT', '/api/keep/tv:7', { title: 'x', all: true })).s === 403 &&
      (await K('GET', '/api/keep')).s === 403 &&
      (await K('DELETE', '/api/keep/tv:7')).s === 403,
  );
  r = await A('PUT', '/api/keep/tv:7', { title: 'The Show', seasons: [1] });
  ok('season marked', r.s === 200, r);
  const V = async () => (await A('GET', '/api/keep/tv:7')).j.title;
  let v;
  for (let i = 0; i < 250; i++) {
    v = await V();
    if (v.ready === 3) break;
    await zz(80);
  }
  ok(
    '3 out are here, the next is coming',
    v.ready === 3 && v.soon === 1 && v.items[3].state === 'soon' && v.items[3].airs === day(3),
    v,
  );
  const S = T + '/The Show (2024)/Season 01/';
  const E2 = S + 'The Show - S01E02 - What - Now.mkv',
    E3 = S + 'The Show - S01E03 - Part 3.mkv';
  ok(
    'what Sonarr had is used, not replaced',
    fs.readFileSync(mineAlready, 'utf8') === 'from sonarr' && v.items[0].mine === false && fs.readdirSync(S).length === 3,
    fs.readdirSync(S),
  );
  ok('named like Sonarr, in the folder that was there', fs.existsSync(E2) && fs.existsSync(E3), fs.readdirSync(S));
  ok(
    'cut off part way: carried on from there',
    fs.readFileSync(E2).equals(body('The.Show.S01E02.1080p.WEB-DL.H.264-A')) &&
      reads.some((x) => x[0].includes('E02') && x[1] > 0),
    reads,
  );
  ok(
    'one with a hole is dropped for the next',
    fs.readFileSync(E3).equals(body('The.Show.S01E03.1080p.WEB-DL.H.264-FINE')) &&
      !fs.readdirSync(S).some((f) => /partial/.test(f)),
  );
  r = (await A('GET', '/api/play/default/failed')).j;
  ok(
    'and remembered as bad',
    Object.keys(r).some((k) => k.includes('hole')),
    r,
  );
  let p = await play(A, 2);
  ok(
    'Play uses the kept one',
    p.stream?.path === 'disk:tv:7:1:2' &&
      p.stream.release.service === 'disk' &&
      p.stream.url === 'http://127.0.0.1:9/film' &&
      !JSON.stringify(p).includes(D.slice(-8)),
    p,
  );
  const f = (t, x, h = {}) =>
    fetch(P + '/api/stream/default/file?path=' + encodeURIComponent(x), { headers: { authorization: 'Bearer ' + t, ...h } });
  const whole = body('The.Show.S01E02.1080p.WEB-DL.H.264-A');
  let x = await f(tok, p.stream.path);
  ok('streams whole', Buffer.from(await x.arrayBuffer()).equals(whole));
  x = await f(tok, p.stream.path, { range: 'bytes=1000-1999' });
  ok(
    'and in parts',
    x.status === 206 &&
      x.headers.get('content-range') === `bytes 1000-1999/${N}` &&
      Buffer.from(await x.arrayBuffer()).equals(whole.subarray(1000, 2000)),
  );
  x = await f(tok, p.stream.path, { range: 'bytes=-500' });
  ok('from the end', (await x.arrayBuffer()).byteLength === 500);
  ok(
    'nothing else on the drive',
    (await f(tok, 'disk:../../etc/passwd')).status === 404 &&
      (await f(tok, 'disk:' + E2)).status === 404 &&
      (await f(tok, 'disk:tv:7:1:4')).status === 404,
  );
  ok('not for a separate account', (await f(ot, p.stream.path)).status === 404);
  ok('nor above a limit', (await f(kt, p.stream.path)).status === 403);
  r = await play(K, 2);
  ok('a limited one isn’t given it', !r.stream && /above what/.test(r.error), r);
  r = await play(A, 2, { release: p.stream.release, fallback: true });
  ok('carrying on uses it again', r.stream?.path === p.stream.path, r);
  await A('POST', '/api/play/default/failed', { release: p.stream.release, reason: 'x' });
  r = await play(A, 2, { release: p.stream.release, fallback: true });
  ok('wouldn’t play: streams instead', r.stream?.release.service === 'indexer1', r);
  await A('PUT', '/api/keep/movie:9', { title: 'Film', year: 2024, quality: 1080 });
  for (let i = 0; i < 100; i++) {
    v = (await A('GET', '/api/keep/movie:9')).j.title;
    if (v.ready) break;
    await zz(80);
  }
  const film = M + '/Film - The Return (2024)/Film - The Return 2024.mkv';
  ok(
    'film: 1080p, not the 4K or the cam',
    v.ready === 1 && fs.existsSync(film) && fs.readFileSync(film).equals(body('Film.The.Return.2024.1080p.WEB-DL.H.264-OK')),
    [v, fs.readdirSync(M)],
  );
  fs.rmSync(E2);
  await A('POST', '/api/keep/tv:7/retry');
  for (let i = 0; i < 100 && !fs.existsSync(E2); i++) await zz(60);
  ok('deleted by hand: fetched again', fs.existsSync(E2));
  eps.push([5, 0]);
  huge = true;
  await zz(300);
  /* the season list is remembered for ten minutes, so ask for it afresh */ await A('PUT', '/api/keep/movie:10', {
    title: 'Other',
  });
  for (let i = 0; i < 60; i++) {
    v = (await A('GET', '/api/keep/movie:10')).j.title;
    if (v.items[0]?.reason || v.ready) break;
    await zz(80);
  }
  ok('no room: says so, saves nothing', /Not enough space/.test(v.items[0].reason) || v.ready === 1, v);
  r = await A('DELETE', '/api/keep/tv:7?files=1');
  ok(
    'deletes its own files only',
    r.s === 200 && !fs.existsSync(E2) && !fs.existsSync(E3) && fs.existsSync(mineAlready) && (await V()) === null,
    fs.readdirSync(S),
  );
  await A('DELETE', '/api/keep/movie:9?files=1');
  ok('and the empty folder', !fs.existsSync(path.dirname(film)) && fs.existsSync(M));
  const raw = fs.readFileSync(D + '/data/kept.enc.json', 'utf8');
  ok('list is encrypted', !raw.includes('Show'));
  await A('DELETE', '/api/keep/movie:10');
  fs.rmSync(M, { recursive: true });
  r = await A('PUT', '/api/keep/movie:9', { title: 'Film' });
  ok('no media folder: says so', r.s === 409 && /media folder/.test(r.j.error), r);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  if (bad) console.log(log.slice(-1500));
  end(bad ? 1 : 0);
})();
