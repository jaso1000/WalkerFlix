// Start over, beside Resume: on a film, a show and an episode, and what the player then asks for.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
  day = '2024-01-05',
  plays = [];
const part = (key, o) => ({ [key]: { title: 'x', position: 1200, duration: 5400, watched: false, updatedAt: Date.now(), ...o } });
const film = (id, title) => ({ id, title, release_date: '2020-01-01', runtime: 90, genres: [], credits: { cast: [], crew: [] }, external_ids: {}, status: 'Released', results: [] });
require('./lib')({
  port: 9681,
  size: [360, 800],
  args: ['--autoplay-policy=no-user-gesture-required'],
  h: (u, q, b, j, r) => {
    if (u.startsWith('/api/play/')) {
      if (q.method === 'POST') return (j({ id: '00000000-0000-0000-0000-000000000001' }), true);
      const release = { service: 'indexer1', indexerName: 'x', title: 'Some.Film', size: 5e8, link: 'l', guid: 'g' };
      return (j({ step: 'linking', attempt: 1, stream: { path: '/x/a.mkv', fileName: 'a.mkv', size: 5e8, release } }), true);
    }
    if (/\/probe$/.test(u)) return (j({ duration: 5400, bitrate: 6e6, video: { codec: 'h264', width: 1920, height: 1080 }, chapters: [], audio: [{ index: 0, language: 'eng', codec: 'aac', channels: 2, default: true }], subs: [] }), true);
    if (/\/api\/stream\/.*\/play$/.test(u)) {
      const start = +(new URL(q.url, 'http://x').searchParams.get('start') ?? 0);
      plays.push(start);
      r.writeHead(200, { 'content-type': 'video/mp4', 'X-Stream-Start': String(start), 'X-Subs-Start': String(start) });
      r.end(clip);
      return true;
    }
    if (u.startsWith('/api/watch/') && q.method === 'GET')
      return (
        j({
          list: [],
          progress: {
            ...part('movie:4', { type: 'movie', tmdbId: 4 }),
            ...part('movie:5', { type: 'movie', tmdbId: 5, watched: true, position: 0 }),
            ...part('tv:200:1:2', { type: 'tv', tmdbId: 200, season: 1, episode: 2, duration: 2700 }),
          },
        }),
        true
      );
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (p === '/movie/4') return (j(film(4, 'Some Film')), true);
      if (p === '/movie/5') return (j(film(5, 'Seen Film')), true);
      if (/season\/2/.test(p)) return (j({ episodes: [] }), true);
      if (/season\/1/.test(p)) return (j({ episodes: [1, 2].map((n) => ({ id: n, name: 'Part ' + n, episode_number: n, season_number: 1, air_date: day, runtime: 45 })) }), true);
      if (p === '/tv/200')
        return (
          j({ id: 200, name: 'Harbour Lights', first_air_date: day, number_of_seasons: 1, seasons: [{ id: 1, season_number: 1, episode_count: 2, name: 'Season 1' }], genres: [], networks: [], production_companies: [], last_episode_to_air: { season_number: 1, episode_number: 2 } }),
          true
        );
      if (/external_ids/.test(p)) return (j({ tvdb_id: 5 }), true);
    }
  },
  run: async ({ ev, click, go, ok, zz, see, shot, text }) => {
    /** What the player asks to start at. */
    const press = async (page, label) => {
      await go(page, 2500);
      const n = plays.length;
      await click(label, 300);
      for (let i = 0; i < 40 && plays.length === n; i++) await zz(100);
      return plays[n];
    };
    await go('/discover/movie/4', 2500);
    await see('Resume · 1h 10m left');
    await shot('startover-film');
    // Nothing cut short on a small phone, and side by side.
    const wide = await ev(`[...document.querySelectorAll('*')].filter((x)=>!x.children.length&&/^(Resume ·|Start over)/.test(x.textContent)).every((x)=>x.scrollWidth<=x.clientWidth)`);
    ok('the words fit', wide);
    const resumed = await press('/discover/movie/4', 'Resume · 1h 10m left');
    ok('Resume: where you were', resumed > 1100 && resumed <= 1200, plays);
    ok('film: from the beginning', (await press('/discover/movie/4', 'Start over')) === 0, plays);
    ok('show: from the beginning', (await press('/discover/tv/200', 'Start over')) === 0, plays);
    await go('/discover/episode/200?s=1&e=2', 2500);
    await shot('startover-episode');
    ok('episode: from the beginning', (await press('/discover/episode/200?s=1&e=2', 'Start over')) === 0, plays);
    for (const p of ['/discover/movie/5', '/discover/episode/200?s=1&e=1']) {
      await go(p, 2500);
      ok('not offered when there’s nothing to resume: ' + p, (await text()).includes('Play') && !(await text()).includes('Start over'));
    }
  },
});
