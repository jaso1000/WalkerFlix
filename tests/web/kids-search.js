// Search finds people as well as titles. A kids profile: it leaves out what's rated above it, artwork and all, and who's only known for that,
// but not what a grown-up let through.
const day = '2020-01-01',
  now = Date.now(),
  C = { 50: 'G', 51: 'R', 52: 'PG', 53: 'R' },
  F = { 50: 'Boat Film', 51: 'Scary Clown', 52: 'Snow Queens', 53: 'Scary Doll' };
let kids = 'little',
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
  port: 9621,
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
            results: (JSON.parse(b).params.query === 'robin' ? [['Robin Vale', 5, 52], ['Robin Marsh', 6, 51], ['Robin Jim', 7]] : []).map(([name, id, film]) => ({
              id,
              name,
              media_type: 'person',
              ...(film ? { profile_path: `/face${id}.jpg`, known_for: [{ id: film, media_type: 'movie', title: F[film], genre_ids: [27] }] } : {}),
            })).concat(Object.keys(F).map((id) => ({
              id: +id,
              media_type: 'movie',
              title: F[id],
              release_date: day,
              poster_path: '/art' + id + '.jpg',
              genre_ids: [27],
            }))),
          }),
          true
        );
      return (j({ results: [], genres: [], logos: [] }), true);
    }
  },
  run: async ({ S, ev, see, shot, go, ok, zz, type, text, click }) => {
    const has = async (t) => ((await text()) ?? '').includes(t),
      art = () =>
        ev(
          `[...document.querySelectorAll('img')].map(i=>i.src).filter(s=>/art5/.test(s)).map(s=>s.match(/art(\\d+)/)[1]).sort().join()+[...document.querySelectorAll('*')].map(e=>getComputedStyle(e).backgroundImage).filter(s=>/art5[13]/.test(s)).join()`,
        );
    const search = async (words = 'a') => {
      await go('/', 2500);
      await ev(`document.querySelector('input').focus()`);
      await type(words);
      await see('Boat Film');
      await zz(1200);
    };
    await search();
    ok('neither R film', !(await has('Scary')), (await text()).slice(0, 300));
    ok('nor its artwork', !/5[13]/.test(await art()), await art());
    ok('the one let through is there', await has('Snow Queens'));
    await shot('kid76');
    await search('robin');
    ok('someone known for it', await has('Robin Vale'));
    ok('not who’s only known for the other', !(await has('Robin Marsh')), (await text()).slice(0, 300));
    await go('/discover/movie/52', 3000);
    await see('Snow Queens');
    ok('and opens', !(await has('isn’t available on a kids profile')));
    await go('/discover/movie/51', 3000);
    await see('This isn’t available on a kids profile.');
    lets = [];
    await search();
    ok('PG isn’t for little ones otherwise', !(await has('Snow Queens')));
    kids = undefined;
    await search();
    ok('a grown-up gets the lot', (await has('Scary Clown')) && (await has('Snow Queens')));
    await search('robin');
    const t = await text();
    ok('and everyone with a photo', t.includes('Robin Vale') && t.includes('Robin Marsh') && !t.includes('Robin Jim'), t.slice(0, 300));
    ok('a name: people above the titles', t.indexOf('People') > -1 && t.indexOf('People') < t.indexOf('Movies & TV Shows'), t.slice(0, 300));
    await shot('people');
    await click('Robin Vale', 1500);
    ok('opens them', (await ev('location.pathname')) === '/discover/person/5', await ev('location.pathname'));
  },
});
