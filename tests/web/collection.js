// A film that's part of a collection says so, and it opens as a franchise does. What a film cost and took is with its details.
// Kids profiles: only when something in it suits them, and not when they go without Franchises.
const F = { 60: 'Thunder', 61: 'Thunder Again', 62: 'Thunder: The Last Storm' };
let me = {},
  rating = 'PG-13',
  asked = 0;
const film = (id) => ({ id, title: F[id] ?? 'On Its Own', release_date: '2020-01-01', runtime: 90, genres: [], external_ids: {}, status: 'Released', results: [] });
require('./lib')({
  port: 9831,
  size: [390, 844],
  h: (u, q, b, j) => {
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Pip', ...me }]), true);
    if (u.startsWith('/api/watch/') && q.method === 'GET')
      return (j({ list: [], progress: { 'movie:60': { type: 'movie', tmdbId: 60, title: F[60], position: 0, duration: 5400, watched: true, updatedAt: Date.now() } } }), true);
    if (u.startsWith('/api/franchises/')) {
      asked++;
      const ids = u.endsWith('/collection/7') ? Object.keys(F) : [];
      const titles = Object.fromEntries(ids.map((id) => [`movie:${id}`, { type: 'movie', id: +id, title: F[id], year: 2011, certs: { US: [rating] } }]));
      const items = ids.map((id) => ({ key: `movie:${id}`, state: id === '62' ? 'soon' : 'out', ...(id === '62' ? { date: '2099-05-01' } : {}) }));
      const orders = [{ id: 'release', name: 'Release order', about: 'Two brothers and a hammer.', chapters: [{ name: 'In release order', items }] }];
      return (j({ titles, franchises: ids.length ? [{ id: 'collection-7', name: 'Thunder Collection', shelf: 'Collections', color: '#13C4CC', line: '3 films', art: '/b.jpg', orders }] : [] }), true);
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path,
        m = /^\/movie\/(\d+)$/.exec(p);
      if (/release_dates$/.test(p)) return (j({ results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'PG', release_date: '2020-01-01T00:00:00.000Z' }] }] }), true);
      if (!m) return (j({ results: [], genres: [], logos: [] }), true);
      const in7 = { belongs_to_collection: { id: 7, name: 'Thunder Collection' }, budget: 1_500_000, revenue: 1_349_926_083 };
      return (j({ ...film(+m[1]), ...(F[m[1]] ? in7 : { belongs_to_collection: null, budget: 0, revenue: 12 }) }), true);
    }
  },
  run: async ({ ev, see, shot, go, ok, zz, text, click }) => {
    const has = async (t) => ((await text()) ?? '').includes(t);
    await go('/discover/movie/60', 3000);
    await see('Part of the Thunder Collection');
    ok('how far through it', await has('3 films · 1 of 2 watched'), (await text()).slice(-600));
    ok('what it cost and took', (await has('US$1.5M')) && (await has('US$1.35B')), (await text()).slice(-600));
    await ev(`[...document.querySelectorAll('[role=button]')].find(e=>/^Part of/.test(e.ariaLabel)).scrollIntoView({block:'center'})`);
    await zz(500);
    await shot('collection-banner');
    await click('Part of the Thunder Collection', 2500);
    ok('opens', (await ev('location.pathname')) === '/franchises/collection-7', await ev('location.pathname'));
    ok('its story and its films', (await has('Two brothers and a hammer.')) && (await has(F[61])) && (await has(F[62])), (await text()).slice(0, 600));
    await shot('collection');
    await go('/discover/movie/90', 3000);
    ok('a film on its own says nothing of it, nor of money', !(await has('Part of the')) && !(await has('Budget')) && !(await has('Box Office')));
    await go('/franchises/collection-8', 2500);
    ok('one that isn’t there', await has('This collection isn’t here.'), (await text()).slice(0, 300));
    me = { kids: 'older' };
    rating = 'PG';
    await go('/discover/movie/60', 3000);
    ok('a kids profile, when it suits them', await has('Part of the Thunder Collection'), (await text()).slice(-400));
    rating = 'R';
    await go('/discover/movie/60', 3000);
    ok('not when nothing in it does', (await has('Thunder')) && !(await has('Part of the')));
    me = { kids: 'older', noFranchises: true };
    rating = 'PG';
    asked = 0;
    await go('/discover/movie/60', 3000);
    ok('nor when they go without Franchises', (await has('Thunder')) && !(await has('Part of the')) && !asked, asked);
  },
});
