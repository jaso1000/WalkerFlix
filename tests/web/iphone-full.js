// Full screen in a pretend iPhone.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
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
  port: 9487,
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
            path: '/x/ep' + n + '.mkv',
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
          video: { codec: 'hevc', width: 3840, height: 2160, hdr: true },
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
        r.write(clip.subarray(i, (i += 60000)));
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
  run: async ({ S, ev, click, go, ok, zz, see }) => {
    // An iPhone: only Apple's MediaSource, which won't open unless remote playback is off, and has little room.
    await S('Page.enable');
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `(()=>{const M=window.MediaSource,add=M.prototype.addSourceBuffer;window.__full=0;window.__tries=0;
  class Managed extends M{constructor(){super();window.__managed=(window.__managed||0)+1;}addSourceBuffer(k){if(!document.querySelector('video').disableRemotePlayback)throw new Error('remote playback is on');const b=add.call(this,k),ap=b.appendBuffer.bind(b);b.appendBuffer=(d)=>{if(window.__full>0){window.__full--;window.__tries++;throw new DOMException('full','QuotaExceededError');}ap(d)};return b;}}
  window.ManagedMediaSource=Managed;delete window.MediaSource;window.MediaSource=undefined;})()`,
    });
    const row = (r, k) => r?.rows.find((x) => x[0] === k)?.[1];
    await go('/discover/tv/200', 2500);
    await click('Play S1 E1', 300);
    for (let i = 0; i < 40 && !(await ev(`(document.querySelector('video')?.currentTime??0)>0.3`)); i++) await zz(100);
    for (
      let i = 0;
      i < 80 &&
      !(await ev(
        `(()=>{const v=document.querySelector('video');return v.buffered.length&&v.buffered.end(0)-v.currentTime>6})()`,
      ));
      i++
    )
      await zz(100);
    await ev(`document.querySelector('video').pause();window.__full=24`);
    const had = useds.at(-1)?.bytes ?? 0;
    ok('not all there yet', had < clip.length, [had, clip.length]);
    await zz(27000);
    ok('waited, full, 24 times', (await ev('window.__tries')) === 24, await ev('window.__tries'));
    ok('same stream, no error', plays.length === 1 && !(await ev('document.body.innerText')).includes('Try again'), plays.length);
    await zz(4000);
    ok('then took the rest', useds.at(-1).bytes === clip.length, [useds.at(-1), clip.length]);
    ok(
      'and plays',
      await ev(
        `(async()=>{const v=document.querySelector('video'),a=v.currentTime;await v.play();await new Promise(r=>setTimeout(r,1200));return v.currentTime>a+0.5})()`,
      ),
    );
  },
});
