// Keeping accounts that aren't the admin's off the home network (server/src/services/homeGuard.ts).
// 127.9.9.9 stands in for the internet here, and 127.0.0.1 is the house.
import dns from 'dns';
import http from 'http';
import net, { AddressInfo } from 'net';
import { fetchFor, isOutside, openArgs, openOutside, relayFor } from '../../server/src/services/homeGuard';

let bad = 0;
const ok = (n: string, c: unknown, x: unknown = '') => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : String(JSON.stringify(x)).slice(0, 400));
};
const why = (p: Promise<unknown>) => p.then(() => 'got through', (e) => String(e?.message ?? e));

for (const ip of ['8.8.8.8', '1.1.1.1', '172.15.0.1', '172.32.0.1', '192.169.0.1', '2606:4700::1111']) ok(`outside: ${ip}`, isOutside(ip));
for (const ip of [
  '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
  '::1', '::', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '::ffff:192.168.1.10', '::ffff:c0a8:10a', '64:ff9b::c0a8:10a', '2002:c0a8:10a::1', '::7f00:1', 'router', '',
]) ok(`not outside: ${ip || 'nothing'}`, !isOutside(ip));

const OUT = '127.9.9.9';
const check = net.BlockList.prototype.check;
net.BlockList.prototype.check = function (this: net.BlockList, ...a: [never, never]) {
  return String(a[0]) !== OUT && check.apply(this, a);
} as typeof check;

/** Names, and what each look-up says. `turns` changes its mind after the first. */
const names: Record<string, string[][]> = { 'out.example': [[OUT]], 'cdn.example': [[OUT]], 'house.example': [['127.0.0.1']], 'both.example': [[OUT, '127.0.0.1']], 'turns.example': [[OUT], ['127.0.0.1']] };
const real = dns.lookup;
let lookups = 0;
(dns as { lookup: unknown }).lookup = (host: string, options: dns.LookupAllOptions, done: (e: Error | null, a: dns.LookupAddress[]) => void) => {
  const says = names[host];
  if (!says) return (real as Function)(host, options, done);
  lookups++;
  const now = says.length > 1 ? says.shift()! : says[0];
  setImmediate(() => done(null, now.map((address) => ({ address, family: 4 }))));
};

