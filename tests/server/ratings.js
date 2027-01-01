// A title's scores: MDBList and OMDb put together, asked for once, without either key leaving the server.
const fs = require('fs'),
  path = require('path'),
  http = require('http'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'rt'));
require(R + 'server/node_modules/esbuild').buildSync({ entryPoints: [R + 'server/src/index.ts'], bundle: true, platform: 'node', outfile: D + '/o.js', logLevel: 'error', absWorkingDir: R + 'server' });
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 500));
};
const asked = [];
http
  .createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    const j = (o, s = 200, h = {}) => r.writeHead(s, { 'content-type': 'application/json', ...h }).end(JSON.stringify(o));
    const md = u.searchParams.get('apikey') === 'MDKEY';
    asked.push(u.pathname + (u.searchParams.get('i') ?? ''));
    if (u.pathname === '/om/') {
      if (u.searchParams.get('i') === 'tt0000009') return j({ Response: 'False', Error: 'Not found' });
      return j({ Response: 'True', imdbRating: '8.1', Ratings: [{ Source: 'Rotten Tomatoes', Value: '91%' }, { Source: 'Metacritic', Value: '74/100' }] });
    }
    if (!md) return j({ error: 'Invalid API key' }, 401);
    if (u.pathname === '/user') return j({ name: 'x' });
    const all = (o) => j({ ratings: Object.entries(o).map(([source, [value, score]]) => ({ source, value, score, votes: 1 })) });
    if (u.pathname === '/tmdb/movie/1') return all({ imdb: [8.14, 81], tomatoes: [92, 92], popcorn: [88, 88], metacritic: [74, 74], trakt: [80, 80], letterboxd: [3.9, 78] });
    // No score from some, and something odd in the list.
    if (u.pathname === '/tmdb/show/2') return j({ ratings: [null, { source: 'imdb', value: null, score: null }, { source: 'popcorn', value: 75, score: 75 }, { source: 'metacritic', value: 'x' }] });
    if (u.pathname === '/tmdb/movie/5') return j({ error: 'Slow down' }, 429, { 'retry-after': '60' });
    j({ error: 'Not found' }, 404);
  })
  .listen(9791);
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: { ...process.env, PORT: '9793', WALKERLAB_DATA_DIR: D, WALKERLAB_ADMIN_USERNAME: 'boss', WALKERLAB_ADMIN_PASSWORD: 'password1', WALKERFLIX_MDBLIST_ORIGIN: 'http://127.0.0.1:9791', WALKERFLIX_OMDB_ORIGIN: 'http://127.0.0.1:9791/om/' },
  stdio: ['ignore', 'pipe', 'ignore'],
});
const end = (c) => {
  srv.kill();
  process.exit(c);
};
setTimeout(() => (console.log('timeout'), end(1)), 60000);
const call = (tok) => async (m, p, b) => {
  const r = await fetch('http://127.0.0.1:9793' + p, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  try {
    return { s: r.status, j: JSON.parse(t) };
  } catch {
    return { s: r.status, j: t };
  }
};
const login = async (u, p) => (await call()('POST', '/api/auth/login', { username: u, password: p })).j.sessionId;
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
(async () => {
  await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('listening') && r()));
  const A = call(await login('boss', 'password1'));
  const scores = async (c, p) => (await c('GET', '/api/ratings/default/' + p)).j;
  ok('signed out: no', (await call()('GET', '/api/ratings/default/movie/1')).s === 401);
  ok('no keys: nothing, and no error', same(await scores(A, 'movie/1?imdb=tt0000001'), {}) && !asked.length, asked);
  await A('PUT', '/api/config/default/omdb', { baseUrl: '', apiKey: 'OMKEY' });
  let r = await scores(A, 'movie/1?imdb=tt0000001');
  ok('OMDb alone', same(r, { imdb: 8.1, tomatoes: 91, metacritic: 74 }), r);
  r = await A('POST', '/api/proxy/default/mdblist', { path: '/user', configOverride: { baseUrl: '', apiKey: 'WRONG' } });
  ok('a wrong key is told', r.s >= 400 && /refused the key/.test(JSON.stringify(r.j)), r);
  await A('PUT', '/api/config/default/mdblist', { baseUrl: '', apiKey: 'MDKEY' });
  r = await A('POST', '/api/proxy/default/mdblist', { path: '/tmdb/movie/1' });
  ok('a right one works, and that’s all it says', r.s === 200 && same(r.j, { ok: true }), r);
  asked.length = 0;
  r = await scores(A, 'movie/1?imdb=tt0000001');
  ok('all of them from MDBList', same(r, { imdb: 8.1, tomatoes: 92, popcorn: 88, metacritic: 74, mdblist: true }), r);
  ok('OMDb left alone', same(asked, ['/tmdb/movie/1']), asked);
  await scores(A, 'movie/1?imdb=tt0000001');
  ok('remembered', asked.length === 1, asked);
  r = await scores(A, 'tv/2?imdb=tt0000002');
  ok('what’s missing comes from OMDb', same(r, { imdb: 8.1, tomatoes: 91, popcorn: 75, metacritic: 74, mdblist: true }), r);
  r = await scores(A, 'movie/9?imdb=tt0000009');
  ok('neither knows it', same(r, {}), r);
  ok('only titles', (await A('GET', '/api/ratings/default/movie/..%2Fuser')).s === 400 && (await A('GET', '/api/ratings/default/user/1')).s === 400);
  await A('POST', '/api/auth/users', { username: 'pat', password: 'password2', shared: true });
  const U = call(await login('pat', 'password2'));
  ok('an account sharing the admin’s services', (await scores(U, 'movie/1?imdb=tt0000001')).popcorn === 88);
  ok('can’t test keys', (await U('POST', '/api/proxy/default/mdblist', { path: '/user' })).s === 403);
  asked.length = 0;
  r = await scores(A, 'movie/5?imdb=tt0000005');
  await scores(A, 'movie/6?imdb=tt0000006');
  ok('told to slow down: OMDb meanwhile', r.imdb === 8.1 && !r.mdblist && !asked.includes('/tmdb/movie/6'), [r, asked]);
  asked.length = 0;
  await scores(A, 'movie/5?imdb=tt0000005');
  ok('and that isn’t remembered', asked.length > 0);
  await A('PUT', '/api/service-enabled/default', { mdblist: false });
  r = await scores(A, 'movie/1?imdb=tt0000001');
  ok('switched off', r.popcorn === undefined && r.imdb === 8.1, r);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
