// Hiding titles from kids profiles.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'hi'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/listRoutes'; export * from '${R}server/src/watchRoutes'; export * from '${R}server/src/configRoutes'; export * from '${R}server/src/watchStore'; export * from '${R}server/src/deviceLock'; export {initStore,createUser,setProfiles} from '${R}server/src/store'; export {default as express} from '${R}server/node_modules/express';`,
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
const P = [
  { id: 'default', name: 'Jamie' },
  { id: 'kid', name: 'Pip', kids: 'little' },
  { id: 'big', name: 'Max', kids: 'teens', listOnly: true },
];
h.setProfiles('u1', P);
h.setProfiles('u2', [
  { id: 'default', name: 'Guest' },
  { id: 'gk', name: 'Theirs', kids: 'little' },
]);
const app = h.express();
app.use(h.express.json());
app.use((q, r, n) => {
  q.userId = q.get('x-u');
  q.userRole = q.userId === 'u1' ? 'admin' : 'user';
  q.device = 'd';
  n();
});
app.use('/api/lists', h.listRouter);
app.use('/api/watch', h.watchRouter);
app.use('/api', h.configRouter);
const s = app.listen(0, async () => {
  const B = `http://127.0.0.1:${s.address().port}/api`;
  const f = async (u, p, m, b) => {
    const r = await fetch(B + p, {
      method: m ?? 'GET',
      headers: { 'x-u': u, 'content-type': 'application/json' },
      body: b && JSON.stringify(b),
    });
    return { s: r.status, b: await r.json().catch(() => null) };
  };
  const film = { tmdbId: 5, type: 'movie', title: 'Film', poster: 'http://p/x.jpg', year: '2020' },
    show = { tmdbId: 5, type: 'tv', title: 'Show' };
  let r;
  const add = (id, i) => h.applyOps('u1', id, [{ op: 'list-add', item: { ...i, addedAt: 1 } }]);
  add('kid', film);
  add('kid', show);
  add('default', film);
  h.applyOps('u1', 'kid', [
    { op: 'progress-set', value: { ...film, position: 600, duration: 5000, updatedAt: 9 } },
    { op: 'progress-set', value: { ...show, season: 1, episode: 2, position: 600, duration: 5000, updatedAt: 9 } },
  ]);
  const put = (profileId, item, hidden, u = 'u1') => f(u, '/lists/hidden', 'PUT', { profileId, item, hidden });
  ok('kids profiles only', (r = await f('u1', '/lists/hidden')).b.map((x) => x.id + x.titles.length).join() === 'kid0,big0', r);
  r = await put('kid', film, true);
  ok('hidden, with its title', r.s === 200 && r.b[0].titles[0].title === 'Film' && !r.b[1].titles.length, r);
  await put('kid', film, true);
  ok('twice is once', h.getWatchState('u1', 'kid').hidden.length === 1);
  r = (await f('u1', '/watch/kid')).b;
  ok(
    'gone from list and progress; the show with that id stays',
    r.list.length === 1 &&
      r.list[0].type === 'tv' &&
      Object.keys(r.progress).join() === 'tv:5:1:2' &&
      r.hidden.join() === 'movie:5',
    r,
  );
  r = (await f('u1', '/watch/default')).b;
  ok('a grown-up still has it', r.list.length === 1 && !('hidden' in r), r);
  ok('nothing lost', h.getWatchState('u1', 'kid').list.length === 2);
  const w = {
    id: 'w1',
    name: 'W',
    items: [
      { id: 'movie-5', mediaType: 'movie', tmdbId: 5, title: 'Film' },
      { id: 'tv-5', mediaType: 'tv', tmdbId: 5, title: 'Show' },
    ],
    removeAfterSpin: false,
    shared: false,
    createdAt: 'x',
    updatedAt: 'x',
  };
  await f('u1', '/wheels/kid/w1', 'PUT', w);
  r = await f('u1', '/wheels/kid');
  ok('off their wheels', r.b[0].items.map((i) => i.id).join() === 'tv-5', r);
  ok(
    'another account can’t',
    (await put('kid', film, false, 'u2')).s === 400 && (await f('u2', '/lists/hidden')).b.map((x) => x.id).join() === 'gk',
  );
  ok(
    'not a grown-up profile, not junk',
    (await put('default', film, true)).s === 400 &&
      (await put('kid', { tmdbId: 'x' }, true)).s === 400 &&
      (await put('kid', film, 'yes')).s === 400,
  );
  h.setProfiles('u1', [P[0], { id: 'kid', name: 'Pip' }, P[2]]);
  r = (await f('u1', '/watch/kid')).b;
  ok('not a kids profile any more: all back', r.list.length === 2 && !r.hidden, r);
  h.setProfiles('u1', P);
  await put('kid', film, false);
  r = (await f('u1', '/watch/kid')).b;
  ok('shown again as it was', r.list.length === 2 && r.progress['movie:5'].position === 600 && !r.hidden, r);
  await put('kid', film, true);
  await f('u1', '/lists/default/others', 'POST', { key: 'u1|kid', item: film });
  ok('adding it to their list shows it', !h.getWatchState('u1', 'kid').hidden.length);
  ok(
    'a locked device can’t look or change',
    !h.lockedMay('GET', '/api/lists/hidden', 'kid') &&
      !h.lockedMay('PUT', '/api/lists/hidden', 'kid') &&
      h.lockedMay('GET', '/api/watch/kid', 'kid'),
  );
  console.log(bad + ' failed');
  s.close();
  setTimeout(() => process.exit(bad ? 1 : 0), 1800);
});
