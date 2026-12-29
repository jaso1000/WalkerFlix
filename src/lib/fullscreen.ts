// Web only: the browser's full screen, for the player. Does nothing in the Android apps.
//
// A browser only allows it straight from a click or key press, so pressing Play asks for it there and
// then - by the time the stream is ready it would be refused. It's asked for on the whole page, so it
// carries on through the loading screen into the video and the next episode.
//
// iPhone Safari has no full screen for pages, and on an iPad's Home Screen app asking does nothing: the
// status bar stays. Only a video can go full screen there, in Apple's own player (see videoFullscreen).
import { Platform } from 'react-native';

type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type El = HTMLElement & { webkitRequestFullscreen?: () => void };

export function isFullscreen(): boolean {
  if (Platform.OS !== 'web') return false;
  const d = document as Doc;
  return !!(d.fullscreenElement ?? d.webkitFullscreenElement);
}

/** Whether only the video, not the page, can go full screen here. */
function videoOnly(): boolean {
  const el = document.documentElement as El;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || !(el.requestFullscreen ?? el.webkitRequestFullscreen);
}

export interface Words {
  from: number;
  to: number;
  text: string;
}
type AppleVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };
const tracks = new WeakMap<HTMLVideoElement, TextTrack>();

/**
 * Puts the video in Apple's player where that's the only full screen there is, and says whether it
 * did. `onChange` hears it open and close. Apple pauses on the way out, so it's set going again.
 */
export function videoFullscreen(onChange: (on: boolean) => void): boolean {
  if (Platform.OS !== 'web' || !videoOnly()) return false;
  const v = document.querySelector('video') as AppleVideo | null;
  if (!v?.webkitEnterFullscreen) return false;
  let paused = 0;
  const onPause = () => (paused = Date.now());
  const begin = () => onChange(true);
  const end = () => {
    onChange(false);
    v.removeEventListener('webkitbeginfullscreen', begin);
    v.removeEventListener('webkitendfullscreen', end);
    setTimeout(() => {
      v.removeEventListener('pause', onPause);
      if (v.paused && Date.now() - paused < 1000) void v.play().catch(() => undefined);
    }, 400);
  };
  v.addEventListener('pause', onPause);
  v.addEventListener('webkitbeginfullscreen', begin);
  v.addEventListener('webkitendfullscreen', end);
  try {
    v.webkitEnterFullscreen();
  } catch {
    // Nothing loaded yet.
    v.removeEventListener('pause', onPause);
    v.removeEventListener('webkitbeginfullscreen', begin);
    v.removeEventListener('webkitendfullscreen', end);
  }
  return true;
}

/** Subtitles for Apple's player, which can't show the ones drawn over the video. Null takes them away. */
export function videoWords(words: Words[] | null) {
  const v = document.querySelector('video');
  if (!v) return;
  let t = tracks.get(v);
  if (!t) {
    if (!words) return;
    tracks.set(v, (t = v.addTextTrack('subtitles', 'Subtitles')));
  }
  t.mode = 'hidden'; // its cues can't be reached while it's off
  for (const c of [...(t.cues ?? [])]) t.removeCue(c);
  for (const w of words ?? []) if (w.to > Math.max(0, w.from)) t.addCue(new VTTCue(Math.max(0, w.from), w.to, w.text));
  t.mode = words ? 'showing' : 'disabled';
}

export function enterFullscreen() {
  if (Platform.OS !== 'web' || isFullscreen() || videoOnly()) return;
  const el = document.documentElement as El;
  // Refused (no click behind it, or blocked): playing in the window is fine.
  if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  else el.webkitRequestFullscreen?.();
}

export function exitFullscreen() {
  if (!isFullscreen()) return;
  const d = document as Doc;
  if (d.exitFullscreen) d.exitFullscreen().catch(() => {});
  else d.webkitExitFullscreen?.();
}
