// Saved wheels: whose they are, and who sees them.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'wh'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/store'; export * from '${R}server/src/history'; export {configRouter} from '${R}server/src/configRoutes';`,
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
  ['u1', 'boss', 'admin'],
  ['u2', 'pal', 'user'],
])
  h.createUser({ id, username, role, passwordHash: 'x', createdAt: 'x' });
h.setProfiles('u1', [
  { id: 'default', name: 'A' },
  { id: 'b', name: 'B' },
]);
h.setProfiles('u2', [
  { id: 'default', name: 'C' },
  { id: 'd', name: 'D', kids: 'older' },
]);
const call = (m, url, user, body) =>
  new Promise((res) => {
    let code = 200;
    h.configRouter.handle(
      {
        method: m,
        url,
        originalUrl: url,
        baseUrl: '',
        userId: user,
        userRole: user === 'u1' ? 'admin' : 'user',
        body,
        query: {},
        headers: {},
        get() {},
      },
      {
        set() {},
        status(c) {
          code = c;
          return this;
        },
        json(o) {
          res({ code, out: o });
        },
      },
      (e) => res({ code: e ? 500 : 404, e: String(e) }),
    );
  });
const W = (id, shared, name = 'w') => ({ id, name, items: [], removeAfterSpin: false, shared, createdAt: 'x', updatedAt: 'x' });
const ids = async (u, p) => (await call('GET', '/wheels/' + p, u)).out.map((w) => w.id).join();
(async () => {
  await call('PUT', '/wheels/default/s1', 'u1', W('s1', true));
  await call('PUT', '/wheels/default/p1', 'u1', W('p1', false));
  await call('PUT', '/wheels/d/s2', 'u2', W('s2', true));
  ok('own profile sees both', (await ids('u1', 'default')) === 's1,p1', await ids('u1', 'default'));
  ok('other profile sees the shared one only', (await ids('u1', 'b')) === 's1');
  ok('another account sees neither', (await ids('u2', 'default')) === 's2', await ids('u2', 'default'));
  ok('nor the admin theirs', !(await ids('u1', 'b')).includes('s2'));
  ok('another account can’t change it', (await call('PUT', '/wheels/default/s1', 'u2', W('s1', true, 'x'))).code === 403);
  ok('or delete it', (await call('DELETE', '/wheels/default/s1', 'u2')).code === 403 && (await ids('u1', 'b')) === 's1');
  ok(
    'the other profile can change it, in place',
    (await call('PUT', '/wheels/b/s1', 'u1', W('s1', true, 'new'))).code === 200 &&
      (await call('GET', '/wheels/default', 'u1')).out[0].name === 'new' &&
      (await ids('u1', 'default')) === 's1,p1',
  );
  ok('and delete it', (await call('DELETE', '/wheels/b/s1', 'u1')).code === 200 && (await ids('u1', 'default')) === 'p1');
  ok('gone is fine', (await call('DELETE', '/wheels/b/zz', 'u1')).code === 200);
  const s = h.stats({ days: 30, tz: 0, limit: 9 });
  ok(
    'everyone listed before watching anything',
    s.people.map((p) => p.name).join() === 'A (boss),B (boss),C (pal),D (pal)',
    s.people,
  );
  ok('asking for one of them', h.stats({ days: 30, tz: 0, limit: 9, who: 'u2|default' }).history.length === 0);
  const T = Date.now();
  const play = (secs) => {
    for (let i = 0; i <= secs; i += 10)
      h.noteOps(
        'u2',
        'default',
        [
          {
            op: 'progress-set',
            value: {
              type: 'movie',
              tmdbId: 9,
              title: 'F',
              position: i + 5,
              duration: 6000,
              watched: false,
              release: { title: 'F.1080p' },
            },
          },
        ],
        { device: 'TV', away: false },
        T - 200000 + i * 1000,
      );
  };
  play(40);
  ok('40 s: not in history', h.stats({ days: 30, tz: 0, limit: 9 }).history.length === 0);
  play(80);
  ok('over a minute: there', h.stats({ days: 30, tz: 0, limit: 9, who: 'u2|default' }).history.length === 1);
  fs.rmSync(D, { recursive: true, force: true });
  console.log(bad ? bad + ' FAILED' : 'all ok');
  process.exit(bad ? 1 : 0);
})();
