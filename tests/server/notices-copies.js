// Notifications for episodes that are due: told once an indexer has a copy, not by the clock. TMDB and the indexer are stand-ins.
const fs = require('fs'),
  path = require('path'),
  http = require('http'),
  http2 = require('http2'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'nc'));
require(R + 'server/node_modules/esbuild').buildSync({ entryPoints: [R + 'server/src/index.ts'], bundle: true, platform: 'node', outfile: D + '/o.js', logLevel: 'error', absWorkingDir: R + 'server' });
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 700));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms)),
  day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const ep = (s, e, d) => ({ season_number: s, episode_number: e, air_date: d, name: 'Episode ' + e });
let T = {};
http2
  .createServer((q, r) => {
    const v = T[q.url.split('?')[0].slice(2)];
    r.writeHead(v ? 200 : 404, { 'content-type': 'application/json' });
    r.end(JSON.stringify(v ?? {}));
  })
  .listen(9362);
/** By TVDB id: what's posted, or 'down'. */
const posted = {};
const asked = [];
http
  .createServer((q, r) => {
    const u = new URL(q.url, 'http://x').searchParams;
    asked.push(u);
    const v = posted[u.get('tvdbid')] ?? [];
    if (v === 'down') {
      r.writeHead(500);
      return r.end();
    }
    r.end(`<rss><channel>${v.map(([t, d]) => `<item><title>${t}</title><guid>${t}</guid><pubDate>${new Date(d ?? Date.now()).toUTCString()}</pubDate><link>http://127.0.0.1:9363/get/${t}?apikey=KEY1</link><newznab:attr name="size" value="2000000000"/></item>`).join('')}</channel></rss>`);
  })
  .listen(9363);
let srv;
const end = (c) => {
  srv?.kill();
  process.exit(c);
};
setTimeout(() => {
  console.log('timeout');
  end(1);
}, 60000);
const start = async () => {
  srv = spawn(process.execPath, [D + '/o.js'], {
    env: { ...process.env, PORT: '9361', WALKERLAB_DATA_DIR: D, WALKERLAB_ADMIN_USERNAME: 'boss', WALKERLAB_ADMIN_PASSWORD: 'password1', WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9362', WALKERFLIX_NOTICES_MS: '400' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => srv.stdout.on('data', (d) => String(d).includes('listening') && r()));
  const go = (tok) => async (method, p, b) => {
    const r = await fetch('http://127.0.0.1:9361' + p, { method, headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) }, body: b ? JSON.stringify(b) : undefined });
    return r.json().catch(() => ({}));
  };
  return go((await go()('POST', '/api/auth/login', { username: 'boss', password: 'password1' })).sessionId);
};
(async () => {
  const au = [{ id: 1000, origin_country: 'AU' }],
    us = [{ id: 1001, origin_country: 'US' }];
  const show = (id, networks, last, next) => ({ networks, external_ids: { tvdb_id: id * 10 }, last_episode_to_air: last, next_episode_to_air: next ?? null });
  for (let i = 1; i <= 8; i++) T['/tv/' + i] = show(i, au, ep(2, 6, day(-300)));
  let A = await start();
  await A('PUT', '/api/config/default/tmdb', { baseUrl: '', apiKey: 'TMDBKEY' });
  await A('PUT', '/api/config/default/indexer1', { baseUrl: 'http://127.0.0.1:9363', apiKey: 'KEY1' });
  await A('POST', '/api/watch/default/ops', { ops: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ op: 'list-add', item: { type: 'tv', tmdbId: i, title: 'Show ' + i, addedAt: Date.now() } })) });
  await A('GET', '/api/notices/default/new');
  // My List is saved a second and a half after it changes.
  await zz(3000);
  ok('what was already out isn’t searched for', !asked.length, asked.map(String));
  srv.kill();
  await new Promise((r) => srv.once('exit', r));

  const due = (i, networks, d) => {
    T['/tv/' + i] = show(i, networks, ep(2, 6, day(-300)), ep(3, 1, d));
    T[`/tv/${i}/season/3`] = { episodes: [ep(3, 1, d), ep(3, 2, d), ep(3, 3, day(7))] };
  };
  due(1, au, day(0)); // today, and there's a copy
  posted[10] = [['Show.1.S03E01.1080p.WEB-DL.H.264-A']];
  due(2, au, day(0)); // today, no copy yet
  due(3, us, day(1)); // tomorrow evening in America
  posted[30] = [['Show.3.S03E01.1080p.WEB-DL.H.264-FAKE']];
  due(4, au, day(0)); // only an old pack
  posted[40] = [['Show.4.S03.1080p.WEB-DL.H.264-OLD', Date.now() - 30 * 864e5]];
  due(5, au, day(-2)); // surely out by its date, but nowhere to be found
  due(6, au, day(-5)); // the same, for days
  due(7, au, day(-2)); // the indexer isn't answering
  posted[70] = 'down';
  due(8, au, day(0)); // the indexer isn't answering, and it may not be out
  posted[80] = 'down';
  A = await start();
  const told = async () => Object.fromEntries((await A('GET', '/api/notices/default/new?after=0')).notices.map((n) => [n.title, n.body]));
  /** Until these are told, then a little longer for any that shouldn't be. */
  const until = async (...names) => {
    for (let n = 0; n < 60 && !names.every((x) => by[x]); n++) by = (await zz(250), await told());
    await zz(900);
    by = await told();
  };
  let by = {};
  await until('Show 1', 'Show 6', 'Show 7');
  ok('out in Australia today, with a copy: told', by['Show 1'] === 'Season 3 is out: 2 episodes to watch', by);
  ok('no copy yet: waits', !by['Show 2'], by);
  ok('not due yet: a fake isn’t believed, or looked for', !by['Show 3'] && !asked.some((u) => u.get('tvdbid') === '30'), by);
  ok('a pack from before it came out doesn’t count', !by['Show 4'], by);
  ok('its date has passed, still no copy: waits', !by['Show 5'], by);
  ok('days with no copy: told anyway', !!by['Show 6'], by);
  ok('indexer down: by its date', !!by['Show 7'] && !by['Show 8'], by);
  ok('found once, not looked for again', asked.filter((u) => u.get('tvdbid') === '10').length === 1);
  ok('never searched by name', asked.every((u) => u.get('t') === 'tvsearch' && u.get('season') === '3' && u.get('ep') === '1'), asked.map(String));
  posted[20] = [['Show.2.S03E01.720p.WEB-DL.H.264-B']];
  posted[40].push(['Show.4.S03.1080p.WEB-DL.H.264-NEW']);
  await until('Show 2', 'Show 4');
  ok('told as soon as there’s a copy', !!by['Show 2'] && !!by['Show 4'], by);
  await zz(900);
  ok('once each', (await A('GET', '/api/notices/default/new?after=0')).notices.length === 5);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  end(bad ? 1 : 0);
})();
