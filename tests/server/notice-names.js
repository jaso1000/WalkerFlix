// Notifications say which profile they are for. TMDB and the push services are stand-ins.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  http2 = require('http2'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'nn'));
fs.writeFileSync(
  D + '/push.js',
  `const real=require(${JSON.stringify(R + 'server/node_modules/web-push')});module.exports={generateVAPIDKeys:real.generateVAPIDKeys,sendNotification:async(s,b,o)=>{real.generateRequestDetails(s,b,o);const r=await fetch('http://127.0.0.1:9491/',{method:'POST',body:JSON.stringify({to:s.endpoint,m:JSON.parse(b),subject:o.vapidDetails.subject})});if(r.status!==201)throw Object.assign(new Error('x'),{statusCode:r.status});}};`,
);
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
  alias: { 'web-push': D + '/push.js' },
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 700));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms)),
  day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const sent = [];
let gone = '';
http
  .createServer((q, r) => {
    let b = '';
    q.on('data', (d) => (b += d)).on('end', () => {
      const x = JSON.parse(b);
      if (x.to === gone) {
        r.writeHead(410);
        return r.end();
      }
      sent.push(x);
      r.writeHead(201);
      r.end();
    });
  })
  .listen(9491);
let T = {};
let down = false;
http2
  .createServer((q, r) => {
    const p = q.url.split('?')[0].slice(2);
    const v = T[p];
    r.writeHead(down ? 500 : v ? 200 : 404, { 'content-type': 'application/json' });
    r.end(JSON.stringify(v ?? {}));
  })
  .listen(9492);
let srv;
const P = 'http://127.0.0.1:9490';
const stop = () =>
  new Promise((r) => {
    srv.once('exit', r);
    srv.kill();
  });
