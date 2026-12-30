// Keep on server: choosing the release. The real server against a fake TMDB, indexer and InfiniDysk, saving to a temporary folder.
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
t2.listen(9484);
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
  if (!e)
    return [
      ['The.Show.S0' + s + '.1080p.WEB-DL.H.264-PACK', 9e9],
      ['The.Show.S0' + s + 'E01.1080p.WEB-DL.H.264-ONE', 2e9],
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
                `<item><title>${t}</title><guid>${t}</guid><link>http://127.0.0.1:9485/get/${t}?apikey=KEY1</link><newznab:attr name="size" value="${s}"/></item>`,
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
        if (t.endsWith('PACK'))
          return j({
            entries: [1, 2, 3].map((n) => ({
              name: `The.Show.S01E0${n}.1080p.WEB-DL.H.264-PACK.mkv`,
              path: f + `/The.Show.S01E0${n}.1080p.WEB-DL.H.264-PACK.mkv`,
              kind: 'file',
              size: N,
            })),
          });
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
  .listen(9485);
const P = 'http://127.0.0.1:9486';
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9486',
    WALKERLAB_DATA_DIR: D + '/data',
    WALKERLAB_ADMIN_USERNAME: 'boss',
    WALKERLAB_ADMIN_PASSWORD: 'password1',
    WALKERFLIX_MOVIES_DIR: M,
    WALKERFLIX_TV_DIR: T,
    WALKERFLIX_KEEP_FREE_GB: '0.001',
    WALKERFLIX_KEEP_WAIT_MS: '40',
    WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9484',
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
    await A('PUT', '/api/config/default/' + s, { baseUrl: 'http://127.0.0.1:9485', apiKey: 'KEY1' });
  await A('PUT', '/api/config/default/tmdb', { baseUrl: 'https://api.themoviedb.org', apiKey: 'K' });
  await A('POST', '/api/auth/users', { username: 'kid', password: 'password2', shared: true });
  const K = call(await login('kid', 'password2'));
  const V = async (k) => (await A('GET', '/api/keep/' + k)).j.title,
    till = async (k, f) => {
      let v;
      for (let i = 0; i < 150; i++) {
        v = await V(k);
        if (v && f(v)) return v;
        await zz(80);
      }
      return v;
    };
  ok(
    'only the admin',
    (await K('POST', '/api/keep/movie:9/releases', {})).s === 403 &&
      (await K('POST', '/api/keep/movie:9/choose', { title: 'x' })).s === 403,
  );
  let r = await A('POST', '/api/keep/movie:9/releases', { title: 'Film' });
  const by = (r, x) => r.j.releases.find((q) => q.release.title.endsWith(x))?.release;
  ok('film: everything listed, no keys', r.j.releases?.length === 3 && !JSON.stringify(r.j).includes('KEY1'), r);
  const big = by(r, '-BIG'),
    small = by(r, '-OK');
  await A('POST', '/api/keep/movie:9/choose', { title: 'Film', year: 2024, release: big });
  let v = await till('movie:9', (v) => v.ready);
  const dir = M + '/Film - The Return (2024)';
  const film = () => {
    const f = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    return f.length === 1 && fs.readFileSync(dir + '/' + f[0]);
  };
  ok(
    'the 4K one chosen is the one saved',
    v?.ready === 1 && film() && film().equals(body(big.title)) && v.items[0].release.includes('BIG'),
    [v, fs.readdirSync(M)],
  );
  await A('POST', '/api/keep/movie:9/choose', { title: 'Film', year: 2024, release: small });
  v = await till('movie:9', (v) => v.ready && v.items[0].release?.includes('-OK'));
  ok('changed: swapped, one file left', v?.ready === 1 && film() && film().equals(body(small.title)), [v, fs.readdirSync(dir)]);
  r = await A('POST', '/api/keep/tv:7/releases', { title: 'The Show', season: 1, episode: 3 });
  const hole = by(r, 'HOLE');
  ok('episode: listed', !!hole, r);
  await A('POST', '/api/keep/tv:7/choose', { title: 'The Show', year: 2024, season: 1, episode: 3, release: hole });
  v = await till('tv:7', (v) => v.items.some((i) => i.stopped));
  const it = (v, n) => v?.items.find((i) => i.episode === n);
  ok(
    'a bad one says so and doesn’t swap itself',
    it(v, 3)?.stopped === true && !!it(v, 3).reason && it(v, 3).state === 'waiting',
    v,
  );
  ok('only that episode is kept', v?.items.length === 1 && v.episodes.join() === '1:3' && !v.seasons.length, v);
  await A('POST', '/api/keep/tv:7/choose', { title: 'The Show', year: 2024, season: 1, episode: 3 });
  v = await till('tv:7', (v) => v.ready === 1);
  const S = T + '/The Show (2024)/Season 01/',
    E3 = S + 'The Show - S01E03 - Part 3.mkv';
  ok(
    'let it choose: gets the good one',
    fs.existsSync(E3) && fs.readFileSync(E3).equals(body('The.Show.S01E03.1080p.WEB-DL.H.264-FINE')) && !it(v, 3).stopped,
    v,
  );
  r = await A('DELETE', '/api/keep/tv:7?season=1&episode=3&files=1');
  ok('stopped: file and entry gone', !fs.existsSync(E3) && (await V('tv:7')) === null && fs.existsSync(mineAlready), r);
  r = await A('POST', '/api/keep/tv:7/releases', { title: 'The Show', season: 1 });
  ok('season: only whole packs', r.j.releases?.length === 1 && /PACK/.test(r.j.releases[0].release.title), r);
  await A('POST', '/api/keep/tv:7/choose', { title: 'The Show', year: 2024, season: 1, release: r.j.releases[0]?.release });
  v = await till('tv:7', (v) => v.ready === 3);
  const E2 = S + 'The Show - S01E02 - What - Now.mkv';
  ok(
    'season saved from the pack',
    v?.ready === 3 &&
      fs.existsSync(E2) &&
      fs.readFileSync(E2).equals(body('The.Show.S01E02.1080p.WEB-DL.H.264-PACK')) &&
      v.seasons.join() === '1',
    v,
  );
  ok('Sonarr’s own left alone', fs.readFileSync(mineAlready, 'utf8') === 'from sonarr');
  ok(
    'nonsense refused',
    (await A('POST', '/api/keep/tv:7/choose', { title: 'x', season: 1, release: { title: 5 } })).s === 400 &&
      (await A('POST', '/api/keep/tv:7/choose', { title: 'x' })).s === 400 &&
      (await A('POST', '/api/keep/tv:7/releases', { season: -1 })).s === 400,
  );
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  if (bad) console.log(log.slice(-1500));
  end(bad ? 1 : 0);
})();
