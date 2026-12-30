// Hiding a title from the kids, and their profiles in Who's watching.
const mode = process.argv[2],
  day = '2020-01-01',
  now = Date.now();
let active = mode === 'kid' ? 'kid' : 'default';
const sent = [];
const profiles = [
  { id: 'default', name: 'Jamie' },
  { id: 'kid', name: 'Pip', kids: 'little' },
  { id: 'big', name: 'Max', kids: 'teens' },
];
const hid = { kid: [], big: [] };
const kids = () => profiles.filter((p) => p.kids).map((p) => ({ ...p, titles: hid[p.id] }));
const film = (id, t) => ({
  id,
  title: t,
  release_date: day,
  runtime: 90,
  genres: [{ id: 10751, name: 'Family' }],
  credits: { cast: [], crew: [] },
  external_ids: {},
  status: 'Released',
  release_dates: {
    results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'G', release_date: day + 'T00:00:00.000Z' }] }],
  },
  results: [],
});
const F = { 50: 'Boat Film', 51: 'Scary Clown', 52: 'Duck Film' };
require('./lib')({
  port: mode === 'kid' ? 9611 : 9613,
  size: [390, 844],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session') return (j({ state: 'authenticated', username: 'sam', role: 'admin' }), true);
    if (u === '/api/profiles/active') {
      if (q.method === 'PUT') active = JSON.parse(b).id;
      return (j({ id: active }), true);
    }
    if (u === '/api/profiles') return (j(profiles), true);
    if (u === '/api/lists/hidden') {
      if (q.method === 'PUT') {
        const x = JSON.parse(b);
        sent.push(x);
        hid[x.profileId] = hid[x.profileId].filter((t) => t.tmdbId !== x.item.tmdbId);
        if (x.hidden) hid[x.profileId].unshift(x.item);
      }
      return (j(kids()), true);
    }
    if (u.startsWith('/api/lists/access')) return (j({ profiles: [] }), true);
    if (u.startsWith('/api/watch/') && q.method === 'GET')
      return (
        setTimeout(
          () =>
            j({
              list: [{ tmdbId: 50, type: 'movie', title: 'Boat Film', poster: null, year: '2020', addedAt: now }],
              progress: {},
              ...(u.endsWith('/kid') ? { hidden: ['movie:51'] } : {}),
            }),
          mode === 'kid' ? 1200 : 0,
        ),
        true
      );
    if (u.startsWith('/api/keep')) return (j({ canChange: false, driveReady: true, title: null }), true);
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      const m = /^\/movie\/(\d+)$/.exec(p);
      if (m) return (j(film(+m[1], F[m[1]] ?? 'Other')), true);
      if (/release_dates/.test(p)) return (j(film(1, 'x').release_dates), true);
      return (
        j({
          results: Object.entries(F).map(([id, title]) => ({
            id: +id,
            media_type: 'movie',
            title,
            release_date: day,
            poster_path: '/p.jpg',
            genre_ids: [10751],
          })),
          genres: [],
          logos: [],
        }),
        true
      );
    }
  },
  run: async ({ S, ev, click, see, shot, go, ok, zz, text }) => {
    const has = async (t) => ((await text()) ?? '').includes(t);
    const path = () => ev('location.pathname');
    const open = async (p, who, ms = 2500) => {
      await go(p, ms);
      if (await has('Who’s watching?')) {
        await click(who, 1800);
        if (p !== '/' && (await path()) !== p) {
          await ev(`history.pushState({},'',${JSON.stringify(p)});dispatchEvent(new PopStateEvent('popstate',{state:{}}))`);
          await zz(ms);
        }
      }
    };
    if (mode === 'kid') {
      await open('/', 'Pip', 4000);
      await zz(1500);
      ok('others there', await has('Duck Film'), (await text()).slice(0, 400));
      ok('hidden one isn’t, even with a slow server', !(await has('Scary Clown')));
      await shot('new71-kid');
      await open('/discover/movie/51', 'Pip', 3500);
      await see('This isn’t available on a kids profile.');
      await open('/discover/movie/52', 'Pip', 3000);
      await see('Duck Film');
      ok('no hiding from a kids profile', !(await ev(`!!document.querySelector('[aria-label="More options"]')`)));
    } else {
      await open('/discover/movie/51', 'Jamie');
      await click('More options', 900);
      await see('Hide from kids');
      await shot('new71-more');
      await click('Hide from kids', 1200);
      await see('Hide Scary Clown from who?');
      await see('Little kids');
      await click('Pip', 1100);
      await see('Hidden. Tap to show it again');
      await shot('new71-who');
      ok('sent', sent[0]?.profileId === 'kid' && sent[0].hidden === true && sent[0].item.title === 'Scary Clown', sent);
      await click('Max', 1100);
      ok('both', hid.kid.length === 1 && hid.big.length === 1);
      await click('Cancel', 700);
      await open('/who?manage=1', 'Jamie');
      await click('Pip', 1000);
      await click('Kids settings', 900);
      await click('Hidden titles', 1200);
      await see('Hidden from Pip');
      await see('Scary Clown');
      await shot('new71-manage');
      await click('Scary Clown', 1200);
      ok('back', !hid.kid.length && hid.big.length === 1);
      await see('Nothing hidden');
    }
  },
});
