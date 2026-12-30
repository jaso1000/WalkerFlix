// Settings > Audio language: shown, changed, saved, and sent with Play.
const pp = {},
  sets = [],
  asks = [],
  day = '2024-01-05';
require('./lib')({
  port: 9495,
  h: (u, q, b, j) => {
    if (u.startsWith('/api/play/')) {
      if (q.method === 'POST') asks.push(JSON.parse(b));
      return (j({ id: '00000000-0000-0000-0000-000000000001', step: 'searching', attempt: 1 }), true);
    }
    if (u.startsWith('/api/player-prefs/')) {
      if (q.method === 'PUT') {
        sets.push(JSON.parse(b));
        Object.assign(pp, JSON.parse(b));
      }
      return (j({ prefs: pp }), true);
    }
    if (/proxy.*tmdb$/.test(u) && /^\/movie\/3$/.test(JSON.parse(b).path))
      return (j({ id: 3, title: 'Some Film', release_date: day, genres: [], production_companies: [], runtime: 100 }), true);
  },
  run: async ({ ev, click, see, go, ok, shot, zz }) => {
    const play = async () => {
      asks.length = 0;
      await go('/discover/movie/3', 2500);
      await click('Play', 1500);
      return asks[0]?.needAudio;
    };
    ok('English to begin with', (await play()) === 'en', asks);
    await go('/settings/playback', 2500);
    await see('Play skips releases without English audio');
    await shot('audlang');
    await click('Audio language', 700);
    await see('Any (don’t check)');
    await shot('audlang-menu');
    await click('Japanese', 800);
    await see('without Japanese audio');
    ok('saved, and the player starts in it', pp.needAudio === 'ja' && pp.audioLang === 'ja', sets);
    ok('sent with Play', (await play()) === 'ja', asks);
    await go('/settings/playback', 2500);
    await click('Audio language', 700);
    await click('Any (don’t check)', 800);
    await see('Plays whatever language');
    ok('off', pp.needAudio === 'any' && pp.audioLang === 'ja', sets);
    ok('sent as off', (await play()) === 'any', asks);
  },
});
