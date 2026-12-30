// Tries the InfiniDysk that came with an installed Windows server, through WalkerFlix, as a phone would: search,
// play, skip about. Usenet is a pretend one on this computer (infinidysk/usenet.rs), and so is the indexer.
// .github/workflows/windows-installer.yml runs this as administrator on a Windows machine that's thrown away.
//
//   node dysk.mjs play <port> <usenet.exe> <ffmpeg folder>
//   node dysk.mjs again <port>       it's all still there (after an update, say)
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const [what, port, usenet, ffmpegDir] = process.argv.slice(2);
const BASE = `http://127.0.0.1:${port}`;
const LOGIN = path.join(os.tmpdir(), 'walkerflix-test-login.json'); // shared with test.mjs
const KEY = fs.readFileSync(process.env.KEY_FILE ?? 'C:/ProgramData/WalkerFlix InfiniDysk/walkerflix.key', 'utf8').trim();
let bad = 0;
const ok = (name, good, more = '') => {
  if (!good) bad++;
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : String(typeof more === 'string' ? more : JSON.stringify(more)).slice(0, 900));
  return good;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (b) => createHash('sha256').update(b).digest('hex');
const ask = async (base, method, url, body, headers) => {
  const r = await fetch(base + url, { method, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(60_000) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, body: json, text, cookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ') };
};
let cookie = '';
const wf = (method, url, body) => ask(BASE, method, url, body, { cookie });

const first = !fs.existsSync(LOGIN);
if (first) fs.writeFileSync(LOGIN, JSON.stringify({ username: 'test', password: randomBytes(12).toString('hex') }));
const signed = await wf('POST', first ? '/api/auth/setup' : '/api/auth/login', JSON.parse(fs.readFileSync(LOGIN, 'utf8')));
cookie = signed.cookie;
ok('signed in', signed.status === 200 && cookie, signed.status);

const config = await wf('GET', '/api/config/default/infinidysk');
ok('WalkerFlix is connected to it, with nothing typed in', config.body?.builtIn === true && config.body.hasApiKey === true, config.text);
ok('its key stays on the server', !config.text.includes(KEY) && !(await wf('GET', '/api/config/default/infinidysk/unredacted')).text.includes(KEY));
const DYSK = config.body?.baseUrl;
const dysk = (method, url, body) => ask(DYSK, method, url, body, { 'x-api-key': KEY });
ok('it wants the key', (await ask(DYSK, 'GET', '/api/v1/status')).status === 401);
const page = await ask(DYSK, 'GET', '/');
ok('it has its web page', /assets\/index-/.test(page.text), page.text);
const status = await wf('POST', '/api/proxy/default/infinidysk', { path: '/api/v1/status' });
ok('WalkerFlix can talk to it', status.status === 200 && !!status.body?.version, status.text);

if (what === 'again') {
  const s = await dysk('GET', '/api/v1/settings');
  ok('the Usenet provider is still there', s.body?.settings?.providers?.[0]?.name === 'pretend', s.status);
  const h = await dysk('GET', '/api/v1/history?limit=10');
  ok('and what it had', h.body?.some((j) => j.status === 'completed'), h.text);
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dysk-'));
  const film = path.join(dir, 'Test.Film.2026.720p.WEB.H264-TEST.mkv');
  execFileSync(path.join(ffmpegDir, 'ffmpeg.exe'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=300', '-t', '600', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '3M', '-g', '48', '-pix_fmt', 'yuv420p', '-c:a', 'ac3', film]);
  const data = fs.readFileSync(film);
  const nzb = path.join(dir, 'film.nzb');
  const news = spawn(usenet, [film, nzb], { stdio: ['ignore', 'pipe', 'inherit'] });
  const newsPort = Number(await new Promise((r) => news.stdout.once('data', (d) => r(String(d).trim()))));
  const title = path.basename(film, '.mkv');
  const indexer = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    const at = `http://127.0.0.1:${indexer.address().port}`;
    if (u.searchParams.get('t') === 'get') return void r.end(fs.readFileSync(nzb));
    r.setHeader('content-type', 'application/xml');
    r.end(`<?xml version="1.0"?><rss xmlns:newznab="http://www.newznab.com/DTD/2010/feeds/attributes/"><channel><item><title>${title}</title><guid>one</guid><enclosure url="${at}/api?t=get&amp;id=1&amp;apikey=test" length="${data.length}" type="application/x-nzb"/><newznab:attr name="size" value="${data.length}"/></item></channel></rss>`);
  });
  await new Promise((r) => indexer.listen(0, '127.0.0.1', r));
  try {
    const { revision } = (await dysk('GET', '/api/v1/settings')).body;
    const p = await dysk('PATCH', '/api/v1/settings', { revision, changes: { providers: [{ id: randomUUID(), username: '', password: '', name: 'pretend', hostname: '127.0.0.1', port: newsPort, tls: false, max_connections: 10, enabled: true }] } });
    ok('takes a Usenet provider', p.status < 300, `${p.status} ${p.text}`);
    await wf('PUT', '/api/config/default/indexer1', { baseUrl: `http://127.0.0.1:${indexer.address().port}`, apiKey: 'test' });
    const started = await wf('POST', '/api/play/default/start', { target: { type: 'movie', title: 'Test Film', year: 2026 }, caps: { maxHeight: 1080, hevc: true }, runtimeMinutes: 10 });
    let job;
    const t = Date.now();
    for (; Date.now() - t < 60_000; await wait(200)) {
      job = (await wf('GET', `/api/play/default/start/${started.body?.id}`)).body;
      if (job?.done) break;
    }
    if (ok('finds a release, fetches it and is ready to play', job?.stream, job)) {
      console.log(`     in ${Date.now() - t} ms`);
      ok('a phone is sent through WalkerFlix, not to this computer’s own address', job.stream.url === 'http://127.0.0.1:9/film', job.stream.url);
      const url = `${BASE}/api/stream/default/file?path=${encodeURIComponent(job.stream.path)}`;
      const got = async (range) => {
        const r = await fetch(url, { headers: { cookie, ...(range ? { range } : {}) } });
        return { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
      };
      const all = await got();
      ok(`the whole film arrives as it was (${Math.round(data.length / 1e6)} MB)`, all.status === 200 && sha(all.body) === sha(data), `${all.status} ${all.body.length}`);
      let good = 0;
      for (let i = 0; i < 20; i++) {
        const a = Math.floor(Math.random() * (data.length - 1));
        const b = Math.min(data.length - 1, a + 1_000_000);
        const r = await got(`bytes=${a}-${b}`);
        if (r.status === 206 && r.body.equals(data.subarray(a, b + 1))) good++;
      }
      ok('skipping about', good === 20, `${good}/20`);
      const probe = await wf('GET', `/api/stream/default/probe?path=${encodeURIComponent(job.stream.path)}`);
      ok('its details can be read, for converting', Math.round(probe.body?.duration) === 600, probe.text);
    }
  } finally {
    news.kill();
    indexer.close();
    indexer.closeAllConnections();
  }
}
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
