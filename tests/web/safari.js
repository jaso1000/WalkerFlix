// Playing in a pretend Safari.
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
  port: 9617,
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
  run: async ({ S, ev, click, go, ok, zz }) => {
    // Safari's rule: a video plays with sound only if a tap touched that very one (play or load during the tap).
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `(()=>{window.GestureEvent=function(){};let tap=false;window.__no=0;const P=HTMLMediaElement.prototype,play=P.play,load=P.load;
  for(const k of ['click','keydown'])window.addEventListener(k,()=>{tap=true;setTimeout(()=>tap=false,0)},true);
  P.load=function(){if(tap)this.__ok=true;return load.call(this)};
  P.play=function(){if(tap)this.__ok=true;if(!this.__ok){window.__no++;return Promise.reject(new DOMException('not allowed','NotAllowedError'))}return play.call(this)};})()`,
    });
    const st = () =>
      ev(
        `(()=>{const v=document.querySelector('video');return {t:v?.currentTime,paused:v?.paused,ok:!!v?.__ok,no:window.__no,tap:document.body.innerText.includes('Tap to play'),ep:location.search}})()`,
      );
    await go('/discover/tv/200', 2500);
    await click('Play S1 E1', 300);
    let s;
    for (let i = 0; i < 50 && !((s = await st()).t > 0.5); i++) await zz(100);
    await zz(1500);
    s = await st();
    ok('starts by itself', s.t > 0.5 && !s.paused && !s.tap && !s.no, s);
    for (let i = 0; i < 220 && !/ep=/.test((s = await st()).ep); i++) await zz(100);
    ok('goes on to the next episode', /ep=/.test(s.ep), s);
    for (let i = 0; i < 60 && !((s = await st()).t > 0.5 && /ep=/.test(s.ep)); i++) await zz(100);
    await zz(1500);
    s = await st();
    ok('which starts without a tap', s.t > 0.5 && !s.paused && !s.tap && !s.no, s);
  },
});
