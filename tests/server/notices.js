// Notifications on the real server: TMDB and the push services are stand-ins. Restarted between days, since answers from TMDB are kept a while.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  http2 = require('http2'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'nt'));
fs.writeFileSync(
  D + '/push.js',
  `const real=require(${JSON.stringify(R + 'server/node_modules/web-push')});module.exports={generateVAPIDKeys:real.generateVAPIDKeys,sendNotification:async(s,b,o)=>{real.generateRequestDetails(s,b,o);const r=await fetch('http://127.0.0.1:9481/',{method:'POST',body:JSON.stringify({to:s.endpoint,m:JSON.parse(b),subject:o.vapidDetails.subject})});if(r.status!==201)throw Object.assign(new Error('x'),{statusCode:r.status});}};`,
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
  .listen(9481);
let T = {};
let down = false;
http2
  .createServer((q, r) => {
    const p = q.url.split('?')[0].slice(2);
    const v = T[p];
    r.writeHead(down ? 500 : v ? 200 : 404, { 'content-type': 'application/json' });
    r.end(JSON.stringify(v ?? {}));
  })
  .listen(9482);
let srv;
const P = 'http://127.0.0.1:9480';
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
      PORT: '9480',
      WALKERLAB_DATA_DIR: D,
      WALKERLAB_ADMIN_USERNAME: 'boss',
      WALKERLAB_ADMIN_PASSWORD: 'password1',
      WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9482',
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
  const net = [{ id: 213 }];
  T = {
    '/tv/1': { last_episode_to_air: ep(1, 4, day(-9)), next_episode_to_air: ep(1, 5, day(5)) },
    '/tv/2': { last_episode_to_air: ep(1, 8, day(-300)), next_episode_to_air: null },
    '/tv/3': { last_episode_to_air: ep(2, 3, day(-8)), next_episode_to_air: null },
    '/tv/4': { last_episode_to_air: null, next_episode_to_air: null },
    '/tv/5': { last_episode_to_air: ep(1, 1, day(-7)) },
    '/tv/6': { last_episode_to_air: ep(1, 1, day(-7)) },
    '/movie/1': film({ release_dates: { results: [rel('US', 3, day(-60))] } }),
    '/movie/2': film({ release_dates: { results: [rel('AU', 3, day(5))] } }),
    '/movie/3': film({ release_dates: { results: [rel('US', 4, day(-900))] } }),
    '/movie/4': film(),
  };
  await start();
  let A = call(await login('boss', 'password1'));
  await A('PUT', '/api/config/default/tmdb', { baseUrl: '', apiKey: 'TMDBKEY' });
  await A('POST', '/api/watch/default/ops', {
    ops: [
      ...[1, 2, 3, 4, 5, 6].map((i) => item('tv', i, 'Show ' + i)),
      ...[1, 2, 3, 4].map((i) => item('movie', i, 'Film ' + i)),
    ],
  });
  let r = await A('GET', '/api/notices/default');
  ok(
    'settings, all on',
    Object.values(r.j.prefs).length === 4 && Object.values(r.j.prefs).every(Boolean) && r.j.key.length > 80,
    r,
  );
  ok('needs signing in', (await call()('GET', '/api/notices/default')).s === 401);
  ok('no such profile', (await A('GET', '/api/notices/nobody')).s === 404);
  for (const e of [
    'https://example.com/x',
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://192.168.1.1/x',
    'https://fcm.googleapis.com:8443/x',
  ])
    ok(
      'not sent to ' + e,
      (await A('PUT', '/api/notices/default/browser', { subscription: { ...sub('x'), endpoint: e } })).s === 400,
    );
  const mine = sub('mine');
  r = await A('PUT', '/api/notices/default/browser', { subscription: mine });
  ok('browser signed up', r.j.on, r);
  await A('PUT', '/api/notices/default', { prefs: { seasons: 'no', other: true }, region: 'AU' });
  ok('silly settings ignored', (await A('GET', '/api/notices/default')).j.prefs.seasons === true);
  ok(
    'knows this browser',
    (await A('POST', '/api/notices/default/browser', { endpoint: mine.endpoint })).j.on === true &&
      (await A('POST', '/api/notices/default/browser', { endpoint: 'https://x' })).j.on === false,
  );
  r = await A('POST', '/api/notices/default/test', { endpoint: mine.endpoint });
  ok('test sent', r.j.ok && sent.length === 1 && /working/.test(sent[0].m.body) && !/@/.test(sent[0].subject), [r, sent]);
  sent.length = 0;
  r = await A('GET', '/api/notices/default/new');
  ok('android: only its place', r.j.last === 0 && r.j.notices.length === 0, r);
  await zz(1500);
  ok('nothing about what was already out', sent.length === 0, sent);
  await A('POST', '/api/watch/default/ops', {
    ops: [
      {
        op: 'progress-set',
        value: {
          type: 'tv',
          tmdbId: 6,
          season: 1,
          episode: 2,
          title: 'Show 6',
          position: 0,
          duration: 100,
          watched: true,
          updatedAt: Date.now(),
        },
      },
    ],
  });
  await zz(1900);
  await stop();
  // Time goes by.
  T = {
    ...T,
    '/tv/1': { last_episode_to_air: ep(1, 5, day(-2), 'The Storm') },
    '/tv/1/season/1': { episodes: [ep(1, 4, day(-9)), ep(1, 5, day(-2), 'The Storm'), ep(1, 6, day(5))] },
    '/tv/2': { networks: net, last_episode_to_air: ep(1, 8, day(-300)), next_episode_to_air: ep(2, 1, day(-1)) },
    '/tv/2/season/2': { episodes: [1, 2, 3].map((e) => ep(2, e, day(-1))) },
    '/tv/3': { last_episode_to_air: ep(2, 3, day(-8)), next_episode_to_air: ep(2, 4, day(0)) }, // tonight: not aired yet
    '/tv/4': { last_episode_to_air: ep(1, 1, day(-2)) },
    '/tv/4/season/1': { episodes: [ep(1, 1, day(-2)), ep(1, 2, day(5))] },
    '/tv/5': { last_episode_to_air: ep(1, 2, day(-40)) },
    '/tv/5/season/1': { episodes: [ep(1, 1, day(-47)), ep(1, 2, day(-40))] },
    '/tv/6': { last_episode_to_air: ep(1, 2, day(-2)) },
    '/tv/6/season/1': { episodes: [ep(1, 1, day(-7)), ep(1, 2, day(-2))] },
    '/movie/1': film({ release_dates: { results: [rel('US', 3, day(-60)), rel('GB', 4, day(-1))] } }),
    '/movie/2': film({ release_dates: { results: [rel('AU', 3, day(-1))] } }),
    '/movie/4': film({ release_date: day(-9000), 'watch/providers': { results: { AU: { flatrate: [{}] } } } }),
  };
  await start();
  A = call(await login('boss', 'password1'));
  await zz(2500);
  r = await A('GET', '/api/notices/default/new?after=0');
  const by = Object.fromEntries(r.j.notices.map((n) => [n.title, n.body]));
  ok('new episode', by['Show 1'] === 'New episode: S1 E5 · The Storm', by);
  const seasons = Object.fromEntries(r.j.notices.map((n) => [n.title, n.season]));
  ok('which season to open', seasons['Show 1'] === 1 && seasons['Show 2'] === 2 && seasons['Film 1'] === undefined, seasons);
  ok('whole season', by['Show 2'] === 'Season 2 is out: 3 episodes to watch', by);
  ok('tonight’s isn’t out yet', !('Show 3' in by), by);
  ok('first ever episode', by['Show 4'] === 'Season 1 has started', by);
  ok('old news left out', !('Show 5' in by), by);
  ok('watched already', !('Show 6' in by), by);
  ok('home release, anywhere', by['Film 1'] === 'Out now to watch at home', by);
  ok('cinemas, here', by['Film 2'] === 'In cinemas now', by);
  ok('an old film on a service isn’t news', !('Film 4' in by) && !('Film 3' in by), by);
  ok(
    'five at once: three and a summary',
    sent.length === 4 && /^2 more/.test(sent[3].m.title) && sent.slice(0, 3).every((x) => /^\/discover\/(tv\/\d\?season=\d|movie\/\d)$/.test(x.m.url)),
    sent,
  );
  ok('no keys in them', !JSON.stringify([sent, r.j]).includes('TMDBKEY'));
  ok('told once', (await zz(900), sent.length === 4));
  ok('android: after the last, nothing', (await A('GET', '/api/notices/default/new?after=' + r.j.last)).j.notices.length === 0);
  ok('android: a number from before a reset', (await A('GET', '/api/notices/default/new?after=99999')).j.notices.length === 5);
  await A('PUT', '/api/notices/default', { prefs: { episodes: false } });
  await stop();
  // Off for episodes; the browser is gone; signed out.
  sent.length = 0;
  T['/tv/1'] = { last_episode_to_air: ep(1, 6, day(-2)) };
  T['/tv/1/season/1'] = { episodes: [ep(1, 6, day(-2))] };
  T['/tv/2'] = { last_episode_to_air: ep(3, 1, day(-2)) };
  T['/tv/2/season/3'] = { episodes: [ep(3, 1, day(-2))] };
  await start();
  const two = await login('boss', 'password1');
  A = call(two);
  await zz(2000);
  ok(
    'only what’s wanted',
    sent.every((x) => x.m.title !== 'Show 1'),
    sent,
  );
  ok(
    'season told',
    sent.some((x) => x.m.body === 'Season 3 has started'),
    sent,
  );
  gone = mine.endpoint;
  await A('POST', '/api/notices/default/test', { endpoint: mine.endpoint });
  ok('a browser that’s gone is dropped', (await A('POST', '/api/notices/default/test', { endpoint: mine.endpoint })).s === 502);
  const b2 = sub('two');
  await A('PUT', '/api/notices/default/browser', { subscription: b2 });
  sent.length = 0;
  await A('POST', '/api/auth/logout');
  const B = call(await login('boss', 'password1'));
  r = await B('POST', '/api/notices/default/test', { endpoint: b2.endpoint });
  ok('signed out: nothing more', r.s === 502 && !sent.length, [r, sent]);
  const l = await login('boss', 'password1'),
    L = call(l);
  await L('POST', '/api/auth/lock', { profileId: 'default' });
  ok(
    'a locked device gets its own',
    (await L('GET', '/api/notices/default')).s === 200 && (await L('GET', '/api/notices/other')).s === 403,
  );
  await B('POST', '/api/notices/default/stop');
  await zz(900);
  ok('android off: stops looking', (await B('GET', '/api/notices/default')).s === 200);
  ok('kept sealed', !fs.readFileSync(D + '/notices.enc.json', 'utf8').includes('Show'));
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
