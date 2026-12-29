// What the device in your hand (or the TV box) can actually show and play -
// the input to "just hit Play" picking the right release. On Android this
// comes from the device-caps native module (modules/device-caps: the
// display's real modes and HDR types, the hardware decoders, and what the
// HDMI output can pass through to a receiver). Anywhere it can't be read
// (web, an old build without the module) it falls back to a guess from the
// screen size, which errs on the cautious side.
import { Dimensions, PixelRatio, Platform } from 'react-native';
import { playsHevc } from './webHevc';

export interface DeviceCaps {
  /** Tallest video the display can show natively: 2160, 1080, 720... */
  maxHeight: number;
  hevc: boolean;
  av1: boolean;
  dolbyVision: boolean;
  hdr10: boolean;
  hdr10Plus: boolean;
  /** Can play the track somehow: a decoder on the device, or passthrough to a receiver/TV. */
  audio: { trueHd: boolean; dts: boolean; eac3: boolean; ac3: boolean };
  isTV: boolean;
  /** Where these answers came from - shown in Settings so a wrong guess is easy to spot. */
  source: 'device' | 'estimate';
}

// The native module is optional: missing on web and in builds made before it
// existed. require() inside try keeps Metro from failing the web bundle.
type NativeCaps = Omit<DeviceCaps, 'source'>;
function nativeCaps(): NativeCaps | null {
  if (Platform.OS !== 'android') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('../../modules/device-caps') as { getDeviceCaps?: () => NativeCaps | null };
    return mod.getDeviceCaps?.() ?? null;
  } catch {
    return null;
  }
}

function heightFromScreen(): number {
  const { width, height } = Dimensions.get('screen');
  const px = Math.min(width, height) * PixelRatio.get();
  // Snap to the standard video heights; anything at or above ~1440 physical
  // pixels on its short side shows 4K detail.
  return px >= 1440 ? 2160 : px >= 1000 ? 1080 : px >= 700 ? 720 : 480;
}

function estimate(): DeviceCaps {
  const isTV = Platform.isTV;
  return {
    // A phone's panel may be 1440p+, but a 4K remux on a 6" screen is wasted
    // bandwidth - cap phones/tablets at 1080p unless the native module says
    // otherwise (it does the same, see DeviceCapsModule.kt).
    maxHeight: Math.min(heightFromScreen(), isTV ? 2160 : 1080),
    hevc: Platform.OS === 'web' ? playsHevc() : true,
    av1: false,
    dolbyVision: false,
    hdr10: false,
    hdr10Plus: false,
    // The web player gets every audio format converted to AAC by the server
    // (server/src/streamRoutes.ts), so any track works there.
    audio:
      Platform.OS === 'web'
        ? { trueHd: true, dts: true, eac3: true, ac3: true }
        : { trueHd: Platform.OS === 'android', dts: Platform.OS === 'android', eac3: true, ac3: true },
    isTV,
    source: 'estimate',
  };
}

let cached: DeviceCaps | null = null;

export function getDeviceCaps(): DeviceCaps {
  if (cached) return cached;
  const n = nativeCaps();
  // The Android apps carry an FFmpeg audio decoder (modules/player-extras), so DTS and TrueHD play
  // even when the TV can neither decode nor pass them through - decoded on the device instead.
  cached = n ? { ...n, audio: { ...n.audio, dts: true, trueHd: true }, source: 'device' } : estimate();
  return cached;
}

// Settings > Playback can cap the resolution below what the screen supports
// (slow connection, data on a phone).
export function capsWithLimit(caps: DeviceCaps, maxHeight: number | null): DeviceCaps {
  return maxHeight ? { ...caps, maxHeight: Math.min(caps.maxHeight, maxHeight) } : caps;
}

export function describeCaps(c: DeviceCaps): string {
  const res = c.maxHeight >= 2160 ? '4K' : `${c.maxHeight}p`;
  const hdr = [c.dolbyVision && 'Dolby Vision', c.hdr10Plus ? 'HDR10+' : c.hdr10 && 'HDR10'].filter(Boolean).join(', ') || 'no HDR';
  const audio = [c.audio.trueHd && 'TrueHD', c.audio.dts && 'DTS', c.audio.eac3 && 'DD+', c.audio.ac3 && 'DD'].filter(Boolean).join(', ') || 'stereo/AAC only';
  return `${res} screen, ${hdr}, ${c.hevc ? 'HEVC' : 'no HEVC'}${c.av1 ? ', AV1' : ''}. Audio: ${audio}.`;
}
