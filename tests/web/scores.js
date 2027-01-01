// A title's scores, each with its mark, its age rating and what that means, and its reviews. A kids profile gets
// the scores, but nothing that leads out of the app.
const day = '2024-01-05';
let kids;
const review = (id, name, content, created_at, o = {}) => ({ id, author: name, content, created_at, author_details: { name, avatar_path: null, rating: 8, ...o } });
const asked = [];
require('./lib')({
  port: 9795,
  size: [360, 800],
  h: (u, q, b, j) => {
    if (u === '/api/profiles') return (j([{ id: 'default', name: 'Pip', ...(kids ? { kids } : {}) }]), true);
    if (u.startsWith('/api/ratings/')) return (asked.push(q.url), j({ imdb: 8.1, tomatoes: 91, popcorn: 88, metacritic: 74, mdblist: true }), true);
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      asked.push(p);
      if (p === '/movie/4/reviews')
        return (
          j({
            results: [
              review('1', 'Robin', '**Lovely.** See [this](https://elsewhere.invalid/x) <em>film</em>.', '2026-03-02T10:00:00.000Z'),
              review('2', 'Kit', 'A long one. '.repeat(80) + '\r\n\r\nAnd that is the end.', '2026-05-06T10:00:00.000Z', { rating: null, avatar_path: 'https://elsewhere.invalid/me.png' }),
            ],
          }),
          true
        );
      if (p === '/certification/movie/list') return (j({ certifications: { US: [{ certification: 'PG-13', meaning: 'Some material may not suit children under 13.', order: 3 }] } }), true);
      if (/release_dates$/.test(p)) return (j({ results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, release_date: day, certification: 'PG-13' }] }] }), true);
      if (p === '/movie/4')
        return (
          j({ id: 4, title: 'Some Film', release_date: '2020-01-01', runtime: 90, vote_average: 7.62, imdb_id: 'tt1234567', genres: [], credits: { cast: [], crew: [] }, status: 'Released', release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, release_date: day, certification: 'PG-13' }] }] } }),
          true
        );
    }
  },
  run: async ({ ev, click, go, ok, zz, see, shot, text, view }) => {
    const labels = () => ev(`[...document.querySelectorAll('[aria-label]')].map((x)=>x.getAttribute('aria-label'))`);
    await ev('window.open=(u)=>{window.__went=u;return null}');
    await go('/discover/movie/4', 2500);
    const all = await labels();
    for (const s of ['Rated PG-13', 'IMDb 8.1', 'Rotten Tomatoes critics 91%', 'Rotten Tomatoes audience 88%', 'TMDB 7.6', 'Metacritic 74']) ok(s, all.includes(s), all);
    ok('asked for by its IMDb id', asked.some((x) => /^\/api\/ratings\/default\/movie\/4\?imdb=tt1234567$/.test(x)), asked);
    ok('says where they’re from', (await text()).includes('Data via MDBList'));
    await shot('scores-phone');
    await click('Rated PG-13', 800);
    await see('under 13');
    await see('Common Sense Media');
    await shot('scores-age');
    await click('Close');
    await see('Lovely. See this film.');
    const t = await text();
    ok('the newest first', t.indexOf('Kit') < t.indexOf('Robin'));
    ok('no pictures from other sites', !(await ev(`document.documentElement.outerHTML.includes('elsewhere.invalid')`)));
    await click('Review by Kit', 900);
    await see('And that is the end.');
    await shot('scores-review');
    await click('Close');
    await view(1280, 800);
    await go('/discover/movie/4', 2500);
    await shot('scores-wide');
    await view(360, 800);
    kids = 'teens';
    asked.length = 0;
    await go('/discover/movie/4', 3000);
    ok('kids: the scores', (await labels()).includes('IMDb 8.1'), await text());
    ok('kids: no reviews', !asked.some((x) => /reviews/.test(x)) && !(await text()).includes('Lovely'), asked);
    await click('Rated PG-13', 800);
    ok('kids: no way out', !(await text()).includes('Common Sense Media'));
  },
});