const end = (c) => {
  srv?.kill();
  process.exit(c);
};
setTimeout(() => {
  console.log('timeout');
  end(1);
}, 75000);
const start = async () => {
  srv = spawn(process.execPath, [D + '/o.js'], {
    env: {
      ...process.env,
      PORT: '9490',
      WALKERLAB_DATA_DIR: D,
      WALKERLAB_ADMIN_USERNAME: 'boss',
      WALKERLAB_ADMIN_PASSWORD: 'password1',
      WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9492',
      WALKERFLIX_NOTICES_MS: '400',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('listening') && r()));
};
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
const ep = (s, e, d, n) => ({ season_number: s, episode_number: e, air_date: d, name: n ?? 'Episode ' + e }),
  sub = (n) => ({
    endpoint: 'https://fcm.googleapis.com/fcm/send/' + n,
    keys: { p256dh: require('crypto').createECDH('prime256v1').generateKeys('base64url'), auth: 'AAAAAAAAAAAAAAAAAAAAAA' },
  });
const film = (o = {}) => ({ release_date: day(-200), release_dates: { results: [] }, 'watch/providers': { results: {} }, ...o }),
  rel = (c, type, d) => ({ iso_3166_1: c, release_dates: [{ type, release_date: d + 'T00:00:00.000Z' }] });
const item = (type, id, title) => ({
  op: 'list-add',
  item: { type, tmdbId: id, title, poster: '/p' + id + '.jpg', addedAt: Date.now() },
});
(async () => {
  const sw = R + 'public/notification-sw.js';
  T = { '/tv/1': { last_episode_to_air: ep(1, 4, day(-9)) }, '/tv/2': { last_episode_to_air: ep(1, 4, day(-9)) } };
  await start();
  let tok = await login('boss', 'password1'),
    A = call(tok);
  await A('PUT', '/api/config/default/tmdb', { baseUrl: '', apiKey: 'K' });
  let r = await A('PUT', '/api/profiles', [
    { id: 'default', name: 'Alex' },
    { id: 'sam1', name: 'Sam' },
  ]);
  const list = (await A('GET', '/api/profiles')).j;
  const ps = Array.isArray(list) ? list : list.profiles;
  const sam = ps.find((p) => p.name === 'Sam'),
    me = ps.find((p) => p.id === 'default');
  ok('two profiles', !!sam && !!me, [r, list]);
  r = await A('PUT', '/api/config/' + sam.id + '/tmdb', { baseUrl: '', apiKey: 'K' });
  await A('POST', '/api/watch/default/ops', { ops: [item('tv', 1, 'Both'), item('tv', 2, 'Mine')] });
  await A('POST', '/api/watch/' + sam.id + '/ops', { ops: [item('tv', 1, 'Both')] });
  const phone = sub('phone'),
    pc = sub('pc');
  for (const [p, s] of [
    ['default', phone],
    [sam.id, phone],
    ['default', pc],
  ])
    ok('signed up', (await A('PUT', '/api/notices/' + p + '/browser', { subscription: s })).j.on);
  await A('POST', '/api/notices/default/test', { endpoint: phone.endpoint });
  ok('a test has no name', sent.length === 1 && !sent[0].m.who && /^Notifications/.test(sent[0].m.body), sent);
  sent.length = 0;
  await zz(2500);
  ok('quiet first', !sent.length, sent);
  await stop();
  T = {
    '/tv/1': { last_episode_to_air: ep(1, 5, day(-2), 'The Storm') },
    '/tv/1/season/1': { episodes: [ep(1, 5, day(-2), 'The Storm')] },
    '/tv/2': { last_episode_to_air: ep(1, 5, day(-2)) },
    '/tv/2/season/1': { episodes: [ep(1, 5, day(-2))] },
  };
  await start();
  A = call(await login('boss', 'password1'));
  await zz(2500);
  const at = (e, t) =>
      sent
        .filter((x) => x.to === e.endpoint && x.m.title === t)
        .map((x) => x.m.body)
        .sort(),
    n = 'New episode: S1 E5 · The Storm';
  ok('phone: whose', JSON.stringify(at(phone, 'Both')) === JSON.stringify([me.name + ' · ' + n, 'Sam · ' + n].sort()), sent);
  ok('phone: only on one list', at(phone, 'Mine')[0] === me.name + ' · New episode: S1 E5', sent);
  ok('pc has one profile: no name', at(pc, 'Both')[0] === n && at(pc, 'Both').length === 1, sent);
  r = await A('GET', '/api/notices/' + sam.id + '/new?after=0');
  ok('android gets the name', r.j.name === 'Sam' && r.j.notices[0].body === n, r);
  // The worker itself, with what was really sent.
  const shown = new Map(),
    on = {};
  const self = {
    addEventListener: (k, f) => (on[k] = f),
    skipWaiting() {},
    registration: {
      getNotifications: async ({ tag }) => (shown.has(tag) ? [shown.get(tag)] : []),
      showNotification: async (t, o) => void shown.set(o.tag, { title: t, ...o }),
    },
  };
  new Function('self', fs.readFileSync(sw, 'utf8'))(self);
  const get = async (m) => {
    let p;
    on.push({ data: { json: () => m }, waitUntil: (x) => (p = x) });
    await p;
    return shown.get(m.tag);
  };
  const both = sent.filter((x) => x.to === phone.endpoint && x.m.title === 'Both').map((x) => x.m);
  ok('worker: first name', (await get(both[0])).body === both[0].body);
  let w = await get(both[1]);
  ok(
    'worker: both names on one',
    w.body === both[0].who + ' and ' + both[1].who + ' · ' + n && w.data.url === '/discover/tv/1?season=1',
    w,
  );
  w = await get(both[1]);
  ok('worker: not twice', w.body.split(' and ').length === 2, w);
  w = await get({ ...both[0], who: 'Jo', body: 'Jo · ' + n });
  ok('worker: three', /^\S+, \S+ and Jo · /.test(w.body), w);
  w = await get({ ...both[0], text: 'other', body: both[0].who + ' · other' });
  ok('worker: later news on its own', w.body === both[0].who + ' · other', w);
  w = await get({ title: 'T', body: 'B', tag: 'test' });
  ok('worker: plain', w.body === 'B');
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
