// AirPlay in a pretend Safari: the list of TVs opens in the tap, the TV's address plays from the same spot, and it all comes back here afterwards. 'none': no TV gets picked.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
  day = '2024-01-05',
  asks = [],
  plays = [],
  ops = [],
  failed = [],
  sets = [],
  casts = [],
  ends = [],
  masters = [],
  hls = asHls(clip),
  pp = { subSize: 'large', stillAfter: 1 };
let brokenOne = 1;
const now = [],
  useds = [];
require('./lib')({
  port: process.argv[2] === 'none' ? 9647 : 9645,
  args: ['--autoplay-policy=no-user-gesture-required'],
  h: (u, q, b, j, r) => {
    if (/\/cast$/.test(u) && q.method === 'POST') {
      casts.push(JSON.parse(b));
      return (j({ token: 'T' + casts.length, url: '/api/cast/T' + casts.length + '/master.m3u8' }), true);
    }
    if (/\/cast\/T\d$/.test(u) && q.method === 'DELETE') {
      ends.push(u.slice(-2));
      return (j({ ok: true }), true);
    }
    if (u.startsWith('/api/cast/')) {
      masters.push(q.url);
      if (/m3u8/.test(q.url)) {
        r.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
        return (r.end(hls), true);
      }
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? ''),
        a = m ? +m[1] : 0,
        z = m && m[2] ? Math.min(+m[2], clip.length - 1) : clip.length - 1;
      r.writeHead(m ? 206 : 200, {
        'content-type': 'video/mp4',
        'accept-ranges': 'bytes',
        'content-length': z - a + 1,
        ...(m ? { 'content-range': `bytes ${a}-${z}/${clip.length}` } : {}),
      });
      r.end(clip.subarray(a, z + 1));
      return true;
    }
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
  run: async ({ S, ev, click, go, ok, zz, see, shot }) => {
    const none = process.argv[2] === 'none';
    await S('Page.addScriptToEvaluateOnNewDocument', {
      source: `(()=>{window.GestureEvent=function(){};window.__errs=[];document.addEventListener('error',e=>{const v=e.target;if(v.error)window.__errs.push([v.src.slice(-40),v.error.message])},true);window.WebKitPlaybackTargetAvailabilityEvent=function(){};let tap=false;window.__shown=[];
  window.addEventListener('click',()=>{tap=true;setTimeout(()=>tap=false,0)},true);${none ? 'const st=window.setTimeout;window.setTimeout=(f,ms,...a)=>st(f,ms===60000?4000:ms,...a);' : ''}
  const P=HTMLMediaElement.prototype;P.webkitShowPlaybackTargetPicker=function(){window.__shown.push({tap,src:this.src,off:this.disableRemotePlayback});};
  Object.defineProperty(P,'webkitCurrentPlaybackTargetIsWireless',{get(){return !!window.__tv}});
  window.__set=(on)=>{window.__tv=on;document.querySelector('video').dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged'))};})()`,
    });
    const st = () =>
      ev(
        `(()=>{const v=document.querySelector('video');return {t:v?.currentTime,paused:v?.paused,src:v?.src,err:v?.error?.message,shown:window.__shown,errs:window.__errs}})()`,
      );
    const till = async (f, n = 80) => {
      let s;
      for (let i = 0; i < n; i++) {
        s = await st();
        if (f(s)) return s;
        await zz(100);
      }
      return s;
    };
    await go('/discover/tv/200', 2500);
    await click('Play S1 E1', 300);
    let s = await till((s) => s.t > 2.5);
    ok(
      'an address is ready before it’s needed',
      casts.length === 1 && casts[0].air === true && casts[0].path === '/x/ep1.mkv',
      casts,
    );
    await zz(300);
    await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 300 });
    if (!(await ev(`!!document.querySelector('[aria-label="AirPlay"]')`)))
      (await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: 195, y: 200, button: 'left', clickCount: 1 }),
        await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 195, y: 200, button: 'left', clickCount: 1 }),
        await zz(600));
    const before = (await st()).t - 0.5;
    await click('AirPlay', 200);
    s = await st();
    ok(
      'the list opens in the tap, on the TV’s address',
      s.shown.length === 1 && s.shown[0].tap && !s.shown[0].off && /\/api\/cast\/T1\/master\.m3u8\?audio=\d/.test(s.shown[0].src),
      s.shown,
    );
    s = await till((s) => s.src.includes('/api/cast/') && s.t > before + 0.7);
    ok('from the same spot', s.t >= before - 0.6 && s.t < before + 4 && !s.err, [before, s]);
    if (none) {
      const n = plays.length;
      s = await till((s) => s.src.startsWith('blob:') && plays.length > n, 90);
      ok(
        'no TV picked: plays here again, from there',
        s.src.startsWith('blob:') && plays.length === n + 1 && +plays.at(-1).start >= 2,
        [s, plays.map((p) => p.start)],
      );
      ok('that address is ended, another is ready', ends.includes('T1') && casts.length === 2, [ends, casts]);
      return;
    }
    const n = plays.length;
    await ev('window.__set(true)');
    await see('Playing over AirPlay');
    await shot('airplay');
    await zz(3200);
    const r = now.at(-1);
    ok(
      'told to the server',
      r.cast === true &&
        r.rows.some((x) => x[0] === 'Playing on' && x[1] === 'AirPlay') &&
        r.position > before &&
        r.position < 30,
      r,
    );
    ok('nothing else is streamed', plays.length === n, plays.length);
    const a = (await st()).t;
    await S('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    await S('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 });
    s = await till((s) => s.t > a + 3, 30);
    ok('skipping moves the TV, same address', s.t > a + 3 && plays.length === n && s.src.includes('/T1/'), [a, s]);
    await ev(`document.querySelector('video').currentTime=5`);
    await zz(500);
    await ev('window.__set(false)');
    await zz(700);
    await ev('window.__set(true)');
    await zz(2300);
    s = await st();
    ok('a moment’s stop is not the end', s.src.includes('/T1/'), s);
    await ev('window.__set(false)');
    s = await till((s) => s.src.startsWith('blob:') && s.t > 0.3);
    ok(
      'stopped on the TV: carries on here',
      s.src.startsWith('blob:') && plays.length === n + 1 && +plays.at(-1).start >= 5 && +plays.at(-1).start <= 12,
      [s, plays.map((p) => p.start)],
    );
    ok('and that address is ended', ends.includes('T1') && casts.length === 2, [ends, casts]);
  },
});

