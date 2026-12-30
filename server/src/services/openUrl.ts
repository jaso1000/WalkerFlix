// A streaming GET. Not fetch: when the reader is slower than the sender (a paused film, a speed limit),
// Node's fetch throws away the last part if the sender has finished and hung up meanwhile.
import http from 'http';
import https from 'https';
import { LookupFunction } from 'net';

/** `more` is for homeGuard.ts: how names are looked up, and something to send. */
export function openUrl(url: string, headers: Record<string, string> = {}, signal?: AbortSignal, more: { lookup?: LookupFunction; method?: string; body?: Buffer } = {}): Promise<http.IncomingMessage> {
  const { body, ...options } = more;
  return new Promise((ok, no) => {
    const req = (url.startsWith('https:') ? https : http).request(url, { ...options, headers: { 'Accept-Encoding': 'identity', ...headers }, signal, agent: false }, (res) => {
      req.setTimeout(0);
      ok(res);
    });
    req.setTimeout(30_000, () => req.destroy(new Error('No answer')));
    req.on('error', no);
    req.end(body);
  });
}
