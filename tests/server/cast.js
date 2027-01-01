// The address a Chromecast plays from. The real server, a pretend InfiniDysk and pretend ffmpeg.
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  cp = require('child_process'),
  { PassThrough } = require('stream'),
  { EventEmitter } = require('events'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'ct'));
Object.assign(process.env, {
  WALKERLAB_DATA_DIR: D,
  PORT: '9483',
  WALKERLAB_ADMIN_USERNAME: 'boss',
  WALKERLAB_ADMIN_PASSWORD: 'password1',
  TMPDIR: D,
  TEMP: D,
  TMP: D,
});
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/index.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
  logLevel: 'error',
  absWorkingDir: R + 'server',
});
let runs = [];
const reads = [];
const INFO = {
  format: { duration: '3600', bit_rate: '8000000' },
  streams: [
    { index: 0, codec_type: 'video', codec_name: 'hevc', width: 1920, height: 1080, disposition: {} },
    { index: 1, codec_type: 'audio', codec_name: 'ac3', channels: 6, tags: { language: 'jpn' }, disposition: { default: 1 } },
    { index: 2, codec_type: 'audio', codec_name: 'dts', channels: 6, tags: { language: 'eng' }, disposition: {} },
    { index: 3, codec_type: 'subtitle', codec_name: 'subrip', tags: { language: 'eng' }, disposition: {} },
  ],
  chapters: [],
};
const fake = (cmd, args) => {
  const p = new EventEmitter();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.kill = (s) => {
    if (s === 'SIGKILL') p.dead = true;
    return true;
  };
  const end = (c) =>
    setImmediate(() => {
      p.stdout.end();
      p.stderr.end();
      setTimeout(() => p.emit('close', c), 10);
    });
  if (cmd === 'ffprobe' || args.includes('-show_streams')) {
    p.stdout.write(JSON.stringify(INFO));
    end(0);
    return p;
  }
  if (args.includes('-hls_segment_filename')) {
    runs.push({ p, args });
    const at = args.map((a, i) => (a === '-hls_segment_filename' ? args[i + 1] : null)).filter(Boolean),
      from = Number(args[args.indexOf('-start_number') + 1]);
    for (const f of at)
      for (let i = 0; i < 8; i++) fs.writeFileSync(f.replace('%d', from + i), 'part' + (from + i) + path.basename(f));
    return p;
  }
  // Subtitles by themselves go on until they're stopped.
  if (args.includes('-readrate')) {
    reads.push({ p, args });
    p.stdout.write('WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n\n');
    return p;
  }
  end(1);
  return p;
};
cp.spawn = fake;
cp.execFile = (c, a, o, cb) => {
  const f = typeof o === 'function' ? o : cb;
  const p = fake(c, a);
  setTimeout(() => f(null, JSON.stringify(INFO), ''), 10);
  return p;
};
http
  .createServer((q, r) => {
    q.resume();
    const u = new URL(q.url, 'http://x');
    const j = (o) => {
      r.writeHead(200, { 'content-type': 'application/json' });
      r.end(JSON.stringify(o));
    };
    if (u.pathname === '/api/v1/links') return j({ url: '/v/film' });
    if (u.pathname === '/v/film') {
      r.writeHead(200, { 'content-length': 10 });
      return r.end('0123456789');
    }
    j([]);
  })
  .listen(9482);
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 600));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
const B = 'http://127.0.0.1:9483';
const call = (t) => async (m, p, b) => {
  const r = await fetch(B + p, {
    method: m,
    headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) },
    body: b ? JSON.stringify(b) : undefined,
  });
  const x = await r.text();
  let j;
  try {
    j = JSON.parse(x);
  } catch {
    j = x;
  }
  return { s: r.status, j, h: r.headers };
};
require(D + '/o.js');
setTimeout(() => {
  console.log('timeout');
  process.exit(1);
}, 50000);
(async () => {
  await zz(1500);
  const login = async (u, p) => (await call()('POST', '/api/auth/login', { username: u, password: p })).j.sessionId;
  const t1 = await login('boss', 'password1'),
    t2 = await login('boss', 'password1'),
    A = call(t1),
    A2 = call(t2),
    N = call();
  await A('PUT', '/api/config/default/infinidysk', { baseUrl: 'http://127.0.0.1:9482', apiKey: 'SECRETKEY' });
  const film = { path: '/content/uncategorized/Film/f.mkv', audio: 1, sub: 0 };
  ok('needs signing in', (await N('POST', '/api/stream/default/cast', film)).s === 401);
  let r = await A('POST', '/api/stream/default/cast', film);
  ok('an address', r.s === 200 && /^\/api\/cast\/[\w-]{43}\/master\.m3u8$/.test(r.j.url), r);
  const u = r.j.url.replace('master.m3u8', ''),
    tok = r.j.token;
  r = await N('GET', u + 'master.m3u8');
  ok('plays with no sign-in', r.s === 200 && String(r.j).startsWith('#EXTM3U'), r);
  ok(
    'open to the Chromecast’s page',
    r.h.get('access-control-allow-origin') === '*' && r.h.get('cross-origin-resource-policy') === 'cross-origin',
  );
  ok(
    'starts with the chosen sound and words',
    /LANGUAGE="eng",DEFAULT=YES[^\n]*a1/.test(r.j) &&
      /LANGUAGE="jpn",DEFAULT=NO/.test(r.j) &&
      /TYPE=SUBTITLES[^\n]*DEFAULT=YES[^\n]*s0/.test(r.j),
    r.j,
  );
  ok('no keys or addresses in it', !/SECRETKEY|9482|uncategorized/.test(r.j));
  r = await fetch(B + u + 'v-0.ts', { method: 'OPTIONS' });
  ok('preflight', r.status === 204 && /Range/.test(r.headers.get('access-control-allow-headers')));
  r = await N('GET', u + 'v-0.ts');
  ok(
    'a part',
    r.s === 200 && r.h.get('content-type').startsWith('video/mp2t') && r.h.get('access-control-allow-origin') === '*',
    r,
  );
  r = await N('GET', u + 'a1-0.ts');
  ok('its sound, from the same run', r.s === 200 && runs.length === 1, [r, runs.length]);
  r = await N('GET', u + 'v-300.ts');
  ok('a jump', r.s === 200 && runs.length === 2 && runs[0].p.dead, [r, runs.length]);
  for (const p of ['../../config/default', 'x.ts', 'v-99999.ts', '%2e%2e%2fmaster.m3u8'])
    ok('not ' + p, (await N('GET', u + p)).s !== 200);
  ok('a made-up address', (await N('GET', '/api/cast/' + 'A'.repeat(43) + '/master.m3u8')).s === 404);
  ok('it opens nothing else', (await call(tok)('GET', '/api/profiles')).s === 401);
  ok('a path outside is refused', (await A('POST', '/api/stream/default/cast', { path: '/content/../etc/passwd' })).s >= 400);
  // one-stream accounts
  const mk = await A('POST', '/api/auth/users', {
    username: 'pat',
    password: 'password2',
    shared: true,
    limits: { maxStreams: 1, maxMbps: 10 },
  });
  const p1 = await login('pat', 'password2'),
    P = call(p1),
    P2 = call(await login('pat', 'password2'));
  const enc = Buffer.from(film.path).toString('base64url');
  ok('plays on the phone', (await P('GET', `/api/stream/default/hls/${enc}/v-0.ts`)).s === 200);
  ok('a second device doesn’t', (await P2('GET', `/api/stream/default/hls/${enc}/v-0.ts`)).s === 429);
  r = await P('POST', '/api/stream/default/cast', film);
  const pu = r.j.url.replace('master.m3u8', '');
  r = await N('GET', pu + 'v-0.ts');
  ok('casting from it takes its place', r.s === 200, r);
  ok('and the other still can’t', (await P2('GET', `/api/stream/default/hls/${enc}/v-0.ts`)).s === 429);
  ok('nor its own second one', (await P('GET', `/api/stream/default/hls/${enc}/v-0.ts`)).s === 429);
  {
    const b = await A2('POST', '/api/stream/default/cast', { ...film, small: true });
    const su = b.j.url.replace('master.m3u8', '');
    const ms = await N('GET', b.j.url);
    ok('720p for a small screen', /RESOLUTION=1280x720/.test(ms.j), ms.j);
    await N('GET', su + 'v-0.ts');
    ok(
      'and made that size',
      /1280[:x]/.test(runs.at(-1).args.join(' ')) && /720/.test(runs.at(-1).args.join(' ')),
      runs.at(-1).args.join(' '),
    );
    await A2('DELETE', '/api/stream/default/cast/' + b.j.token);
    await N('GET', pu + 'v-1000.ts');
    runs.push(runs.filter((x) => x.args.includes('7800k')).at(-1));
  }
  {
    const b = await A2('POST', '/api/stream/default/cast', film);
    const g = (ua, cap) =>
      fetch(B + b.j.url, { headers: { 'user-agent': ua, ...(cap ? { 'cast-device-capabilities': cap } : {}) } }).then((r) =>
        r.text(),
      );
    ok(
      'a Chromecast gets 1080p',
      /x1080/.test(
        await g(
          'Mozilla/5.0 (X11; Linux armv7l) Chrome/120 Safari/537.36 CrKey/1.56.500000 DeviceType/Chromecast',
          '{"touch_input_supported":false}',
        ),
      ),
    );
    ok(
      'a touch screen gets 720p',
      /1280x720/.test(await g('Mozilla/5.0 (Linux) CrKey/1.6', '{"display_supported":true,"touch_input_supported":true}')),
    );
    const b2 = await A2('POST', '/api/stream/default/cast', film);
    const m = await fetch(B + b2.j.url, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Fuchsia) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36 CrKey/1.56.500000',
      },
    }).then((r) => r.text());
    ok('a Nest Hub gets 720p', /1280x720/.test(m), m);
    await N('GET', b2.j.url.replace('master.m3u8', 'v-0.ts'));
    ok('made that size too', /1280[:x]/.test(runs.at(-1).args.join(' ')), runs.at(-1).args.join(' '));
    await A2('DELETE', '/api/stream/default/cast/' + b2.j.token);
    await N('GET', pu + 'v-2000.ts');
    runs.push(runs.filter((x) => x.args.includes('7800k')).at(-1));
  }
  ok(
    'converted to its limit',
    runs.at(-1).args.some((a) => a === '7800k'),
    runs.at(-1).args.join(' '),
  );
  ok(
    'another sign-in can’t end it',
    (await A2('DELETE', '/api/stream/default/cast/' + tok)).j.ok === false && (await N('GET', u + 'master.m3u8')).s === 200,
  );
  r = await A('POST', '/api/stream/default/cast', film);
  ok('a new one ends the last', (await N('GET', u + 'master.m3u8')).s === 404 && (await N('GET', r.j.url)).s === 200);
  await N('GET', r.j.url.replace('master.m3u8', 'v-0.ts'));
  const run = runs.at(-1);
  ok(
    'ended',
    (await A('DELETE', '/api/stream/default/cast/' + r.j.token)).j.ok === true &&
      (await N('GET', r.j.url)).s === 404 &&
      run.p.dead,
  );
  {
    // A TV's own player: the file just as it is.
    const d = await A2('POST', '/api/stream/default/direct', { path: film.path });
    ok('the file’s own address', d.s === 200 && /^\/api\/cast\/[\w-]{43}\/file$/.test(d.j.url), d);
    const f = await N('GET', d.j.url);
    ok('as it is, with no sign-in', f.s === 200 && String(f.j).padStart(10, '0') === '0123456789', f);
    ok('and nothing else', (await N('GET', d.j.url.replace('/file', '/master.m3u8'))).s === 404 && (await N('GET', r.j.url.replace('master.m3u8', 'file'))).s === 404);
    ok('not for an account with a speed limit', (await P('POST', '/api/stream/default/direct', { path: film.path })).s === 403);
    ok('a path outside is refused', (await A2('POST', '/api/stream/default/direct', { path: '/content/../etc/passwd' })).s >= 400 && (await A2('POST', '/api/stream/default/direct', {})).s === 400);
    ok('needs signing in', (await N('POST', '/api/stream/default/direct', film)).s === 401 && (await N('POST', '/api/stream/default/words', film)).s === 401);
    const ask = { path: film.path, sub: 0, sid: 'abcdefgh1', start: 600 };
    const w = await A2('POST', '/api/stream/default/words', ask);
    await zz(50);
    const at = reads[0].args.join(' ');
    ok('its words, from there', w.j.from === 600 && at.includes('-ss 600') && at.includes('0:s:0'), [w, at]);
    ok('fetched like any others', (await A2('GET', '/api/stream/default/subs?sid=abcdefgh1&from=0')).j.text.includes('Hello'));
    ok('but not by another account', (await P('GET', '/api/stream/default/subs?sid=abcdefgh1&from=0')).j.text === '');
    ok('only real ones', (await A2('POST', '/api/stream/default/words', { ...ask, sub: 7 })).s === 400 && (await A2('POST', '/api/stream/default/words', { ...ask, sid: '../x' })).s === 400);
    await A2('POST', '/api/stream/default/words', { ...ask, sid: 'abcdefgh2', start: 900 });
    ok('one at a time', reads.length === 2 && reads[0].p.dead && !reads[1].p.dead);
    ok('another sign-in can’t end it', (await A('DELETE', '/api/stream/default/cast/' + d.j.token)).j.ok === false);
    ok('ended, words and all', (await A2('DELETE', '/api/stream/default/cast/' + d.j.token)).j.ok && (await N('GET', d.j.url)).s === 404 && reads[1].p.dead);
  }
  r = await A('POST', '/api/stream/default/cast', film);
  await A('POST', '/api/auth/logout');
  ok('signing out ends it', (await N('GET', r.j.url)).s === 404);
  console.log(bad + ' failed');
  process.exit(bad ? 1 : 0);
})();
