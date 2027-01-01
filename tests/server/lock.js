// A device locked to one profile: what it may and may not ask for.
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
t2.listen(9487);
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
                `<item><title>${t}</title><guid>${t}</guid><link>http://127.0.0.1:9488/get/${t}?apikey=KEY1</link><newznab:attr name="size" value="${s}"/></item>`,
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
  .listen(9488);
const P = 'http://127.0.0.1:9489';
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9489',
    WALKERLAB_DATA_DIR: D + '/data',
    WALKERLAB_ADMIN_USERNAME: 'boss',
    WALKERLAB_ADMIN_PASSWORD: 'password1',
    WALKERFLIX_MOVIES_DIR: M,
    WALKERFLIX_TV_DIR: T,
    WALKERFLIX_KEEP_FREE_GB: '0.001',
    WALKERFLIX_KEEP_WAIT_MS: '40',
    WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9487',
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
  await A('PUT', '/api/config/default/tmdb', { baseUrl: 'https://api.themoviedb.org', apiKey: 'K' });
  const list = (await A('GET', '/api/profiles')).j,
    me = list[0].id;
  await A('PUT', '/api/profiles', [
    ...list,
    { id: 'pkid', name: 'Pip', kids: 'little', listOnly: true, noSpin: true, noFranchises: true, servicesFrom: me },
    { id: 'pgrown', name: 'G', listOnly: true, noSpin: true, servicesFrom: me },
  ]);
  let r = (await A('GET', '/api/profiles')).j;
  {
    const k = r.find((p) => p.id === 'pkid'),
      g = r.find((p) => p.id === 'pgrown');
    ok('sections kept for kids only', k.noSpin === true && k.noFranchises === true && !g.noSpin, r);
  }
  ok(
    'list-only kept for kids only',
    r.find((p) => p.id === 'pkid').listOnly === true && !r.find((p) => p.id === 'pgrown').listOnly,
    r,
  );
  const add = (n) => ({ op: 'list-add', item: { tmdbId: n, type: 'movie', title: 'T' + n, addedAt: Date.now() } });
  const state = async (c, p) => (await c('GET', '/api/watch/' + p)).j;
  r = await A('POST', '/api/watch/pkid/ops', [add(1)]);
  let r2 = await A('POST', '/api/watch/pkid/ops', { ops: [add(1)] });
  ok('its own adding is dropped', !(await state(A, 'pkid')).list?.length, [r, r2, await state(A, 'pkid')]);
  await A('POST', '/api/watch/' + me + '/ops', [add(2)]);
  await A('POST', '/api/watch/' + me + '/ops', { ops: [add(2)] });
  ok('others’ isn’t', (await state(A, me)).list?.length === 1, await state(A, me));
  const targets = await A('GET', '/api/lists/movie/5');
  const it = await login('boss', 'password1'),
    I = call(it);
  ok('no such profile', (await I('POST', '/api/auth/lock', { profileId: 'nope' })).s === 400);
  r = await I('POST', '/api/auth/lock', { profileId: 'pkid' });
  ok('locks', r.s === 200, r);
  r = (await I('GET', '/api/auth/session')).j;
  ok('session says so, and isn’t admin', r.lock?.id === 'pkid' && r.lock.name === 'Pip' && r.role === 'user', r);
  r = (await I('GET', '/api/profiles')).j;
  ok('only that profile listed', Array.isArray(r) && r.length === 1 && r[0].id === 'pkid', r);
  ok(
    'its own things work',
    (await I('GET', '/api/watch/pkid')).s === 200 &&
      (await I('GET', '/api/config/pkid/tmdb')).s === 200 &&
      (await I('GET', '/api/player-prefs/pkid')).s === 200 &&
      (await I('GET', '/api/wheels/pkid')).s === 200 &&
      (await I('GET', '/api/tab-order/pkid')).s === 200 &&
      (await I('GET', '/api/ratings/pkid/movie/9')).s === 200,
  );
  r = await I('POST', '/api/proxy/pkid/tmdb', { path: '/movie/9' });
  ok('titles load', r.s === 200 && r.j.title, r);
  const no = [
    ['GET', '/api/watch/' + me],
    ['GET', '/api/config/' + me + '/tmdb'],
    ['PUT', '/api/config/pkid/tmdb', {}],
    ['PUT', '/api/profiles', []],
    ['PUT', '/api/profiles/active', { id: me }],
    ['GET', '/api/auth/users'],
    ['POST', '/api/auth/users', { username: 'x', password: 'password9' }],
    ['DELETE', '/api/auth/users/1'],
    ['POST', '/api/auth/lock', { profileId: me }],
    ['POST', '/api/auth/logout'],
    ['POST', '/api/auth/change-password', {}],
    ['GET', '/api/stats'],
    ['GET', '/api/ratings/' + me + '/movie/9'],
    ['GET', '/api/keep'],
    ['PUT', '/api/keep/movie:9', { title: 'F' }],
    ['POST', '/api/keep/movie:9/choose', { title: 'F' }],
    ['POST', '/api/keep/movie:9/releases', {}],
    ['DELETE', '/api/keep/movie:9'],
    ['GET', '/api/player-prefs/' + me],
    ['PUT', '/api/tab-order/pkid', { order: [] }],
    ['POST', '/api/proxy/pkid/infinidysk', { path: '/x' }],
    ['POST', '/api/play/' + me + '/start', {}],
    ['GET', '/api/stream/' + me + '/file?path=x'],
    ['GET', '/api/nonsense'],
    ['GET', '/api/watch/pkid/../' + me],
    ['GET', '/api/watch/%70gone'],
    ['GET', '/API/stats'],
    ['GET', '/api//stats'],
  ];
  const got = [];
  for (const [m, p, b] of no) {
    const x = await I(m, p, b);
    if (x.s !== 403 && x.s !== 404) got.push([m, p, x.s, x.j]);
  }
  ok('everything else is refused', !got.length, got);
  ok('still signed in after trying to log out', (await I('GET', '/api/auth/session')).j.lock?.id === 'pkid');
  const dev = ['/api/auth/device/approve', '/api/auth/device/ABCD-EFGH'];
  ok(
    'can’t let another device in',
    (await Promise.all([I('POST', dev[0], { code: 'ABCD-EFGH' }), I('GET', dev[1])])).every((x) => x.s === 403 || x.s === 404),
    await I('POST', dev[0], { code: 'ABCD-EFGH' }),
  );
  const li = await fetch(P + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'boss', password: 'password1' }),
  });
  const ck = li.headers.get('set-cookie').split(';')[0];
  const C = (m, p, b) =>
    fetch(P + p, { method: m, headers: { 'content-type': 'application/json', cookie: ck }, body: b && JSON.stringify(b) });
  let h = (await C('POST', '/api/auth/lock', { profileId: 'pkid' })).headers.get('set-cookie');
  ok('a browser stays signed in 400 days', /Max-Age=34560000/.test(h), h);
  h = (await C('GET', '/api/auth/session')).headers.get('set-cookie');
  ok('renewed each time it opens', /Max-Age=34560000/.test(h ?? ''), h);
  ok('a locked device can’t allow itself', (await I('POST', '/api/lists/allow', { profileId: 'pkid' })).s === 403);
  ok('others on the account aren’t locked', (await A('GET', '/api/stats')).s === 200);
  ok(
    'wrong password',
    (await I('POST', '/api/auth/unlock', { password: 'nope' })).s === 403 && (await I('GET', '/api/auth/session')).j.lock,
  );
  r = await I('POST', '/api/auth/unlock', { password: 'password1' });
  r2 = (await I('GET', '/api/auth/session')).j;
  ok('unlocks with the password', r.s === 200 && !r2.lock && r2.role === 'admin', [r, r2]);
  ok('and everything is back', (await I('GET', '/api/stats')).s === 200);
  await I('POST', '/api/auth/lock', { profileId: 'pkid' });
  await A('PUT', '/api/profiles', list);
  r = (await I('GET', '/api/auth/session')).j;
  const pr = await I('GET', '/api/profiles');
  const w = await I('GET', '/api/watch/' + me);
  ok('profile removed: doesn’t open the rest', w.s !== 200 || !r.lock, [r, pr, w.s]);
  console.log('   after removal:', JSON.stringify(r), pr.s, JSON.stringify(pr.j).slice(0, 200), w.s);
  const Q = call(await login('boss', 'password1'));
  await Q('POST', '/api/auth/lock', { profileId: me });
  let last;
  for (let i = 0; i < 12; i++) last = await Q('POST', '/api/auth/unlock', { password: 'x' + i });
  ok('guessing is slowed down', last.s === 429, last);
  console.log('   guess status', last.s);
  ok('others can still sign in', !!(await login('boss', 'password1')));
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  if (bad) console.log(log.slice(-1500));
  end(bad ? 1 : 0);
})();
