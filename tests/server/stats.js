// The numbers on the stats page. From the start, with a pause, a jump, then the credits (position 0, watched).
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'st'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/history'; export * from '${R}server/src/statsRoutes'; export {initStore,createUser,deleteUserData,setProfiles} from '${R}server/src/store';`,
);
const build = (o) =>
  require(R + 'server/node_modules/esbuild').buildSync({
    entryPoints: [D + '/e.ts'],
    bundle: true,
    platform: 'node',
    outfile: D + '/' + o,
    logLevel: 'error',
    absWorkingDir: R + 'server',
  });
build('o.js');
const h = require(D + '/o.js');
h.initStore();
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : x);
};
for (const [id, username, role] of [
  ['u1', 'jamie', 'admin'],
  ['u2', 'guest', 'user'],
])
  h.createUser({ id, username, role, passwordHash: 'x', createdAt: 'x' });
h.setProfiles('u1', [
  { id: 'default', name: 'Jamie' },
  { id: 'ken', name: 'Kit' },
]);
const TV = { device: 'TV app - Sony', away: false },
  WEB = { device: 'Chrome on Windows', away: true },
  REL = { title: 'Some.Film.2024.2160p.REMUX' };
const T0 = Date.now() - 3 * 3600e3;
const set = (o) => [
  {
    op: 'progress-set',
    value: { type: 'movie', tmdbId: 1, title: 'Film', position: 0, duration: 6000, watched: false, release: REL, ...o },
  },
];
const play = (u, p, o, from, start, pos, secs, step = 10) => {
  for (let s = 0; s <= secs; s += step)
    h.noteOps(u, p, set({ ...o, position: pos + s, updatedAt: start + s * 1000 - 9e6 }), from, start + s * 1000);
  return start + secs * 1000;
};
const S = (o = {}, now = Date.now()) => h.stats({ days: 30, tz: 600, limit: 25, ...o }, now);
// From the start, with a pause, a jump, then the credits (position 0, watched).
let t = play('u1', 'default', {}, TV, T0, 60, 600);
let s = S({}, t + 5000);
ok('playing now', s.now.length === 1 && s.now[0].position === 660 && s.now[0].quality === '4K');
ok('began at the beginning', s.now[0].start === T0 - 60000 && s.now[0].played === 660, JSON.stringify(s.now[0]));
ok('not now once saves stop', S({}, t + 60000).now.length === 0);
t = play('u1', 'default', {}, TV, t + 600e3, 665, 100); // 10 minute pause
s = S({}, t);
ok('pause not counted', s.history[0].played === 765, s.history[0].played);
ok('still one viewing', s.total.plays === 1);
t += 10000;
h.noteOps('u1', 'default', set({ position: 5400, updatedAt: t }), TV, t);
s = S({}, t);
ok(
  'skip counts as seconds, not an hour',
  s.history[0].played <= 777 && s.history[0].percent === 90,
  JSON.stringify(s.history[0]),
);
t += 10000;
h.noteOps('u1', 'default', set({ position: 0, watched: true, updatedAt: t }), TV, t);
s = S({}, t);
ok('finished', s.history[0].finished && s.history[0].percent === 100 && s.history[0].position === undefined);
// Things that aren't playback.
h.noteOps('u1', 'default', set({ tmdbId: 50, watched: true, position: 0 }), TV, t);
h.noteOps('u1', 'default', set({ tmdbId: 51, position: 500, release: undefined }), TV, t);
h.noteOps(
  'u1',
  'default',
  Array.from({ length: 30 }, (_, i) => set({ tmdbId: 100 + i, position: 900 })[0]),
  TV,
  t,
);
h.noteOps(
  'u1',
  'default',
  [null, { op: 'progress-set' }, { op: 'list-add' }, { op: 'progress-set', value: { tmdbId: 'x' } }],
  TV,
  t,
);
ok('marking, imports, uploads and junk ignored', S({}, t).total.plays === 1 && S({}, t).now.length === 1);
play('u1', 'default', { tmdbId: 9, title: 'Peek' }, TV, T0, 200, 30);
ok('under a minute left out', S({}, t).total.plays === 1);
// Two people at once, one over the internet; an episode; then a rewatch over half an hour later.
play(
  'u1',
  'ken',
  { type: 'tv', tmdbId: 7, title: 'Show', season: 2, episode: 3, episodeTitle: 'Three', release: { title: 'Show.S02E03.1080p' } },
  WEB,
  T0 + 60e3,
  300,
  1200,
);
play('u2', 'default', { tmdbId: 1, title: 'Film' }, WEB, T0 + 120e3, 300, 900);
s = S();
ok('peak of 3', s.peak.streams === 3, JSON.stringify(s.peak));
ok('away', s.total.away === 2);
ok(
  'show with episode',
  s.shows[0].name === 'Show' && s.history.some((x) => x.season === 2 && x.episode === 3 && x.quality === '1080p'),
);
ok('film: 2 plays by 2 people', s.movies[0].plays === 2 && s.movies[0].people === 2);
ok(
  'people named with account',
  s.people
    .map((p) => p.name)
    .sort()
    .join() === 'Home Lab (guest),Jamie (jamie),Kit (jamie)',
  JSON.stringify(s.people),
);
ok('one person', S({ who: 'u1|ken' }).total.plays === 1 && S({ who: 'u1|ken' }).people.length === 3);
ok(
  'sums agree',
  [s.daily, s.weekday, s.hour].every((a) => Math.abs(a.reduce((x, y) => x + y) - s.total.seconds) < 30),
  JSON.stringify([s.total, s.daily]),
);
ok('7 days has 7 bars', S({ days: 7 }).daily.length === 7);
ok(
  'paged',
  (() => {
    const a = S({ limit: 2 }),
      b = S({ limit: 2, before: a.history[1].start });
    return a.more && !b.more && b.history.length === 1;
  })(),
);
{
  const f = S({ search: 'fil' });
  ok(
    'search a film: plays, finished, people',
    f.total.plays === 2 &&
      f.movies[0].plays === 2 &&
      f.movies[0].finished === 1 &&
      f.movies[0].people === 2 &&
      f.history.length === 2 &&
      f.shows.length === 0,
  );
  ok(
    'search an episode',
    ['s2e3', 'S02E03', 'show three', 'SHÓW', 'season 2'].every((x) => S({ search: x }).total.plays === 1) &&
      S({ search: 's3e3' }).total.plays === 0 &&
      S({ search: 'show film' }).total.plays === 0,
  );
  const all = S(),
    d = all.dates[0].day,
    on = S({ day: d, days: 7 });
  ok(
    'one day',
    on.total.plays === all.dates[0].plays &&
      on.daily.length === 0 &&
      on.hour.length === 24 &&
      S({ day: d - 40 }).total.plays === 0 &&
      S({ day: d - 40 }).dates.length === all.dates.length,
  );
  ok(
    'every viewing has its day',
    all.dates.reduce((n, x) => n + x.plays, 0) === 3 && Math.floor((all.history[0].start + 600 * 6e4) / 864e5) === d,
  );
}
{
  const a = S();
  h.createUser({ id: 'u3', username: 'idle', role: 'user', passwordHash: 'x', createdAt: 'x' });
  const b = S();
  ok(
    'every account, used or not',
    b.byAccount.map((x) => x.key).join() === 'u1,u2,u3' &&
      b.byAccount[2].seconds === 0 &&
      b.byAccount[0].people === 2 &&
      b.byAccount.reduce((n, x) => n + x.plays, 0) === a.total.plays,
    JSON.stringify(b.byAccount),
  );
  ok(
    'accounts hold their profiles, plain names',
    b.accounts
      .find((x) => x.key === 'u1')
      .people.map((p) => p.name)
      .join() === 'Jamie,Kit',
    JSON.stringify(b.accounts),
  );
  const u = S({ who: 'u1' });
  ok(
    'one account: only its plays, by profile',
    u.total.plays === 2 &&
      u.history.every((x) => /jamie/.test(x.who)) &&
      u.active.length === 2 &&
      !u.byAccount.length &&
      u.active.every((x) => !x.name.includes('(')),
    JSON.stringify(u.active),
  );
  ok('an unused account: its profile at nothing', S({ who: 'u3' }).active.length === 1 && S({ who: 'u3' }).total.plays === 0);
  ok('no such account', S({ who: 'zz' }).total.plays === 0);
  h.deleteUserData('u3');
}
h.flushHistory();
const F = D + '/history.enc.jsonl';
const lines = () => fs.readFileSync(F, 'utf8').split('\n').filter(Boolean).length;
ok('saved: 3 lines, encrypted', lines() === 3 && !fs.readFileSync(F, 'utf8').includes('Film'));
const per = Math.round(fs.statSync(F).size / 3);
console.log('     bytes each', per, '-> 20,000 =', ((per * 2e4) / 1e6).toFixed(1), 'MB');
fs.appendFileSync(F, '{"cut off');
build('o2.js');
const e = console.error;
console.error = () => {};
const h2 = require(D + '/o2.js');
h2.initStore();
const again = h2.stats({ days: 30, tz: 600, limit: 25 });
console.error = e;
ok('read back after a restart, broken line skipped', again.total.plays === 3 && again.total.seconds === s.total.seconds);
h2.noteOps('u1', 'ken', set({ tmdbId: 3, position: 60 }), TV, T0);
for (let i = 1; i < 30; i++)
  h2.noteOps('u1', 'ken', set({ tmdbId: 3, position: 60 + i * 10, updatedAt: i * 1e4 }), TV, T0 + i * 1e4);
