// Every TMDB request goes over one shared HTTP/2 connection. A Home page asks for dozens of things at
// once; with fetch each opened its own connection, and a burst of those took 5-10 seconds (some hit the
// 10 second connect limit and failed). Over one connection the same burst takes about half a second.
// Answers are kept for a few minutes, since switching profiles asks for mostly the same things again.
import { createHash } from 'crypto';
import * as http2 from 'http2';
import { promisify } from 'util';
import { gunzip } from 'zlib';

const unzip = promisify(gunzip);
const FRESH_MS = 10 * 60_000;
/** Kept this long to fall back on if TMDB can't be reached. */
const KEEP_MS = 24 * 3600_000;
const MAX_BYTES = 48 * 1024 * 1024;

export class TmdbError extends Error {}
interface Reply {
  status: number;
  text: string;
}
interface Kept {
  text: string;
  at: number;
}

export class TmdbClient {
  private session?: http2.ClientHttp2Session;
  private kept = new Map<string, Kept>(); // oldest first
  private bytes = 0;
  private asking = new Map<string, Promise<string>>();

  constructor(
    private origin = 'https://api.themoviedb.org',
    private opts: { tls?: http2.SecureClientSessionOptions; connectMs?: number; replyMs?: number; freshMs?: number } = {}
  ) {}

  async get<T>(apiKey: string, path: string, params: Record<string, string> = {}): Promise<T> {
    const q = new URLSearchParams(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)));
    // A key being tested has to really be tested.
    if (path === '/authentication') return JSON.parse(await this.ask(apiKey, path, q)) as T;
    const id = createHash('sha256').update(`${apiKey}|${path}?${q}`).digest('base64');
    const had = this.kept.get(id);
    if (had && Date.now() - had.at < (this.opts.freshMs ?? FRESH_MS)) return JSON.parse(had.text) as T;
    let p = this.asking.get(id);
    if (!p) {
      p = this.ask(apiKey, path, q)
        .then((text) => {
          this.keep(id, text);
          return text;
        })
        .finally(() => this.asking.delete(id));
      this.asking.set(id, p);
    }
    try {
      return JSON.parse(await p) as T;
    } catch (e) {
      // TMDB said no: that's the answer. Couldn't be reached: an older answer beats none.
      if (e instanceof TmdbError || !had || Date.now() - had.at > KEEP_MS) throw e;
      return JSON.parse(had.text) as T;
    }
  }

  private keep(id: string, text: string) {
    const old = this.kept.get(id);
    if (old) this.bytes -= old.text.length;
    this.kept.delete(id);
    this.kept.set(id, { text, at: Date.now() });
    this.bytes += text.length;
    for (const [k, v] of this.kept) {
      if (this.bytes <= MAX_BYTES) break;
      this.kept.delete(k);
      this.bytes -= v.text.length;
    }
  }

  private async ask(apiKey: string, path: string, q: URLSearchParams): Promise<string> {
    const full = new URLSearchParams(q);
    full.set('api_key', apiKey);
    const target = `/3${path}?${full}`;
    let r: Reply | undefined;
    for (let attempt = 0; ; attempt++) {
      try {
        r = await this.send(target);
        if (r.status !== 429 && r.status < 500) break;
      } catch (e) {
        if (attempt >= 2) throw new Error(`Couldn’t reach TMDB (${(e as NodeJS.ErrnoException).code ?? 'no answer'}). Try again in a moment.`);
      }
      if (attempt >= 2) break;
      await new Promise((ok) => setTimeout(ok, 300 * (attempt + 1)));
    }
    if (r!.status >= 200 && r!.status < 300) return r!.text;
    let said: string | undefined;
    try {
      said = (JSON.parse(r!.text) as { status_message?: string }).status_message;
    } catch {
      // not JSON
    }
    const message = said ?? `TMDB request failed: ${r!.status}`;
    throw r!.status === 429 || r!.status >= 500 ? new Error(message) : new TmdbError(message);
  }

  private connection(): http2.ClientHttp2Session {
    const s = this.session;
    if (s && !s.closed && !s.destroyed) return s;
    const made = http2.connect(this.origin, this.opts.tls);
    this.session = made;
    const drop = () => {
      if (this.session === made) this.session = undefined;
    };
    const slow = setTimeout(() => made.destroy(Object.assign(new Error('connect timeout'), { code: 'ETIMEDOUT' })), this.opts.connectMs ?? 4000);
    made.once('connect', () => clearTimeout(slow));
    made.on('error', drop);
    made.on('goaway', drop);
    made.on('close', () => {
      clearTimeout(slow);
      drop();
    });
    // Unused for a while: let it go rather than find out later that it died quietly.
    made.setTimeout(90_000, () => made.close());
    return made;
  }

  private send(target: string): Promise<Reply> {
    return new Promise((ok, no) => {
      const session = this.connection();
      const req = session.request({ ':path': target, accept: 'application/json', 'accept-encoding': 'gzip' });
      const parts: Buffer[] = [];
      let status = 0;
      let zipped = false;
      const late = setTimeout(() => {
        // No answer at all: the connection itself may be dead, so the next try gets a new one.
        if (this.session === session) this.session = undefined;
        req.close(http2.constants.NGHTTP2_CANCEL);
        session.close();
        no(Object.assign(new Error('no answer'), { code: 'ETIMEDOUT' }));
      }, this.opts.replyMs ?? 8000);
      req.on('response', (h) => {
        status = Number(h[':status']);
        zipped = h['content-encoding'] === 'gzip';
      });
      req.on('data', (b: Buffer) => parts.push(b));
      req.on('error', (e) => {
        clearTimeout(late);
        no(e);
      });
      req.on('close', () => {
        clearTimeout(late);
        // Cut off before the end (settling twice does nothing).
        no(Object.assign(new Error('connection closed'), { code: 'ECONNRESET' }));
      });
      req.on('end', () => {
        if (!status || req.rstCode) return;
        const body = Buffer.concat(parts);
        const text = zipped ? unzip(body) : Promise.resolve(body);
        ok(text.then((b) => ({ status, text: b.toString('utf8') })));
      });
    });
  }

  close() {
    this.session?.destroy();
  }
}

export const tmdb = new TmdbClient(process.env.WALKERFLIX_TMDB_ORIGIN); // tests stand in for it
