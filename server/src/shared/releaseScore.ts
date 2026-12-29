// COPY of src/lib/releaseScore.ts (the server is a separate project) - keep the two in step.
// Ranks search results for "just hit Play": the best release THIS device can
// show properly. Pure, so it's testable on its own.
//
// The order, most important first:
//   1. Plays properly here. Not a disc image, cam or 3D; a codec the device
//      decodes; no Dolby-Vision-only file on a screen without DV (those show
//      purple/green); some audio track the device can play.
//   2. Resolution: the highest that fits the screen. A 4K file on a 1080p
//      screen loses to a 1080p one - you'd pay 4x the bandwidth for nothing.
//      Anything bigger than the screen only wins when nothing fits.
//   3. Source: Remux > Blu-ray encode > WEB-DL > WEBRip > HDTV > DVD.
//   4. HDR that suits the screen: HDR/DV on an HDR screen is a plus; on an SDR
//      screen an SDR file is preferred (tone-mapped HDR looks washed out).
//   5. Audio: lossless (TrueHD/DTS-HD) when it can be passed through, else a
//      release that has a Dolby/AAC track.
//   6. Bigger file (= higher bitrate) within all of the above, unless it
//      breaks the user's bitrate cap.
import type { DeviceCaps } from './deviceCaps';
import { ParsedRelease, parseRelease } from './releaseParse';

export interface ScoredRelease<T> {
  release: T;
  parsed: ParsedRelease;
  /** Can't play properly here - shown in "choose release", never auto-picked unless nothing else exists. */
  problems: string[];
  /** Its only problem is DTS sound, which this device avoids but can convert: Play tries these last. */
  lastResort?: boolean;
  /** Plays, but not ideally here (e.g. bigger than the screen) - a softer warning. */
  notes: string[];
  /** Estimated bitrate in Mbps, when the runtime is known. */
  mbps?: number;
  key: number[];
}

export interface ScoreOptions {
  /** Runtime in minutes, for the bitrate estimate. */
  runtimeMinutes?: number;
  /** Skip releases above this average bitrate (Mbps) - the user's connection. */
  maxMbps?: number | null;
  /** For episodes: the episode wanted. Season packs score a little lower than a single-episode release. */
  episode?: { season: number; episode: number };
}

const SOURCE_RANK = { remux: 6, bluray: 5, webdl: 4, webrip: 3, hdtv: 2, dvd: 1, unknown: 2.5 } as const;

export function scoreRelease<T extends { title: string; size: number }>(
  release: T,
  caps: DeviceCaps,
  opts: ScoreOptions = {}
): ScoredRelease<T> {
  const p = parseRelease(release.title);
  const problems: string[] = [];
  const notes: string[] = [];

  if (p.disc) problems.push('Full disc image - players can’t open it');
  if (p.lowQualitySource) problems.push('Cam/telesync copy');
  if (p.threeD) problems.push('3D');
  if (p.codec === 'hevc' && !caps.hevc) problems.push('HEVC isn’t supported on this device');
  if (p.codec === 'av1' && !caps.av1) problems.push('AV1 isn’t supported on this device');
  if (p.codec === 'other') problems.push('Old video codec');
  // A WEB "DV" release without an HDR10 layer is Dolby Vision profile 5 -
  // no fallback, so it shows the wrong colours without DV support. DV on a
  // remux/Blu-ray (profile 7/8) falls back to HDR10 fine.
  const dvOnly = p.dolbyVision && !p.hdr10 && (p.source === 'webdl' || p.source === 'webrip');
  if (dvOnly && !caps.dolbyVision) problems.push('Dolby Vision only - wrong colours without DV');

  const a = p.audio;
  const knownAudio = a.trueHd || a.dts || a.eac3 || a.ac3 || a.aac || a.other;
  const hasPlayableAudio =
    !knownAudio ||
    a.aac ||
    a.other ||
    (a.eac3 && caps.audio.eac3) ||
    (a.ac3 && caps.audio.ac3) ||
    (a.trueHd && caps.audio.trueHd) ||
    (a.dts && caps.audio.dts) ||
    // Blu-ray TrueHD always comes with an AC-3 core, which remuxes keep as its
    // own track even when the name only lists TrueHD. DTS-HD's fallback core
    // is plain DTS, so a DTS remux needs DTS (handled above).
    (p.source === 'remux' && a.trueHd && (caps.audio.ac3 || caps.audio.eac3));
  const dtsOnly = !hasPlayableAudio && !a.trueHd;
  const lastResort = dtsOnly && !problems.length;
  if (!hasPlayableAudio) problems.push(dtsOnly ? 'DTS sound, which this device is set to avoid' : 'No audio this device can play (TrueHD)');

  if (p.resolution > caps.maxHeight) notes.push(`${p.resolution === 2160 ? '4K' : `${p.resolution}p`} on a ${caps.maxHeight}p screen`);
  if ((p.dolbyVision || p.hdr10) && !caps.hdr10 && !caps.dolbyVision && !dvOnly) notes.push('HDR on a non-HDR screen');

  let mbps: number | undefined;
  if (opts.runtimeMinutes && release.size > 0) {
    // A season pack's size covers many episodes - no meaningful estimate.
    if (!p.seasonPack) mbps = (release.size * 8) / (opts.runtimeMinutes * 60) / 1e6;
    if (mbps && opts.maxMbps && mbps > opts.maxMbps) notes.push(`About ${Math.round(mbps)} Mbps - above your ${opts.maxMbps} Mbps limit`);
  }
  const overBitrate = !!(mbps && opts.maxMbps && mbps > opts.maxMbps);

  // Resolution fit: equal to the screen is best, smaller is proportionally
  // worse, bigger is worse than any size that fits (penalised by how much
  // it overshoots). Unknown resolution sits just below 720p.
  const res = p.resolution || 650;
  const resFit = res <= caps.maxHeight ? res : caps.maxHeight / 4 - (res - caps.maxHeight) / 100;

  const screenHdr = caps.hdr10 || caps.dolbyVision;
  const fileHdr = p.hdr10 || p.dolbyVision;
  const hdrFit = screenHdr
    ? (p.dolbyVision && caps.dolbyVision ? 2 : 0) + (p.hdr10 ? 1 : 0) + (p.hdr10Plus && caps.hdr10Plus ? 0.5 : 0)
    : fileHdr
      ? -1
      : 0;

  const lossless = (a.trueHd && caps.audio.trueHd) || (a.dtsHd && caps.audio.dts);
  const audioFit = (lossless ? 2 : 0) + (a.atmos && lossless ? 0.5 : 0) + (a.eac3 ? 0.3 : 0);

  const episodeFit = opts.episode ? (p.seasonPack ? -1 : p.episode === opts.episode.episode ? 0 : -2) : 0;

  const key = [
    problems.length ? 0 : 1,
    overBitrate ? 0 : 1,
    episodeFit,
    resFit,
    SOURCE_RANK[p.source],
    hdrFit,
    audioFit,
    Math.log10(Math.max(release.size, 1)),
  ];
  return { release, parsed: p, problems, lastResort, notes, mbps, key };
}

function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return b[i] - a[i];
  }
  return 0;
}

// Best first. The first entry is what "Play" streams; if it fails the player
// moves down the list.
export function rankReleases<T extends { title: string; size: number }>(
  releases: T[],
  caps: DeviceCaps,
  opts: ScoreOptions = {}
): ScoredRelease<T>[] {
  return releases.map((r) => scoreRelease(r, caps, opts)).sort((a, b) => compareKeys(a.key, b.key));
}
