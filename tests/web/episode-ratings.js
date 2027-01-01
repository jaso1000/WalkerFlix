// Ratings on an episode's page: its own from OMDb, else the show's.
const asks = [];
require('./lib')({
  port: 9478,
  size: [390, 844],
  h: (u, q, b, j) => {
    if (u.startsWith('/api/profiles/active')) return (j({ id: 'default' }), true);
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Jamie' }]), true);
    if (u.startsWith('/api/watch/')) return (j({ list: [], progress: {} }), true);
    if (/proxy.*omdb/.test(u)) {
      asks.push(b);
      return (
        j(/"Episode":"2"/.test(b) ? { Response: 'True', Rated: 'TV-MA', imdbRating: '9.2' } : { Response: 'False', Error: 'x' }),
        true
      );
    }
    if (/proxy.*tmdb/.test(u)) {
      if (/external_ids"/.test(b) && !/append/.test(b)) return (j({ imdb_id: 'tt7' }), true);
      if (/season\/1/.test(b))
        return (
          j({
            episodes: [2, 3].map((n) => ({
              id: n,
              name: 'Part ' + n,
              episode_number: n,
              season_number: 1,
              air_date: '2024-01-0' + n,
              runtime: 45,
              vote_average: 7.5,
              overview: 'x',
            })),
          }),
          true
        );
      if (/tv\/60/.test(b))
        return (
          j({
            id: 60,
            name: 'Harbour Show',
            first_air_date: '2024-01-01',
            genres: [],
            seasons: [],
            content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-14' }] },
            external_ids: { imdb_id: 'tt7' },
          }),
          true
        );
      return (j({ results: [], genres: [], logos: [] }), true);
    }
  },
  run: async ({ ev, click, see, shot, go, ok }) => {
    const open = async (p) => {
      await go(p, 2500);
      if (await ev(`document.body.innerText.includes('Who’s watching?')`)) {
        await click('Jamie', 1500);
        await go(p, 2500);
      }
    };
    await open('/discover/episode/60?s=1&e=2');
    const marks = () => ev(`[...document.querySelectorAll('[aria-label]')].map((x)=>x.getAttribute('aria-label')).filter((x)=>/^(Rated|IMDb|TMDB)/.test(x)).join(', ')`);
    ok('its own, each with its mark', (await marks()) === 'Rated TV-MA, IMDb 9.2, TMDB 7.5', await marks());
    await see('45m');
    await shot('epi');
    ok(
      'asked for that episode',
      asks.some((a) => /tt7/.test(a) && /"Season":"1"/.test(a)),
      asks,
    );
    await open('/discover/episode/60?s=1&e=3');
    ok('the show’s age rating, and no IMDb score', (await marks()) === 'Rated TV-14, TMDB 7.5', await marks());
  },
});
