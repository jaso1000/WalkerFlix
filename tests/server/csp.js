// The page policy: on every page, not on the api, and what browsers report goes in the log once, without addresses.
const fs = require('fs'),
  path = require('path'),
  crypto = require('crypto'),
  { spawn } = require('child_process'),
  { ROOT, temp } = require('../paths');
const D = temp('csp'),
  PUB = path.join(D, 'public'),
  URL0 = 'http://127.0.0.1:9396';
fs.mkdirSync(PUB);
fs.writeFileSync(PUB + '/index.html', '<!DOCTYPE html><div id="root"></div>');
fs.copyFileSync(ROOT + 'public/icon-192.png', PUB + '/icon-192.png');
fs.copyFileSync(ROOT + 'public/offline.html', PUB + '/offline.html');
require(ROOT + 'server/node_modules/esbuild').buildSync({
  entryPoints: [ROOT + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: ROOT + 'server',
});
let bad = 0,
  log = '';
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 500));
};
const p = spawn(process.execPath, [D + '/o.js'], {
  env: { ...process.env, PORT: '9396', WALKERLAB_DATA_DIR: D + '/data', WALKERLAB_PUBLIC_DIR: PUB },
  cwd: D,
});
p.stdout.on('data', (d) => (log += d));
p.stderr.on('data', (d) => (log += d));
(async () => {
  for (let i = 0; i < 100 && !log.includes('listening'); i++) await new Promise((r) => setTimeout(r, 100));
  const get = (u) => fetch(URL0 + u);
  const NAME = 'content-security-policy-report-only';
  const page = (await get('/')).headers.get(NAME) ?? '';
  ok('pages have it, only reporting', page.includes("default-src 'self'") && !(await get('/')).headers.get('content-security-policy'), page);
  ok('any address in the app has it', (await get('/settings/admin')).headers.get(NAME) === page);
  const script = /<script>([\s\S]*?)<\/script>/.exec(fs.readFileSync(PUB + '/offline.html', 'utf8').replace(/\r\n/g, '\n'))[1];
  ok('the offline page’s script is allowed', page.includes(crypto.createHash('sha256').update(script).digest('base64')), page);
  ok('no script from anywhere else', !/script-src[^;]*(unsafe|\*)/.test(page), page);
  const may = async (u) => (await get(u)).headers.get('cross-origin-resource-policy');
  ok('the TV apps can see the icon, and nothing else', (await may('/icon-192.png')) === 'cross-origin' && (await may('/')) === 'same-origin' && (await may('/api/auth/session')) === 'same-origin');
  ok('not on the api', !(await get('/api/auth/session')).headers.get(NAME));
  const say = (body, cookie = '') =>
    fetch(URL0 + '/api/csp', { method: 'POST', headers: { 'content-type': 'application/csp-report', cookie }, body: JSON.stringify(body) });
  const report = (uri, extra = {}) => ({ 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': uri, ...extra } });
  ok('a stranger can’t write in the log', (await say(report('https://stranger.example/x'))).status === 401);
  const made = await fetch(URL0 + '/api/auth/setup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'sam', password: crypto.randomUUID() }),
  });
  const cookie = (made.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  ok('signed in', made.ok && !!cookie, made.status);
  for (const b of [
    report('https://pictures.example/a/private-name.jpg?token=abc'),
    report('https://pictures.example/b.jpg'),
    report('inline', { 'effective-directive': 'script-src-elem' }),
    report('chrome-extension://abcdef/x.js'),
    report('https://x.example/', { 'effective-directive': 'img-src\nfake line' }),
    {},
  ])
    ok('taken', (await say(b, cookie)).status === 204);
  await new Promise((r) => setTimeout(r, 300));
  const said = log.split('\n').filter((l) => l.includes('[csp]'));
  ok('said once each, with only the site', said.length === 2 && said[0].endsWith('img-src https://pictures.example') && said[1].endsWith('script-src-elem inline'), said);
  p.kill();
  process.exitCode = bad ? 1 : 0;
})();
