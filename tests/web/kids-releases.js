// Choose release in a kids profile.
let kids = true;
const eps = [1, 2].map((n) => ({
  id: n,
  name: 'Part ' + n,
  season_number: 1,
  episode_number: n,
  air_date: '2024-01-0' + n,
  overview: 'x',
  crew: [],
  guest_stars: [],
}));
require('./lib')({
  port: 9491,
  h: (u, q, b, j) => {
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Jamie', ...(kids ? { kids: 'older' } : {}) }]), true);
    if (/\/releases$/.test(u) && u.startsWith('/api/play')) return (j({ errors: [], releases: [] }), true);
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/\/movie\/4\/release_dates/.test(p))
        return (
          j({ results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'G', type: 4, release_date: '2020-01-01' }] }] }),
          true
        );
      if (/\/tv\/5\/content_ratings/.test(p)) return (j({ results: [{ iso_3166_1: 'US', rating: 'TV-G' }] }), true);
      if (/season\/1/.test(p)) return (j({ episodes: eps }), true);
      if (/^\/tv\/5/.test(p) || /\/tv\/5\b/.test(p))
        return (
          j({
            id: 5,
            name: 'Some Show',
            seasons: [{ id: 1, season_number: 1, episode_count: 2, name: 'Season 1', air_date: '2024-01-01' }],
            first_air_date: '2024-01-01',
            overview: 'x',
            genres: [],
            credits: { cast: [], crew: [] },
            content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-G' }] },
            external_ids: {},
            results: [],
          }),
          true
        );
      if (/\/movie\/4\b/.test(p))
        return (
          j({
            id: 4,
            title: 'Some Film',
            release_date: '2020-01-01',
            overview: 'x',
            genres: [],
            runtime: 90,
            credits: { cast: [], crew: [] },
            release_dates: {
              results: [{ iso_3166_1: 'US', release_dates: [{ certification: 'G', type: 4, release_date: '2020-01-01' }] }],
            },
            external_ids: {},
            results: [],
          }),
          true
        );
    }
  },
  run: async ({ S, ev, text, see, shot, go, ok, zz, click }) => {
    const has = async (s) => (await text()).split('\n').some((l) => l.trim() === s);
    const hold = async (s) => {
      const b = await ev(
        `(()=>{const e=[...document.querySelectorAll('div[dir=auto],[aria-label]')].filter(e=>(e.getAttribute('aria-label')??e.textContent).trim()===${JSON.stringify(s)}&&e.getBoundingClientRect().width).pop();if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      );
      if (!b) return ok('find ' + s, false, await text());
      await S('Input.dispatchMouseEvent', { type: 'mousePressed', ...b, button: 'left', clickCount: 1 });
      await zz(900);
      await S('Input.dispatchMouseEvent', { type: 'mouseReleased', ...b, button: 'left', clickCount: 1 });
      await zz(600);
    };
    const path = () => ev('location.pathname');
    await go('/discover/movie/4', 3500);
    ok('hidden', !(await has('Releases')) && !(await has('Choose release')), await text());
    await hold('Play');
    await see('Choose release');
    ok('did not play', (await path()) === '/discover/movie/4');
    await shot('kids-choose');
    await click('Choose release', 1500);
    ok('opens and stays', (await path()) === '/releases', await path());
    await go('/discover/episode/5?s=1&e=2', 3500);
    ok('episode: hidden', !(await has('Choose release')));
    await hold('Play');
    await click('Choose release', 1500);
    ok('episode opens', (await path()) === '/releases');
    await see('E2');
    await go('/discover/tv/5', 4000);
    await hold('2. Part 2');
    await click('Choose release', 1500);
    ok('held row opens', (await path()) === '/releases');
    await see('E2');
    await go('/settings', 2500);
    ok('settings still shut', ['/', '/library'].includes(await path()), await path());
    kids = false;
    await go('/discover/movie/4', 3500);
    ok('others still see it', await has('Releases'), await text());
  },
});
