// A streaming GET. Not fetch: when the reader is slower than the sender (a paused film, a speed limit),
// Node's fetch throws away the last part if the sender has finished and hung up meanwhile.
import http from 'http';
import https from 'https';

export function openUrl(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((ok, no) => {
    const req = (url.startsWith('https:') ? https : http).get(url, { headers: { 'Accept-Encoding': 'identity', ...headers }, signal, agent: false }, (res) => {
      req.setTimeout(0);
      ok(res);
    });
    req.setTimeout(30_000, () => req.destroy(new Error('No answer')));
    req.on('error', no);
  });
}
