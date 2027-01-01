// Backups: what's in one, moving it to another server, wrong passwords and damaged files, undoing a restore,
// the second folder, the nightly one, and the one from before a new version.
const fs = require('fs'),
  path = require('path'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'bk'));
for (const d of ['app/dist', 'there', 'movies', 'movies2']) fs.mkdirSync(path.join(D, d), { recursive: true });
const version = (v) => fs.writeFileSync(D + '/app/package.json', JSON.stringify({ version: v }));
version('0.3.98');
require(R + 'server/node_modules/esbuild').buildSync({
  stdin: {
    contents: `import { initStore } from './store'; import { kept, saveKept } from './keepStore';
      if (process.env.SEED) { initStore(); Object.assign(kept(), JSON.parse(process.env.SEED)); saveKept(); } else if (process.env.DUMP) { initStore(); console.log(JSON.stringify(kept())); } else require('./index');`,
    resolveDir: R + 'server/src',
  },
  bundle: true,
  platform: 'node',
  outfile: D + '/app/dist/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 700));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
const end = (c) => (kids.forEach((k) => k.kill()), process.exit(c));
setTimeout(() => (console.log('FAIL timeout', kids.map((k) => k.log.slice(-600))), end(1)), 60000);
const launch = (env) => spawn(process.execPath, [D + '/app/dist/o.js'], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
const once = (env) => new Promise((r) => { let t = ''; const p = launch(env); p.stdout.on('data', (d) => (t += d)); p.on('close', () => r(t)); });
const base = { WALKERFLIX_TV_DIR: '', WALKERFLIX_BACKUP_DIR: '', WALKERFLIX_MOVIES_DIR: '' };
async function start(port, env) {
  const p = launch({ ...base, PORT: port, WALKERLAB_DATA_DIR: D + '/d' + port, ...env });
  kids.push(p);
  p.log = '';
  p.stderr.on('data', (d) => (p.log += d));
  await new Promise((r) => p.stdout.on('data', (d) => ((p.log += d), p.log.includes('listening') && r())));
  const call = (tok) => async (m, u, b, type = 'application/json') => {
    const raw = Buffer.isBuffer(b);
    const r = await fetch(`http://127.0.0.1:${port}${u}`, { method: m, headers: { ...(b ? { 'content-type': raw ? 'application/octet-stream' : type } : {}), ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: b ? (raw ? b : JSON.stringify(b)) : undefined });
    const buf = Buffer.from(await r.arrayBuffer());
    let j = null;
    try { j = JSON.parse(buf); } catch {}
    return { s: r.status, j, buf };
  };
  const login = async (username, password, device) => {
    const r = await call()('POST', '/api/auth/login', { username, password, ...device });
    return Object.assign(call(r.j?.sessionId), { s: r.s });
  };
  return { login, p, dir: D + '/d' + port };
}
const film = (n, title) => ({ op: 'list-add', item: { type: 'movie', tmdbId: n, title, year: '2020', addedAt: n } });
const B = '/api/admin/backups';
(async () => {
  const boss = { WALKERLAB_ADMIN_USERNAME: 'boss', WALKERLAB_ADMIN_PASSWORD: 'password1' };
  fs.writeFileSync(D + '/movies/Kept.mkv', 'x'.repeat(50));
  fs.writeFileSync(D + '/movies2/Kept.mkv', 'x'.repeat(50));
  fs.writeFileSync(D + '/movies2/Theirs.mkv', 'x'.repeat(70));
  fs.writeFileSync(D + '/secret.txt', 'x'.repeat(50));
  const item = (n, file, size) => ({ key: `movie:${n}`, title: 'T' + n, state: 'ready', tries: 0, nextTry: 0, mine: true, file, size });
  const title = (n) => ({ key: `movie:${n}`, type: 'movie', tmdbId: n, title: 'T' + n, by: 'someone', quality: 1080, seasons: [], addedAt: 1 });
  // One that will be there, one that's another file, one outside the folder, one that's nowhere.
  const keep = { titles: {}, items: {} };
  for (const [n, f, size] of [[1, 'movies2/Kept.mkv', 50], [2, 'movies2/Theirs.mkv', 50], [3, 'secret.txt', 50], [4, 'movies2/Gone.mkv', 50]]) (keep.titles['movie:' + n] = title(n)), (keep.items['movie:' + n] = item(n, path.join(D, f), size));
  await once({ ...base, SEED: JSON.stringify(keep), WALKERLAB_DATA_DIR: D + '/d9861' });

  const a = await start('9861', { ...boss, WALKERFLIX_BACKUP_DIR: D + '/there' });
  let A = await a.login('boss', 'password1');
  ok('signed in', A.s === 200);
  let s = (await A('GET', B)).j;
  ok('on by default, and a second folder is ready', s.auto === true && s.second.ready && !s.second.on, s);
  ok('one from before this version', s.list.length === 1 && s.list[0].kind === 'update', s.list);
  await A('POST', '/api/auth/users', { username: 'robin', password: 'password2' });
  const w = await A('POST', '/api/watch/default/ops', { ops: [film(11, 'The Long Tide')] });
  ok('something on the list', w.s === 200, w);
  await A('PUT', '/api/config/default/tmdb', { baseUrl: 'https://api.themoviedb.org', apiKey: 'made-up-key-1234' });
  let r = await A('POST', B);
  const first = r.j.list.find((b) => b.kind === 'manual');
  ok('made by hand', r.s === 200 && first?.here && !first.locked && first.size > 300 && first.version === '0.3.98', r.j);
  const onDisk = fs.readFileSync(path.join(a.dir, 'backups', first.id));
  ok('locked where it is', !/boss|robin|made-up-key|Long Tide/.test(onDisk.toString('latin1')));

  // Who may.
  const K = await a.login('robin', 'password2');
  ok('only the admin', (await K('GET', B)).s === 403 && (await K('POST', B)).s === 403 && (await K('POST', `${B}/${first.id}/download`, { password: 'password9' })).s === 403 && (await K('POST', `${B}/${first.id}/restore`)).s === 403);
  ok('and nobody signed out', (await fetch(`http://127.0.0.1:9861${B}`)).status === 401);
  for (const id of ['..%2Fwalkerlab.key', 'walkerlab.key', '..%5Cwalkerlab.key', 'walkerflix-20270101-000000000-auto.wfbackup%2F..%2F..%2Fwalkerlab.key']) ok(`no such backup: ${id}`, [404].includes((await A('POST', `${B}/${id}/download`, { password: 'password9' })).s) && [404].includes((await A('DELETE', `${B}/${id}`)).s));

  // Taking it away.
  ok('a download needs a real password', (await A('POST', `${B}/${first.id}/download`, { password: 'short' })).s === 400 && (await A('POST', `${B}/${first.id}/download`)).s === 400);
  const file = (await A('POST', `${B}/${first.id}/download`, { password: 'correct horse é' })).buf;
  ok('a download is locked with it', JSON.parse(file.subarray(0, file.indexOf(10))).lock === 'password' && !/boss|made-up-key/.test(file.toString('latin1')));

  // To another server, with its own key and its own admin.
  const b = await start('9863', { WALKERLAB_ADMIN_USERNAME: 'newboss', WALKERLAB_ADMIN_PASSWORD: 'password5', WALKERLAB_ENCRYPTION_KEY: 'ab'.repeat(32), WALKERFLIX_MOVIES_DIR: D + '/movies2' });
  const N = await b.login('newboss', 'password5');
  ok('nothing there to begin with', (await N('GET', B)).j.list.length === 0);
  ok('not any old file', (await N('POST', B + '/upload', Buffer.from('hello'))).s === 400 && (await N('POST', B + '/upload', { a: 1 })).s === 400);
  ok('nor one only the first server can open', /another server/.test((await N('POST', `${B}/${(await N('POST', B + '/upload', onDisk)).j.id}/restore`)).j.error));
  const up = (await N('POST', B + '/upload', file)).j;
  ok('added to the list', up.list.find((x) => x.id === up.id)?.locked === true, up);
  ok('needs its password', /needs its password/.test((await N('POST', `${B}/${up.id}/restore`)).j.error));
  ok('the right one', /Wrong password/.test((await N('POST', `${B}/${up.id}/restore`, { password: 'wrong horse' })).j.error));
  const torn = Buffer.from(file);
  torn[torn.length - 40] ^= 1;
  const t = (await N('POST', B + '/upload', torn)).j;
  ok('and undamaged', (await N('POST', `${B}/${t.id}/restore`, { password: 'correct horse é' })).s === 400);
  const odd = Buffer.concat([Buffer.from(file.subarray(0, file.indexOf(10)).toString().replace('0.3.98', '9.9.9')), file.subarray(file.indexOf(10))]);
  ok('its first line can’t be changed either', /Wrong password/.test((await N('POST', `${B}/${(await N('POST', B + '/upload', odd)).j.id}/restore`, { password: 'correct horse é' })).j.error));
  ok('nothing has changed so far', (await N('GET', '/api/admin')).j.accounts === 1);
  const id = (await N('POST', B + '/upload', file)).j.id;
  r = await N('POST', `${B}/${id}/restore`, { password: 'correct horse é' });
  ok('restored', r.s === 200, r.j);
  ok('everyone is signed out', (await N('GET', '/api/admin')).s === 401 && (await b.login('newboss', 'password5')).s === 401);
  let M = await b.login('boss', 'password1');
  ok('its accounts work', M.s === 200 && (await b.login('robin', 'password2')).s === 200);
  const list = async (c) => (await c('GET', '/api/watch/default')).j.list.map((i) => i.title).join();
  ok('the list came too', (await list(M)) === 'The Long Tide');
  ok('and the keys', (await M('GET', '/api/config/default/tmdb/unredacted')).j?.apiKey === 'made-up-key-1234');
  ok('nothing left lying about', !fs.readdirSync(b.dir).some((f) => /restoring|tmp$/.test(f)), fs.readdirSync(b.dir));
  await zz(300);
  const k = JSON.parse((await once({ ...base, DUMP: '1', WALKERLAB_DATA_DIR: b.dir, WALKERLAB_ENCRYPTION_KEY: 'ab'.repeat(32), WALKERFLIX_MOVIES_DIR: D + '/movies2' })).split('\n').find((l) => l.startsWith('{')));
  ok('only what’s really on its drive counts as kept', Object.keys(k.items).join() === 'movie:1' && Object.keys(k.titles).join() === 'movie:1' && k.titles['movie:1'].by !== 'someone', k);

  // Undoing it.
  const undo = (await M('GET', B)).j.list.find((x) => x.kind === 'restore');
  ok('how it was is saved first', !!undo);
  ok('undone', (await M('POST', `${B}/${undo.id}/restore`)).s === 200 && (await b.login('newboss', 'password5')).s === 200 && (await b.login('boss', 'password1')).s === 401);

  // What hasn't been written to disk yet, and a change after the backup.
  await A('POST', '/api/watch/default/ops', { ops: [film(12, 'Night Ferry')] });
  r = await A('POST', `${B}/${first.id}/restore`);
  ok('back to before, on the same server', r.s === 200, r.j);
  await zz(2500);
  ok('the old key no longer opens anything', (await A('GET', B)).s === 401);
  A = await a.login('boss', 'password1');
  ok('what came after is gone', (await list(A)) === 'The Long Tide', await list(A));

  // The second folder.
  r = await A('PUT', B + '/second', { password: 'for the other drive' });
  const there = () => fs.readdirSync(D + '/there').filter((f) => f.endsWith('.wfbackup'));
  ok('with a password, copies go there', r.j.second.on && there().length === 1 && r.j.list.find((x) => x.id === there()[0])?.there, r.j);
  ok('locked with it', JSON.parse(fs.readFileSync(D + '/there/' + there()[0]).toString('latin1').split('\n')[0]).lock === 'password');
  ok('the password isn’t kept', !(await A('GET', B)).buf.toString().includes('other drive'));
  for (let i = 0; i < 10; i++) await A('POST', B);
  s = (await A('GET', B)).j;
  ok('only the newest are kept, in both', s.list.filter((x) => x.kind === 'manual').length === 10 && there().length === 10, [s.list.length, there().length]);
  const c = await start('9865', { WALKERLAB_ADMIN_USERNAME: 'x', WALKERLAB_ADMIN_PASSWORD: 'password7', WALKERFLIX_BACKUP_DIR: D + '/there', WALKERFLIX_BACKUP_CHECK_MS: '400' });
  const C = await c.login('x', 'password7');
  s = (await C('GET', B)).j;
  ok('a new server finds them there', s.list.filter((x) => x.there && !x.here && x.locked).length === 10, s.list);
  await zz(1200);
  s = (await C('GET', B)).j;
  ok('the nightly one makes itself, once', s.list.filter((x) => x.kind === 'auto').length === 1, s.list);
  const other = s.list.find((x) => x.there);
  ok('and restores from there', (await C('POST', `${B}/${other.id}/restore`, { password: 'for the other drive' })).s === 200 && (await c.login('boss', 'password1')).s === 200);
  const C2 = await c.login('boss', 'password1');
  await C2('PUT', B + '/auto', { on: false });
  fs.rmSync(path.join(c.dir, 'backups'), { recursive: true });
  await zz(1000);
  ok('not when it’s off', !(await C2('GET', B)).j.list.some((x) => x.kind === 'auto'));
  fs.renameSync(D + '/there', D + '/away');
  r = await A('POST', B);
  ok('a second folder that’s gone is said, and the first still works', r.s === 200 && /can’t be reached/.test(r.j.second.wrong) && r.j.list[0].here, r.j);
  r = await A('DELETE', `${B}/${r.j.list[0].id}`);
  ok('one can be deleted', r.s === 200, r.j);

  // A new version, and a backup from a newer one.
  const newer = (await A('GET', B)).j.list.find((x) => x.kind === 'manual').id;
  a.p.kill();
  version('0.3.99');
  const a2 = await start('9861', { ...boss, PORT: '9867', WALKERLAB_DATA_DIR: a.dir }).catch(() => null);
  ok('saved before a new version first runs', fs.readdirSync(path.join(a.dir, 'backups')).filter((f) => f.includes('-update')).length === 2);
  a2.p.kill();
  version('0.3.97');
  await start('9869', { WALKERLAB_DATA_DIR: a.dir });
  const o = await fetch('http://127.0.0.1:9869/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'boss', password: 'password1' }) }).then((x) => x.json());
  const back = await fetch(`http://127.0.0.1:9869${B}/${newer}/restore`, { method: 'POST', headers: { authorization: 'Bearer ' + o.sessionId } }).then((x) => x.json());
  ok('one from a newer version isn’t restored', /0\.3\.98.*Update this server/.test(back.error), back);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})().catch((e) => (console.log('FAIL', e), end(1)));
