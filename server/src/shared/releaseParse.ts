// Also in src/lib/releaseParse.ts, for the app to show (the server is a separate project): keep the two in step.
// Reads what a Usenet release name says about the file: resolution, source,
// video codec, HDR flavour and audio. Pure (no React, no API calls) so it can
// be tested on its own. Scene/P2P names are messy, so every field is a best
// guess - unknown is always a safe answer, and releaseScore.ts treats it as
// "probably fine".

export type Source = 'remux' | 'bluray' | 'webdl' | 'webrip' | 'hdtv' | 'dvd' | 'unknown';
export type VideoCodec = 'hevc' | 'avc' | 'av1' | 'other' | 'unknown';

export interface ParsedRelease {
  resolution: number; // 2160, 1080, 720, 576, 480, or 0 when unknown
  source: Source;
  codec: VideoCodec;
  dolbyVision: boolean;
  hdr10: boolean; // HDR10 or HDR10+ (also set for a bare "HDR" tag)
  hdr10Plus: boolean;
  audio: {
    trueHd: boolean;
    atmos: boolean;
    dtsHd: boolean; // DTS-HD MA / DTS:X - lossless DTS
    dts: boolean; // any DTS, lossless or core
    eac3: boolean; // Dolby Digital Plus
    ac3: boolean; // Dolby Digital
    aac: boolean;
    other: boolean; // FLAC, Opus, LPCM, MP3
  };
  /** A full disc image (BR-DISK, ISO, COMPLETE.BLURAY) - media players can't play these as one file. */
  disc: boolean;
  threeD: boolean;
  /** Cam, telesync, screener and similar - not worth streaming. */
  lowQualitySource: boolean;
  season?: number;
  episode?: number;
  /** A whole-season (or multi-season) pack rather than one episode. */
  seasonPack: boolean;
}

const has = (name: string, re: RegExp) => re.test(name);

