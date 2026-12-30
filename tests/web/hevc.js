// HEVC as it is, and converted instead when it turns out not to play. `plays` or `broken`.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip-hevc.mp4'),
  day = '2024-01-05',
  asks = [],
  plays = [],
  ops = [],
  failed = [],
  sets = [],
  pp = { subSize: 'large', stillAfter: 1 };
let brokenOne = 1;
const mode = process.argv[2] || 'plays',
  h264 = fs.readFileSync(__dirname + '/clip.mp4');
const now = [],
  useds = [];
require('./lib')({
  port: mode === 'plays' ? 9624 : 9625,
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
          video: { codec: 'hevc', width: 1920, height: 1080, hdr: false },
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
      const orig = p.get('hevc') === '1' && p.get('q') !== '1080',
        body = orig ? clip : h264;
      r.writeHead(200, {
        'content-type': 'video/mp4',
        'X-Stream-Start': String(s - 0.5),
        'X-Subs-Start': String(s),
        'X-Stream-Quality': orig ? 'original' : '1080',
        'X-Stream-Type': orig
          ? mode === 'plays'
            ? 'video/mp4; codecs="hvc1.2.4.L120.B0, mp4a.40.2"'
            : 'video/mp4; codecs="hvc1.9.9.L1.B0, nope"'
          : 'video/mp4; codecs="avc1.640028, mp4a.40.2"',
      });
      let i = 0;
      const t = setInterval(() => {
        if (i >= body.length) {
          clearInterval(t);
          return r.end();
        }
        r.write(body.subarray(i, (i += 130000)));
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
  run: async ({ S, ev, click, go, ok, zz, shot }) => {
    const row = (r, k) => r?.rows.find((x) => x[0] === k)?.[1],
      q = `['hvc1.1.6.L123.B0','hvc1.2.4.L123.B0'].every(c=>MediaSource.isTypeSupported('video/mp4; codecs="'+c+', mp4a.40.2"'))`;
    await S('Page.enable');
    if (mode !== 'plays')
      await S('Page.addScriptToEvaluateOnNewDocument', {
        source: `{const o=MediaSource.isTypeSupported.bind(MediaSource);MediaSource.isTypeSupported=(t)=>/hvc1\\.[12]/.test(t)||o(t);}`,
      });
    await go('/discover/tv/200', 2500);
    const can = await ev(q);
    console.log('this browser says HEVC:', can);
    if (mode === 'plays' && !can) return void console.log('SKIPPED: this browser has no HEVC');
    await click('Play S1 E1', 300);
    for (let i = 0; i < 120 && !(await ev(`(document.querySelector('video')?.currentTime??0)>0.6`)); i++) await zz(100);
    await zz(7000);
    const r = now.at(-1);
    ok('caps say so', asks[0].caps?.hevc === can, asks[0].caps);
    ok('stream asks for it', (plays[0].hevc === '1') === can, plays[0]);
    ok(
      'playing',
      await ev(`(()=>{const v=document.querySelector('video');return v.currentTime>3&&!v.error&&v.videoWidth>0})()`),
      await ev(`(()=>{const v=document.querySelector('video');return [v.currentTime,v.error?.message,v.videoWidth]})()`),
    );
    if (mode === 'plays') {
      ok('one stream was enough', plays.length === 1, plays.length);
      if (can) {
        ok('really the HEVC one', (await ev(`document.querySelector('video').videoWidth`)) === 1920);
        ok('stats say copied', /copied/.test(row(r, 'Delivery')), r);
      }
    } else {
      ok('went over to converted', plays.length === 2 && plays[1].q === '1080' && plays[1].hevc === undefined, plays);
      ok('stats say converted', /1080p H.264/.test(row(r, 'Delivery')), r);
    }
    await shot('hevc77-' + mode);
  },
});
