// What the web player gets: the film's own picture where the browser can show it, or a converted one.
export interface VideoInfo {
  codec: string;
  width?: number;
  height?: number;
  hdr: boolean;
  /** HEVC only: 1 = Main, 2 = Main 10. Anything else is left out, and gets converted. */
  profile?: 1 | 2;
  level?: number;
  /** Dolby Vision with nothing to fall back on (profile 5): the wrong colours unless it's understood. */
  dolbyOnly?: boolean;
}

export const tallOf = (v?: VideoInfo) => (v?.width && v.height ? Math.max(v.height, Math.round((v.width * 9) / 16)) : 0);

/** The type the browser has to be told, for a picture sent as it is. H.264 has always gone by one name. */
export function typeOf(v?: VideoInfo, codec = 'aac'): string {
  const sound = { ac3: 'ac-3', eac3: 'ec-3' }[codec] ?? 'mp4a.40.2';
  if (v?.codec !== 'hevc') return `video/mp4; codecs="avc1.640028, ${sound}"`;
  return `video/mp4; codecs="hvc1.${v.profile === 1 ? '1.6' : '2.4'}.L${v.level || 120}.B0, ${sound}"`;
}

/**
 * Before the account's limits. `hevc`: the browser says it can play it (src/lib/webHevc.ts). 4K and HDR are
 * still converted unless Original was picked: a browser rarely says truthfully what its screen can show. A TV
 * does (`shows`, from src/tv/tv.ts).
 */
export function pickQuality(asked: string, v: VideoInfo | undefined, bitrate: number, fast: boolean, hevc: boolean, shows: { tall?: boolean; hdr?: boolean } = {}): 'original' | '1080' | '720' {
  if (asked === '1080' || asked === '720') return asked;
  const codec = v?.codec ?? 'h264';
  const plays = codec === 'h264' || (codec === 'hevc' && hevc && !!v?.profile && !v.dolbyOnly);
  if (asked === 'original') return plays ? 'original' : '1080';
  const big = codec === 'hevc' && ((v!.hdr && !shows.hdr) || (tallOf(v) > 1200 && !shows.tall));
  return !plays || big || (!fast && bitrate > 20_000_000) ? '1080' : 'original';
}
