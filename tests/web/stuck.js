// Safari throws away video it was given: playback stops at the hole. A small one is stepped over, a big one means the same spot again, and twice there means converting.
const fs = require('fs'),
  clip = shifted(fs.readFileSync(__dirname + '/clip.mp4')),
  day = '2024-01-05',
  asks = [],
  plays = [],
  ops = [],
  failed = [],
  sets = [],
  pp = { subSize: 'large', stillAfter: 1 };
let brokenOne = 1;
const now = [],
  useds = [];
require('./lib')({
  port: process.argv[2] === 'small' ? 9632 : 9631,
  args: ['--autoplay-policy=no-user-gesture-required'],
  h: (u, q, b, j, r) => {
    if (u.startsWith('/api/play/')) {
      if (/\/failed$/.test(u)) {
        failed.push(b);
        return (j({ ok: true }), true);
      }
      if (q.method === 'POST') {
        asks.push(JSON.parse(b));
        return (j({ id: '00000000-0000-0000-0000-00000000000' + asks.length }), true);
      }
      const n = u.slice(-1);
      return (
        j({
          step: 'linking',
          attempt: 1,
          stream: {
            path: (process.argv[2] === 'big' ? 'disk:' : '/x/') + 'ep' + n + '.mkv',
            fileName: 'ep' + n + '.mkv',
            size: 5e8,
            release: {
              service: 'nzbgeek',
              indexerName: 'G',
              title: 'Harbour.Lights.S01E0' + n,
              size: 5e8,
              link: 'https://g/x',
              guid: 'g' + n,
            },
          },
        }),
        true
      );
    }
    if (/\/probe$/.test(u))
      return (
        j({
          duration: 40,
          bitrate: 6e6,
          video: { codec: 'h264', width: 3840, height: 2160, hdr: true },
          chapters: [
            { start: 0, end: 10, title: 'Opening' },
            { start: 10, end: 20, title: 'The Storm' },
            { start: 20, end: 40, title: 'Home' },
          ],
          audio: [
            { index: 0, language: 'fre', codec: 'ac3', channels: 6 },
            { index: 1, language: 'eng', codec: 'eac3', channels: 6, default: true },
          ],
          subs: [{ index: 0, language: 'eng', image: false, forced: false }],
        }),
        true
      );
    if (/\/subs$/.test(u))
      return (j({ text: 'WEBVTT\n\n00:01.000 --> 00:09.000\nHello <i>there</i>\n\n', next: 50, done: true }), true);
    if (/\/api\/stream\/.*\/play$/.test(u)) {
      const p = new URL(q.url, 'http://x').searchParams;
      plays.push(Object.fromEntries(p));
      const s = +p.get('start');
      r.writeHead(200, { 'content-type': 'video/mp4', 'X-Stream-Start': String(s - 0.5), 'X-Subs-Start': String(s) });
      let i = 0;
      const t = setInterval(() => {
        if (i >= clip.length) {
          clearInterval(t);
          return r.end();
        }
        r.write(clip.subarray(i, (i += 130000)));
        if (!brokenOne && i > 300000) {
          brokenOne = 1;
          clearInterval(t);
          r.destroy();
        }
      }, 250);
      return true;
    }
    if (u.startsWith('/api/player-prefs/')) {
      if (q.method === 'PUT') {
        sets.push(JSON.parse(b));
        Object.assign(pp, JSON.parse(b));
      }
      return (j({ prefs: pp }), true);
    }
    if (u.startsWith('/api/watch/') && /now$/.test(u)) {
      now.push({ ...JSON.parse(b), t: Date.now() });
      return (j({ again: 3000 }), true);
    }
    if (/\/used$/.test(u)) {
      const x = JSON.parse(b);
      useds.push(x);
      return useds.length === 1 ? (r.writeHead(500), r.end('{}'), true) : (j({ ok: true }), true);
    }
    if (u.startsWith('/api/segments')) return (j({ intro: { start: 2, end: 6 }, source: 'IntroDB' }), true);
    if (u.startsWith('/api/watch/') && /ops$/.test(u)) {
      ops.push(...JSON.parse(b).ops);
      return (j({ ok: true }), true);
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/season\/1/.test(p))
        return (
          j({
            episodes: [1, 2].map((n) => ({
              id: n,
              name: 'Part ' + n,
              episode_number: n,
              season_number: 1,
              air_date: day,
              runtime: 45,
            })),
          }),
          true
        );
      if (/^\/tv\/200$/.test(p))
        return (
          j({
            id: 200,
            name: 'Harbour Lights',
            first_air_date: day,
            number_of_seasons: 1,
            seasons: [{ id: 1, season_number: 1, episode_count: 2, name: 'Season 1' }],
            genres: [],
            networks: [],
            production_companies: [],
            last_episode_to_air: { season_number: 1, episode_number: 2 },
          }),
          true
        );
      if (/external_ids/.test(p)) return (j({ tvdb_id: 5 }), true);
    }
  },
  run: async ({ S, ev, click, go, ok, zz }) => {
    const mode = process.argv[2] ?? 'big';
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `(()=>{window.GestureEvent=function(){};window.__left=${mode === 'big' ? 2 : 1};window.__made=[];
  const add=MediaSource.prototype.addSourceBuffer;MediaSource.prototype.addSourceBuffer=function(k){const b=add.call(this,k),ap=b.appendBuffer.bind(b);let done=window.__left<=0;if(!done)window.__left--;
   b.appendBuffer=(d)=>{ap(d);if(done)return;const end=b.buffered.length?b.buffered.end(b.buffered.length-1):0;
    b.addEventListener('updateend',()=>{const e=b.buffered.length?b.buffered.end(b.buffered.length-1):0;if(done||b.updating)return;
     ${mode === 'big' ? `if(e>11){done=true;b.remove(4,7);window.__made.push('big');}` : `if(b.buffered.length>1){done=true;window.__made.push('small')}`}},{once:true});};
   return b;};})()`,
    });
    const st = () =>
      ev(
        `(()=>{const v=document.querySelector('video');const r=[];for(let i=0;v&&i<v.buffered.length;i++)r.push([+v.buffered.start(i).toFixed(2),+v.buffered.end(i).toFixed(2)]);return {t:v?.currentTime,paused:v?.paused,r,made:window.__made}})()`,
      );
    await go('/discover/tv/200', 2500);
    await click('Play S1 E1', 300);
    const T = Date.now();
    let last = '',
      seen = [];
    const want = mode === 'big' ? 3 : 1;
    for (let i = 0; i < 440; i++) {
      const s = await st();
      const k = JSON.stringify([s.made, s.r.length, plays.length]);
      if (k !== last) {
        seen.push([((Date.now() - T) / 1000).toFixed(1), s]);
        last = k;
      }
      if (plays.length >= want && s.made.length >= (mode === 'big' ? 2 : 1) && s.t > (mode === 'big' ? 1.5 : 6)) break;
      await zz(100);
    }
    const s = await st();
    console.log(JSON.stringify(seen), JSON.stringify(plays.map((p) => [p.start, p.q])), JSON.stringify(s));
    if (mode === 'big') {
      ok(
        'asked again from the same spot',
        plays.length === 3 && +plays[1].start >= 2 && +plays[1].start <= 8 && plays[1].q === 'auto',
        plays.map((p) => [p.start, p.q]),
      );
      ok('stuck there twice: converted', plays[2]?.q === '1080', plays[2]);
      ok('and it plays on', s.t > 1.5 && !s.paused, s);
      for (let i = 0; i < 60 && !now.length; i++) await zz(100);
      const row = now.at(-1)?.rows.find((x) => x[0] === 'Coming from')?.[1];
      ok('from the drive', row === 'The server’s drive', row);
    } else {
      ok(
        'there was a hole',
        seen.some((x) => x[1].r.length === 2),
        seen,
      );
      ok('stepped over it', s.made.length === 1 && s.t > 6 && plays.length === 1, s);
      for (let i = 0; i < 60 && !now.length; i++) await zz(100);
      const row = now.at(-1)?.rows.find((x) => x[0] === 'Coming from')?.[1];
      ok('from Usenet', row === 'Usenet (InfiniDysk)', row);
    }
  },
});

