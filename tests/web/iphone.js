// Playing in a pretend iPhone.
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
  port: 9486,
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
    await zz(9500);
    let r = now.at(-1);
    console.log(JSON.stringify(r, null, 0).slice(0, 1500));
    ok(
      'says it is playing, every 3 s',
      now.length >= 2 &&
        r.state === 'playing' &&
        r.type === 'tv' &&
        r.tmdbId === 200 &&
        r.season === 1 &&
        r.episode === 1 &&
        now[1].t - now[0].t < 4500,
      now.map((x) => x.t),
    );
    ok('position moves on', now.length >= 2 && r.position > now[0].position, [now[0]?.position, r?.position]);
    ok('asks to be held', plays[0].hold === '1', plays[0]);
    ok(
      'says what it used, to the last byte, again after a miss',
      useds.length >= 2 &&
        useds.every((x, i) => x.sid === plays[0].sid && (!i || x.bytes >= useds[i - 1].bytes)) &&
        useds.at(-1).bytes === clip.length,
      [clip.length, useds],
    );
    for (const k of [
      'File',
      'Video',
      'Bit rate',
      'Delivery',
      'Audio',
      'Subtitles',
      'Showing',
      'Buffered ahead',
      'Dropped frames',
      'Stalls',
      'Screen',
    ])
      ok('row ' + k, !!row(r, k));
    ok('no stall counted', row(r, 'Stalls') === 'None', row(r, 'Stalls'));
    ok('no address or key', !/https?:|blob:|apikey|x\/ep/i.test(JSON.stringify(r)), r);
    ok('nothing extra on screen', !(await ev('document.body.innerText')).includes('Dropped frames'));
    ok(
      'Apple’s was used, in the page',
      await ev(
        `window.__managed>=1&&document.querySelector('video').hasAttribute('playsinline')&&document.querySelector('video').src.startsWith('blob:')`,
      ),
    );
    ok('no error', !(await ev(`!!document.querySelector('video').error`)));
    await ev(`document.querySelector('video').pause()`);
    await zz(3600);
    ok('paused', now.at(-1).state === 'paused', now.at(-1).state);
    const n = now.length;
    await ev('history.back()');
    await zz(1500);
    ok('says when it closes', now.at(-1).state === 'closed' && !now.at(-1).rows.length, now.at(-1));
    const m = now.length;
    await zz(4000);
    ok('and then stops', now.length === m, [n, m, now.length]);
  },
});
