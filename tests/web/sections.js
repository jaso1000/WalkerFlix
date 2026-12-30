// The settings pages and what's on each.
const mode = process.argv[2],
  day = '2024-01-05',
  sent = [];
let lock = null,
  active = 'default',
  title = null;
const now = Date.now();
const profiles = [
  { id: 'default', name: 'Jamie' },
  { id: 'kid', name: 'Pip', kids: 'little', listOnly: mode === 'kid' || undefined },
  { id: 'big', name: 'Max', kids: 'teens' },
];
const mine = [
  { tmdbId: 200, type: 'tv', title: 'Harbour Lights', poster: null, year: '2024', addedAt: now },
  { tmdbId: 50, type: 'movie', title: 'Boat Film', poster: null, year: '2020', addedAt: now - 5 },
];
let saved = null;
const T = () =>
  title && {
    key: 'tv:200',
    type: 'tv',
    tmdbId: 200,
    title: 'Harbour Lights',
    quality: 1080,
    seasons: [],
    all: false,
    episodes: ['1:2'],
    ready: 0,
    waiting: 1,
    soon: 0,
    size: 0,
    items: [{ key: 'tv:200:1:2', season: 1, episode: 2, state: 'waiting', ...title }],
  };
const show = {
  id: 200,
  name: 'Harbour Lights',
  first_air_date: day,
  poster_path: '/p.jpg',
  number_of_seasons: 2,
  seasons: [1, 2].map((n) => ({ id: n, season_number: n, episode_count: 3, name: 'Season ' + n, air_date: day })),
  genres: [{ id: 10751, name: 'Family' }],
  networks: [],
  production_companies: [],
  last_episode_to_air: { season_number: 2, episode_number: 3 },
  content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-G' }] },
  external_ids: { imdb_id: 'tt7', tvdb_id: 5 },
};
const film = (id, t) => ({
  id,
  title: t,
  release_date: '2020-01-01',
  runtime: 90,
  genres: [{ id: 10751, name: 'Family' }],
  credits: { cast: [], crew: [] },
  external_ids: {},
  status: 'Released',
  release_dates: {
    results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'G', release_date: '2020-01-01T00:00:00.000Z' }] }],
  },
  results: [],
});
const rel = (n, s, o = {}) => ({
  release: { service: 'indexer1', indexerName: 'x', title: n, size: s, link: 'l' + n, guid: n, pubDate: now - 9e8 },
  problems: [],
  notes: [],
  mbps: 9,
  tags: [],
  ...o,
});
require('./lib')({
  port: { choose: 9601, epi: 9603, lock: 9605, kid: 9607, sect: 9615, wide: 9609 }[mode],
  size: mode === 'wide' ? [1360, 800] : [390, 844],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session')
      return (
        j({
          state: 'authenticated',
          username: 'sam',
          role: lock ? 'user' : 'admin',
          ...(lock ? { shared: true, limits: {}, lock: { id: lock, name: 'Pip' } } : {}),
        }),
        true
      );
    if (u === '/api/auth/lock') {
      lock = JSON.parse(b).profileId;
      sent.push('lock ' + lock);
      return (j({ ok: true }), true);
    }
    if (u === '/api/auth/unlock') {
      const p = JSON.parse(b).password;
      sent.push('unlock');
      if (p !== 'right') return (j({ error: 'That password isn’t right.' }, 403), true);
      lock = null;
      return (j({ ok: true }), true);
    }
    if (u === '/api/profiles/active') {
      if (q.method === 'PUT') active = JSON.parse(b).id;
      return (j({ id: lock ?? active }), true);
    }
    if (u === '/api/profiles') {
      if (q.method === 'PUT') {
        saved = JSON.parse(b);
        return (j({ ok: true }), true);
      }
      return (j(lock ? profiles.filter((p) => p.id === lock) : (saved ?? profiles)), true);
    }
    if (u.startsWith('/api/watch/') && q.method === 'GET')
      return (
        j({
          list: mine,
          progress: {
            'tv:200:1:1': {
              tmdbId: 200,
              type: 'tv',
              title: 'Harbour Lights',
              season: 1,
              episode: 1,
              position: 600,
              duration: 2700,
              watched: false,
              updatedAt: now,
            },
            'movie:51': {
              tmdbId: 51,
              type: 'movie',
              title: 'Hidden Film',
              position: 600,
              duration: 5400,
              watched: false,
              updatedAt: now - 9,
            },
          },
        }),
        true
      );
    if (u.startsWith('/api/lists/access')) return (j({ profiles: ['default'] }), true);
    if (u.startsWith('/api/keep')) {
      if (q.method !== 'GET') sent.push(q.method + ' ' + q.url.slice(10) + ' ' + b);
      if (u.endsWith('/releases'))
        return (
          j({
            errors: [],
            releases:
              JSON.parse(b).episode === undefined
                ? [rel('Harbour.Lights.S01.1080p.WEB-DL.H.264-PACK', 9e9)]
                : [
                    rel('Harbour.Lights.S01E02.2160p.WEB-DL.HEVC-BIG', 9e9),
                    rel('Harbour.Lights.S01E02.1080p.WEB-DL.H.264-OK', 2e9),
                  ],
          }),
          true
        );
      if (u.endsWith('/choose')) {
        const x = JSON.parse(b);
        title = x.release ? { release: x.release.title } : {};
        return (j(T()), true);
      }
      if (q.method === 'DELETE') {
        title = null;
        return (j({ ok: true }), true);
      }
      return (
        j(
          u === '/api/keep'
            ? { ready: { movie: true, tv: true }, free: 8e10, size: 1e12, reserve: 1e10, titles: [] }
            : { canChange: active === 'default' && !lock, driveReady: true, title: T() },
        ),
        true
      );
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      const s = /^\/tv\/200\/season\/(\d)/.exec(p);
      if (s)
        return (
          j({
            episodes: [1, 2, 3].map((n) => ({
              id: +s[1] * 10 + n,
              name: 'Part ' + s[1] + n,
              episode_number: n,
              season_number: +s[1],
              air_date: day,
              runtime: 45,
              overview: 'x',
              vote_average: 7.5,
            })),
          }),
          true
        );
      if (/^\/tv\/200$/.test(p)) return (j(show), true);
      if (/content_ratings/.test(p)) return (j(show.content_ratings), true);
      if (/release_dates/.test(p)) return (j(film(1, 'x').release_dates), true);
      if (/external_ids/.test(p)) return (j({ tvdb_id: 5, imdb_id: 'tt7' }), true);
      if (/^\/movie\/50$/.test(p)) return (j(film(50, 'Boat Film')), true);
      if (/^\/movie\/51$/.test(p)) return (j(film(51, 'Hidden Film')), true);
      if (/^\/tv\/\d+$/.test(p)) return (j({ ...show, id: 999, name: 'Other' }), true);
      return (
        j({
          results: [
            {
              id: 51,
              media_type: 'movie',
              title: 'Hidden Film',
              release_date: '2020-01-01',
              poster_path: null,
              genre_ids: [10751],
            },
          ],
          genres: [],
          logos: [],
        }),
        true
      );
    }
  },
  run: async ({ S, ev, click, see, shot, go, ok, zz, type, text }) => {
    const has = async (t) => ((await text()) ?? '').includes(t);
    const MORE = await (async () => 'More')();
    const path = () => ev('location.pathname+location.search');
    const open = async (p, who = 'Jamie', ms = 2300) => {
      await go(p, ms);
      if (await has('Who’s watching?')) {
        await click(who, 1500);
        if (p !== '/' && (await path()) !== p) {
          await ev(`history.pushState({},'',${JSON.stringify(p)});dispatchEvent(new PopStateEvent('popstate',{state:{}}))`);
          await zz(ms);
        }
      }
    };
    if (mode === 'choose') {
      await open('/discover/episode/200?s=1&e=2');
      await click('Keep on server', 900);
      await see('Keep this episode');
      await shot('new69-keep-one');
      await click('Choose a release to keep', 2000);
      await see('Tap the one to save on the server.');
      ok('nothing about this device', !(await has('Best for this device')));
      await shot('new69-choose');
      await click('Harbour.Lights.S01E02.2160p.WEB-DL.HEVC-BIG', 2000);
      const c = sent.find((x) => x.includes('/choose'));
      ok(
        'saved as chosen',
        c && c.includes('BIG') && c.includes('"season":1') && c.includes('"episode":2') && c.includes('Harbour Lights'),
        sent,
      );
      ok('back on the episode', (await path()).startsWith('/discover/episode/200'), await path());
      ok('nothing played', !sent.some((x) => /start/.test(x)));
      title = { release: 'X-BIG', reason: 'Missing pieces', stopped: true };
      await open('/discover/episode/200?s=1&e=2');
      await click('Kept on the server', 900);
      await see('Let WalkerFlix choose');
      await see('Choose a different release');
      await see('Now: X-BIG');
      await shot('new69-stopped');
      await click('Let WalkerFlix choose', 900);
      ok('handed back', !sent.at(-1).includes('"release"') && sent.at(-1).includes('/choose'), sent.at(-1));
      await click('Kept on the server', 900);
      await click('Stop keeping it', 800);
      await shot('new69-stop');
      await click('Delete the files too', 900);
      ok(
        'only that episode',
        /^DELETE tv:200\?/.test(sent.at(-1)) && /season=1/.test(sent.at(-1)) && /episode=2/.test(sent.at(-1)),
        sent.at(-1),
      );
      await open('/discover/tv/200');
      await click('More options', 900);
      await click('Keep on server', 900);
      await click('Choose a release for Season 1', 2000);
      await see('S01.1080p.WEB-DL.H.264-PACK');
      await shot('new69-pack');
      await click('Harbour.Lights.S01.1080p.WEB-DL.H.264-PACK', 1800);
      ok(
        'season chosen',
        sent.at(-1).includes('PACK') && sent.at(-1).includes('"season":1') && !sent.at(-1).includes('"episode"'),
        sent.at(-1),
      );
      ok('back on the show', (await path()).startsWith('/discover/tv/200'), await path());
    }
    if (mode === 'epi' || mode === 'wide') {
      await open('/discover/episode/200?s=2&e=3');
      await shot('new69-' + mode);
      ok('no My List on an episode', !(await has('My List')));
      await see('Part 23');
      const wide = await ev('document.documentElement.scrollWidth<=innerWidth');
      ok('fits across', wide);
      await click('Go to Season 2', 2200);
      ok('opens that season', (await path()) === '/discover/tv/200?season=2', await path());
      await see('Part 21');
      await shot('new69-season-' + mode);
      await ev('history.back()');
      await zz(1500);
      ok('back to the episode', (await path()).startsWith('/discover/episode/200'), await path());
      await click('Go to Season 2', 1500);
      ok('it’s on the show', (await ev(`!!document.querySelector('[aria-label="My List"]')`)) || (await has('My List')));
    }
    if (mode === 'lock') {
      await open('/settings');
      await click('Lock this device to a profile', 900);
      await see('Lock this device to who?');
      await shot('new69-lock-who');
      await click('Pip', 1100);
      await see('Lock to Pip?');
      await shot('new69-lock-ask');
      await click('Lock this device', 3000);
      ok('locked', lock === 'kid', sent);
      await zz(1500);
      ok('straight in', !(await has('Who’s watching?')) && (await path()) === '/library', [
        await path(),
        (await text()).slice(0, 200),
      ]);
      await shot('new69-locked');
      for (const p of ['/settings', '/infinidysk', '/settings/kept']) {
        await go(p, 2200);
        ok('no ' + p, !(await path()).startsWith(p), await path());
      }
      await go('/', 2500);
      ok('still Pip after reopening', !(await has('Who’s watching?')));
      await click(MORE, 900);
      await shot('new69-locked-menu');
      ok('no way out in the menu', !(await has('Switch')) && !(await has('Log Out')) && !(await has('Settings')));
      await click('Locked to Pip', 900);
      await see('Unlock this device');
      await ev(`document.querySelector('input[type=password]').focus()`);
      await type('wrong');
      await click('Unlock', 1300);
      await see('That password isn’t right.');
      await shot('new69-wrong');
      ok('still locked', lock === 'kid');
      await click('OK', 700);
      await click(MORE, 900);
      await click('Locked to Pip', 900);
      await ev(`document.querySelector('input[type=password]').focus()`);
      await type('right');
      await click('Unlock', 3000);
      ok('unlocked', lock === null);
      await see('Who’s watching?');
    }
    if (mode === 'kid') {
      active = 'kid';
      await open('/', 'Pip');
      await see('Harbour Lights');
      await see('Boat Film');
      ok('not what isn’t listed', !(await has('Hidden Film')));
      ok(
        'no search',
        !(await ev(`[...document.querySelectorAll('input')].some(i=>/movies & tv/i.test(i.placeholder))`)),
        await ev(`[...document.querySelectorAll('input')].map(i=>i.placeholder).join('|')`),
      );
      await shot('new69-kid');
      await open('/discover/tv/200', 'Pip');
      await see('Harbour Lights');
      ok('no My List button', !(await ev(`!!document.querySelector('[aria-label="My List"]')`)));
      await shot('new69-kid-show');
      await open('/discover/movie/51', 'Pip', 3000);
      await see('This isn’t on your list');
      await shot('new69-kid-no');
      await open('/franchises', 'Pip');
      ok('no franchises', !(await path()).startsWith('/franchises'), await path());
      mine.length = 0;
      await open('/', 'Pip');
      await see('Ask a grown-up to add something');
      await shot('new69-kid-empty');
      active = 'default';
      saved = null;
      profiles[1].listOnly = undefined;
      await open('/settings', 'Jamie');
      console.log(
        '   rows:',
        ((await text()) ?? '')
          .split('\n')
          .filter((x) => /rofile/.test(x))
          .join(' | '),
      );
    }
    if (mode === 'sect') {
      await open('/who?manage=1', 'Jamie', 2500);
      await click('Pip', 1100);
      await click('Kids settings', 900);
      await see('Franchises');
      await shot('new74-edit');
      await click('Spin', 900);
      await see('Spin for Pip');
      await shot('new74-spin');
      await click('Remove it', 1500);
      ok('saved', JSON.stringify(saved).includes('"noSpin":true') && !JSON.stringify(saved).includes('noFranchises'), saved);
      saved = null;
      active = 'kid';
      Object.assign(profiles[1], { noSpin: true, noFranchises: true });
      await go('/', 2500);
      await zz(1000);
      if (await has('Who’s watching?')) await click('Pip', 1500);
      await click(MORE, 900).catch?.(() => {});
      await shot('new74-kid');
      ok('neither in the menu', !(await has('Spin')) && !(await has('Franchises')), (await text()).slice(0, 300));
      for (const p of ['/spin', '/franchises']) {
        await open(p, 'Pip');
        ok('no ' + p, !(await path()).startsWith(p), await path());
      }
      delete profiles[1].noSpin;
      await open('/spin', 'Pip');
      ok('Spin is back', (await path()).startsWith('/spin'), await path());
    }
  },
});
