// Home in the nav bar empties the search.
const day = '2020-01-01',
  now = Date.now(),
  C = { 50: 'G', 51: 'R', 52: 'PG', 53: 'R' },
  F = { 50: 'Boat Film', 51: 'Scary Clown', 52: 'Snow Queens', 53: 'Scary Doll' };
let kids,
  lets = ['movie:52'];
const film = (id) => ({
  id,
  title: F[id],
  release_date: day,
  runtime: 90,
  poster_path: '/art' + id + '.jpg',
  genres: [{ id: 27, name: 'Horror' }],
  credits: { cast: [], crew: [] },
  external_ids: {},
  status: 'Released',
  results: [],
});
const certs = (id) => ({
  results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, certification: C[id], release_date: day + 'T00:00:00.000Z' }] }],
});
require('./lib')({
  port: 9626,
  size: [390, 844],
  h: (u, q, b, j) => {
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Pip', ...(kids ? { kids } : {}) }]), true);
    if (u.startsWith('/api/watch/') && q.method === 'GET') return (j({ list: [], progress: {}, allowed: lets }), true);
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path,
        m = /^\/movie\/(\d+)$/.exec(p),
        c = /^\/movie\/(\d+)\/release_dates/.exec(p);
      if (c) return (j(certs(c[1])), true);
      if (m) return (j({ ...film(+m[1]), release_dates: certs(m[1]) }), true);
      if (p === '/search/multi')
        return (
          j({
            results: Object.keys(F).map((id) => ({
              id: +id,
              media_type: 'movie',
              title: F[id],
              release_date: day,
              poster_path: '/art' + id + '.jpg',
              genre_ids: [27],
            })),
          }),
          true
        );
      return (j({ results: [], genres: [], logos: [] }), true);
    }
  },
  run: async ({ S, ev, see, shot, go, ok, zz, type, click }) => {
    const box = () => ev(`document.querySelector('input')?.value`),
      film = () => ev(`location.pathname`);
    const home = async () => {
      for (const type of ['mousePressed', 'mouseReleased'])
        await S('Input.dispatchMouseEvent', { type, x: 52, y: 797, button: 'left', clickCount: 1 });
      return true;
    };
    const search = async () => {
      await go('/', 2500);
      await ev(`document.querySelector('input').focus()`);
      await type('a');
      await see('Boat Film');
    };
    await search();
    ok('found Home', await home());
    await zz(700);
    ok('cleared on Home', (await box()) === '', await box());
    await shot('home78');
    await search();
    await click('Boat Film', 2500);
    ok('a title from it', (await film()) === '/discover/movie/50', await film());
    await ev('history.back()');
    await zz(1200);
    ok('Back keeps it', (await box()) === 'a', await box());
    await click('Boat Film', 2500);
    await home();
    await zz(1500);
    ok('cleared from a title', (await film()) === '/library' && (await box()) === '', [await film(), await box()]);
  },
});