export function parseRelease(title: string): ParsedRelease {
  // Separators vary (dots, spaces, underscores, dashes); normalise to dots and
  // pad so every token test can use the same \b-like boundaries.
  const n = `.${title.replace(/[\s_]+/g, '.')}.`;

  const resolution = has(n, /[.\-[(](2160p|4k|uhd)[.\-\])]/i)
    ? 2160
    : has(n, /[.\-[(]1080[pi][.\-\])]/i)
      ? 1080
      : has(n, /[.\-[(]720p[.\-\])]/i)
        ? 720
        : has(n, /[.\-[(]576[pi][.\-\])]/i)
          ? 576
          : has(n, /[.\-[(]480[pi][.\-\])]/i)
            ? 480
            : 0;

  const disc = has(n, /[.\-](bd(25|50|66|100)|br-?disk|complete[.\-](uhd[.\-])?blu-?ray|iso|avc[.\-]remux[.\-]disc|bdmv)[.\-]/i);
  const remux = has(n, /[.\-]remux[.\-]/i);
  const source: Source = remux
    ? 'remux'
    : has(n, /[.\-](blu-?ray|bdrip|brrip|bd)[.\-]/i)
      ? 'bluray'
      : has(n, /[.\-](web-?dl|web)[.\-]/i) && !has(n, /[.\-]web-?rip[.\-]/i)
        ? 'webdl'
        : has(n, /[.\-]web-?rip[.\-]/i)
          ? 'webrip'
          : has(n, /[.\-](hdtv|pdtv|dsr|tvrip)[.\-]/i)
            ? 'hdtv'
            : has(n, /[.\-](dvd(rip|r|9|5)?|ntsc|pal)[.\-]/i)
              ? 'dvd'
              : 'unknown';

  const codec: VideoCodec = has(n, /[.\-](x\.?265|h\.?265|hevc)[.\-]/i)
    ? 'hevc'
    : has(n, /[.\-](x\.?264|h\.?264|avc)[.\-]/i)
      ? 'avc'
      : has(n, /[.\-]av1[.\-]/i)
        ? 'av1'
        : has(n, /[.\-](xvid|divx|vc-?1|mpeg-?2|vp9)[.\-]/i)
          ? 'other'
          : // UHD remuxes are HEVC by definition, as are almost all 2160p encodes.
            resolution === 2160
            ? 'hevc'
            : 'unknown';

  const dolbyVision = has(n, /[.\-](dv|dovi|dolby[.\-]?vision)[.\-]/i);
  const hdr10Plus = has(n, /[.\-]hdr10(\+|plus|p)[.\-]/i);
  const hdr10 = hdr10Plus || has(n, /[.\-]hdr(10)?[.\-]/i);

  const trueHd = has(n, /[.\-]true-?hd/i);
  const atmos = has(n, /[.\-]atmos[.\-]/i);
  const dtsHd = has(n, /[.\-]dts[.\-]?(hd|x|ma)/i);
  const dts = dtsHd || has(n, /[.\-]dts[.\-]/i);
  const eac3 = has(n, /[.\-](ddp|dd\+|e-?ac-?3)/i);
  const ac3 = !eac3 && has(n, /[.\-](dd|ac-?3|dolby[.\-]digital)[.\-0-9]/i);
  const aac = has(n, /[.\-]aac/i);
  const other = has(n, /[.\-](flac|opus|lpcm|pcm|mp3)[.\-0-9]/i);

  const se = n.match(/[.\-]s(\d{1,2})e(\d{1,3})/i);
  const seasonOnly = !se && n.match(/[.\-](?:s(\d{1,2})|season[.\-]?(\d{1,2}))[.\-]/i);
  const season = se ? Number(se[1]) : seasonOnly ? Number(seasonOnly[1] ?? seasonOnly[2]) : undefined;

  return {
    resolution,
    source,
    codec,
    dolbyVision,
    hdr10,
    hdr10Plus,
    audio: { trueHd, atmos, dtsHd, dts, eac3, ac3, aac, other },
    disc,
    threeD: has(n, /[.\-](3d|h-?sbs|h-?ou|half-?sbs)[.\-]/i),
    lowQualitySource: has(n, /[.\-](cam(rip)?|hdcam|ts|telesync|hdts|tc|telecine|scr|screener|dvdscr|r5|workprint)[.\-]/i),
    season,
    episode: se ? Number(se[2]) : undefined,
    seasonPack: !se && season !== undefined,
  };
}

const SOURCE_LABEL: Record<Source, string> = {
  remux: 'Remux',
  bluray: 'Blu-ray',
  webdl: 'WEB-DL',
  webrip: 'WEBRip',
  hdtv: 'HDTV',
  dvd: 'DVD',
  unknown: '',
};

// Short chips for a release row: "4K", "Remux", "Dolby Vision", "Atmos"...
export function releaseTags(p: ParsedRelease): string[] {
  const tags: string[] = [];
  if (p.resolution) tags.push(p.resolution === 2160 ? '4K' : `${p.resolution}p`);
  if (SOURCE_LABEL[p.source]) tags.push(SOURCE_LABEL[p.source]);
  if (p.dolbyVision) tags.push('Dolby Vision');
  if (p.hdr10Plus) tags.push('HDR10+');
  else if (p.hdr10) tags.push('HDR');
  if (p.codec === 'hevc') tags.push('HEVC');
  else if (p.codec === 'av1') tags.push('AV1');
  if (p.audio.atmos) tags.push('Atmos');
  if (p.audio.trueHd) tags.push('TrueHD');
  else if (p.audio.dtsHd) tags.push('DTS-HD');
  else if (p.audio.dts) tags.push('DTS');
  else if (p.audio.eac3) tags.push('DD+');
  else if (p.audio.ac3) tags.push('DD');
  else if (p.audio.aac) tags.push('AAC');
  return tags;
}
