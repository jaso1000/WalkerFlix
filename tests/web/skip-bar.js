// Double-tapping a side with the controls hidden: the slim bar at the new spot, and the controls stay down while it loads.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
  day = '2024-01-05',
  plays = [];
const wide = process.argv[2] === 'wide';
require('./lib')({
  port: wide ? 9661 : 9651,
  size: wide ? [844, 390] : [390, 844],
  args: ['--autoplay-policy=no-user-gesture-required', '--touch-events=enabled'],
  h: (u, q, b, j, r) => {
    if (u.startsWith('/api/play/')) {
      if (q.method === 'POST') return (j({ id: '00000000-0000-0000-0000-000000000001' }), true);
      return (
        j({
          step: 'linking',
          attempt: 1,
          stream: {
            path: '/x/ep1.mkv',
            fileName: 'ep1.mkv',
            size: 5e8,
            release: {
              service: 'nzbgeek',
              indexerName: 'G',
              title: 'Harbour.Lights.S01E01',
              size: 5e8,
              link: 'https://g/x',
              guid: 'g1',
            },
          },
        }),
        true
      );
    }
    if (/\/probe$/.test(u))
      return (
        j({
          duration: 600,
          bitrate: 6e6,
          video: { codec: 'h264', width: 1280, height: 720 },
          chapters: [],
          audio: [{ index: 0, language: 'eng', codec: 'aac', channels: 2, default: true }],
          subs: [],
        }),
        true
      );
    if (/\/api\/stream\/.*\/play$/.test(u)) {
      const s = +new URL(q.url, 'http://x').searchParams.get('start');
      plays.push(s);
      setTimeout(
        () => {
          r.writeHead(200, { 'content-type': 'video/mp4', 'X-Stream-Start': String(s), 'X-Subs-Start': String(s) });
          r.end(clip);
        },
        plays.length > 1 ? 1500 : 0,
      );
      return true;
    }
    if (u.startsWith('/api/player-prefs/')) return (j({ prefs: {} }), true);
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
    }
  },
  run: async ({ S, ev, click, go, ok, zz, shot }) => {
    const [W, H] = wide ? [844, 390] : [390, 844];
    const tap = async (x) => {
      await S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: H / 2 }] });
      await S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await zz(60);
    };
    const bar = () =>
      ev(
        `(()=>{const e=document.querySelector('[aria-label="Position"]');if(!e)return null;const b=e.getBoundingClientRect(),p=e.parentElement;return {text:p.innerText.replace(/\\s+/g,' '),w:Math.round(b.width),bottom:Math.round(p.getBoundingClientRect().bottom),fill:e.firstChild.firstChild.style.width}})()`,
      );
    const controls = () =>
      ev(
        `!!document.querySelector('[aria-label="Pause"],[aria-label="Play"]')||/Ends|\\d+:\\d\\d \\/ /.test(document.body.innerText)`,
      );
    await go('/discover/tv/200', 2500);
    await click('Play S1 E1', 300);
    for (let i = 0; i < 50 && !(await ev(`(document.querySelector('video')?.currentTime??0)>0.3`)); i++) await zz(100);
    ok('controls first', await controls());
    await zz(4500);
    ok('then hidden', !(await controls()));
    await tap(W - 30);
    await tap(W - 30);
    await zz(150);
    let b = await bar();
    ok('two taps on the right: the bar, 30 s on', b && /^0:3\d 10:00$/.test(b.text) && b.w > W * 0.4 && b.bottom === H, b);
    ok('without the controls', !(await controls()));
    await tap(W - 30);
    await zz(150);
    b = await bar();
    ok('a third adds 30 s more', b && /^1:0\d /.test(b.text) && parseFloat(b.fill) > 10, b);
    await shot('skipbar' + (wide ? '-wide' : ''));
    let up = 0,
      seen = '';
    for (let i = 0; i < 22; i++) {
      await zz(100);
      if (await controls()) up++;
      const x = await bar();
      if (x) seen = x.text;
    }
    ok('one jump, to about a minute', plays.length === 2 && plays[1] >= 58 && plays[1] < 72, plays);
    ok('controls stay down while it loads', up === 0, up);
    ok('still about a minute', /^1:0\d|^1:1\d/.test(seen), seen);
    await zz(3000);
    ok('the bar goes away', !(await bar()));
    ok('and no controls when it plays', !(await controls()));
    await tap(W / 2);
    await zz(700);
    ok('one tap still brings the controls', await controls());
    await tap(W - 30);
    await tap(W - 30);
    await zz(200);
    ok('with them up they stay, no second bar', (await controls()) && !(await bar()));
    await zz(8500);
    await tap(30);
    await tap(30);
    await zz(150);
    b = await bar();
    ok('the left goes back', !!b, [b, await controls()]);
  },
});
