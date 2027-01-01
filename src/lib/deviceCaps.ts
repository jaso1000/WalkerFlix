// What this browser can show and play - what "just hit Play" goes by when picking a release. A browser
// says little about its screen, so it's a guess from the size, on the cautious side.
import { Dimensions, PixelRatio } from 'react-native';
import { isTv, tvShows4k, tvShowsDolbyVision, tvShowsHdr, tvTakesDolby } from '../tv/tv';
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

function heightFromScreen(): number {
  const { width, height } = Dimensions.get('screen');
  const px = Math.min(width, height) * PixelRatio.get();
  // Snap to the standard video heights; anything at or above ~1440 physical
  // pixels on its short side shows 4K detail.
  return px >= 1440 ? 2160 : px >= 1000 ? 1080 : px >= 700 ? 720 : 480;
}

let cached: DeviceCaps | null = null;

export function getDeviceCaps(): DeviceCaps {
  cached ??= {
    // A phone's panel may be 1440p+, but a 4K remux on a 6" screen is wasted bandwidth.
    maxHeight: isTv ? (tvShows4k() ? 2160 : 1080) : Math.min(heightFromScreen(), 1080),
    hevc: playsHevc(),
    av1: false,
    dolbyVision: tvShowsDolbyVision(),
    hdr10: tvShowsHdr(),
    hdr10Plus: false,
    // The server converts every audio format to AAC for a browser (server/src/streamRoutes.ts), so any track works.
    // A Samsung or LG TV takes Dolby as it is, so releases with that are the better ones there.
    audio: isTv && tvTakesDolby() ? { trueHd: false, dts: false, eac3: true, ac3: true } : { trueHd: true, dts: true, eac3: true, ac3: true },
    isTV: isTv,
    source: 'estimate',
  };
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