// The clip with everything from its third piece on 0.9 s later: a small hole in the video itself.
function shifted(b) {
  if (process.argv[2] !== 'small') return b;
  b = Buffer.from(b);
  const scale = {};
  let id = 0,
    n = 0;
  const walk = (a, z) => {
    for (let i = a; i + 8 <= z;) {
      const l = b.readUInt32BE(i) || z - i,
        t = b.toString('latin1', i + 4, i + 8),
        v = b[i + 8];
      if (['moov', 'trak', 'mdia', 'moof', 'traf'].includes(t)) {
        if (t === 'moof') n++;
        walk(i + 8, i + l);
      } else if (t === 'tkhd' || t === 'tfhd') id = b.readUInt32BE(i + (t === 'tfhd' ? 12 : v ? 28 : 20));
      else if (t === 'mdhd') scale[id] = b.readUInt32BE(i + (v ? 28 : 20));
      else if (t === 'tfdt' && n >= 3) {
        const d = Math.round(scale[id] * 0.9);
        if (v) b.writeBigUInt64BE(b.readBigUInt64BE(i + 12) + BigInt(d), i + 12);
        else b.writeUInt32BE(b.readUInt32BE(i + 12) + d, i + 12);
      }
      i += l;
    }
  };
  walk(0, b.length);
  return b;
}
