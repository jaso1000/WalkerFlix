// Settings > Admin: signed-in devices, and what the admin sets for each.
const LAN = Object.values(require('os').networkInterfaces())
  .flat()
  .find((i) => i.family === 'IPv4' && !i.internal).address;
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  http2 = require('http2'),
  crypto = require('crypto'),
  { spawn } = require('child_process'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'ks')),
  M = D + '/movies',
  T = D + '/tv';
fs.mkdirSync(M);
fs.mkdirSync(T + '/The Show (2024)/Season 01', { recursive: true });
const mineAlready = T + '/The Show (2024)/Season 01/The.Show.S01E01.720p.mkv';
fs.writeFileSync(mineAlready, 'from sonarr');
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 700));
};
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let eps = [
  [1, -20],
  [2, -13],
  [3, -6],
  [4, 3],
];
const t2 = http2.createServer();
t2.on('stream', (st, h) => {
  st.on('error', () => {});
  const p = h[':path'].split('?')[0];
  const o =
    p === '/3/tv/7'
      ? {
          name: 'The Show',
          first_air_date: '2024-01-01',
          poster_path: '/p.jpg',
          external_ids: { tvdb_id: 77, imdb_id: 'tt7' },
          seasons: [{ season_number: 0 }, { season_number: 1 }],
        }
      : p === '/3/tv/7/season/1'
        ? {
            episodes: eps.map(([n, d]) => ({
              episode_number: n,
              name: n === 2 ? 'What: Now?' : 'Part ' + n,
              air_date: day(d),
              runtime: 45,
            })),
          }
        : { title: 'Film: The Return', release_date: '2024-05-05', runtime: 100, external_ids: { imdb_id: 'tt9' } };
  st.respond({ ':status': 200, 'content-type': 'application/json' });
  st.end(JSON.stringify(o));
});
t2.listen(9597);
const N = 3e6,
  body = (t) => {
    const b = crypto.createHash('sha256').update(t).digest();
    return Buffer.concat(Array(Math.ceil(N / 32)).fill(b)).subarray(0, N);
  };
const rel = (q) => {
  const s = q.get('season'),
    e = q.get('ep');
  if (q.get('t') === 'movie')
    return [
      ['Film.The.Return.2024.2160p.WEB-DL.HEVC-BIG', 40e9],
      ['Film.The.Return.2024.1080p.WEB-DL.H.264-OK', 5e9],
      ['Film.The.Return.2024.1080p.BluRay.DTS.x264-DTS', 9e9],
      ['Film.The.Return.2024.CAM.x264-NO', 1e9],
    ];
  const n = `The.Show.S0${s}E0${e}.1080p.WEB-DL.H.264`;
  return e === '3'
    ? [
        [n + '-HOLE', 3e9],
        [n + '-FINE', 2e9],
      ]
    : [[n + '-A', 2e9]];
};
const hist = [];
let id = 0,
  flaky = 1,
  huge = false,
  reads = [];