h2.flushHistory();
build('o3.js');
console.error = () => {};
const h3 = require(D + '/o3.js');
h3.initStore();
ok('appending after a broken line', h3.stats({ days: 0, tz: 0, limit: 25 }).total.plays === 4);
console.error = e;
h3.setProfiles('u1', [{ id: 'default', name: 'Jim' }]);
ok(
  'renamed and deleted profiles',
  ['Jim (jamie)', 'Kit (jamie)'].every((n) => h3.stats({ days: 0, tz: 0, limit: 9 }).people.some((p) => p.name === n)),
);
h3.deleteUserData('u2');
ok('deleting an account removes its history', lines() === 3 && h3.stats({ days: 0, tz: 0, limit: 25 }).total.plays === 3);
// Full.
const line = fs.readFileSync(F, 'utf8').split('\n')[0];
fs.writeFileSync(F, (line + '\n').repeat(100000));
build('o4.js');
const h4 = require(D + '/o4.js');
h4.initStore();
let a = Date.now();
h4.stats({ days: 0, tz: 0, limit: 25 });
const l1 = Date.now() - a;
a = Date.now();
h4.stats({ days: 0, tz: 0, limit: 25 });
console.log('     100,000: first read', l1, 'ms, then', Date.now() - a, 'ms');
for (let i = 0; i < 10; i++)
  h4.noteOps('u1', 'ken', set({ tmdbId: 3, position: 60 + i * 10, updatedAt: i * 1e4 }), TV, T0 + i * 1e4);
