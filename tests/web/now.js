// Watching now, on the stats page.
const now = Date.now();
let asked = 0,
  st = 'playing',
  pos = 1500,
  ended = false,
  details = true;
const v = (k, who, id) => ({
  key: k,
  who,
  type: id % 2 ? 'movie' : 'tv',
  id,
  title: id % 2 ? 'Quiet Harbour' : 'Northern Lights',
  ...(id % 2 ? {} : { season: 2, episode: 4 }),
  poster: null,
  start: now - 16e5,
  end: now,
  played: 900,
  percent: 28,
  finished: false,
  device: 'TV app - Sony BRAVIA 4K',
  away: false,
  quality: '4K',
  position: pos,
  duration: 5400,
  state: st,
  ...(details
    ? {
        details: [
          [
            'File',
            'Northern.Lights.S02E04.2160p.WEB-DL.DDP5.1.Atmos.DV.HDR.H.265-GRP-with-a-very-long-unbroken-name-to-wrap.mkv',
          ],
          ['Bit rate', '24.6 Mbit/s'],
          ['Downloading', '31.2 Mbit/s now'],
          ['Server sending', '18.0 Mbit/s now · 20.1 Mbit/s average · 1.20 GB so far'],
          ['Buffered ahead', `${50 + asked} s`],
        ],
      }
    : {}),
});
const all = () => (ended ? [] : [v('a|1', 'Robin', 2), v('b|2', 'Sam', 3)]);
const S0 = () => ({
  now: all(),
  people: [],
  dates: [],
  total: { plays: 1, seconds: 60, away: 0 },
  movies: [],
  shows: [],
  active: [],
  devices: [],
  peak: { streams: 1, at: now },
  daily: Array(30).fill(0),
  weekday: Array(7).fill(0),
  hour: Array(24).fill(0),
  history: [],
  more: false,
  storage: { viewings: 1, bytes: 100, max: 0, since: now },
});
require('./lib.js')({
  port: 9471,
  size: [420, 1100],
  h: (u, q, b, j) => {
    if (u === '/api/stats/access') return (j({ profiles: ['default'] }), true);
    if (u === '/api/stats/now') return (asked++, j({ now: all() }), true);
    if (u === '/api/stats') return (j(S0()), true);
  },
  run: async ({ text, click, see, shot, go, ok, zz, view, ev }) => {
    await go('/stats', 3000);
    await see('WATCHING NOW');
    ok('closed: no details, not asking', !(await text()).includes('Bit rate') && asked === 0);
    const card = 'Northern Lights, Robin. Playback details',
      label = await ev(
        `[...document.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label')).filter(x=>x.includes('Playback details')).join('|')`,
      );
    console.log('labels', label);
    const first = label.split('|')[0];
    await click(first, 1200);
    await see('24.6 Mbit/s');
    ok('only one open', (await text()).split('24.6 Mbit/s').length === 2);
    await shot('now-phone');
    ok('fits the width', await ev('document.documentElement.scrollWidth<=innerWidth'));
    const a = asked;
    pos = 1800;
    st = 'paused';
    await zz(3500);
    ok('keeps asking', asked > a, asked);
    await see('Paused · 30m of');
    await see(`${50 + asked - 1}`.slice(0, 1));
    details = false;
    await zz(3300);
    await see('No details from this player yet');
    details = true;
    await zz(3200);
    await click(first, 600);
    const c = asked;
    await zz(3500);
    ok('closed: stops asking', asked <= c + 1, [c, asked]);
    ok('hidden again', !(await text()).includes('24.6 Mbit/s'));
    await view(1500, 1000);
    await zz(500);
    await click(first, 900);
    await shot('now-desk');
    await click('Open the show', 1500);
    ok('opens the title', /tv\/2|title/.test(await ev('location.pathname')), await ev('location.pathname'));
    await go('/stats', 2500);
    await click(first, 900);
    ended = true;
    await zz(3500);
    ok('ended: gone', !(await text()).includes('24.6 Mbit/s'));
  },
});
