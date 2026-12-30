// Quality limits for this device only: kept in the browser, used by Play, never sent to the profile.
const pp = { maxMbps: 40 },
  puts = [],
  asks = [];
require('./lib')({
  port: 9627,
  size: [420, 1300],
  h: (u, q, b, j) => {
    if (u.startsWith('/api/player-prefs/')) {
      if (q.method === 'PUT') {
        puts.push(JSON.parse(b));
        Object.assign(pp, JSON.parse(b));
      }
      return (j({ prefs: pp }), true);
    }
    if (u.startsWith('/api/play/') && q.method === 'POST') {
      asks.push(JSON.parse(b));
      return (j({ id: '00000000-0000-0000-0000-000000000001' }), true);
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/^\/movie\/4$/.test(p))
        return (
          j({
            id: 4,
            title: 'Some Film',
            release_date: '2020-01-01',
            runtime: 90,
            genres: [],
            credits: { cast: [], crew: [] },
            external_ids: {},
            results: [],
          }),
          true
        );
    }
  },
  run: async ({ ev, see, shot, go, ok, zz, click, text }) => {
    await go('/settings/playback', 2500);
    await see('40 Mbps');
    await see('All your devices');
    await click('Use these limits on', 900);
    await shot('limits78-where');
    await click('This device only', 900);
    puts.length = 0;
    await click('Bitrate limit', 900);
    await click('5 Mbps (720p, mobile data)', 900);
    await see('5 Mbps');
    await see('This device only');
    await shot('limits78');
    ok('not sent to the profile', !puts.length && pp.maxMbps === 40, puts);
    await go('/settings/playback', 2500);
    await see('5 Mbps');
    ok('still there after a reload', (await text()).includes('This device only'));
    await go('/discover/movie/4', 2500);
    await click('Play', 1500);
    ok('Play uses it', asks[0]?.maxMbps === 5, asks[0]);
    await go('/settings/playback', 2500);
    await click('Use these limits on', 900);
    await click('All your devices', 900);
    await see('40 Mbps');
    await click('Bitrate limit', 900);
    await click('20 Mbps (1080p Blu-ray encodes)', 900);
    ok('back to the profile’s', puts.at(-1)?.maxMbps === 20, puts);
  },
});