type Seen = { path: string; method: string; headers: http.IncomingHttpHeaders; body: string };
const seen: Seen[] = [];
let inHouse = 0;
(async () => {
  const house = http.createServer((_q, r) => (inHouse++, r.end('secret')));
  await new Promise<void>((r) => house.listen(0, '127.0.0.1', r));
  const H = (house.address() as AddressInfo).port;
  const out = http.createServer((q, r) => {
    const parts: Buffer[] = [];
    q.on('data', (d) => parts.push(d)).on('end', () => {
      const path = q.url!;
      seen.push({ path, method: q.method!, headers: q.headers, body: Buffer.concat(parts).toString() });
      const go = (code: number, to: string) => r.writeHead(code, { location: to }).end();
      if (path === '/to-house') return go(302, `http://127.0.0.1:${H}/`);
      if (path === '/to-house-name') return go(302, `http://house.example:${H}/`);
      if (path === '/to-file') return go(302, 'file:///etc/passwd');
      if (path === '/to-cdn') return go(302, `http://cdn.example:${O}/film`);
      if (path === '/near') return go(301, '/film');
      if (path === '/round') return go(302, '/round');
      if (path === '/keep') return go(307, '/film');
      if (path === '/nothing') return r.writeHead(204).end();
      if (path === '/no') return r.writeHead(404).end('no');
      const film = Buffer.from('0123456789');
      const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '');
      if (!m) return r.writeHead(200, { 'content-length': 10, 'accept-ranges': 'bytes', 'content-type': 'video/mp4' }).end(film);
      const part = film.subarray(+m[1], m[2] ? +m[2] + 1 : 10);
      r.writeHead(206, { 'content-length': part.length, 'content-range': `bytes ${m[1]}-${+m[1] + part.length - 1}/10` }).end(part);
    });
  });
  await new Promise<void>((r) => out.listen(0, OUT, r));
  const O = (out.address() as AddressInfo).port;
  const at = (path: string, host = 'out.example') => `http://${host}:${O}${path}`;
  const last = () => seen[seen.length - 1];

  // What's allowed still works like fetch does.
  const r = await fetchFor(false, at('/film'), { headers: { 'X-Api-Key': 'k' } });
  ok('an outside address works', r.ok && (await r.text()) === '0123456789' && last().headers['x-api-key'] === 'k', last());
  ok('typed as numbers too', (await fetchFor(false, at('/film', OUT))).ok);
  const j = await fetchFor(false, at('/film'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"é":1}' });
  await j.text();
  ok('sends JSON', last().method === 'POST' && last().body === '{"é":1}' && last().headers['content-type'] === 'application/json', last());
  const form = new FormData();
  form.append('nzb', new Blob(['<nzb/>'], { type: 'application/x-nzb' }), 'a.nzb');
  await (await fetchFor(false, at('/film'), { method: 'POST', body: form })).text();
  ok('sends a file', /^multipart\/form-data; boundary=/.test(last().headers['content-type'] ?? '') && last().body.includes('filename="a.nzb"') && last().body.includes('<nzb/>'), last());
  ok('an empty answer', (await fetchFor(false, at('/nothing'))).status === 204);
  ok('says what went wrong', (await fetchFor(false, at('/no'))).status === 404);
  ok('follows a redirect, with its key', (await (await fetchFor(false, at('/near'), { headers: { 'X-Api-Key': 'k' } })).text()) === '0123456789' && last().headers['x-api-key'] === 'k');
  await (await fetchFor(false, at('/to-cdn'), { headers: { 'X-Api-Key': 'k', Range: 'bytes=2-4' } })).text();
  ok('but not to somebody else', last().path === '/film' && !last().headers['x-api-key'] && last().headers.range === 'bytes=2-4', last());
  await (await fetchFor(false, at('/keep'), { method: 'POST', body: 'x' })).text();
  ok('a 307 sends it again', last().method === 'POST' && last().body === 'x', last());
  await (await fetchFor(false, at('/near'), { method: 'POST', body: 'x' })).text();
  ok('a 301 only asks', last().method === 'GET' && last().body === '', last());
  ok('round and round stops', /redirects/.test(await why(fetchFor(false, at('/round')))));
  const gone = new AbortController();
  gone.abort();
  ok('can be stopped', (await why(fetchFor(false, at('/film'), { signal: gone.signal }))) !== 'got through');

  // What isn't, however it's put.
  for (const u of [
    `http://127.0.0.1:${H}/`, `http://localhost:${H}/`, `http://2130706433:${H}/`, `http://0x7f.1:${H}/`, `http://[::ffff:127.0.0.1]:${H}/`, `http://[::1]:${H}/`, `http://0:${H}/`,
    `http://house.example:${H}/`, `http://both.example:${H}/`, at('/to-house'), at('/to-house-name'),
  ]) ok(`refused: ${u.replace(/:\d{4,5}/, '')}`, /home network/.test(await why(fetchFor(false, u))), u);
  ok('nor a file', (await why(fetchFor(false, at('/to-file')))) !== 'got through' && (await why(fetchFor(false, 'file:///etc/passwd'))) !== 'got through');
  ok('left out means no', /home network/.test(await why(fetchFor(undefined, `http://127.0.0.1:${H}/`))));
  await (await fetchFor(false, at('/film', 'turns.example'))).text();
  ok('a name that changes its mind', /home network/.test(await why(openOutside(at('/film', 'turns.example')))));
  ok('nothing reached the house', inHouse === 0, inHouse);
  lookups = 0;
  await (await fetchFor(false, at('/film'))).text();
  ok('looked up once: what’s checked is what’s used', lookups === 1, lookups);
  ok('allowed, it does', (await (await fetchFor(true, `http://127.0.0.1:${H}/`)).text()) === 'secret' && inHouse === 1);

  // ffmpeg's way.
  const film = await relayFor(at('/film'), Date.now() + 60_000);
  const f = await fetch(film, { headers: { Range: 'bytes=3-5' } });
  ok('ffmpeg gets its part', f.status === 206 && f.headers.get('content-range') === 'bytes 3-5/10' && (await f.text()) === '345', f.status);
  const h = await fetch(await relayFor(at('/to-house'), Date.now() + 60_000));
  ok('and nothing from the house', h.status === 502 && (await h.text()) === '' && inHouse === 1, h.status);
  ok('not with a made-up address', (await fetch(film.slice(0, -1) + (film.endsWith('A') ? 'B' : 'A'))).status === 404);
  ok('nor an old one', (await fetch(await relayFor(at('/film'), Date.now() - 1))).status === 404);
  ok('only video through there', openArgs(film)[0] === '-format_whitelist' && openArgs(film).at(-1) === film && !/hls|concat|dash/.test(openArgs(film)[1]), openArgs(film));
  ok('the rest as before', openArgs('/media/a.mkv').join(' ') === '-i /media/a.mkv');
  process.exit(bad ? 1 : 0);
})();
