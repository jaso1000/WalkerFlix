// Keeps a browser's video from running far ahead of it. Safari carries on downloading a stream the page
// has stopped reading (others tell us to wait), so an iPad took in a film at 200+ Mbit/s until the video
// and everything else on the page got stuck. The player says how much it has used, and nothing goes more
// than AHEAD past that.
import { Transform } from 'stream';

export const AHEAD = 32 * 1024 * 1024;

export class Hold extends Transform {
  private sent = 0;
  private used = 0;
  private waiting: (() => void) | null = null;
  constructor(private ahead = AHEAD) {
    super();
  }
  /** `total` bytes of this stream have been used so far. Late or repeated news does no harm. */
  usedUpTo(total: number) {
    this.used = Math.max(this.used, Math.min(total, this.sent));
    this.go();
  }
  private go() {
    if (!this.waiting || this.sent - this.used >= this.ahead) return;
    const next = this.waiting;
    this.waiting = null;
    next();
  }
  _transform(chunk: Buffer, _enc: BufferEncoding, done: (e?: Error | null, d?: Buffer) => void) {
    this.waiting = () => {
      this.sent += chunk.length;
      done(null, chunk);
    };
    this.go();
  }
}

const open = new Map<string, Hold>();
const keyOf = (userId: string, sid: string) => `${userId}|${sid}`;
export function hold(userId: string, sid: string): { through: Hold; close: () => void } {
  const key = keyOf(userId, sid);
  const through = new Hold();
  open.set(key, through);
  return { through, close: () => { if (open.get(key) === through) open.delete(key); } };
}
/** False when there's no such stream (it has ended). */
export function used(userId: string, sid: string, total: number): boolean {
  const h = open.get(keyOf(userId, sid));
  h?.usedUpTo(total);
  return !!h;
}
