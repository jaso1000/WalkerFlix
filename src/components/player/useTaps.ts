// A tap shows/hides the controls (with a mouse: play/pause). Double-tap the left or right third
// to go back / forward 10 s - keep tapping to add more - in the apps and in phone browsers.
import { useEffect, useRef } from 'react';
import type { GestureResponderEvent, View } from 'react-native';

interface Player {
  width: number;
  controls: boolean;
  hideControls: () => void;
  poke: () => void;
  toggle: () => void;
  skip: (by: number, slim?: boolean) => void;
  showPeek: () => void;
  userActed: () => void;
}

export function useTaps({ width, controls, hideControls, poke, toggle, skip, showPeek, userActed }: Player) {
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTouch = width < 900 || (typeof window !== 'undefined' && 'ontouchstart' in window);
  const lastTouch = useRef(0);
  const skipping = useRef({ side: 0, until: 0 });
  const onSurfacePress = (e: GestureResponderEvent) => {
    if (Date.now() - lastTouch.current < 800) return; // the click a browser sends after a touch
    handleTap(e.nativeEvent.locationX);
  };
  const handleTap = (x: number, w = width) => {
    userActed();
    const side = x < w / 3 ? -1 : x > (w * 2) / 3 ? 1 : 0;
    const now = Date.now();
    const sk = skipping.current;
    // Double-tap a side: back 10 / forward 30 (like the buttons); while skipping, each further tap on
    // that side adds another.
    if (side && (now - lastTap.current < 400 || (sk.side === side && now < sk.until))) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = 0;
      skipping.current = { side, until: now + 700 };
      // With the controls hidden they stay hidden: just where you are, for a moment, as on a TV.
      if (!controls) showPeek();
      skip(side < 0 ? -10 : 30, !controls);
      return;
    }
    skipping.current = { side: 0, until: 0 };
    lastTap.current = now;
    if (tapTimer.current) clearTimeout(tapTimer.current);
    const single = () => {
      tapTimer.current = null;
      if (!isTouch) toggle();
      else if (controls) hideControls();
      else poke();
    };
    if (!side && !isTouch) single();
    else tapTimer.current = setTimeout(single, 400);
  };
  // Web: React Native Web's touch-end events can arrive without a usable finger position (so every
  // tap looked like the middle and double-tap never skipped) - listen to the browser's own touch
  // events on the tap layer instead, and stop the delayed click/double-tap-zoom that follows.
  const tapLayer = useRef<View>(null);
  const handleTapRef = useRef(handleTap);
  handleTapRef.current = handleTap;
  useEffect(() => {
    const el = tapLayer.current as unknown as HTMLElement | null;
    if (!el?.addEventListener) return;
    let from = { x: 0, y: 0, t: 0 };
    const start = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) from = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const end = (e: TouchEvent) => {
      const t = e.changedTouches[0];
      if (!t) return;
      lastTouch.current = Date.now();
      if (Math.abs(t.clientX - from.x) > 20 || Math.abs(t.clientY - from.y) > 20 || Date.now() - from.t > 600) return; // a drag or a hold
      e.preventDefault();
      const box = el.getBoundingClientRect();
      handleTapRef.current(t.clientX - box.left, box.width);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchend', end, { passive: false });
    return () => {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchend', end);
    };
  }, []);

  return { tapLayer, onSurfacePress };
}
