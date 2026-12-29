// Whether this browser plays HEVC: iPads, iPhones and Macs do, others depending on the computer.
// Most HEVC releases are 10-bit, so it has to manage both kinds.
import { Platform } from 'react-native';

let broke = false;
/** It said it could, then couldn't: converted from here on, until the page is loaded again. */
export const hevcBroke = () => {
  broke = true;
};

export function playsHevc(): boolean {
  if (Platform.OS !== 'web' || broke || typeof window === 'undefined') return false;
  const source = typeof MediaSource !== 'undefined' ? MediaSource : (window as unknown as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
  try {
    return !!source && ['hvc1.1.6.L123.B0', 'hvc1.2.4.L123.B0'].every((c) => source.isTypeSupported(`video/mp4; codecs="${c}, mp4a.40.2"`));
  } catch {
    return false;
  }
}
