// Live details on the server: reports, history and the byte counts, with real HTTP.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'nw'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/history'; export * from '${R}server/src/nowPlaying'; export {statsRouter} from '${R}server/src/statsRoutes'; export {watchRouter} from '${R}server/src/watchRoutes'; export {initStore,createUser,setProfiles} from '${R}server/src/store';`,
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
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [id, username, role] of [
  ['u1', 'jamie', 'admin'],
  ['u2', 'guest', 'user'],
])
  h.createUser({
    id,
    username,
    role,
    passwordHash: 'x',
    createdAt: 'x',
    ...(role === 'user' ? { limits: { maxMbps: 20 } } : {}),
  });
h.setProfiles('u1', [{ id: 'default', name: 'Jamie' }]);
h.setProfiles('u2', [{ id: 'default', name: 'Guest' }]);
const call = (router, method, url, user, role, body, device = 'd1') =>
  new Promise((res) => {
    let code = 200;
    const headers = { 'x-walkerflix-device': 'TV app - Sony' };
    router.handle(
      {
        method,
        url,
        originalUrl: url,
        baseUrl: '',
        userId: user,
        userRole: role,
        device,
        ip: '192.168.1.9',
        body,
        query: {},
        headers,
        get: (k) => headers[k.toLowerCase()],
      },
      {
        set() {},
        setHeader() {},
        status(c) {
          code = c;
          return this;
        },
        json(o) {
          res({ code, out: o });
        },
      },
      (e) => res({ code: e ? 500 : 404, e }),
    );
  });
(async () => {
  const T = Date.now();
  const save = (at, pos) =>
    h.noteOps(
      'u2',
      'default',
      [
        {
          op: 'progress-set',
          value: {
            type: 'movie',
            tmdbId: 7,
            title: 'Film',
            position: pos,
            duration: 6000,
            watched: false,
            release: { title: 'Film.2024.1080p.WEB' },
          },
        },
      ],
      { device: h.deviceName('TV app - Sony', undefined), away: false },
      at,
    );
  for (let i = 10; i >= 0; i--) save(T - i * 10000, 1000 - i * 10);
  let n = h.watchingList(true);
  ok('older app: listed, no details', n.length === 1 && n[0].details === undefined && n[0].state === undefined, n);
  const body = {
    type: 'movie',
    tmdbId: 7,
    state: 'playing',
    position: 1001,
    duration: 6000,
    rows: [
      ['Bit rate', '24 Mbit/s'],
      ['x'.repeat(90), 'y'.repeat(900)],
      ['Bad\u0000\nname', 'a\u0007b'],
      'junk',
      [1, 2],
      ['', 'z'],
      ...Array.from({ length: 80 }, (_, i) => ['r' + i, 'v']),
    ],
  };
  let r = await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', body);
  ok('report taken, slow', r.code === 200 && r.out.again === 15000, r);
  n = h.watchingList(true)[0];
  ok('has details', n.details[0].join() === 'Bit rate,24 Mbit/s' && n.state === 'playing', n);
  ok(
    'tidied and limited',
    n.details[1][0].length === 40 &&
      n.details[1][1].length === 300 &&
      !/[\u0000-\u001f]/.test(JSON.stringify(n.details.flat().join(''))) &&
      n.details.length <= 44,
    n.details.length,
  );
  ok(
    'limit and address for the admin',
    n.details.some((x) => x[0] === 'Limited to' && x[1] === '20 Mbps') &&
      n.details.some((x) => x[0] === 'Address' && x[1] === '192.168.1.9'),
  );
  ok('no address for others', !h.watchingList(false)[0].details.some((x) => x[0] === 'Address'));
  ok('others refused', (await call(h.statsRouter, 'GET', '/now', 'u2', 'user')).code === 403);
  r = await call(h.statsRouter, 'GET', '/now', 'u1', 'admin');
  ok('/now', r.code === 200 && r.out.now.length === 1, r);
  r = await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', { ...body, state: 'paused' });
  ok('someone looking: fast', r.out.again === 3000, r);
  ok(
    'bad ones refused',
    (await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', { type: 'x', tmdbId: 1 })).code === 400 &&
      (await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', { type: 'tv', tmdbId: '1' })).code === 400 &&
      (await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', undefined)).code === 400,
  );
  ok(
    'wrong title or account shows nothing new',
    (await call(h.watchRouter, 'POST', '/default/now', 'u1', 'admin', body)).code === 200 && h.watchingList(true).length === 1,
  );
  ok(
    'paused stays past the last save',
    h.watchingList(true, T + 35000).length === 1 && h.watchingList(true, T + 35000)[0].state === 'paused',
  );
  ok('silent: gone', h.watchingList(true, T + 120000).length === 0);
  await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', { ...body, state: 'closed', rows: [] });
  ok('closed: gone at once', h.watchingList(true).length === 0);
  await call(h.watchRouter, 'POST', '/default/now', 'u2', 'user', body);
  ok('open again', h.watchingList(true).length === 1);
  // Byte counts: two responses on one kept-alive connection, and one cut off.
  const chunk = Buffer.alloc(1e6);
  let conn = 0;
  const srv = http
    .createServer(async (q, s) => {
      h.sending(s, 'd1', q.url.startsWith('/b') ? 'B' : 'A', 'As it is');
      if (q.url.includes('slow')) {
        s.write(chunk);
        await zz(4000);
        s.end(chunk);
      } else s.end(chunk);
    })
    .listen(0);
  srv.on('connection', () => conn++);
  await new Promise((r) => srv.once('listening', r));
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }),
    port = srv.address().port;
  const get = (p) =>
    new Promise((res) =>
      http.get({ port, path: p, agent }, (m) => {
        m.resume();
        m.on('end', res);
      }),
    );
  await get('/a');
  await get('/a');
  await zz(50);
  let s = h.sent('d1');
  ok('counts once per response on one connection', conn === 1 && Math.abs(s.bytes - 2e6) < 5000, [conn, s]);
  const p = get('/a?slow');
  await zz(2500);
  s = h.sent('d1');
  ok('counts while sending', Math.abs(s.bytes - 3e6) < 5000 && s.rate > 0, s);
  await p;
  await zz(2100);
  s = h.sent('d1');
  ok('all of it', Math.abs(s.bytes - 4e6) < 5000, s);
  n = h.watchingList(true)[0];
  ok(
    'shown',
    n.details.some((x) => x[0] === 'Server' && x[1] === 'As it is') &&
      n.details.some((x) => x[0] === 'Server sending' && / now · .* average · 4 MB so far/.test(x[1])),
    n.details.slice(-5),
  );
  await get('/b');
  await zz(50);
  ok('another film starts from zero', Math.abs(h.sent('d1').bytes - 1e6) < 5000);
  ok('other devices apart', h.sent('d2') === undefined);
  for (const f of fs.readdirSync(D)) if (/history/.test(f)) console.log('file', f);
  const all = h.stats({ days: 0, tz: 0, limit: 25 }, Date.now() + 3600e3);
  ok(
    'history kept without details',
    all.history.length === 1 && !('details' in all.history[0]) && !('state' in all.history[0]),
    all.history,
  );
  agent.destroy();
  srv.close();
  fs.rmSync(D, { recursive: true, force: true });
  console.log(bad ? bad + ' FAILED' : 'all ok');
  process.exit(bad ? 1 : 0);
})();
