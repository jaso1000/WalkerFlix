// Letting a kids profile have a title above its rating.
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
  port: 9623,
  size: [390, 844],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session') return (j({ state: 'authenticated', username: 'sam', role: 'admin' }), true);
    if (u === '/api/profiles/active') {
      if (q.method === 'PUT') active = JSON.parse(b).id;
      return (j({ id: active }), true);
    }
    if (u === '/api/profiles') return (j(profiles), true);
    if (u === '/api/lists/allow') {
      sent.push(JSON.parse(b));
      return (j({ count: 12 }), true);
    }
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
    await open('/who?manage=1', 'Jamie', 2500);
    await click('Pip', 1100);
    await shot('edit78');
    await click('Kids settings', 900);
    await see('Even what’s rated above them');
    await shot('allow77-edit');
    await click('Allow everything on their list', 900);
    await see('Allow everything on Pip’s list?');
    ok('asks first', !sent.length);
    await shot('allow77-ask');
    await click('Allow it all', 1200);
    await see('all 12 titles');
    ok('for that one', sent.length === 1 && sent[0].profileId === 'kid', sent);
    await shot('allow78-done');
    await open('/who?manage=1', 'Jamie', 2500);
    await click('Pip', 1100);
    await click('Quality on this device', 900);
    await see('Pip on this device');
    await click('Highest resolution', 900);
    await click('720p', 1200);
    await see('720p');
    await click('Bitrate limit', 900);
    await click('5 Mbps (720p, mobile data)', 1200);
    await see('5 Mbps');
    await shot('kidlimits78');
    ok(
      'kept here',
      (await ev(`localStorage.getItem('walkerflix_device_limits_kid')`)) === '{"maxHeight":720,"maxMbps":5}',
      await ev(`JSON.stringify(localStorage)`),
    );
    await click('Bitrate limit', 900);
    await click('Same as their other devices', 1200);
    ok('and let go', (await ev(`localStorage.getItem('walkerflix_device_limits_kid')`)) === '{"maxHeight":720}');
  },
});
