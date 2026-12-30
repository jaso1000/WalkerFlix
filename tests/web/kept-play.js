// Playing what's kept on the server.
const day = '2024-01-05',
  sent = [];
let on = false;
const T = (k) => ({
  key: k,
  type: k.split(':')[0],
  tmdbId: 200,
  title: 'Harbour Lights',
  quality: 1080,
  seasons: [1],
  all: false,
  ready: 2,
  waiting: 3,
  soon: 1,
  size: 5.4e9,
  items: [
    { key: 'a', season: 1, episode: 1, state: 'ready' },
    { key: 'c', season: 1, episode: 3, state: 'waiting', now: { step: 'copying', percent: 42, bps: 1 } },
  ],
});
require('./lib')({
  port: 9411,
  h: (u, q, b, j) => {
    if (u.startsWith('/api/keep')) {
      const k = u.slice(10);
      if (q.method !== 'GET') sent.push(q.method + ' ' + q.url.slice(10) + ' ' + b);
      if (q.method === 'PUT') {
        on = true;
        return (j(T(k)), true);
      }
      if (q.method === 'DELETE') {
        on = false;
        return (j({ ok: true }), true);
      }
      return (
        j(
          k
            ? { canChange: true, driveReady: true, title: on ? T(k) : null }
            : { ready: { movie: true, tv: false }, free: 89e9, size: 1.9e12, reserve: 2e10, titles: [T('tv:200')] },
        ),
        true
      );
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/season\/1/.test(p))
        return (
          j({
            episodes: [1, 2, 3].map((n) => ({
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
            poster_path: '/p.jpg',
            number_of_seasons: 1,
            seasons: [{ id: 1, season_number: 1, episode_count: 3, name: 'Season 1' }],
            genres: [],
            networks: [],
            production_companies: [],
            last_episode_to_air: { season_number: 1, episode_number: 3 },
          }),
          true
        );
      if (/external_ids/.test(p)) return (j({ tvdb_id: 5 }), true);
    }
  },
  run: async ({ ev, click, see, shot, go, ok, zz }) => {
    await go('/discover/tv/200', 2500);
    await click('More options', 900);
    await see('Keep on server');
    await click('Keep on server', 900);
    await see('Keep the whole show');
    await shot('kept-menu');
    await click('Keep Season 1', 900);
    ok(
      'season asked for',
      /^PUT tv:200 .*"seasons":\[1\]/.test(sent[0]) && sent[0].includes('"year":2024') && sent[0].includes('/p.jpg'),
      sent,
    );
    await click('More options', 900);
    await see('Saving S1 E3 · 42%');
    await click('Cancel', 700);
    ok('marked', await ev(`!!document.querySelector('[aria-label="On the server"]')`));
    await shot('kept-on');
    await click('More options', 900);
    await click('Kept on the server', 900);
    await click('Quality', 700);
    await see('Quality to keep');
    await click('4K', 700);
    ok('quality', sent.at(-1).includes('"quality":2160') && sent.at(-1).includes('"seasons":[1]'), sent.at(-1));
    await click('More options', 900);
    await click('Kept on the server', 900);
    await click('Stop keeping the show', 700);
    await click('Delete the files too', 800);
    ok('deleted with files', sent.at(-1).startsWith('DELETE tv:200?files=1'), sent.at(-1));
    await click('More options', 900);
    await see('Keep on server');
    await click('Cancel', 700);
    await go('/settings/kept');
    await see('TV folder');
    await see('Harbour Lights');
    await shot('kept-page');
  },
});
