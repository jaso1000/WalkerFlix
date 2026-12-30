// Adding to someone else's list, and who may.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'li'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/listRoutes'; export * from '${R}server/src/watchStore'; export {initStore,createUser,deleteUserData,deleteProfileData,setProfiles,getListAdders} from '${R}server/src/store'; export {default as express} from '${R}server/node_modules/express';`,
);
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [D + '/e.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
const h = require(D + '/o.js');
h.initStore();
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x));
};
for (const [id, username, role] of [
  ['u1', 'jamie', 'admin'],
  ['u2', 'guest', 'user'],
])
  h.createUser({ id, username, role, passwordHash: 'x', createdAt: 'x' });
h.setProfiles('u1', [
  { id: 'default', name: 'Jamie' },
  { id: 'ken', name: 'Kit' },
  { id: 'kid', name: 'Kids', kids: 'little' },
]);
h.setProfiles('u2', [{ id: 'default', name: 'Guest' }]);
const app = h.express();
app.use(h.express.json());
app.use((q, r, n) => {
  q.userId = q.get('x-u');
  q.userRole = q.userId === 'u1' ? 'admin' : 'user';
  n();
});
app.use('/api/lists', h.listRouter);
const s = app.listen(0, async () => {
  const B = `http://127.0.0.1:${s.address().port}/api/lists`;
  const f = async (u, p, m, b) => {
    const r = await fetch(B + p, {
      method: m ?? 'GET',
      headers: { 'x-u': u, 'content-type': 'application/json' },
      body: b && JSON.stringify(b),
    });
    return { s: r.status, b: await r.json().catch(() => null) };
  };
  const item = { tmdbId: 5, type: 'movie', title: 'Film', poster: 'http://p/x.jpg', year: '2020', addedAt: 1 };
  let r;
  ok(
    'admin profile may, others not',
    (r = await f('u1', '/access')).b.profiles.join() === 'default' && !(await f('u2', '/access')).b.profiles.length,
    r,
  );
  ok(
    'refused until turned on',
    (await f('u1', '/ken/others')).s === 403 &&
      (await f('u2', '/default/others', 'POST', { key: 'u1|default', item })).s === 403 &&
      !h.getWatchState('u1', 'default').list.length,
  );
  ok(
    'only the admin turns it on',
    (await f('u2', '/adders')).s === 403 &&
      (await f('u2', '/adders', 'PUT', { key: 'u2|default', on: true })).s === 403 &&
      !h.getListAdders().length,
  );
  ok(
    'choices: all but the admin’s own',
    (r = await f('u1', '/adders')).b.map((x) => x.key).join() === 'u1|ken,u1|kid,u2|default' && r.b.every((x) => !x.on),
    r,
  );
  ok(
    'junk refused',
    (await f('u1', '/adders', 'PUT', { key: 'u9|x', on: true })).s === 400 &&
      (await f('u1', '/adders', 'PUT', { key: 'u1|ken', on: 'yes' })).s === 400 &&
      (await f('u1', '/adders', 'PUT', { key: 'u1|default', on: false })).s === 400,
  );
  ok(
    'add to a profile here',
    (r = await f('u1', '/default/others', 'POST', { key: 'u1|ken', item })).s === 200 &&
      r.b.find((x) => x.key === 'u1|ken').has &&
      h.getWatchState('u1', 'ken').list[0].tmdbId === 5,
    r,
  );
  ok(
    'dated now, on nobody else’s',
    h.getWatchState('u1', 'ken').list[0].addedAt > 1e12 &&
      !h.getWatchState('u2', 'default').list.length &&
      !h.getWatchState('u1', 'default').list.length,
  );
  await f('u1', '/default/others', 'POST', { key: 'u1|ken', item });
  ok('twice is once', h.getWatchState('u1', 'ken').list.length === 1);
  ok(
    'only this account, plain names',
    (r = await f('u1', '/default/others?type=movie&id=5')).b.map((x) => x.name + x.has).join() === 'Kittrue,Kidsfalse' &&
      r.b[1].kids === 'little',
    r,
  );
  ok('a show with the same id isn’t it', !(await f('u1', '/default/others?type=tv&id=5')).b[0].has);
  ok(
    'the admin can’t add to another account',
    (await f('u1', '/default/others', 'POST', { key: 'u2|default', item })).s === 400 &&
      !h.getWatchState('u2', 'default').list.length,
  );
  h.setProfiles('u2', [
    { id: 'default', name: 'Guest' },
    { id: 'g2', name: 'Mate' },
  ]);
  await f('u1', '/adders', 'PUT', { key: 'u2|default', on: true });
  ok(
    'a guest: theirs only',
    (r = await f('u2', '/default/others?type=movie&id=5')).b.map((x) => x.key).join() === 'u2|g2' &&
      (await f('u2', '/default/others', 'POST', { key: 'u1|default', item })).s === 400 &&
      (await f('u2', '/default/others', 'POST', { key: 'u2|g2', item })).s === 200 &&
      !h.getWatchState('u1', 'default').list.length,
    r,
  );
  ok(
    'bad adds refused',
    (await f('u1', '/default/others', 'POST', { key: 'u1|default', item })).s === 400 &&
      (await f('u1', '/default/others', 'POST', { key: 'u1|ken', item: { tmdbId: 'x' } })).s === 400 &&
      (await f('u1', '/default/others', 'POST', { key: 'u1|gone', item })).s === 400 &&
      (await f('u1', '/default/others', 'POST', {})).s === 400,
  );
  await f('u1', '/default/others', 'POST', { key: 'u1|kid', item });
  ok('plain add lets nothing through', !h.watchStateFor('u1', 'kid', true).allowed);
  await f('u1', '/default/others', 'POST', { key: 'u1|kid', item, over: true });
  let k = h.watchStateFor('u1', 'kid', true);
  ok('agreed to: let through', k.allowed.join() === 'movie:5' && k.list.length === 1, k);
  ok('only counts on a kids profile', !h.watchStateFor('u1', 'kid', false).allowed);
  await f('u1', '/default/others', 'POST', { key: 'u1|ken', item, over: true });
  ok('nothing kept for a grown-up', !h.getWatchState('u1', 'ken').allowed);
  h.applyOps('u1', 'kid', [{ op: 'list-add', item: { ...item, tmdbId: 9 }, over: true }]);
  ok('it can’t let itself', h.watchStateFor('u1', 'kid', true).allowed.join() === 'movie:5');
  await f('u1', '/hidden', 'PUT', { profileId: 'kid', item, hidden: true });
  k = h.watchStateFor('u1', 'kid', true);
  ok('hiding wins', !k.list.some((i) => i.tmdbId === 5) && k.hidden.join() === 'movie:5', k);
  h.applyOps('u1', 'kid', [
    { op: 'list-add', item: { ...item, tmdbId: 21 } },
    { op: 'list-add', item: { ...item, tmdbId: 22, type: 'tv' } },
  ]);
  r = await f('u1', '/allow', 'POST', { profileId: 'kid' });
  k = h.watchStateFor('u1', 'kid', true);
  ok(
    'the whole list let through',
    r.s === 200 &&
      r.b.count === h.getWatchState('u1', 'kid').list.length &&
      ['movie:21', 'tv:22', 'movie:5'].every((x) => k.allowed.includes(x)) &&
      new Set(k.allowed).size === k.allowed.length,
    [r, k],
  );
  ok('hidden stays hidden', k.hidden.join() === 'movie:5' && !k.list.some((i) => i.tmdbId === 5));
  h.applyOps('u1', 'kid', [{ op: 'list-add', item: { ...item, tmdbId: 30 } }]);
  ok('not what’s added later', !h.watchStateFor('u1', 'kid', true).allowed.includes('movie:30'));
  ok(
    'only kids on this account',
    (await f('u1', '/allow', 'POST', { profileId: 'ken' })).s === 400 &&
      (await f('u2', '/allow', 'POST', { profileId: 'kid' })).s === 400 &&
      (await f('u1', '/allow', 'POST', {})).s === 400,
  );
  ok('someone else’s profile id is no use', (await f('u2', '/ken/others')).s === 403);
  console.log(bad + ' failed');
  s.close();
  setTimeout(() => process.exit(bad ? 1 : 0), 1800);
});