// The clip as HLS: its own pieces, each a part.
function asHls(b) {
  const top = [];
  for (let i = 0; i + 8 <= b.length;) {
    const l = b.readUInt32BE(i) || b.length - i;
    top.push([b.toString('latin1', i + 4, i + 8), i, l]);
    i += l;
  }
  const first = top.find((t) => t[0] === 'moof')[1],
    frags = [];
  for (const [t, i, l] of top) {
    if (t === 'moof') frags.push([i, l]);
    else if (t === 'mdat') frags.at(-1)[1] = i + l - frags.at(-1)[0];
  }
  const scale = {},
    starts = [];
  let id = 0,
    at = 0;
  const walk = (a, z) => {
    for (let i = a; i + 8 <= z;) {
      const l = b.readUInt32BE(i) || z - i,
        t = b.toString('latin1', i + 4, i + 8),
        v = b[i + 8];
      if (['moov', 'trak', 'mdia', 'moof', 'traf'].includes(t)) walk(i + 8, i + l);
      else if (t === 'tkhd') id = b.readUInt32BE(i + (v ? 28 : 20));
      else if (t === 'tfhd') id = b.readUInt32BE(i + 12);
      else if (t === 'mdhd') scale[id] = b.readUInt32BE(i + (v ? 28 : 20));
      else if (t === 'tfdt' && id === 1) at = (v ? Number(b.readBigUInt64BE(i + 12)) : b.readUInt32BE(i + 12)) / scale[1];
      i += l;
    }
  };
  walk(0, first);
  for (const [i] of frags) {
    walk(i, i + b.readUInt32BE(i));
    starts.push(at);
  }
  const out = [
    '#EXTM3U',
    '#EXT-X-VERSION:7',
    '#EXT-X-TARGETDURATION:12',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    `#EXT-X-MAP:URI="clip.mp4",BYTERANGE="${first}@0"`,
  ];
  frags.forEach(([i, l], n) =>
    out.push(
      `#EXTINF:${Math.max(0.1, (starts[n + 1] ?? starts[n] + 2) - starts[n]).toFixed(3)},`,
      `#EXT-X-BYTERANGE:${l}@${i}`,
      'clip.mp4',
    ),
  );
  return out.concat('#EXT-X-ENDLIST').join('\n') + '\n';
}
