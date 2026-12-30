// Making a wheel from My List: only what's out to begin with, and the rest when asked.
const DAY = 86400000,
  on = (days) => new Date(Date.now() + days * DAY).toISOString();
const now = Date.now();
const film = (tmdbId, title) => ({ tmdbId, type: 'movie', title, poster: null, year: '2026', addedAt: now - tmdbId });
/** Film 1 is out, 2 has no date, 3 is in cinemas, 4 is out later but started. */
const list = [film(1, 'Out Film'), film(2, 'Someday Film'), film(3, 'Cinema Film'), film(4, 'Begun Film')];
const dates = { 1: [[3, -200], [4, -90]], 2: [], 3: [[3, -5]], 4: [[3, 30]] };
require('./lib.js')({
  port: 9551,
  size: [780, 960],
  h: (u, q, b, j) => {
    if (u.startsWith('/api/watch/')) {
      j({ list, progress: { 'movie:4': { type: 'movie', tmdbId: 4, title: 'Begun Film', poster: null, position: 600, duration: 6000, watched: false, updatedAt: now } } });
      return true;
    }
    if (u.startsWith('/api/wheels/')) return j([]), true;
    const id = /proxy.*tmdb$/.test(u) && /^\/movie\/(\d)$/.exec(JSON.parse(b).path)?.[1];
    if (!id) return false;
    j({
      id: +id,
      genres: [],
      runtime: 100,
      status: id === '1' || id === '3' ? 'Released' : 'Post Production',
      release_date: dates[id][0] ? on(dates[id][0][1]).slice(0, 10) : '',
      release_dates: { results: [{ iso_3166_1: 'US', release_dates: dates[id].map(([type, d]) => ({ type, release_date: on(d) })) }] },
      'watch/providers': { results: {} },
    });
    return true;
  },
  run: async ({ text, see, go, ok, shot, click }) => {
    await go('/spin/builder', 3500);
    await see('Add all 2');
    let t = await text();
    await shot('spin-edit');
    ok('shows what’s out, and what’s begun', t.includes('Out Film') && t.includes('Begun Film'), t);
    ok('not what isn’t', !t.includes('Someday Film') && !t.includes('Cinema Film'), t);
    await click('Released only');
    await see('Add all 4');
    t = await text();
    ok('all of it when asked', t.includes('Someday Film') && t.includes('Cinema Film'), t);
    await click('Released only');
    await click('Add all 2');
    await see('On the wheel · 2');
  },
});
