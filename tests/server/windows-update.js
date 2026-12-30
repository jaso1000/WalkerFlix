// The Windows server's side of updating: a stand-in for GitHub, and for what update.ps1 says.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'up'));
fs.mkdirSync(D + '/app/dist', { recursive: true });
fs.mkdirSync(D + '/upd');
fs.writeFileSync(D + '/app/package.json', '{"version":"0.3.87"}');
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/app/dist/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 500));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
let rel = { tag_name: 'v0.3.88', assets: [{ name: 'WalkerFlix-TV.apk' }] },
  code = 200;
http
  .createServer((q, r) => {
    r.writeHead(code, { 'content-type': 'application/json' });
    r.end(JSON.stringify(rel));
  })
  .listen(9885);
const kids = [];
const start = async (port, env) => {
  const p = spawn(process.execPath, [D + '/app/dist/o.js'], {
    env: {
      ...process.env,
      PORT: port,
      WALKERLAB_DATA_DIR: D + '/d' + port,
      WALKERLAB_ADMIN_USERNAME: 'boss',
      WALKERLAB_ADMIN_PASSWORD: 'password1',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  kids.push(p);
  await new Promise((r) => p.stdout.on('data', (d) => String(d).includes('listening') && r()));
  const call = (tok) => async (m, u, b) => {
    const r = await fetch(`http://127.0.0.1:${port}${u}`, {
      method: m,
      headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
      body: b ? JSON.stringify(b) : undefined,
    });
    return { s: r.status, j: await r.json().catch(() => null) };
  };
  const login = async (u, p) => call((await call()('POST', '/api/auth/login', { username: u, password: p })).j.sessionId);
  return { login };
};
const end = (c) => {
  kids.forEach((k) => k.kill());
  process.exit(c);
};
setTimeout(() => {
  console.log('timeout');
  end(1);
}, 50000);
(async () => {
  const w = await start('9886', { WALKERFLIX_UPDATE_DIR: D + '/upd', WALKERFLIX_UPDATE_SOURCE: 'http://127.0.0.1:9885/' });
  const A = await w.login('boss', 'password1');
  const S = async () => (await A('GET', '/api/admin')).j.server;
  const say = (o) => fs.writeFileSync(D + '/upd/status.json', JSON.stringify(o));
  let s = await S();
  ok('knows its version', s.version === '0.3.87' && !s.busy && s.auto === false, s);
  ok('no installer yet: nothing to offer', !s.newest, s);
  await zz(5200);
  rel.assets.push({ name: 'WalkerFlix-Server-Setup.exe' });
  s = (await A('POST', '/api/admin/server/look')).j;
  ok('offers the new one', s.newest === '0.3.88', s);
  await zz(5200);
  rel.tag_name = 'v0.3.9';
  s = (await A('POST', '/api/admin/server/look')).j;
  ok('not an older one', !s.newest, s);
  await zz(5200);
  code = 403;
  s = (await A('POST', '/api/admin/server/look')).j;
  ok('says why it couldn’t look', /busy/.test(s.wrong), s);
  await A('PUT', '/api/admin/server/auto', { on: true });
  ok(
    'remembers to do it by itself',
    (await S()).auto === true && JSON.parse(fs.readFileSync(D + '/d9886/update.json')).auto === true,
  );
  say({ state: 'installing', version: '0.3.88' });
  s = await S();
  ok('passes on how it’s going', s.busy && s.step === 'installing', s);
  let r = await A('POST', '/api/admin/server/update');
  ok('not twice at once', r.s === 200 && r.j.busy, r);
  fs.utimesSync(D + '/upd/status.json', new Date(Date.now() - 2 * 36e5), new Date(Date.now() - 2 * 36e5));
  s = await S();
  ok('one that stopped part way', !s.busy && /part way/.test(s.failed), s);
  say({ state: 'failed', version: '0.3.88', why: 'put back' });
  s = await S();
  ok('and one that failed', s.failed === 'put back', s);
  say({ state: 'done' });
  r = await A('POST', '/api/admin/server/update');
  ok('no updater here: says so', r.s === 500 && /by hand/.test(r.j.error) && !(await S()).busy, r);
  await A('POST', '/api/auth/users', { username: 'kid', password: 'password2', shared: true });
  const K = await w.login('kid', 'password2');
  ok(
    'only the admin',
    (await K('POST', '/api/admin/server/update')).s === 403 &&
      (await K('PUT', '/api/admin/server/auto', { on: false })).s === 403,
  );
  const d = await start('9887', {});
  const B = await d.login('boss', 'password1');
  r = await B('GET', '/api/admin');
  ok('Docker has none of it', r.s === 200 && !('server' in r.j) && (await B('POST', '/api/admin/server/update')).s === 404, r.j);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