const asked = [];
http
  .createServer((q, r) => {
    const ch = [];
    q.on('data', (d) => ch.push(d)).on('end', () => {
      const b = Buffer.concat(ch).toString('latin1'),
        u = new URL(q.url, 'http://x'),
        p = decodeURIComponent(u.pathname);
      const j = (o) => {
        r.writeHead(200, { 'content-type': 'application/json' });
        r.end(JSON.stringify(o));
      };
      if (p === '/api') {
        asked.push(u.search);
        return r.end(
          `<rss><channel>${rel(u.searchParams)
            .map(
              ([t, s]) =>
                `<item><title>${t}</title><guid>${t}</guid><link>http://127.0.0.1:9598/get/${t}?apikey=KEY1</link><newznab:attr name="size" value="${s}"/></item>`,
            )
            .join('')}</channel></rss>`,
        );
      }
      if (p.startsWith('/get/')) return r.end('<nzb>' + p.slice(5) + '</nzb>');
      if (p === '/api/v1/queue' && q.method === 'POST') {
        const t = /<nzb>(.*?)<\/nzb>/.exec(b)[1],
          n = String(++id);
        hist.unshift({ id: n, name: t, status: 'completed', path: '/content/uncategorized/' + t });
        return j({ id: n });
      }
      if (p === '/api/v1/queue') return j([]);
      if (p === '/api/v1/history') return j(hist);
      if (p === '/api/v1/files') {
        const f = u.searchParams.get('path'),
          t = f.split('/').pop();
        return j({
          entries:
            t === 'uncategorized' ? [] : [{ name: t + '.mkv', path: f + '/' + t + '.mkv', kind: 'file', size: huge ? 9e17 : N }],
        });
      }
      if (p === '/api/v1/links') return j({ url: '/v/' + JSON.parse(b).path.split('/').pop() });
      if (p.startsWith('/v/')) {
        const t = p.slice(3).replace('.mkv', ''),
          all = body(t),
          m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''),
          from = m ? +m[1] : 0;
        reads.push([t, from]);
        r.writeHead(m ? 206 : 200, { 'content-length': N - from });
        if (t.endsWith('HOLE')) {
          if (from < 1.5e6) r.write(all.subarray(from, 1.5e6));
          return setTimeout(() => r.destroy(), 60);
        }
        if (t.includes('E99') && flaky-- > 0) {
          r.write(all.subarray(from, from + 2e6));
          return setTimeout(() => r.destroy(), 100);
        }
        return r.end(all.subarray(from));
      }
      j({});
    });
  })
  .listen(9598);
const P = 'http://127.0.0.1:9599';
const srv = spawn(process.execPath, [D + '/o.js'], {
  env: {
    ...process.env,
    PORT: '9599',
    WALKERLAB_DATA_DIR: D + '/data',
    WALKERLAB_ADMIN_USERNAME: 'boss',
    WALKERLAB_ADMIN_PASSWORD: 'password1',
    WALKERFLIX_MOVIES_DIR: M,
    WALKERFLIX_TV_DIR: T,
    WALKERFLIX_KEEP_FREE_GB: '0.001',
    WALKERFLIX_KEEP_WAIT_MS: '40',
    WALKERFLIX_TMDB_ORIGIN: 'http://127.0.0.1:9597',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let log = '';
srv.stdout.on('data', (d) => (log += d));
const zz = (ms) => new Promise((r) => setTimeout(r, ms)),
  end = (c) => {
    srv.kill();
    process.exit(c);
  };
setTimeout(() => {
  console.log('timeout', log.slice(-600));
  end(1);
}, 70000);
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
const caps = { maxHeight: 2160, hevc: true, audio: {} };
const play = async (c, e, o = {}) => {
  const { j } = await c('POST', '/api/play/default/start', {
    target: { type: 'tv', title: 'The Show', tvdbId: 77, season: 1, episode: e },
    caps,
    runtimeMinutes: 45,
    ...o,
  });
  for (let i = 0; i < 100; i++) {
    const v = (await c('GET', '/api/play/default/start/' + j.id)).j;
    if (v.done) return v;
    await zz(40);
  }
};

(async () => {
  while (!log.includes('listening')) await zz(50);
  const as = (tok, name, ver, away) => async (m, p, b, raw) => {
    const r = await fetch(P + p, {
      method: m,
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + tok,
        ...(name ? { 'x-walkerflix-device': name } : {}),
        ...(ver ? { 'x-walkerflix-version': ver } : {}),
        ...(away ? { 'x-forwarded-for': '8.8.4.4' } : {}),
      },
      body: b ? JSON.stringify(b) : undefined,
    });
    if (raw) return r;
    const t = await r.text();
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      j = t;
    }
    return { s: r.status, j, h: r.headers };
  };
  const A = as(await login('boss', 'password1')),
    TV = as(await login('boss', 'password1'), 'TV app - Sony BRAVIA 4K', '0.3.82'),
    PH = as(await login('boss', 'password1'), 'Phone app - Pixel 8', '0.3.82', true);
  await A('PUT', '/api/config/default/tmdb', { baseUrl: 'https://api.themoviedb.org', apiKey: 'K' });
  for (const s of ['infinidysk', 'ninjacentral', 'nzbgeek', 'drunkenslug', 'indexer1'])
    await A('PUT', '/api/config/default/' + s, {
      baseUrl: 'http://' + (s === 'infinidysk' ? LAN : '127.0.0.1') + ':9598',
      apiKey: 'KEY1',
    });
  const list = (await A('GET', '/api/profiles')).j;
  await A('PUT', '/api/profiles', [...list, { id: 'pkid', name: 'Pip', kids: 'little', servicesFrom: 'default' }]);
  await TV('GET', '/api/watch/pkid');
  await PH('GET', '/api/watch/default');
  const D = async () => (await A('GET', '/api/admin')).j,
    dev = async (n) => (await D()).devices.find((d) => d.model.includes(n));
  let r = await D(),
    tv = r.devices.find((d) => d.kind === 'tv'),
    ph = r.devices.find((d) => d.kind === 'phone');
  ok('three devices', r.devices.length === 3, r.devices);
  ok(
    'the TV',
    tv?.name === 'TV app - Sony BRAVIA 4K' &&
      tv.version === '0.3.82' &&
      tv.profile === 'Pip' &&
      tv.account === 'boss' &&
      !tv.away &&
      Date.now() - tv.seen < 9000,
    tv,
  );
  ok('the phone is away', ph?.away === true && ph.profile !== 'Pip', ph);
  ok('one is this one', r.devices.filter((d) => d.here).length === 1);
  ok('no session ids or addresses given out', !/8\.8\.4\.4|password|sessionId/.test(JSON.stringify(r)), r);
  ok('the drive too', r.kept.size > 0 && r.kept.titles === 0 && r.accounts === 1, r.kept);
  // Only the admin.
  await A('POST', '/api/auth/users', {
    username: 'sam',
    password: 'password2',
    shared: true,
    limits: { maxHeight: 1080, maxMbps: 15 },
  });
  const S = as(await login('sam', 'password2'), 'Phone app - Other');
  ok(
    'others are refused',
    (await S('GET', '/api/admin')).s === 403 &&
      (await S('PATCH', '/api/admin/devices/' + tv.id, { blocked: true })).s === 403 &&
      (await S('DELETE', '/api/admin/devices/' + tv.id)).s === 403 &&
      (await fetch(P + '/api/admin')).status === 401,
  );
  const set = (d, b) => A('PATCH', '/api/admin/devices/' + d.id, b.limits || b.awayLimits ? { prefer: false, ...b } : b);
  ok(
    'no such device',
    (await set({ id: 'nope' }, { name: 'x' })).s === 404 && (await set({ id: '__proto__' }, { name: 'x' })).s === 404,
  );
  // Names.
  r = await set(tv, { name: '  Lounge TV ' });
  ok(
    'renamed',
    r.j.find((d) => d.id === tv.id).name === 'Lounge TV' && r.j.find((d) => d.id === tv.id).model === 'TV app - Sony BRAVIA 4K',
    r,
  );
  const film = { type: 'movie', title: 'Film The Return', year: 2024, imdbId: 'tt9' },
    go = async (c, o = {}, pr = 'default') => {
      const x = await c('POST', `/api/play/${pr}/start`, {
        target: film,
        caps: { ...caps, audio: { dts: true } },
        runtimeMinutes: 100,
        ...o,
      });
      if (x.s !== 200) return x;
      for (let i = 0; i < 100; i++) {
        const v = (await c('GET', `/api/play/${pr}/start/` + x.j.id)).j;
        if (v.stream || v.error || v.done) return v;
        await zz(40);
      }
    };
  // Limits, on the admin's own account: only that device.
  let v = await go(TV, { converts: true });
  ok(
    'no limits: the big one, straight from InfiniDysk',
    /2160p/.test(v?.stream?.release?.title) && !/^relay|^server/.test(v.stream.url) && v.stream.url.includes('9598'),
    v,
  );
  r = await set(tv, { limits: { maxHeight: 1080, maxMbps: 25, maxStreams: 1 } });
  ok(
    'limits kept, but not how many at once',
    JSON.stringify(r.j.find((d) => d.id === tv.id).limits) === '{"maxHeight":1080,"maxMbps":25}',
    r.j,
  );
  v = await go(TV);
  ok('limited: 1080p, through the server', /1080p/.test(v?.stream?.release?.title) && !v.stream.url.includes('9598'), v);
  v = await go(PH);
  ok('the phone isn’t', /2160p/.test(v?.stream?.release?.title), v);
  r = (await TV('GET', '/api/auth/session')).j;
  ok('the TV is told', r.limits.maxHeight === 1080 && r.role === 'admin', r);
  const big = '/content/uncategorized/Film.The.Return.2024.2160p.WEB-DL.HEVC-BIG/Film.The.Return.2024.2160p.WEB-DL.HEVC-BIG.mkv',
    file = (c, p = big) => c('GET', '/api/stream/default/file?path=' + encodeURIComponent(p), undefined, true);
  {
    const x = await file(TV);
    ok('can’t just ask for the file', x.status === 403, x.status);
    const y = await file(PH);
    ok('the phone can', y.status === 200, y.status);
    await y.arrayBuffer();
  }
  // The tighter one wins.
  const sams = await dev('Other');
  r = await set(sams, { limits: { maxHeight: 720 } });
  r = (await S('GET', '/api/auth/session')).j;
  ok('tighter of the two', r.limits.maxHeight === 720 && r.limits.maxMbps === 15, r);
  await set(sams, { limits: { maxMbps: 40 } });
  r = (await S('GET', '/api/auth/session')).j;
  ok('a looser one changes nothing', r.limits.maxHeight === 1080 && r.limits.maxMbps === 15, r);
  // Away from home. Nothing small enough: a bigger one, converted.
  await set(ph, { awayLimits: { maxHeight: 720 } });
  v = await go(PH, { converts: true });
  ok(
    'nothing at 720p: a bigger one, converted',
    v?.stream?.convert === true && v.stream.url !== undefined && !v.stream.url.includes('9598'),
    v,
  );
  r = (await PH('GET', '/api/auth/session')).j;
  ok('720p away', r.limits.maxHeight === 720, r);
  r = await dev('Pixel');
  ok('said so', r.limitText === '720p away from home', r.limitText);
  await set(ph, { limits: { maxHeight: 1080, maxMbps: 25 }, awayLimits: { maxHeight: 720 } });
  r = (await PH('GET', '/api/auth/session')).j;
  ok('what isn’t set is as at home', r.limits.maxHeight === 720 && r.limits.maxMbps === 25, r);
  await set(tv, { limits: { maxHeight: 1080 }, awayLimits: { maxHeight: 480 } });
  r = (await TV('GET', '/api/auth/session')).j;
  ok('not at home', r.limits.maxHeight === 1080, r);
  await set(tv, { limits: {}, awayLimits: {} });
  await set(ph, { limits: {}, awayLimits: {} });
  // A preference instead: looked for first, and nothing's converted, refused or slowed for it. A first limit starts out as one.
  await A('PATCH', '/api/admin/devices/' + tv.id, { prefer: null });
  const patch = (d, b) => A('PATCH', '/api/admin/devices/' + d.id, b);
  {
    const T2 = as(await login('boss', 'password1'), 'TV app - New');
    await T2('GET', '/api/watch/default');
    const t2d = await dev('New');
    ok('nothing set: a preference', t2d.prefer === true && t2d.own.known === false, t2d);
    r = await patch(t2d, { limits: { maxHeight: 1080 } });
    ok('starts as a preference', r.j.find((d) => d.id === t2d.id).prefer === true);
    v = await go(T2, { converts: true });
    ok('prefers 1080p, straight from InfiniDysk', /1080p/.test(v?.stream?.release?.title) && v.stream.url.includes('9598'), v);
    await patch(t2d, { limits: { maxHeight: 720 } });
    v = await go(T2, { converts: true });
    ok('nothing at 720p: a bigger one as it is', v?.stream && !v.stream.convert && v.stream.url.includes('9598'), v);
    {
      const x = await T2('GET', '/api/auth/session');
      ok('no limit, but told what to use', !x.j.limits.maxHeight, [x.j, x.h.get('x-walkerflix-limits')]);
    }
    r = await T2('GET', '/api/watch/default');
    ok('on every answer', r.h.get('x-walkerflix-limits') === '720,0,0,0' && r.h.get('x-walkerflix-no-dts') === '-');
    await patch(t2d, { prefer: false });
    v = await go(T2, { converts: true });
    ok('now a limit: converted', v?.stream?.convert === true, v);
    await patch(t2d, { limits: { maxHeight: 2160 } });
    r = await T2('GET', '/api/watch/default');
    ok('4K', r.h.get('x-walkerflix-limits') === '2160,0,0,0');
    // Its own settings.
    r = await T2('PUT', '/api/device/own', {
      noDts: true,
      limits: {
        pkid: { maxHeight: 720, maxMbps: 10, cellMbps: 5, evil: 'x' },
        nope: { maxHeight: 1 },
        default: { maxHeight: 'x' },
      },
    });
    ok('told', r.s === 200);
    await T2('GET', '/api/watch/pkid');
    ok(
      'what it goes by now',
      JSON.stringify((await dev('New')).own.now) === '{"maxHeight":720,"maxMbps":10,"cellHeight":-1,"cellMbps":5}',
      (await dev('New')).own,
    );
    const o = (await dev('New')).own;
    ok(
      'shown',
      o.known &&
        o.noDts &&
        JSON.stringify(o.profiles) ===
          '[{"id":"pkid","name":"Pip","text":"720p and 10 Mbps, 720p and 5 Mbps on mobile data","only":true}]',
      o,
    );
    await A('PUT', '/api/player-prefs/default', { maxHeight: 1080 });
    ok(
      'and the profile’s own',
      (await dev('New')).own.profiles.some((p) => p.id === 'default' && p.text === '1080p' && !p.only),
      (await dev('New')).own,
    );
    await A('PUT', '/api/player-prefs/default', { maxHeight: 0 });
    await patch(t2d, { lock: 'pkid' });
    ok(
      'a locked one may say too',
      (await T2('PUT', '/api/device/own', { limits: {} })).s === 200 && (await dev('New')).own.profiles.length === 0,
    );
    await A('DELETE', '/api/admin/devices/' + t2d.id);
    ok('others can’t see it', (await fetch(P + '/api/device/own', { method: 'PUT' })).status === 401);
    r = await PH('GET', '/api/watch/default');
    await set(ph, { awayLimits: { maxHeight: 480 } });
    r = await PH('GET', '/api/watch/default');
    ok('away stands in for mobile data', r.h.get('x-walkerflix-limits') === '480,0,1,0', r.h.get('x-walkerflix-limits'));
    await set(ph, { awayLimits: {} });
  }
  // DTS.
  await set(tv, { limits: {} });
  const rel1 = async (c) =>
    (
      await c('POST', '/api/play/default/releases', {
        target: film,
        caps: { ...caps, audio: { dts: true } },
        runtimeMinutes: 100,
      })
    ).j.releases.find((x) => /DTS-DTS|x264-DTS/.test(x.release.title));
  const before = await rel1(TV);
  r = await set(tv, { noDts: true });
  const after = await rel1(TV);
  ok(
    'DTS marked down',
    before && after && JSON.stringify(before.problems) + before.notes !== JSON.stringify(after.problems) + after.notes,
    [before, after],
  );
  r = await TV('GET', '/api/watch/pkid');
  ok(
    'the app is told',
    r.h.get('x-walkerflix-no-dts') === '1' &&
      (await PH('GET', '/api/watch/default')).h.get('x-walkerflix-no-dts') === '-' &&
      !(await A('GET', '/api/watch/default')).h.has('x-walkerflix-no-dts'),
  );
  // Watching, by name.
  const now = (c) =>
      c('POST', '/api/watch/default/now', { type: 'movie', tmdbId: 9, state: 'playing', position: 60, duration: 6000, rows: [] }),
    save = (c, t) =>
      c('POST', '/api/watch/default/ops', {
        ops: [
          {
            op: 'progress-set',
            value: { tmdbId: 9, type: 'movie', title: 'Film The Return', position: t, duration: 6000, updatedAt: Date.now() },
            play: 'p1',
            played: t,
          },
        ],
      });
  await save(TV, 300);
  await now(TV);
  await save(TV, 360);
  r = await D();
  ok('watching, on the Lounge TV', r.watching[0]?.device === 'Lounge TV' && r.devices[0].watching === 'Film The Return', [
    r.watching,
    r.devices[0],
  ]);
  // Blocked: part-way through, and from then on.
  huge = false;
  let cut = false;
  const slow = await set(ph, { limits: { maxMbps: 1 } });
  const s1 = await file(PH, big.replace(/2160p.WEB-DL.HEVC-BIG/g, '1080p.WEB-DL.H.264-OK'));
  const reading = s1.arrayBuffer().then(
    () => {},
    () => {
      cut = true;
    },
  );
  await zz(300);
  ok(
    'can’t block or lock yourself',
    (
      await set(
        (await D()).devices.find((d) => d.here),
        { blocked: true },
      )
    ).s === 400 &&
      (
        await set(
          (await D()).devices.find((d) => d.here),
          { lock: 'pkid' },
        )
      ).s === 400,
  );
  r = await set(ph, { blocked: true });
  await Promise.race([reading, zz(3000)]);
  ok('stopped part-way', cut, s1.status);
  r = await go(PH);
  ok('nothing starts', r.s === 403 && /turned off playing/.test(r.j.error), r);
  ok('nor streams', (await file(PH)).status === 403);
  ok('and a player playing straight from InfiniDysk is told', /turned off/.test((await now(PH)).j.stop));
  ok('the rest still works', (await PH('GET', '/api/watch/default')).s === 200);
  await set(ph, { blocked: false, limits: {} });
  v = await go(PH);
  ok('unblocked', !!v.stream, v);
  // Locked from afar.
  ok('no such profile', (await set(ph, { lock: 'zzz' })).s === 400);
  await set(ph, { lock: 'pkid' });
  r = await PH('GET', '/api/watch/default');
  ok('locked: the rest is closed, and says why', r.s === 403 && r.h.get('x-walkerflix-locked') === '1', r);
  r = (await PH('GET', '/api/profiles')).j;
  ok('one profile', r.length === 1 && r[0].id === 'pkid', r);
  ok('listed as locked', (await dev('Pixel')).lock?.name === 'Pip');
  ok('a locked one isn’t an admin', (await PH('GET', '/api/admin')).s === 403);
  await set(ph, { lock: null });
  ok('let go', (await PH('GET', '/api/watch/default')).s === 200 && (await PH('GET', '/api/admin')).s === 200);
  // Signed out.
  const me = (await D()).devices.find((d) => d.here);
  ok('not yourself', (await A('DELETE', '/api/admin/devices/' + me.id)).s === 400);
  r = await A('DELETE', '/api/admin/devices/' + ph.id);
  ok('signed out', r.s === 200 && !r.j.some((d) => d.id === ph.id) && (await PH('GET', '/api/watch/default')).s === 401, r);
  ok('twice', (await A('DELETE', '/api/admin/devices/' + ph.id)).s === 404);
  ok('names and rules are kept', (await dev('BRAVIA')).noDts === true && (await dev('BRAVIA')).name === 'Lounge TV');
  // Signing in again on the same device: one entry, with what was set for it. Only for its own account.
  let ips = 0;
  const U = 'ab'.repeat(16),
    inAs = async (u, p, device) => {
      const x = await (
        await fetch(P + '/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.' + ++ips },
          body: JSON.stringify({ username: u, password: p, device }),
        })
      ).json();
      if (!x.sessionId) ok('signed in', false, x);
      return x.sessionId;
    },
    count = async () => (await D()).devices.length;
  const n0 = await count();
  const t1 = await inAs('boss', 'password1', U),
    W1 = as(t1, 'TV app - Again');
  await W1('GET', '/api/watch/default');
  await set(await dev('Again'), { name: 'Den', limits: { maxHeight: 720 }, noDts: true });
  {
    const k = crypto.createECDH('prime256v1');
    k.generateKeys();
    r = await W1('PUT', '/api/notices/default/browser', {
      subscription: {
        endpoint: 'https://fcm.googleapis.com/fcm/send/again',
        keys: { p256dh: k.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') },
      },
    });
    ok('notifications on', r.j.on === true, r);
  }
  const t2 = await inAs('boss', 'password1', U),
    W2 = as(t2, 'TV app - Again');
  ok('one more, not two', (await count()) === n0 + 1, await count());
  ok('the old one is out', (await W1('GET', '/api/watch/default')).s === 401);
  const again = await dev('Again');
  ok('and everything stays', again.name === 'Den' && again.limits.maxHeight === 720 && again.noDts === true, again);
  ok(
    'notifications too',
    (await W2('POST', '/api/notices/default/browser', { endpoint: 'https://fcm.googleapis.com/fcm/send/again' })).j.on === true,
  );
  ok('never says its id', !JSON.stringify(await D()).includes(U));
  const other = await inAs('sam', 'password2', U);
  ok('another account doesn’t push it out', (await W2('GET', '/api/watch/default')).s === 200 && (await count()) === n0 + 2);
  for (const x of ['short', { a: 1 }, U.toUpperCase()]) await inAs('sam', 'password2', x);
  ok('a silly id is a new device', (await count()) === n0 + 5);
  // Signed in before it had one: it's told with the settings, and known from then on.
  const L = as(await inAs('boss', 'password1'), 'TV app - Late'),
    U2 = 'cd'.repeat(16);
  await L('PUT', '/api/device/own', { device: U2, limits: {} });
  const n1 = await count();
  await inAs('boss', 'password1', U2);
  ok('known from then on', (await count()) === n1 && (await L('GET', '/api/watch/default')).s === 401);
  // The old ones, all at once: never the one asking, one in use, or one that's blocked.
  r = await D();
  const old = r.devices.filter((d) => d.old);
  ok(
    'old: only those that never said',
    old.length === 4 && old.every((d) => !d.seen && !d.here),
    r.devices.map((d) => [d.name, d.seen, d.old]),
  );
  await set(old[0], { blocked: true });
  ok('not for others', (await as(other)('DELETE', '/api/admin/devices/old')).s === 403);
  const left = (await D()).devices.filter((d) => d.old).length;
  r = await A('DELETE', '/api/admin/devices/old');
  ok(
    'signed out together',
    left > 0 &&
      r.s === 200 &&
      !r.j.some((d) => d.old) &&
      r.j.some((d) => d.id === old[0].id) &&
      r.j.some((d) => d.here) &&
      r.j.some((d) => d.name === 'Den'),
    [left, r.j?.map?.((d) => [d.name, d.old])],
  );
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  if (bad) console.log(log.slice(-1200));
  end(bad ? 1 : 0);
})();
