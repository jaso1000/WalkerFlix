// Whether a browser gets HEVC as it is.
const R = require('../paths').ROOT,
  os = require('os'),
  path = require('path'),
  fs = require('fs');
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'hv'));
require(R + 'server/node_modules/esbuild').buildSync({
  entryPoints: [R + 'server/src/webVideo.ts'],
  bundle: true,
  platform: 'node',
  outfile: D + '/o.js',
});
const { pickQuality: p, typeOf: t } = require(D + '/o.js');
let bad = 0;
const ok = (n, c) => {
  if (!c) bad++;
  console.log(c ? 'ok  ' : 'FAIL', n);
};
const h = (o = {}) => ({ codec: 'hevc', width: 1920, height: 1080, hdr: false, profile: 2, level: 120, ...o }),
  a = { codec: 'h264', width: 1920, height: 1080, hdr: false };
ok(
  '1080p HEVC as it is',
  p('auto', h(), 5e6, false, true) === 'original' && p('auto', h({ profile: 1 }), 5e6, true, true) === 'original',
);
ok(
  'converted when the browser can’t',
  ['auto', 'original'].every((q) => p(q, h(), 5e6, true, false) === '1080'),
);
ok(
  '4K and HDR converted, unless picked',
  p('auto', h({ width: 3840, height: 2160 }), 15e6, true, true) === '1080' &&
    p('auto', h({ hdr: true }), 5e6, true, true) === '1080' &&
    p('original', h({ width: 3840, height: 2160, hdr: true }), 5e7, false, true) === 'original',
);
ok('wide 4K counts as 4K', p('auto', h({ width: 3840, height: 1600 }), 9e6, true, true) === '1080');
ok(
  'odd kinds converted',
  p('original', h({ profile: undefined }), 5e6, true, true) === '1080' &&
    p('original', h({ dolbyOnly: true }), 5e6, true, true) === '1080' &&
    p('original', { codec: 'av1', hdr: false }, 5e6, true, true) === '1080',
);
ok(
  'big ones on a slow connection',
  p('auto', h(), 3e7, false, true) === '1080' && p('auto', h(), 3e7, true, true) === 'original',
);
ok(
  'H.264 as before',
  p('auto', a, 3e7, false, false) === '1080' &&
    p('auto', a, 3e7, true, false) === 'original' &&
    p('auto', a, 9e6, false, true) === 'original' &&
    p('original', a, 9e7, false, false) === 'original' &&
    p('auto', undefined, 0, false, true) === 'original',
);
ok('picked sizes', p('720', h(), 1, true, true) === '720' && p('1080', a, 1, true, true) === '1080');
ok(
  'types',
  t(h()) === 'video/mp4; codecs="hvc1.2.4.L120.B0, mp4a.40.2"' &&
    t(h({ profile: 1, level: 93 })).includes('hvc1.1.6.L93.B0') &&
    t(a).includes('avc1.640028') &&
    t(undefined).includes('avc1'),
);
ok(
  'a TV that shows 4K and HDR gets them as they are',
  p('auto', h({ width: 3840, height: 2160, hdr: true }), 6e7, true, true, { tall: true, hdr: true }) === 'original' &&
    p('auto', h({ width: 3840, height: 2160, hdr: true }), 6e7, true, true, { tall: true }) === '1080' &&
    p('auto', h({ width: 3840, height: 2160 }), 6e7, true, true, { hdr: true }) === '1080',
);
ok('the kind of sound', t(h(), 'eac3').includes('ec-3') && t(a, 'ac3').includes('ac-3') && t(a, 'aac').includes('mp4a'));
console.log(bad + ' failed');
process.exit(bad ? 1 : 0);
