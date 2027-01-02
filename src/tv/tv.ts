// Whether this is the TV version (public/tv.js decides, before the app starts), and what the TV itself can do.
import { useEffect, useRef } from 'react';
import { alert } from '../lib/alert';

declare global {
  interface Window {
    /** 'browser': /tv in a browser on something else, to try it. */
    wfTv?: 'samsung' | 'lg' | 'browser';
  }
}
export const tvKind = typeof window !== 'undefined' ? window.wfTv : undefined;
export const isTv = !!tvKind;
export const TV_NAME = { samsung: 'Samsung TV', lg: 'LG TV', browser: 'TV view' }[tvKind ?? 'browser'];

/** Marks for src/tv/remote.ts, to spread over a component. Nothing at all anywhere else. */
const mark = (o: object) => (isTv ? (o as Record<string, never>) : undefined);
/** Where the remote starts on a page. */
export const tvFirst = mark({ dataSet: { tvFirst: '1' } });
/** The same, for a line of buttons: coming back up or down to it is on the one you were on. */
export const tvButtons = mark({ dataSet: { tvFirst: '1', tvKeep: '1' } });
/** A line of other things to do the same. */
export const tvKeep = mark({ dataSet: { tvKeep: '1' } });
/** Keeps the remote inside, as if it were a pop-up. */
export const onTop = mark({ role: 'dialog', 'aria-modal': true });
/** Words in the sidebar, hidden while it's only icons. */
export const tvLabel = mark({ dataSet: { tvLabel: '1' } });
/** The player's timeline: left and right on it jump. */
export const tvSeek = mark({ tabIndex: 0, 'aria-label': 'Timeline', dataSet: { tvSeek: '1' } });
export const onTimeline = () => (document.activeElement as HTMLElement | null)?.dataset?.tvSeek === '1';

/** One of a page's rows, and a list that stops with what has the focus at its beginning. */
export const tvRow = mark({ dataSet: { tvRow: '1' } });
export const tvSnap = (from: number) => mark({ dataSet: { tvSnap: String(from) } });
/** Up and down stay inside. */
export const tvZone = mark({ dataSet: { tvZone: '1' } });

/** The menu's width until the remote is on it. */
export const TV_NAV_WIDTH = 76;

export type Action = 'left' | 'right' | 'up' | 'down' | 'ok' | 'back' | 'toggle' | 'play' | 'pause' | 'stop' | 'forward' | 'rewind' | 'next' | 'previous';
/** What to do with a press of the remote: true if that's all there is to it. */
export type Handler = (a: Action, repeat: boolean) => boolean;
const handlers: { current: Handler }[] = [];
/** The player takes the remote first. */
export function useRemote(handler: Handler) {
  const h = useRef(handler);
  h.current = handler;
  useEffect(() => {
    if (!isTv) return;
    handlers.push(h);
    return () => void handlers.splice(handlers.indexOf(h), 1);
  }, []);
}
/** A page shown inside another (a device in Admin): Back closes that first. Gives the last one that was open, to start on again. */
export function useBackLeaves(open: string | null, close: () => void) {
  const last = useRef(open);
  if (open) last.current = open;
  useRemote((a) => a === 'back' && !!open && (close(), true));
  return last.current;
}
export const handle = (a: Action, repeat: boolean) => handlers.slice().reverse().some((h) => h.current(a, repeat));

interface TvWindow {
  tizen?: { application?: { getCurrentApplication(): { exit(): void } }; tvinputdevice?: { registerKey(name: string): void } };
  webOSSystem?: { platformBack?: () => void };
  PalmSystem?: { platformBack?: () => void };
}
const w = (typeof window !== 'undefined' ? window : {}) as Window & TvWindow;

/** Samsung only sends these when asked. The app itself has asked as well (tv/shared/launcher.js). */
export function wantMediaKeys() {
  for (const k of ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaRewind', 'MediaFastForward', 'MediaTrackPrevious', 'MediaTrackNext']) {
    try {
      w.tizen?.tvinputdevice?.registerKey(k);
    } catch {
      // Not on this remote.
    }
  }
}

function leave() {
  if (tvKind === 'browser') {
    try {
      sessionStorage.removeItem('wf-tv');
    } catch {}
    return window.location.assign('/');
  }
  try {
    if (w.tizen?.application) return w.tizen.application.getCurrentApplication().exit();
  } catch {}
  const lg = w.webOSSystem ?? w.PalmSystem;
  if (lg?.platformBack) return lg.platformBack();
  // Neither is there for a page from a server on some TVs. The app's own first page, where this came from, can
  // close it (launcher.js); going back further than there is does nothing, so this finds it.
  let n = window.history.length - 1;
  const step = () => {
    if (n < 1) return window.close();
    window.history.go(-n--);
    setTimeout(step, 250);
  };
  step();
}
/** Back, with nowhere to go back to. */
export const askToLeave = () =>
  tvKind === 'browser'
    ? alert('Leave the TV version?', 'You’ll go back to the normal web app.', [{ text: 'Leave', onPress: leave }, { text: 'Stay', style: 'cancel' }])
    : alert('Close WalkerFlix?', undefined, [{ text: 'Close', onPress: leave }, { text: 'Stay', style: 'cancel' }]);

/**
 * What a TV's browser will really show. Any browser says yes to sizes and kinds of HDR it doesn't know about,
 * so it has to say no to a made-up one before it's believed: a computer trying out /tv isn't.
 */
function believes(real: string, made: string) {
  const ok = (extra: string) => {
    try {
      return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(`video/mp4; codecs="hvc1.2.4.L153.B0"; ${extra}`);
    } catch {
      return false;
    }
  };
  return ok(real) && !ok(made);
}
/** The TV's own player, given a whole file, can do more than it says about a page's (src/tv/direct.ts). */
const ownTakes = (codecs: string) => tvKind !== 'browser' && typeof document !== 'undefined' && !!document.createElement('video').canPlayType(`video/mp4; codecs="${codecs}"`);
export const tvShows4k = () => isTv && (ownTakes('hvc1.2.4.L153.B0') || believes('width=3840; height=2160; framerate=24', 'width=99999; height=99999; framerate=24'));
export const tvShowsHdr = () => isTv && (believes('eotf=smpte2084', 'eotf=none-such') || ownTakes('hvc1.2.4.L153.B0'));
/** LG's do, most of them. Samsung has never taken it. */
export const tvShowsDolbyVision = () => tvKind === 'lg' && ownTakes('dvh1.05.06');
/** Dolby Digital 5.1, and whether Dolby Digital Plus too (Atmos comes in that). */
export function tvTakesDolby(): 'eac3' | 'ac3' | null {
  if (!isTv || typeof MediaSource === 'undefined') return null;
  const takes = (sound: string) => MediaSource.isTypeSupported(`video/mp4; codecs="avc1.640028, ${sound}"`);
  return !takes('ac-3') ? null : takes('ec-3') ? 'eac3' : 'ac3';
}

/** What closes each open pop-up, the newest last. */
export const closers: { current: () => void }[] = [];
/** Back on the remote closes this pop-up itself: a TV can keep the Escape key a pop-up waits for from ever getting there. */
export function useBackCloses(open: boolean, close: () => void) {
  const last = useRef(close);
  last.current = close;
  useEffect(() => {
    if (!isTv || !open) return;
    closers.push(last);
    return () => void closers.splice(closers.indexOf(last), 1);
  }, [open]);
}
