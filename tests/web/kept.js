// Saved on the server: on a title's page, an episode's page, and Settings > Kept on Server.
const day = '2024-01-05',
  sent = [],
  ep = (s, e, name, o) => ({ key: `tv:200:${s}:${e}`, season: s, episode: e, name, ...o }),
  R = { state: 'ready', size: 2.1e9 };
const show = {
  key: 'tv:200',
  type: 'tv',
  tmdbId: 200,
  title: 'Harbour Lights',
  year: 2024,
  poster: '/p.jpg',
  quality: 1080,
  seasons: [1, 2],
  all: false,
  episodes: [],
  ready: 4,
  waiting: 2,
  soon: 1,
  size: 8.6e9,
  items: [
    ep(1, 1, 'Part 1', R),
    ep(1, 2, 'Part 2', R),
    ep(1, 3, 'Part 3', R),
    ep(2, 1, 'The Return', { state: 'ready', size: 2.3e9 }),
    ep(2, 2, 'Fog', { state: 'waiting', now: { step: 'copying', percent: 42, bps: 1 } }),
    ep(2, 3, 'Low Tide', { state: 'waiting', reason: 'Missing pieces', stopped: true }),
    ep(2, 4, 'Beacon', { state: 'soon' }),
  ],
};
const film = (id, title, o) => ({
  key: 'movie:' + id,
  type: 'movie',
  tmdbId: id,
  title,
  year: 2023,
  poster: '/p.jpg',
  quality: 1080,
  seasons: [],
  all: false,
  episodes: [],
  ready: 0,
  waiting: 0,
  soon: 0,
  size: 0,
  ...o,
});
const films = [
  film(3, 'Another Film', { quality: 2160, ready: 1, size: 18.2e9, items: [{ key: 'movie:3', state: 'ready', size: 18.2e9 }] }),
  film(4, 'Some Film', {
    waiting: 1,
    items: [{ key: 'movie:4', state: 'waiting', now: { step: 'copying', percent: 64, bps: 1 } }],
  }),
];
const all = [films[0], show, films[1]];
const size = process.argv[2] === 'phone' ? [390, 1100] : [1280, 1000],
  P = process.argv[2] ?? 'wide';
require('./lib')({
  port: P === 'phone' ? 9661 : 9662,
  size,
  h: (u, q, b, j) => {
    if (u.startsWith('/api/keep')) {
      const k = u.slice(10);
      if (q.method !== 'GET') {
        sent.push(q.method + ' ' + q.url.slice(10) + ' ' + b);
        return (j({ ok: true }), true);
      }
      return (
        j(
          k
            ? { canChange: true, driveReady: true, title: all.find((t) => t.key === k) ?? null }
            : { ready: { movie: true, tv: true }, free: 89e9, size: 1.9e12, reserve: 2e10, titles: all },
        ),
        true
      );
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      const m = /season\/(\d)/.exec(p);
      if (m)
        return (
          j({
            episodes: [1, 2, 3].map((n) => ({
              id: n,
              name: 'Part ' + n,
              episode_number: n,
              season_number: +m[1],
              air_date: day,
              runtime: 45,
              overview: 'Something happens.',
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
            poster_path: '/p.jpg',
            number_of_seasons: 2,
            seasons: [1, 2].map((n) => ({ id: n, season_number: n, episode_count: 3, name: 'Season ' + n })),
            genres: [],
            networks: [],
            production_companies: [],
            last_episode_to_air: { season_number: 2, episode_number: 3 },
          }),
          true
        );
      const f = /^\/movie\/([345])$/.exec(p);
      if (f)
        return (
          j({
            id: +f[1],
            title: ['Another Film', 'Some Film', 'Not Kept'][f[1] - 3],
            release_date: '2020-01-01',
            poster_path: '/p.jpg',
            runtime: 100,
            genres: [],
            production_companies: [],
            credits: { cast: [], crew: [] },
            external_ids: {},
          }),
          true
        );
    }
  },
  run: async ({ ev, click, see, shot, go, ok, zz, text }) => {
    await go('/discover/movie/3', 2500);
    await see('Saved on the server');
    await see('17.0 GB');
    await shot('k81-movie-' + P);
    await click('Saved on the server', 900);
    await see('Choose a different release');
    await click('Cancel', 600);
    await go('/discover/movie/4', 2000);
    await see('Saving to the server · 64%');
    await go('/discover/movie/5', 2000);
    ok('not kept: nothing said', !/on the server|to the server/i.test(await text()), await text());
    await go('/discover/tv/200', 2500);
    await see('4 of 6 episodes saved on the server');
    await see('Seasons 1, 2');
    await see('Saving S2 E2 · 42%');
    ok('episodes say so', (await text()).includes('Saved ·'), await text());
    await shot('k81-show-' + P);
    await go('/discover/episode/200?s=1&e=2', 2200);
    await see('Saved on the server');
    await shot('k81-ep-' + P);
    await go('/settings/kept', 2000);
    await see('Saving stops when');
    await see('25.0 GB kept here');
    await see('3 TITLES');
    await shot('k81-list-' + P);
    ok('closed to begin with', !(await text()).includes('Season 1'));
    await click('Harbour Lights', 600);
    await see('3 of 3 saved · 5.9 GB');
    await see('1 of 3 saved · 2.1 GB · 1 still to come');
    await click('Season 2', 600);
    await see('2. Fog');
    await see('Missing pieces. Choose another.');
    await see('Saves when it comes out');
    await shot('k81-open-' + P);
    const opt = (l) => ev(`document.querySelector('[aria-label="Options for ${l}"]').click()`);
    await opt('Harbour Lights Season 2');
    await zz(900);
    ok('the season stayed open', (await text()).includes('2. Fog'));
    await see('Choose a release for Season 2');
    await click('Stop keeping Season 2', 900);
    await see('Stop keeping Harbour Lights Season 2?');
    await shot('k81-stop-' + P);
    await click('Delete the files too', 900);
    ok('one season, with files', sent.at(-1)?.startsWith('DELETE tv:200?files=1&season=2 '), sent);
    await opt('Harbour Lights S2 E3');
    await zz(900);
    await see('Let WalkerFlix choose');
    await click('Cancel', 600);
    await ev(
      `[...document.querySelectorAll('[role=button]')].filter(e=>e.textContent.trim()==='Movies').find(e=>e.parentElement.textContent==='AllMoviesTV Shows').click()`,
    );
    await zz(500);
    ok('only movies', !(await text()).includes('Harbour Lights') && (await text()).includes('Some Film'));
    await click('Another Film', 1800);
    ok('opens its page', (await ev('location.pathname')) === '/discover/movie/3', await ev('location.pathname'));
  },
});
