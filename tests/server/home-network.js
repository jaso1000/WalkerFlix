// The real server: which accounts may point it at the house, and what it's asked to keep.
const http = require('http'),
  crypto = require('crypto'),
  { spawn } = require('child_process'),
  { ROOT, temp } = require('../paths');
const D = temp('home'),
  P = 'http://127.0.0.1:9386',
  HOUSE = 'http://127.0.0.1:9388';
require(ROOT + 'server/node_modules/esbuild').buildSync({ entryPoints: [ROOT + 'server/src/index.ts'], bundle: true, platform: 'node', outfile: D + '/o.js', logLevel: 'error', absWorkingDir: ROOT + 'server' });
let bad = 0,
  hits = 0,
  log = '';
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 2500));
};
const house = http.createServer((q, r) => {
  hits++;
  r.setHeader('content-type', 'application/json');
  if (q.url.startsWith('/api?')) return r.end('<caps></caps>');
  if (q.url === '/api/v3/movie') return r.end('[{"tmdbId":5,"title":"Film"}]');
  r.end('{"entries":[]}');
}).listen(9388, '127.0.0.1');
const pass = crypto.randomUUID();
const srv = spawn(process.execPath, [D + '/o.js'], { env: { ...process.env, PORT: '9386', WALKERLAB_DATA_DIR: D + '/data', WALKERLAB_ADMIN_USERNAME: 'sam', WALKERLAB_ADMIN_PASSWORD: pass }, cwd: D });
srv.stdout.on('data', (d) => (log += d));
srv.stderr.on('data', (d) => (log += d));
const as = (token) => async (method, path, body) => {
  const r = await fetch(P + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const text = await r.text();
  try {
    return { s: r.status, j: JSON.parse(text) };
  } catch {
    return { s: r.status, j: text };
  }
};
const login = async (username) => as((await as()('POST', '/api/auth/login', { username, password: pass })).j.sessionId);
(async () => {
  for (let i = 0; i < 150 && !log.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100));
  const sam = await login('sam');
  const add = async (username, more) => (await sam('POST', '/api/auth/users', { username, password: pass, ...more })).j;
  const robin = await add('robin', { shared: false });
  const alex = await add('alex', { shared: true });
  ok('off for a new account', robin.home === false && alex.home === false, [robin, alex]);

  const saved = { baseUrl: HOUSE, apiKey: 'test-key-1' };
  /** Every way there is of having the server call an address. Says which reached the house. */
  const reach = async (c) => {
    const out = {};
    const go = async (name, run) => {
      const before = hits;
      out[name] = [await run(), hits - before];
    };
    await go('page', () => c('POST', '/api/proxy/default/infinidysk', { path: '/api/v1/files', configOverride: saved }));
    await go('saved', async () => {
      await c('PUT', '/api/config/default/infinidysk', { ...saved, home: true });
      return c('POST', '/api/proxy/default/infinidysk', { path: '/api/v1/files', configOverride: { home: true } });
    });
    await go('stream', () => c('GET', '/api/stream/default/file?path=%2Fcontent%2Funcategorized%2Fa.mkv'));
    await go('probe', () => c('GET', '/api/stream/default/probe?path=%2Fcontent%2Funcategorized%2Fb.mkv'));
    await go('indexer', () => c('POST', '/api/play/default/test-indexer', { service: 'indexer1', ...saved }));
    await go('import', () => c('POST', '/api/watch/default/import', { radarr: { url: HOUSE, apiKey: 'test-key-1' } }));
    return out;
  };
  const got = (r) => Object.entries(r).filter(([, v]) => v[1]).map(([k]) => k).join(' ');
  const r1 = await reach(await login('robin'));
  ok('an account with its own services can’t', got(r1) === '', r1);
  ok('and is told why', [r1.page, r1.indexer].every(([a]) => /home network/.test(a.j.error)) && /home network/.test(r1.import[0].j.warnings?.[0]), r1);
  const r2 = await reach(await login('alex'));
  ok('nor one that uses the admin’s', got(r2) === '', r2);
  const r3 = await reach(sam);
  ok('the admin can', got(r3) === 'page saved stream probe indexer import', r3);
  const before = hits;
  const lent = await (await login('alex'))('GET', '/api/stream/default/file?path=%2Fcontent%2Funcategorized%2Fc.mkv');
  ok('the admin’s services still work for others', hits > before, lent);

  ok('only the admin can allow it', (await (await login('robin'))('PATCH', `/api/auth/users/${robin.id}`, { home: true })).s === 403);
  ok('allowed', (await sam('PATCH', `/api/auth/users/${robin.id}`, { home: true })).j.home === true);
  const r4 = await reach(await login('robin'));
  ok('then it can', got(r4) === 'page saved stream probe indexer import', r4);
  ok('nothing else changes it', (await sam('PATCH', `/api/auth/users/${robin.id}`, { shared: false })).j.home === true);
  await sam('PATCH', `/api/auth/users/${robin.id}`, { home: false });
  ok('and off again at once', got(await reach(await login('robin'))) === '');

  for (const key of ['__proto__', 'constructor', 'toString', 'movie:1x', 'film:1'])
    for (const [m, p] of [['GET', ''], ['PUT', ''], ['POST', '/releases'], ['POST', '/choose'], ['POST', '/retry'], ['DELETE', ''], ['DELETE', '?season=1&episode=2']]) {
      const r = await sam(m, `/api/keep/${key}${p}`, m === 'GET' || m === 'DELETE' ? undefined : { title: 'x', season: 1 });
      if (r.s !== 400) ok(`${m} ${key}${p} refused`, false, r);
    }
  ok('odd titles are refused', true);
  ok('a real one isn’t', (await sam('POST', '/api/keep/movie:5/retry', {})).s === 200 && (await sam('DELETE', '/api/keep/tv:5?season=1')).s === 200);
  ok('and the server is fine', (await sam('GET', '/api/keep/movie:5')).s === 200);
  srv.kill();
  house.close();
  process.exit(bad ? 1 : 0);
})();