h4.flushHistory();
ok('nothing goes, however many', lines() === 100001);
build('o5.js');
const h5 = require(D + '/o5.js');
h5.initStore();
ok('all there after a restart', h5.stats({ days: 0, tz: 0, limit: 25 }).storage.viewings === 100001);
// Names and the door.
ok(
  'device names',
  h.deviceName('TV app - Sony \u00e9X') === 'TV app - Sony X' &&
    h.deviceName(undefined, 'okhttp/5') === 'Android app' &&
    h.deviceName(undefined, 'Mozilla/5.0 (iPhone; CPU) Version/17 Safari/604') === 'Safari on iPhone' &&
    h.deviceName(undefined, 'Mozilla (Windows NT 10.0) Chrome/120 Safari/5 Edg/120') === 'Edge on Windows',
);
ok(
  'home addresses',
  ['192.168.1.5', '::ffff:172.18.0.1', '::1', '10.0.0.9'].every(h.isHomeAddress) &&
    !['1.152.22.1', '172.40.1.1', '2403:5800::1', undefined].some((x) => h.isHomeAddress(x)),
);
const call = (method, url, user, role, body) => {
  let code = 200,
    out;
  h.statsRouter.handle(
    { method, url, originalUrl: url, baseUrl: '', userId: user, userRole: role, body, query: {}, headers: {} },
    {
      set() {},
      status(c) {
        code = c;
        return this;
      },
      json(o) {
        out = o;
      },
    },
    (e) => {
      code = e ? 500 : 404;
    },
  );
  return { code, out };
};
h.setProfiles('u1', [
  { id: 'default', name: 'Jamie' },
  { id: 'ken', name: 'Kit' },
  { id: 'kid', name: 'Robin', kids: 'older' },
]);
h.createUser({ id: 'u4', username: 'pal', role: 'user', passwordHash: 'x', createdAt: 'x' });
h.setProfiles('u4', [
  { id: 'default', name: 'Pal' },
  { id: 'p2', name: 'Two' },
]);
const acc = (u, r) => call('GET', '/access', u, r).out.profiles.join();
ok(
  'admin sees, others not',
  call('GET', '/', 'u1', 'admin').code === 200 &&
    call('GET', '/', 'u4', 'user').code === 403 &&
    acc('u1', 'admin') === 'default' &&
    acc('u4', 'user') === '',
);
ok(
  'only the admin chooses',
  call('GET', '/viewers', 'u4', 'user').code === 403 &&
    call('PUT', '/viewers', 'u4', 'user', { key: 'u4|default', on: true }).code === 403,
);
const v = call('GET', '/viewers', 'u1', 'admin').out;
ok(
  'choices: no kids, not the admin',
  v.some((x) => x.key === 'u1|ken') &&
    v.some((x) => x.key === 'u4|default' && x.name === 'Pal (pal)' && !x.on) &&
    !v.some((x) => /kid|u1.default/.test(x.key)),
  JSON.stringify(v),
);
ok(
  'bad choices refused',
  [{ key: 'u1|kid', on: true }, { key: 'zz', on: true }, { key: 'u1|ken' }, undefined].every(
    (b) => call('PUT', '/viewers', 'u1', 'admin', b).code === 400,
  ),
);
call('PUT', '/viewers', 'u1', 'admin', { key: 'u1|ken', on: true });
call('PUT', '/viewers', 'u1', 'admin', { key: 'u4|p2', on: true });
ok(
  'turned on',
  acc('u1', 'admin') === 'default,ken' && acc('u4', 'user') === 'p2' && call('GET', '/', 'u4', 'user').code === 200,
);
h.setProfiles('u4', [
  { id: 'default', name: 'Pal' },
  { id: 'p2', name: 'Two', kids: 'teens' },
]);
ok('made a kids profile: gone', acc('u4', 'user') === '' && call('GET', '/', 'u4', 'user').code === 403);
h.setProfiles('u4', [
  { id: 'default', name: 'Pal' },
  { id: 'p2', name: 'Two' },
]);
call('PUT', '/viewers', 'u1', 'admin', { key: 'u4|p2', on: false });
ok('turned off', call('GET', '/', 'u4', 'user').code === 403 && acc('u1', 'admin') === 'default,ken');
fs.rmSync(D, { recursive: true, force: true });
console.log(bad ? `${bad} FAILED` : 'all ok');
process.exit(bad ? 1 : 0);
