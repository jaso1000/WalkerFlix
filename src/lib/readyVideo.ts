// Web, Safari only: a video that may start with sound. Safari allows that only for a <video> that a tap
// touched itself, and ours is made seconds after Play, once the stream is ready - so it would sit there
// paused. So every tap gets a few empty ones ready (load() is enough), and the player's <video> is one of
// those. More than one because the next episode starts without a tap. Does nothing anywhere else.
import { Platform } from 'react-native';

const KEEP = 8;
const ready: HTMLVideoElement[] = [];

export function keepVideosReady() {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || !('GestureEvent' in window)) return;
  const make = document.createElement.bind(document);
  // expo-video leaves making the element to React, which has no say in which one it gets.
  document.createElement = ((tag: string, options?: ElementCreationOptions) => (tag === 'video' && ready.shift()) || make(tag, options)) as typeof document.createElement;
  const fill = () => {
    while (ready.length < KEEP) {
      const v = make('video');
      v.load();
      ready.push(v);
    }
  };
  // Capture: before the press that opens the player.
  document.addEventListener('click', fill, true);
  document.addEventListener('keydown', fill, true);
}
