// Tries an installed Windows server from outside: .github/workflows/windows-installer.yml runs this on a Windows
// machine that's thrown away afterwards. Never point it at a server in use: it makes the first account.
//
//   node test.mjs play <port> <ffmpeg folder>      stands in for InfiniDysk with a film it makes, and plays it
//   node test.mjs backup <port> <folder>           makes a backup, with a copy in that folder, and restores it
//   node test.mjs update <port> <setup> <version>  stands in for GitHub offering that, and updates
//                 (what version it should be on afterwards is the last one, "kept" for a broken one)
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const [what, port, arg, version] = process.argv.slice(2);
const BASE = `http://127.0.0.1:${port}`;
const LOGIN = path.join(os.tmpdir(), 'walkerflix-test-login.json');
let bad = 0;
const ok = (name, good, more = '') => {
  if (!good) bad++;
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : String(typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 600));
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
const call = (method, url, body) =>
  fetch(BASE + url, { method, headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
const json = async (method, url, body) => {
  const r = await call(method, url, body);
  return { status: r.status, body: await r.json().catch(() => null) };
};
async function signIn() {
  const first = !fs.existsSync(LOGIN);
  if (first) fs.writeFileSync(LOGIN, JSON.stringify({ username: 'test', password: randomBytes(12).toString('hex') }));
  const r = await call('POST', first ? '/api/auth/setup' : '/api/auth/login', JSON.parse(fs.readFileSync(LOGIN, 'utf8')));
  cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  ok(first ? 'first account made' : 'the account is still there', r.status === 200 && cookie, r.status);
}

async function play(ffmpegDir) {
  const run = (exe, args) => execFileSync(path.join(ffmpegDir, exe), args, { encoding: 'utf8', maxBuffer: 1e8 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-'));
  const film = path.join(dir, 'film.mkv');
  const words = path.join(dir, 'words.srt');
  const at = (s) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')},000`;
  fs.writeFileSync(words, Array.from({ length: 58 }, (_, i) => `${i + 1}\n${at(i * 5 + 1)} --> ${at(i * 5 + 4)}\nLine ${i + 1}\n`).join('\n'));
  run('ffmpeg.exe', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=300', '-i', words, '-t', '300', '-map', '0', '-map', '1', '-map', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', '-c:s', 'srt', film]);
  const size = fs.statSync(film).size;
  const dysk = http.createServer((q, r) => {
    if (q.url === '/film') {
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
      const from = m ? Number(m[1]) : 0;
      const to = m?.[2] ? Number(m[2]) : size - 1;
      r.writeHead(m ? 206 : 200, { 'content-length': to - from + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${from}-${to}/${size}` } : {}) });
      fs.createReadStream(film, { start: from, end: to }).on('error', () => r.destroy()).pipe(r);
      return;
    }
    r.writeHead(200, { 'content-type': 'application/json' });
    r.end(JSON.stringify(q.url === '/api/v1/links' ? { url: '/film' } : {}));
  });
  await new Promise((r) => dysk.listen(0, '127.0.0.1', r));
  await signIn();
  await json('PUT', '/api/config/default/infinidysk', { baseUrl: `http://127.0.0.1:${dysk.address().port}`, apiKey: 'test' });
  const file = '/content/uncategorized/Film/Film.mkv';
  const q = `path=${encodeURIComponent(file)}`;

  const p = await json('GET', `/api/stream/default/probe?${q}`);
  ok('reads what is in a file', Math.round(p.body?.duration) === 300 && p.body.audio?.length === 1 && p.body.subs?.length === 1, p);

  const stream = async (more) => {
    const out = path.join(dir, 'out.mp4');
    const r = await call('GET', `/api/stream/default/play?${q}&${more}`);
    if (r.status !== 200) return { status: r.status, text: await r.text() };
    const chunks = [];
    let n = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done || n > 4e6) break;
      chunks.push(value);
      n += value.length;
    }
    await reader.cancel().catch(() => undefined);
    fs.writeFileSync(out, Buffer.concat(chunks));
    let has;
    try { has = JSON.parse(run('ffprobe.exe', ['-v', 'quiet', '-print_format', 'json', '-show_streams', out])).streams; } catch { has = []; }
    return { status: r.status, bytes: n, has: has.map((s) => `${s.codec_name}${s.height ? ` ${s.height}` : ''}`) };
  };
  let s = await stream('q=original');
  ok('a browser gets the picture as it is, with sound it can play', s.has?.join() === 'h264 720,aac', s);
  s = await stream('q=720&start=60&sub=0&sid=test12345');
  ok('a browser gets it converted', s.has?.join() === 'h264 720,aac', s);
  const text = (await json('GET', '/api/stream/default/subs?sid=test12345')).body?.text ?? '';
  ok('with its subtitles', text.startsWith('WEBVTT') && /Line \d+/.test(text), text);

  const hls = `/api/stream/default/hls/${Buffer.from(file).toString('base64url')}`;
  ok('an app gets a playlist', (await (await call('GET', `${hls}/master.m3u8`)).text()).includes('v.m3u8'));
  const part = async (name) => {
    const r = await call('GET', `${hls}/${name}`);
    return { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
  };
  const good = (x) => x.status === 200 && x.body[0] === 0x47 && x.body.length > 5000;
  for (const n of [0, 1, 2]) ok(`part ${n}`, good(await part(`v-${n}.ts`)) && good(await part(`a0-${n}.ts`)));
  ok('its subtitles', /Line \d/.test((await part('s0-1.vtt')).body.toString()));
  await wait(15_000); // past where it stops reading for a bit
  for (const n of [3, 12, 14, 30, 31]) ok(`part ${n}, further on`, good(await part(`v-${n}.ts`)));
  ok('the last part', good(await part('v-49.ts')));
  await json('DELETE', '/api/config/default/infinidysk'); // back to the one that came with it, if one did
  dysk.close();
  dysk.closeAllConnections();
}

async function update(setup) {
  const broken = version === 'kept';
  const bytes = fs.readFileSync(setup);
  const offered = broken ? '99.0.1' : version;
  const hub = http.createServer((q, r) => {
    if (q.url === '/setup.exe') return void r.end(bytes);
    r.setHeader('content-type', 'application/json');
    r.end(JSON.stringify({ tag_name: `v${offered}`, assets: [{ name: 'WalkerFlix-Server-Setup.exe', browser_download_url: 'http://127.0.0.1:9777/setup.exe', digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}` }] }));
  });
  await new Promise((r) => hub.listen(9777, '127.0.0.1', r));
  await signIn();
  const state = async () => (await json('GET', '/api/admin').catch(() => null))?.body?.server;
  const before = await state();
  ok('says what it is', /^\d+\.\d+\.\d+$/.test(before?.version ?? '') && !before.busy, before);
  const auto = await json('PUT', '/api/admin/server/auto', { on: true });
  ok('can be left to update by itself', auto.body?.auto === true, auto);
  const r = await json('POST', '/api/admin/server/update');
  ok('update started', r.status === 200 && r.body?.busy === true, r);
  let now;
  let away = false;
  const seen = new Set();
  for (const end = Date.now() + 8 * 60_000; Date.now() < end; await wait(1000)) {
    now = await state();
    if (!now) away = true;
    if (now?.step) seen.add(now.step);
    if (now && (away || now.failed) && !now.busy) break;
  }
  console.log('     steps seen:', [...seen].join(', '));
  if (broken) ok('a version that does not start is undone, and it says so', now?.version === before.version && /put back/.test(now.failed ?? ''), now);
  else ok(`now on ${version}`, now?.version === version && !now.failed, now);
  ok('its settings are still there', now?.auto === true, now);
  hub.close();
  hub.closeAllConnections();
}

async function backup(folder) {
  await signIn();
  const first = await json('PUT', '/api/admin/backups/second', { password: 'only for this test' });
  const made = first.body?.list?.find((b) => b.kind === 'manual');
  ok('a backup, with a copy in the second folder', first.status === 200 && made?.here && made.there && !first.body.second.wrong && fs.existsSync(path.join(folder, made.id)), first);
  await json('POST', '/api/auth/users', { username: 'later', password: 'not in the backup' });
  const r = await json('POST', `/api/admin/backups/${made?.id}/restore`);
  ok('restored', r.status === 200, r);
  ok('signed out by it', (await call('GET', '/api/admin')).status === 401);
  await signIn();
  const now = (await json('GET', '/api/admin')).body;
  ok('as it was then', now?.accounts === 1, now);
}

await (what === 'play' ? play(arg) : what === 'backup' ? backup(arg) : update(arg));
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
