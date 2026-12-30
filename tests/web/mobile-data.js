// Limits on mobile data: used by Play and passed on to the stream there, and nowhere else.
// chrome: says what it's on. iphone: the server says whether it's home. pc: never.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
  mode = process.argv[2],
  pp = {},
  puts = [],
  asks = [],
  plays = [],
  ops = [];
let home = false,
  where = 0;
const old = { service: 'indexer1', indexerName: 'G', title: 'Some.Film.2160p.REMUX', size: 6e10, link: 'https://g/x', guid: 'g' };
let progress = {};
const UA = {
  chrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  pc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
}[mode];
require('./lib')({
  port: { chrome: 9631, iphone: 9633, pc: 9635 }[mode],
  size: [420, 1300],
  args: ['--autoplay-policy=no-user-gesture-required'],
  h: (u, q, b, j, r) => {
    if (u.startsWith('/api/player-prefs/')) {
      if (q.method === 'PUT') {
        puts.push(JSON.parse(b));
        Object.assign(pp, JSON.parse(b));
      }
      return (j({ prefs: pp }), true);
    }
    if (u === '/api/where') {
      where++;
      return (j({ home }), true);
    }
    if (u.startsWith('/api/watch/') && /ops$/.test(u)) {
      ops.push(...JSON.parse(b).ops);
      return (j({ ok: true }), true);
    }
    if (u.startsWith('/api/watch/') && q.method === 'GET') return (j({ list: [], progress }), true);
    if (u.startsWith('/api/play/')) {
      if (q.method === 'POST') {
        asks.push(JSON.parse(b));
        return (j({ id: '00000000-0000-0000-0000-000000000001' }), true);
      }
      return (
        j({
          step: 'linking',
          attempt: 1,
          done: true,
          stream: { path: '/x/f.mkv', fileName: 'f.mkv', size: 5e8, release: { ...old, title: 'Some.Film.720p', size: 5e8 } },
        }),
        true
      );
    }
    if (/\/probe$/.test(u))
      return (
        j({
          duration: 3000,
          bitrate: 6e6,
          video: { codec: 'h264', width: 1920, height: 1080, hdr: false },
          chapters: [],
          audio: [{ index: 0, language: 'eng', codec: 'aac', channels: 2, default: true }],
          subs: [],
        }),
        true
      );
    if (/\/api\/stream\/.*\/play$/.test(u)) {
      const sp = new URL(q.url, 'http://x').searchParams;
      plays.push(Object.fromEntries(sp));
      r.writeHead(200, {
        'content-type': 'video/mp4',
        'X-Stream-Start': sp.get('start'),
        'X-Subs-Start': sp.get('start'),
        'X-Stream-Quality': '720',
        'X-Stream-Type': 'video/mp4; codecs="avc1.640028, mp4a.40.2"',
      });
      return (r.end(clip), true);
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/^\/movie\/4$/.test(p))
        return (
          j({
            id: 4,
            title: 'Some Film',
            release_date: '2020-01-01',
            runtime: 50,
            genres: [],
            credits: { cast: [], crew: [] },
            external_ids: {},
            results: [],
          }),
          true
        );
    }
  },
  run: async ({ S, ev, see, shot, go, ok, zz, click, text }) => {
    await S('Network.enable');
    await S('Emulation.setUserAgentOverride', { userAgent: UA, platform: mode === 'iphone' ? 'iPhone' : 'Linux' });
    const net = async (type) => {
      home = type !== 'cellular';
      await S('Page.addScriptToEvaluateOnNewDocument', {
        source:
          mode === 'chrome'
            ? `Object.defineProperty(navigator,'connection',{configurable:true,value:{type:'${type}'}})`
            : `Object.defineProperty(navigator,'connection',{configurable:true,value:undefined})`,
      });
    };
    const play = async () => {
      const n = plays.length;
      await go('/discover/movie/4', 2200);
      const l =
        (await text())
          .split('\n')
          .map((x) => x.trim())
          .find((x) => /^(Play|Resume|Continue)\b/.test(x)) ?? 'Play';
      await click(l, 300);
      for (let i = 0; i < 60 && plays.length === n; i++) await zz(100);
      await zz(1500);
    };
    await net('cellular');
    await go('/settings/playback', 2500);
    await see('ON MOBILE DATA');
    await see('Same as Wi-Fi');
    ok(
      'says how it knows',
      (await text()).includes(
        { chrome: 'Resolution on mobile data', iphone: 'can’t tell mobile data from Wi-Fi', pc: 'For your phones and tablets' }[
          mode
        ],
      ),
    );
    await click('Bitrate on mobile data', 900);
    await click('5 Mbps (720p, mobile data)', 900);
    await see('5 Mbps');
    await shot('mobile79-' + mode);
    ok('saved with the profile', puts.at(-1)?.cellMbps === 5 && puts.at(-1).maxMbps === undefined, puts);
    progress = {
      'movie:4': {
        tmdbId: 4,
        type: 'movie',
        title: 'Some Film',
        position: 400,
        duration: 3000,
        updatedAt: Date.now(),
        watched: false,
      },
    };
    await ev('localStorage.clear()');
    await play();
    const on = mode !== 'pc';
    ok(
      on ? 'Play goes by it' : 'a computer never does',
      asks.at(-1)?.maxMbps === (on ? 5 : null) || (!on && asks.at(-1)?.maxMbps === undefined),
      asks.at(-1),
    );
    ok('so does the stream', plays.at(-1)?.mbps === (on ? '5' : undefined), plays.at(-1));
    if (!on) ok('and never asks', where === 0, where);
    await zz(3500);
    await go('/', 1500);
    const kept = () => ops.filter((o) => JSON.stringify(o).includes('Some.Film')).map((o) => JSON.stringify(o));
    ok(
      'marked as picked for mobile data',
      kept().length > 0 && kept().every((s) => s.includes('"small":true') === on),
      kept().slice(-1),
    );
    if (on) {
      const saved = (release) => ({
        'movie:4': {
          tmdbId: 4,
          type: 'movie',
          title: 'Some Film',
          position: 400,
          duration: 3000,
          updatedAt: Date.now(),
          watched: false,
          release,
        },
      });
      await net('wifi');
      progress = saved({ ...old, title: 'Some.Film.720p', small: true });
      await ev('localStorage.clear()');
      await play();
      ok(
        'Wi-Fi: no limit, and not the small one',
        !asks.at(-1).maxMbps && !asks.at(-1).release && plays.at(-1).mbps === undefined,
        [asks.at(-1), plays.at(-1)],
      );
      await net('cellular');
      progress = saved(old);
      ops.length = 0;
      await ev('localStorage.clear()');
      await play();
      await zz(3500);
      await go('/', 1500);
      ok(
        'mobile data keeps the good one for later',
        kept().length > 0 && kept().every((s) => s.includes('2160p') && !s.includes('small')),
        kept().slice(-1),
      );
    }
  },
});
