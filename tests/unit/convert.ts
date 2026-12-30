// Checks how a film is made to fit a limited account (server/src/convert.ts): the picture, the playlists and the subtitles.
// Run: server/node_modules/.bin/tsx tests/unit/convert.ts
import { countParts, fitting, master, playlist, videoArgs, wordsDuring } from '../../server/src/convert';

let failed = 0;
function check(name: string, ok: boolean, got?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${JSON.stringify(got)})`}`);
  if (!ok) failed++;
}
for (const mbps of [1, 2, 4, 5, 8, 10, 15, 20, 40]) {
  const f = fitting({ maxMbps: mbps });
  check(`${mbps} Mbps leaves room for the sound and the peaks`, f.kbps * 1.2 + 192 <= Math.max(mbps, 1) * 1000, f);
}
check(
  'a low limit gets a smaller picture',
  fitting({ maxMbps: 2 }).height === 480 && fitting({ maxMbps: 4 }).height === 720 && fitting({ maxMbps: 10 }).height === 1080,
);
check('only the height limited', fitting({ maxHeight: 720 }).height === 720 && fitting({ maxHeight: 720 }).kbps === 4000);
check('never above 1080p', fitting({ maxHeight: 2160, maxMbps: 40 }).height === 1080);

const film = {
  url: 'x',
  duration: 62.5,
  video: { codec: 'hevc', width: 3840, height: 1600, hdr: true },
  audio: [
    { index: 0, language: 'eng', title: 'Main "loud"', default: false },
    { index: 1, language: 'eng', title: 'Main "loud"', default: true },
  ],
  subs: [
    { index: 0, language: 'eng', default: false, forced: true, image: false },
    { index: 1, language: 'eng', default: false, forced: false, image: true },
  ],
};
const m = master(film, { maxMbps: 4 });
check('wide film keeps its shape', m.includes('RESOLUTION=1280x534') || m.includes('RESOLUTION=1280x532'), m);
check(
  'sound: names told apart, the default one first choice',
  /NAME="Main 'loud'".*DEFAULT=NO/.test(m) && /NAME="Main 'loud' \(2\)".*DEFAULT=YES/.test(m),
  m,
);
check('forced subtitles say so, picture ones are left out', /FORCED=YES,URI="s0\.m3u8"/.test(m) && !m.includes('s1.m3u8'), m);
check('HDR becomes ordinary colour', videoArgs(film, { maxMbps: 4 }, '/dev/x').output.join(' ').includes('tonemap_vaapi'));
check(
  'nothing is made bigger',
  videoArgs({ ...film, video: { codec: 'h264', width: 640, height: 480 } }, {}, null)
    .output.join(' ')
    .includes('scale=640:480'),
);

const p = playlist('v', 62.5);
const lengths = [...p.matchAll(/#EXTINF:([\d.]+)/g)].map((x) => Number(x[1]));
check(
  'the parts add up to the film',
  lengths.length === 11 &&
    Math.abs(lengths.reduce((a, b) => a + b, 0) - 62.5) < 0.01 &&
    p.includes('v-10.ts') &&
    p.includes('ENDLIST'),
  lengths,
);
check('a hair over isn’t another part', countParts(60.01) === 10);

const text =
  'WEBVTT\n\n00:01.000 --> 00:03.000\nOne\n\n00:05.500 --> 00:08.000 line:0\nTwo\nlines\n\n00:13.000 --> 00:14.000\nThree\n';
const w = wordsDuring(text, 120, 21);
check(
  'subtitles at the film’s own time',
  w.includes('00:02:05.500 --> 00:02:08.000\nTwo\nlines') && !w.includes('One') && !w.includes('Three'),
  w,
);
check('a line across two parts is in both', wordsDuring(text, 120, 20).includes('Two'));
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
