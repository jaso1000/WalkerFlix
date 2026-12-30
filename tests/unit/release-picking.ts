// Checks "just hit Play" picks the right release for the screen and hardware.
// Run: server/node_modules/.bin/tsx tests/unit/release-picking.ts
import { parseRelease } from '../../server/src/shared/releaseParse';
import { rankReleases } from '../../server/src/shared/releaseScore';
import type { DeviceCaps } from '../../server/src/shared/deviceCaps';

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failed++;
}

const GB = 1024 ** 3;
const caps = (over: Partial<DeviceCaps> = {}): DeviceCaps => ({
  maxHeight: 2160,
  hevc: true,
  av1: false,
  dolbyVision: true,
  hdr10: true,
  hdr10Plus: false,
  audio: { trueHd: true, dts: true, eac3: true, ac3: true },
  isTV: true,
  source: 'device',
  ...over,
});

const movie = [
  { title: 'Dune.Part.Two.2024.2160p.UHD.BluRay.REMUX.DV.HDR10.HEVC.TrueHD.Atmos.7.1-FGT', size: 75 * GB },
  { title: 'Dune.Part.Two.2024.1080p.BluRay.REMUX.AVC.DTS-HD.MA.7.1-FGT', size: 35 * GB },
  { title: 'Dune.Part.Two.2024.2160p.WEB-DL.DDP5.1.Atmos.DV.H.265-FLUX', size: 20 * GB },
  { title: 'Dune.Part.Two.2024.1080p.WEB-DL.DDP5.1.H.264-FLUX', size: 8 * GB },
  { title: 'Dune.Part.Two.2024.COMPLETE.UHD.BLURAY-SURCODE', size: 90 * GB },
  { title: 'Dune.Part.Two.2024.HDCAM.x264-CAM', size: 2 * GB },
];
const best = (c: DeviceCaps, list = movie, opts = { runtimeMinutes: 166 }) => rankReleases(list, c, opts)[0].release.title;

// Parsing
const p = parseRelease(movie[0].title);
check('parse 4K remux', p.resolution === 2160 && p.source === 'remux' && p.dolbyVision && p.hdr10 && p.codec === 'hevc');
check('parse full disc', parseRelease(movie[4].title).disc);
check('parse cam', parseRelease(movie[5].title).lowQualitySource);
const ep = parseRelease('The.Office.US.S03E05.1080p.WEB-DL.DDP5.1.H.264-NTb');
check('parse episode', ep.season === 3 && ep.episode === 5 && !ep.seasonPack);
check('parse season pack', parseRelease('The.Office.US.S03.1080p.BluRay.x264-DEMAND').seasonPack);

// Picking
check('4K DV TV with passthrough -> 4K remux', best(caps()).includes('2160p.UHD.BluRay.REMUX'), best(caps()));
check(
  '1080p TV -> 1080p remux, never 4K',
  best(caps({ maxHeight: 1080 })).includes('1080p.BluRay.REMUX'),
  best(caps({ maxHeight: 1080 })),
);
const phone = caps({
  maxHeight: 1080,
  isTV: false,
  dolbyVision: false,
  hdr10: false,
  audio: { trueHd: false, dts: false, eac3: true, ac3: true },
});
check('phone (no DTS/TrueHD) -> playable 1080p', best(phone).includes('1080p.WEB-DL'), best(phone));
check('no HEVC -> not an HEVC release', !/H\.?265|HEVC/i.test(best(caps({ hevc: false }))), best(caps({ hevc: false })));
check(
  '50 Mbps limit -> skips the 75 GB remux',
  !best(caps(), movie, { runtimeMinutes: 166, maxMbps: 50 } as never).includes('2160p.UHD.BluRay.REMUX'),
);
const ranked = rankReleases(movie, caps(), { runtimeMinutes: 166 });
check(
  'disc image ranked below playable',
  ranked.findIndex((r) => r.parsed.disc) > ranked.findIndex((r) => r.release.title.includes('1080p.WEB-DL')),
);
check('cam has a problem', ranked.find((r) => r.parsed.lowQualitySource)!.problems.length > 0);
check('disc has a problem', ranked.find((r) => r.parsed.disc)!.problems.length > 0);
const sdrNoDv = caps({ dolbyVision: false, hdr10: false });
const dvWeb = rankReleases([movie[2]], sdrNoDv, {})[0];
check('DV-only WEB on non-DV screen flagged', dvWeb.problems.length > 0, JSON.stringify(dvWeb.problems));

// Episodes
const eps = [
  { title: 'The.Office.US.S03.1080p.BluRay.x264-DEMAND', size: 30 * GB },
  { title: 'The.Office.US.S03E05.1080p.WEB-DL.DDP5.1.H.264-NTb', size: 1.2 * GB },
];
const epBest = rankReleases(eps, caps(), { runtimeMinutes: 22, episode: { season: 3, episode: 5 } })[0].release.title;
check('single episode preferred over season pack', epBest.includes('S03E05'), epBest);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
