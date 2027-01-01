// Feeds the server's stream to the browser through Media Source Extensions.
//
// A plain <video src> on an endless fragmented MP4 works on desktop browsers, but Android Chrome
// decoded a few frames and then sat on that picture with megabytes already downloaded. Appending the
// stream ourselves (what Jellyfin/Plex web players do) works everywhere MSE exists. We also keep the
// browser's buffer bounded: read up to ~90 s ahead, and drop what's more than 30 s behind, or a long
// film would hit the browser's buffer quota.
import { isTv } from '../../tv/tv';

const MSE_TYPE = 'video/mp4; codecs="avc1.640028, mp4a.40.2"';
const AHEAD_S = 90;
const BEHIND_S = 30;
// Safari (so every iPad and iPhone) has much less room, and when it's short it throws away video that hasn't
// been watched yet, without a word: playback then stops at the hole and never gets past it. So it's given
// less, by size as well as time.
const SAFARI_AHEAD_S = 40;
const SAFARI_AHEAD_BYTES = 40_000_000;
const SAFARI_BEHIND_S = 12;
// A TV has little room as well.
const TV_AHEAD_BYTES = 50_000_000;
const isSafari = () => typeof window !== 'undefined' && 'GestureEvent' in window;
/** Not moving for this long, with more to show already here, is stuck. */
const STUCK_MS = 8000;
// iPhones only have Apple's own version of it, with less room. A plain <video src> never plays there: Safari
// wants to ask for any part of the file, and this is made as it goes.
const managedSource = () => (typeof window !== 'undefined' ? (window as unknown as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource : undefined);
const feedSource = () => (typeof MediaSource !== 'undefined' ? MediaSource : managedSource());
/** iPhones: only Apple's own version, which won't open while the video could go to a TV. */
export const onlyManaged = () => feedSource() === managedSource();
export interface Feed {
  src: string;
  stop(): void;
}
export function mseSupported(): boolean {
  return typeof window !== 'undefined' && !!feedSource()?.isTypeSupported(MSE_TYPE);
}
export function startFeed(url: string, startAt: number, tell: (bytes: number) => Promise<unknown>, onFail: (message: string, cantShow?: boolean) => void, onStuck: () => void, onStart?: (at: number, subsAt: number, sent: string | null, sound: string | null) => void): Feed {
  const Source = feedSource()!;
  const ms = new Source();
  const small = isTv || isSafari() || Source === managedSource();
  const most = small ? SAFARI_AHEAD_S : AHEAD_S;
  const mostBytes = isTv ? TV_AHEAD_BYTES : small ? SAFARI_AHEAD_BYTES : Infinity;
  const src = URL.createObjectURL(ms);
  const abort = new AbortController();
  let stopped = false;
  // The server only sends so far past what we say we've used (server/src/hold.ts): Safari keeps
  // downloading while we're not reading, until the whole page is stuck. Said again if it didn't get there.
  let took = 0;
  let told = 0;
  let telling = false;
  const report = () => {
    if (stopped || telling || took === told) return;
    const now = took;
    telling = true;
    tell(now).then(() => (told = now)).catch(() => undefined).finally(() => (telling = false));
  };
  const reports = setInterval(report, 1000);
  const sleep = (ms2: number) => new Promise((r) => setTimeout(r, ms2));
  const video = () => (typeof document !== 'undefined' ? document.querySelector('video') : null);
  // How far the stream has been handed over, and how much that took. Not what `buffered` says is there:
  // it gets shorter when some is thrown away, and we'd go on filling it up.
  let given: { end: number; bytes: number }[] = [];
  const reach = () => given[given.length - 1]?.end ?? 0;
  // Playback that doesn't move with more already here won't start again by itself.
  let at = -1;
  let since = Date.now();
  const watch = setInterval(() => {
    const v = video();
    const now = Date.now();
    if (stopped || !v || v.src !== src) return;
    if (v.currentTime !== at || v.paused || v.ended || document.hidden) {
      at = v.currentTime;
      since = now;
      return;
    }
    if (now - since < 2000) return;
    // A small hole just ahead: over it.
    for (let i = 0; i < v.buffered.length; i++) {
      const gap = v.buffered.start(i) - v.currentTime;
      if (gap > 0 && gap < 1.5 && v.buffered.end(i) - v.buffered.start(i) > 0.5) {
        v.currentTime = v.buffered.start(i) + 0.05;
        since = now;
        return;
      }
    }
    if (now - since >= STUCK_MS && reach() - v.currentTime > 3) {
      since = now;
      onStuck();
    }
  }, 500);
  ms.addEventListener(
    'sourceopen',
    async () => {
      let sb: SourceBuffer;
      const settled = () => new Promise<void>((r) => (sb.updating ? sb.addEventListener('updateend', () => r(), { once: true }) : r()));
      const aheadNow = () => {
        const v = video();
        return v && given.length ? reach() - v.currentTime : 0;
      };
      const bytesAhead = () => {
        const t = video()?.currentTime ?? 0;
        while (given.length > 1 && given[1].end <= t) given.shift();
        return given.length ? took - given[0].bytes : 0;
      };
      // Always a little, however heavy it is, or it could wait for a picture that hasn't come yet.
      const enough = () => target <= 0 && (aheadNow() >= most || (bytesAhead() >= mostBytes && aheadNow() >= 12));
      let target = 0;
      const trim = async (keep = small ? SAFARI_BEHIND_S : BEHIND_S) => {
        const v = video();
        if (!v || !sb.buffered.length) return;
        const start = sb.buffered.start(0);
        if (v.currentTime - start > keep + 10) {
          sb.remove(start, v.currentTime - keep);
          await settled();
        }
      };
      try {
        const res = await fetch(url, { credentials: 'include', signal: abort.signal });
        if (!res.ok || !res.body) throw new Error(`The server said ${res.status}.`);
        if (stopped) return;
        try {
          sb = ms.addSourceBuffer(res.headers.get('X-Stream-Type') ?? MSE_TYPE);
        } catch (e) {
          abort.abort();
          return onFail(`This browser can't play the stream (${(e as Error).message}).`, true);
        }
        // Where the stream really begins (a copied video starts on the keyframe just before).
        const began = parseFloat(res.headers.get('X-Stream-Start') ?? '');
        const subsAt = parseFloat(res.headers.get('X-Subs-Start') ?? '');
        if (Number.isFinite(began)) onStart?.(began, Number.isFinite(subsAt) ? subsAt : began, res.headers.get('X-Stream-Quality'), res.headers.get('X-Stream-Sound'));
        // The stream starts a little before what was asked for (silence, and when copying the
        // keyframe before) - jump to the exact second once it's in.
        target = Number.isFinite(began) ? Math.max(0, startAt - began) : 0;
        const reader = res.body.getReader();
        while (!stopped) {
          const { done, value } = await reader.read();
          if (done || stopped) break;
          // Far enough ahead: wait for playback to catch up (the server pauses too - backpressure).
          while (!stopped && enough()) await sleep(1000);
          await trim();
          for (let tries = 0; ; tries++) {
            try {
              sb.appendBuffer(value);
              await settled();
              took += value.length;
              if (sb.buffered.length) {
                const end = sb.buffered.end(sb.buffered.length - 1);
                if (end > reach()) given.push({ end, bytes: took });
              }
              if (took - told > 8_000_000) report();
              const v = video();
              if (target > 0 && v && sb.buffered.length && sb.buffered.end(sb.buffered.length - 1) > target + 0.5) {
                v.currentTime = Math.max(target, sb.buffered.start(0));
                target = 0;
              }
              break;
            } catch (e) {
              // Full with plenty still to watch is fine for as long as it takes: it may be paused.
              if ((e as DOMException).name !== 'QuotaExceededError' || (tries > 20 && aheadNow() < 5) || stopped) throw e;
              await sleep(1000); // buffer full: let playback move on, then trim and retry
              await trim(5);
            }
          }
        }
        if (!stopped && ms.readyState === 'open') {
          await settled();
          ms.endOfStream();
        }
      } catch (e) {
        if (!stopped && (e as Error).name !== 'AbortError') onFail((e as Error).message || 'The stream stopped.');
      }
    },
    { once: true }
  );
  return {
    src,
    stop() {
      stopped = true;
      clearInterval(reports);
      clearInterval(watch);
      abort.abort();
      URL.revokeObjectURL(src);
    },
  };
}
