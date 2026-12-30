// The address an AirPlay TV plays from. The real server, a pretend InfiniDysk and pretend ffmpeg.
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
  PORT: '9643',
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
  .listen(9642);
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x)?.slice(0, 600));
};
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
const B = 'http://127.0.0.1:9643';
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
  await A('PUT', '/api/config/default/infinidysk', { baseUrl: 'http://127.0.0.1:9642', apiKey: 'SECRETKEY' });
  const film = { path: '/content/uncategorized/Film/f.mkv', air: true };
  let r = await A('POST', '/api/stream/default/cast', film);
  const u = r.j.url.replace('master.m3u8', ''),
    tok = r.j.token;
  ok('an address', r.s === 200 && /^\/api\/cast\/[\w-]{43}\/master\.m3u8$/.test(r.j.url), r);
  r = await N('GET', u + 'master.m3u8?audio=1&sub=0');
  const m = String(r.j);
  ok('no sign-in', r.s === 200 && m.startsWith('#EXTM3U'), r);
  ok(
    'only the chosen sound, on',
    (m.match(/TYPE=AUDIO/g) ?? []).length === 1 && /TYPE=AUDIO.*LANGUAGE="eng",DEFAULT=YES.*URI="a1\.m3u8"/.test(m),
    m,
  );
  ok(
    'only the chosen subtitles, on',
    (m.match(/TYPE=SUBTITLES/g) ?? []).length === 1 &&
      /TYPE=SUBTITLES.*DEFAULT=YES,AUTOSELECT=YES.*URI="s0\.m3u8"/.test(m) &&
      /SUBTITLES="words"/.test(m),
    m,
  );
  r = await N('GET', u + 'master.m3u8?audio=0');
  ok('other sound, same address, no subtitles', /URI="a0\.m3u8"/.test(r.j) && !/a1\.m3u8|SUBTITLES/.test(r.j), r.j);
  r = await N('GET', u + 'master.m3u8?audio=x&sub=../1');
  ok('nonsense is ignored', r.s === 200 && /URI="a0\.m3u8"/.test(r.j) && !/SUBTITLES/.test(r.j), r.j);
  r = await N('GET', u + 'v.m3u8');
  ok('the picture', r.s === 200 && /v-0\.ts/.test(r.j), r);
  r = await N('GET', u + 'v-0.ts');
  ok('a part', r.s === 200 && String(r.j).startsWith('part0'), r);
  ok('converted once', runs.length === 1, runs.length);
  r = await A2('DELETE', '/api/stream/default/cast/' + tok);
  ok('not ended by another device', r.j.ok === false, r);
  r = await A('DELETE', '/api/stream/default/cast/' + tok);
  ok('ended', r.j.ok === true, r);
  r = await N('GET', u + 'master.m3u8');
  ok('then it’s gone', r.s === 404, r);
  ok('and stops converting', runs[0].p.dead === true);
  r = await A('POST', '/api/stream/default/cast', { path: film.path });
  r = await N('GET', r.j.url);
  ok('a Chromecast still gets them all', (String(r.j).match(/TYPE=AUDIO/g) ?? []).length === 2 && /SUBTITLES/.test(r.j), r.j);
  console.log(bad ? bad + ' FAILED' : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
