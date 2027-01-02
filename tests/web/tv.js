// The TV version (/tv), worked only with a remote's keys: getting around, pop-ups, typing, playing, signing in.
const fs = require('fs'),
  clip = fs.readFileSync(__dirname + '/clip.mp4'),
  plays = [],
  way = process.argv[2] ?? 'around';
const found = []; // what was asked for with filters
const names = ['Harbour Lights', 'The Long Tide', 'Paper Boats', 'Night Ferry', 'Salt & Stone', 'Low Water', 'The Keeper', 'Driftwood', 'Slack Tide', 'North Pier', 'Undertow', 'Gull Rock', 'The Crossing', 'Sea Wall', 'Blue Hour', 'Landfall'];
const row = (from, type) => names.map((n, i) => ({ id: from + i, [type === 'tv' ? 'name' : 'title']: n, media_type: type, release_date: '2020-01-01', first_air_date: '2020-01-01', vote_average: 7.4, overview: 'x', genre_ids: [18], popularity: 50 }));
const KEY = { left: [37, 'ArrowLeft'], up: [38, 'ArrowUp'], right: [39, 'ArrowRight'], down: [40, 'ArrowDown'], ok: [13, 'Enter'], back: [461, 'GoBack'], samsungBack: [10009, 'XF86Back'], toggle: [10252, 'MediaPlayPause'], forward: [417, 'MediaFastForward'], esc: [27, 'Escape'] };
const UA = {
  samsung: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 9.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/9.0 TV Safari/537.36',
  lg: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.270 Safari/537.36 WebAppManager',
}[way === 'dolby' ? 'samsung' : way];
const files = [],
  words = [],
  ended = [];
let signedIn = way !== 'login',
  asked = 0;
const sent = [];
require('./lib')({
  // A real one's own player: a Samsung that takes the file, and an LG that won't.
  args: ['--autoplay-policy=no-user-gesture-required', ...(UA ? [`--user-agent=${UA}`] : [])],
  port: { around: 9801, play: 9803, login: 9805, samsung: 9811, lg: 9813, dolby: 9821, show: 9815, pages: 9819 }[way],
  size: way === 'login' ? [1280, 720] : [1920, 1080],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session' && !signedIn) return (j({ state: 'needs-login' }), true);
    if (way === 'pages' && u === '/api/admin') {
      const d = (id, name) => ({ id, name, model: name, kind: 'tv', version: '0.4.0', account: 'sam', profile: 'Sam', seen: Date.now(), home: true, limits: {}, awayLimits: {}, limitText: '', own: { known: false, noDts: false, profiles: [] }, profiles: [] });
      return (j({ watching: [], kept: { ready: {}, free: 9e10, size: 1e12, titles: 0, saving: 0, stuck: 0 }, accounts: 2, devices: [d('a', 'Lounge TV'), d('b', 'Den TV')] }), true);
    }
    if (u === '/api/auth/users') return (j(['Sam', 'Robin'].map((n, i) => ({ id: n, username: n, role: i ? 'user' : 'admin', createdAt: '2026-01-01T00:00:00Z', shared: true, home: false, limits: {} }))), true);
    if (u === '/api/auth/device/start') return (sent.push(JSON.parse(b)), j({ code: 'ABCD-EFGH', secret: 's'.repeat(40), expiresIn: 600 }), true);
    if (u === '/api/auth/device/collect') {
      sent.push(JSON.parse(b));
      if (++asked < 2) return (j({ state: 'waiting' }), true);
      signedIn = true;
      return (j({ state: 'ready', username: 'sam' }), true);
    }
    if (u === '/api/auth/login') return (sent.push(JSON.parse(b)), (signedIn = true), j({ username: 'sam' }), true);
    if (u.startsWith('/api/wheels/')) return (j([{ id: 'w1', name: 'Film night', items: names.slice(0, 8).map((title, n) => ({ id: `movie-${n}`, mediaType: 'movie', tmdbId: 400 + n, title })), removeAfterSpin: false, shared: false, createdAt: '', updatedAt: '' }]), true);
    if (/^\/api\/franchises\/\w+\/collection\/77$/.test(u)) {
      const titles = Object.fromEntries(names.slice(0, 4).map((title, i) => ['m' + i, { id: 400 + i, type: 'movie', title, year: 2001 + i, runtime: 95, certs: { US: ['PG'] } }]));
      const chapters = [{ name: 'In release order', items: Object.keys(titles).map((key) => ({ key, state: 'out' })) }];
      return (j({ titles, franchises: [{ id: 'collection-77', name: 'The Lighthouse Collection', shelf: 'Collections', color: '#13C4CC', line: '4 films', art: '/b.jpg', orders: [{ id: 'release', name: 'Release order', about: 'A keeper, a boat and a radio that won’t stop talking. '.repeat(5), chapters }] }] }), true);
    }
    if (u.startsWith('/api/franchises/')) {
      const titles = Object.fromEntries(names.map((title, i) => ['m' + i, { id: 400 + i, type: 'movie', title, year: 2001 + i, runtime: 95, certificates: { US: 'PG' } }]));
      const items = (a, z) => names.slice(a, z).map((_, i) => ({ key: 'm' + (a + i), state: 'out' }));
      const order = (id, name) => ({ id, name, about: 'As they came out.', chapters: [{ name: 'The harbour', items: items(0, 5) }, { name: 'Out to sea', items: items(5, 16) }] });
      return (j({ titles, franchises: [{ id: 'sea', name: 'The Sea Stories', shelf: 'Adventure', color: '#3aa6ff', line: 'Boats, mostly.', orders: [order('a', 'By release'), order('b', 'By story')] }] }), true);
    }
    if (u.startsWith('/api/tab-order/')) return (j({ order: ['library', 'shows', 'movies', 'spin', 'franchises'] }), true);
    if (u.startsWith('/api/ratings/')) return (j({ imdb: 8.1, tomatoes: 91, popcorn: 88, metacritic: 74, mdblist: true }), true);
    if (u.endsWith('/releases')) {
      const release = (title) => ({ release: { service: 'indexer1', indexerName: 'x', title, size: 5e8, link: title, guid: title, pubDate: Date.now() - 9e8 }, score: 1, problems: [], notes: [], parsed: { audio: {}, hdr: {} } });
      return (setTimeout(() => j({ releases: [release('Some.Film.1080p'), release('Some.Film.720p')], errors: [], failed: [] }), 4500), true);
    }
    if (u.startsWith('/api/play/')) {
      if (q.method === 'POST') return (sent.push(JSON.parse(b)), j({ id: '00000000-0000-0000-0000-000000000001' }), true);
      const release = { service: 'indexer1', indexerName: 'x', title: 'Some.Film', size: 5e8, link: 'l', guid: 'g' };
      return (j({ step: 'linking', attempt: 1, stream: { path: '/x/a.mkv', fileName: 'a.mkv', size: 5e8, release } }), true);
    }
    if (/\/direct$/.test(u)) return (files.push(JSON.parse(b).path), j({ token: 'tok', url: '/api/cast/tok/file' }), true);
    if (/\/words$/.test(u)) return (words.push(JSON.parse(b)), j({ from: JSON.parse(b).start }), true);
    if (/\/subs$/.test(u)) return (j({ text: new URL(q.url, 'http://x').searchParams.get('from') === '0' ? 'WEBVTT\n\n00:00.000 --> 01:00.000\nAll hands on deck\n\n' : '', next: 60, done: true }), true);
    if (/\/api\/stream\/.*\/cast\/tok$/.test(u) && q.method === 'DELETE') return (ended.push(1), j({ ok: true }), true);
    if (u === '/api/cast/tok/file') {
      if (way === 'lg' || way === 'dolby') return (r.writeHead(200, { 'content-type': 'video/x-matroska' }), r.end('not a film'), true);
      const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
      const a = m ? +m[1] : 0,
        z = m?.[2] ? +m[2] : clip.length - 1;
      r.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', 'content-length': z - a + 1, ...(m ? { 'content-range': `bytes ${a}-${z}/${clip.length}` } : {}) });
      r.end(clip.subarray(a, z + 1));
      return true;
    }
    if (/\/probe$/.test(u) && UA) return (j({ duration: 14, bitrate: 6e6, video: { codec: 'h264', width: 1920, height: 1080 }, chapters: [], audio: [{ index: 0, language: 'eng', codec: 'eac3', channels: 6, default: true }], subs: [{ index: 0, codec: 'subrip', language: 'eng', default: false, forced: false, image: false }] }), true);
    if (/\/probe$/.test(u)) return (j({ duration: 5400, bitrate: 6e6, video: { codec: 'h264', width: 1920, height: 1080 }, chapters: [], audio: ['eng', 'fra'].map((language, index) => ({ index, language, codec: 'eac3', channels: 6, default: !index })), subs: [{ index: 0, codec: 'subrip', language: 'eng', default: false, forced: false, image: false }] }), true);
    if (/\/api\/stream\/.*\/play$/.test(u)) {
      const p = new URL(q.url, 'http://x').searchParams;
      plays.push({ start: +p.get('start'), audio: p.get('audio'), net: p.get('net'), tall: p.get('tall'), sound: p.get('sound'), q: p.get('q') });
      // A TV that says it takes Dolby, and then can't play it.
      if (way === 'dolby' && p.get('sound')) return (r.writeHead(200, { 'content-type': 'video/mp4', 'X-Stream-Start': p.get('start'), 'X-Stream-Quality': 'original', 'X-Stream-Sound': 'ac3' }), r.end(Buffer.alloc(200000, 7)), true);
      r.writeHead(200, { 'content-type': 'video/mp4', 'X-Stream-Start': p.get('start'), 'X-Subs-Start': p.get('start'), 'X-Stream-Quality': 'original' });
      r.end(clip);
      return true;
    }
    if (u.startsWith('/api/watch/') && q.method === 'GET') {
      const list = [...names.map((title, i) => ({ type: 'movie', tmdbId: 400 + i, title, year: '2020', addedAt: i })), ...names.map((title, i) => ({ type: 'tv', tmdbId: 800 + i, title, year: '2020', addedAt: i }))];
      return (j({ list, progress: { 'movie:400': { type: 'movie', tmdbId: 400, title: names[0], position: 1200, duration: 5400, watched: false, updatedAt: Date.now() } } }), true);
    }
    if (/proxy.*tmdb$/.test(u)) {
      const p = JSON.parse(b).path;
      if (/^\/discover/.test(p)) found.push(JSON.parse(b));
      if (/^\/movie\/\d+$/.test(p)) return (j({ id: +p.slice(7), title: names[0], poster_path: '/p.jpg', release_date: '2020-01-01', budget: 180000000, revenue: 855301806, belongs_to_collection: { id: 77, name: 'The Lighthouse Collection' }, backdrop_path: '/b.jpg', status: 'Released', original_language: 'en', production_companies: [{ id: 1, name: 'Breakwater Pictures' }], production_countries: [{ iso_3166_1: 'AU', name: 'Australia' }], keywords: { keywords: ['lighthouse', 'small town', 'found family', 'radio', 'mystery at sea'].map((name, id) => ({ id, name })) }, runtime: 90, vote_average: 7.4, overview: 'A lighthouse keeper finds a boat with nobody on it, and a radio still talking. '.repeat(3), genres: [{ id: 18, name: 'Drama' }], credits: { cast: names.slice(0, 9).map((name, id) => ({ id, name, character: 'Someone' })), crew: [{ id: 51, name: 'Ada Reel', job: 'Writer' }, { id: 50, name: 'Dana Lens', job: 'Director' }, { id: 1, name: names[1], job: 'Director' }] }, external_ids: {}, status: 'Released', release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'PG-13', release_date: '2020-01-01T00:00:00.000Z' }] }] }, results: [] }), true);
      if (/^\/tv\/\d+$/.test(p)) return (j({ id: +p.slice(4), name: names[1], first_air_date: '2020-01-01', last_air_date: '2026-06-01', status: 'Returning Series', original_language: 'en', production_companies: [{ id: 1, name: 'Breakwater Pictures' }], production_countries: [{ iso_3166_1: 'AU', name: 'Australia' }], keywords: { results: ['lighthouse', 'small town', 'found family', 'radio', 'mystery at sea'].map((name, id) => ({ id, name })) }, number_of_seasons: 2, vote_average: 8.1, overview: 'Three sisters run the last ferry on the coast.', genres: [{ id: 18, name: 'Drama' }], networks: [{ id: 1, name: 'Coast TV' }], seasons: [1, 2].map((n) => ({ id: n, season_number: n, name: 'Season ' + n, episode_count: 8 })), last_episode_to_air: { season_number: 2, episode_number: 8 }, external_ids: {}, credits: { cast: [], crew: [] }, content_ratings: { results: [] }, status: 'Ended', results: [] }), true);
      if (/^\/tv\/\d+\/season\/\d+$/.test(p)) return (j({ episodes: names.slice(0, 8).map((name, i) => ({ id: 7000 + i, name, season_number: +p.split('/')[4], episode_number: i + 1, air_date: '2020-01-0' + (i + 1), runtime: 48, vote_average: 8, overview: 'The story of ' + name + '.', crew: [], guest_stars: names.slice(3, 8).map((n, id) => ({ id, name: n, character: 'A guest' })) })) }), true);
      if (/^\/movie\/\d+\/images$/.test(p)) return (j({ posters: [1, 2, 3, 4].map((n) => ({ file_path: `/g${n}.jpg` })) }), true);
      if (/^\/person\/\d+$/.test(p)) return (j({ id: 3, name: 'Robin Vale', known_for_department: 'Acting', biography: 'Grew up by the sea. '.repeat(30) }), true);
      if (/combined_credits/.test(p)) return (j({ cast: row(100, 'movie').map((x, i) => ({ ...x, character: 'Skipper', vote_average: 9 - i / 10, vote_count: i === 4 ? 9000 : 10 - i / 2 })), crew: [] }), true);
      if (/certification/.test(p)) return (j({ certifications: { US: [{ certification: 'PG-13', meaning: 'Some things may not suit children under 13.', order: 3 }] } }), true);
      if (/^\/(movie|tv)\/\d+\/reviews$/.test(p)) return (j({ results: ['Sam', 'Robin'].map((author, i) => ({ id: `r${i}`, author, author_details: { name: author, username: author, rating: 8 }, content: 'Slow, kind and lovely to look at. '.repeat(6), created_at: '2026-01-01T00:00:00Z' })) }), true);
      if (/reviews|videos|images|providers|external|credits/.test(p)) return (j({ results: [], logos: [], genres: [] }), true);
      if (p === '/configuration/languages') return (j([{ iso_639_1: 'en', english_name: 'English', name: 'English' }]), true);
      if (/genre/.test(p)) return (j({ genres: [{ id: 18, name: 'Drama' }] }), true);
      if (/tv/.test(p)) return (j({ results: row(200, 'tv'), total_pages: 1 }), true);
      if (p === '/search/multi' && /robin/i.test(JSON.parse(b).params.query))
        return (j({ results: [{ id: 3, media_type: 'person', name: 'Robin Vale', profile_path: '/f.jpg', known_for: row(100, 'movie').slice(0, 2).map((x) => ({ ...x, media_type: 'movie' })) }, ...row(100, 'movie').map((x) => ({ ...x, media_type: 'movie' }))] }), true);
      const films = { results: row(100, 'movie'), genres: [], total_pages: 1 };
      // After the buttons above them, as on a slow TV.
      if (way === 'pages' && p === '/movie/popular') return (setTimeout(() => j(films), 900), true);
      return (j(films), true);
    }
  },
  run: async ({ S, ev, go, ok, zz, see, shot, text }) => {
    const press = async (k, n = 1, wait = 260) => {
      const [code, key] = KEY[k];
      for (let i = 0; i < n; i++) {
        for (const type of ['rawKeyDown', 'keyUp']) await S('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: code });
        await zz(wait);
      }
    };
    /** What the remote is on. */
    const line = () => ev(`document.activeElement?.closest('[data-tv-row]')?.innerText.split('\\n')[0]`);
    const on = () => ev(`(()=>{const e=document.activeElement;return !e||e===document.body?'nothing':(e.getAttribute('aria-label')||e.placeholder||e.textContent||e.tagName).replace(/[^\\x20-\\x7e·&]/g,'').trim().slice(0,60)})()`);
    const inNav = () => ev(`!!document.activeElement?.closest('[data-tv-region]')`);
    const shown = () => ev(`!!document.querySelector('[aria-label="Settings"]')`);
    const buttonsGone = async () => {
      for (let i = 0; i < 40 && (await shown()); i++) await zz(200);
    };
    const path = () => ev('location.pathname');
    const inView = () => ev(`(()=>{const r=document.activeElement.getBoundingClientRect();return r.top>=-2&&r.left>=-2&&r.bottom<=innerHeight+2&&r.right<=innerWidth+2})()`);

    await go('/tv', 3500);
    if (way === 'login') {
      await see('ABCD-EFGH');
      await shot('tv-login');
      ok('says what it is', sent[0].name === 'TV view', sent[0]);
      await see('New to Watch', 9000);
      ok('signed in by cookie', sent.some((x) => x.cookie === true && x.secret), sent);
      return;
    }
    ok('opens at home', (await path()) === '/library', await path());
    ok('laid out like the Android TV app', (await ev('document.body.offsetWidth')) === 1067);
    ok('fills the screen', (await ev('Math.round(document.body.getBoundingClientRect().width)')) === 1920);
    ok('starts on the page, not the menu', !(await inNav()) && (await on()) !== 'nothing', await on());
    await shot('tv-home');

    if (way === 'around') {
      // Down through the rows: always somewhere new, and on the screen.
      const been = [await line()];
      for (let i = 0; i < 9; i++) {
        await press('down', 1, 450);
        been.push(await line());
        if (!(await inView())) ok('on the screen: ' + been[been.length - 1], false);
      }
      ok('goes down the page', new Set(been).size >= 6, been);
      console.log(been.join(' > '));
      await shot('tv-rows');
      await press('up', 1);
      for (let i = 0; i < 9 && !names.includes(await on()); i++) await press('up', 1, 400);
      await press('right', 6);
      ok('goes along a row', names.indexOf(await on()) >= 3 && (await inView()), await on());
      await shot('tv-along');
      const there = await on();
      await press('ok', 1, 1800);
      ok('opens it', /^\/discover\/(movie|tv)\/\d+/.test(await path()), [await path(), there]);
      await press('back', 1, 900);
      ok('back to where it was', (await on()) === there && (await path()) === '/library', [there, await on()]);
      // The menu: left from the start of a row.
      await press('left', 8);
      ok('left reaches the menu', await inNav(), await on());
      await zz(300);
      await shot('tv-menu');
      await press('down', 2);
      ok('down the menu', (await on()) === 'Movies', await on());
      await press('ok', 1, 1500);
      ok('another section', (await path()) === '/movies', await path());
      ok('into the page', !(await inNav()), await on());
      await shot('tv-movies');
      // The letters: along past the end of a row, and landing on one goes there.
      ok('starts on a poster', await ev(`document.activeElement.hasAttribute('data-tv-item')`), await on());
      ok('the first one, though the menu was over it', await ev(`document.activeElement===document.querySelector('[data-tv-item]')`), await on());
      await press('right', 9, 220);
      ok('right reaches the letters', await ev(`!!document.activeElement.closest('[data-testid=letters]')`), await on());
      const seen = await text();
      await press('down', 12, 160);
      ok('a letter goes to it', /^[A-Z]$/.test(await on()) && (await ev(`document.querySelector('[data-testid=letters] [data-tv-on="1"]').getAttribute('aria-label')`)) === (await on()), [await on(), seen.length]);
      await press('ok', 1, 500);
      ok('OK steps onto its first title', await ev(`document.activeElement.hasAttribute('data-tv-item')`), await on());
      await shot('tv-letters');
      // Typing: passing over the box doesn't open the keyboard.
      await press('left', 8, 160);
      for (let i = 0; i < 8 && (await on()) !== 'Search'; i++) await press('up');
      await press('ok', 1, 1500);
      ok('the search page, on its box', (await path()) === '/search' && (await ev(`document.activeElement.tagName==='INPUT'`)), [await path(), await on()]);
      ok('not typing yet', await ev('document.activeElement.readOnly'));
      await press('ok', 1, 300);
      ok('typing once pressed', !(await ev('document.activeElement.readOnly')));
      await S('Input.insertText', { text: 'ferry' });
      await see('Night Ferry', 4000);
      await press('down', 1, 600);
      ok('down to what it found', (await on()) === names[0], await on());
      await shot('tv-search');
      // Somebody's name: they come first, and OK opens them.
      await press('up', 1, 400);
      await press('ok', 1, 300);
      await ev('document.activeElement.select()');
      await S('Input.insertText', { text: 'robin' });
      await see('People', 4000);
      await press('down', 1, 600);
      ok('down to who it found', (await on()) === 'Robin Vale', await on());
      await shot('tv-search-people');
      await press('down', 1, 600);
      ok('then the titles', (await on()) === names[0], await on());
      await press('up', 1, 600);
      await press('ok', 1, 2000);
      ok('OK opens them', (await path()) === '/discover/person/3', await path());
      // A film: starts on Play.
      await go('/discover/movie/400', 3000);
      ok('starts on Play', /^Resume/.test(await on()), await on());
      ok('the picture’s fade goes past its edges', await ev(`(() => { const all = [...document.querySelectorAll('div')].filter((x) => /linear-gradient/.test(getComputedStyle(x).backgroundImage) && x.getBoundingClientRect().width > innerWidth / 2); return all.length >= 2 && all.every((x) => { const a = x.getBoundingClientRect(), b = x.parentElement.getBoundingClientRect(); return a.left < b.left && a.bottom > b.bottom; }); })()`), '');
      await shot('tv-film');
      await press('up', 1);
      await shot('tv-film-up');
      for (let i = 0; i < 6 && (await on()) !== 'Details'; i++) await press('down', 1, 450);
      await zz(600);
      await shot('tv-film-details');
      ok('the remote stops on the details', (await on()) === 'Details', await on());
      ok('above the reviews', await ev(`(() => { const at = (w) => [...document.querySelectorAll('div')].find((x) => x.textContent === w)?.getBoundingClientRect().top; return at('Cast & Crew') < at('Details') && at('Details') < at('Reviews') && at('Reviews') < at('More Like This'); })()`), '');
      ok('and all of it shows', await ev(`(() => { const e = [...document.querySelectorAll('div')].find((x) => x.textContent === 'Breakwater Pictures'); const b = e?.getBoundingClientRect(); return !!b && b.top > 0 && b.bottom <= innerHeight; })()`), await on());
      const said = (await text()).split('\n').map((x) => x.trim());
      ok('each score is there once', ['8.1', '91%', '88%', '74'].every((x) => said.filter((y) => y === x).length === 1), said.join('|').slice(0, 500));
      // A TV that keeps every key from the page: Back still closes a pop-up.
      await ev(`document.querySelector('[aria-label="Rated PG-13"]').focus()`);
      await press('ok', 1, 900);
      await ev(`window.keep = (e) => e.stopPropagation(); ['keydown', 'keyup'].forEach((t) => window.addEventListener(t, window.keep, true))`);
      await press('back', 1, 900);
      ok('Back closes a pop-up whatever the TV does', !(await ev(`!!document.querySelector('[aria-modal=true]')`)) && (await path()).includes('/movie/'), await path());
      await ev(`['keydown', 'keyup'].forEach((t) => window.removeEventListener(t, window.keep, true))`);
      // A pop-up keeps the remote, and Back closes only that.
      await ev(`document.querySelector('[aria-label="Rated PG-13"]').focus()`);
      await press('ok', 1, 900);
      ok('a pop-up starts on its first row', /^Common Sense/.test(await on()), await on());
      ok('a pop-up takes the remote', await ev(`!!document.activeElement.closest('[aria-modal=true]')`), await on());
      await press('down', 6);
      ok('and keeps it', await ev(`!!document.activeElement.closest('[aria-modal=true]')`), await on());
      await press('samsungBack', 1, 900);
      ok('Back closes it', (await on()) === 'Rated PG-13' && (await path()) === '/discover/movie/400', await on());
      await press('ok', 1, 900);
      await ev(`[...document.querySelectorAll('[aria-modal=true] [tabindex="0"]')].find((x)=>/^Common Sense/.test(x.textContent)).focus()`);
      await press('ok', 1, 1200);
      await see('Open it on your phone');
      await shot('tv-link');
      await press('back', 1, 800);
      // Held, Play offers its menu, and letting go doesn't press anything in it.
      await go('/discover/movie/400', 3000);
      const [code, key] = KEY.ok;
      await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: code });
      for (let i = 0; i < 14; i++) {
        await zz(60);
        await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: code, autoRepeat: true });
      }
      await S('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
      await zz(600);
      ok('held: its menu, still open', (await text()).includes('Choose release') && (await ev(`!!document.querySelector('[aria-modal=true]')`)) && (await path()) === '/discover/movie/400');
      await press('esc', 1, 600);
      // Opened straight onto, as after the TV loads it again: Home, and not straight out.
      for (const p of ['/discover/movie/400', '/movies']) {
        await go(p, 3000);
        await press('back', 1, 1200);
        ok('Back from ' + p + ': Home', (await path()) === '/library' && !(await text()).includes('Leave the TV version?'), await path());
      }
      // Out.
      await go('/library', 2500);
      await press('back', 1, 400);
      ok('Back at home: the menu', await inNav(), await on());
      await press('back', 1, 700);
      await see('Leave the TV version?');
      await shot('tv-leave');
      await ev(`[...document.querySelectorAll('button,[role=button]')].find((x)=>x.textContent==='Leave').focus()`);
      await press('ok', 1, 2500);
      await see('Log Out');
      ok('the normal app again', await ev('!window.wfTv && document.body.offsetWidth===1920'), await ev('[window.wfTv,document.body.offsetWidth,location.href]'));
      return;
    }

    if (way === 'pages') {
      const posters = () => ev(`document.activeElement.parentElement.parentElement.childElementCount`);
      await go('/discover/category/popular?mediaType=movie', 3500);
      ok('a category: seven across, on the first', (await on()) === names[0] && (await ev(`Math.round(document.activeElement.getBoundingClientRect().width/1.8)`)) === 116, [await on(), await posters()]);
      await press('up', 1);
      ok('its filters above', /^Filters/.test(await on()), await on());
      await shot('tv-category');
      await press('ok', 1, 1000);
      ok('opened, not on the way out', /^Popularity/.test(await on()), await on());
      await shot('tv-filters');
      await press('back', 1, 900);
      await press('down', 1, 400);
      await press('up', 1, 400);
      ok('closed again, and it can be got back to', !(await ev(`!!document.querySelector('[aria-modal=true]')`)) && /^Filters/.test(await on()), await on());
      await press('ok', 1, 900);
      await press('down', 1);
      ok('a year', /^From: Any/.test(await on()), await on());
      await press('ok', 1, 700);
      await press('down', 3);
      const year = await on();
      await press('ok', 1, 700);
      ok('chosen', /^\d{4}$/.test(year) && (await on()) === 'From: ' + year, [year, await on()]);
      // Runtime's buttons, then the score's.
      for (let rows = 0, i = 0; i < 20; i++) {
        await press('down', 1, 220);
        if (/^From\b(?!:)/.test(await on()) && ++rows === 2) break;
      }
      await press('right', 1);
      await press('ok', 4, 200);
      await shot('tv-filters-score');
      ok('a lowest score', (await text()).includes('2.0 – 10.0'), await on());
      for (let i = 0; i < 14 && !/^(Clear Filters|Apply)$/.test(await on()); i++) await press('down', 1, 200);
      await press('right', 1);
      await press('ok', 1, 1800);
      const q = JSON.stringify(found);
      ok('and looked for', q.includes(year + '-01-01') && /vote_average\.gte\D*2/.test(q), q.slice(-400));
      await go('/discover/person/3', 3500);
      ok('a person', (await text()).includes('Robin Vale') && (await text()).includes('Skipper') && (await on()) !== 'nothing', await on());
      const order = async (list) => { const t = await text(); return list.map((x) => t.indexOf(x)); };
      const known = await order([names[4], names[0], names[1]]);
      ok('what they’re best known for first, not best rated', known[0] > 0 && known[0] < known[1] && known[1] < known[2], known);
      await shot('tv-person');
      // Held: the same menu as on any other card.
      for (let i = 0; i < 6 && !names.includes(await on()); i++) await press('down', 1, 300);
      const hold = async () => {
        await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        for (let i = 0; i < 8; i++) (await zz(120), await S('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, autoRepeat: true }));
        await S('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await zz(700);
      };
      await hold();
      ok('a film of theirs, held', /(Add to|Remove from) My List/.test(await text()), await on());
      await press('back', 1, 700);
      await go('/discover/movie/402', 3500);
      const row = await order(['Cast & Crew', 'Driftwood', 'Dana Lens', 'Ada Reel']);
      ok('the cast, then the director, then the writer', row[0] > 0 && row.every((x, i) => !i || x > row[i - 1]), row);
      ok('someone who did both is there once', (await text()).includes('Someone · Director'), (await text()).slice(-900));
      ok('what it cost and took', (await text()).includes('US$180M') && (await text()).includes('US$855.3M'), (await text()).slice(-900));
      for (let i = 0; i < 8 && !/^Part of/.test(await on()); i++) await press('down', 1, 450);
      ok('the collection it’s part of', (await on()) === 'Part of the Lighthouse Collection' && (await inView()), await on());
      await zz(500);
      await shot('tv-collection-banner');
      // More > Posters, and along them with the remote.
      const button = /^(Play|Resume|Start over|Choose release|My List|In My List|Mark watched|Watched|More)$/;
      for (let i = 0; i < 12 && !button.test(await on()); i++) await press('up', 1, 450);
      ok('up at the buttons', button.test(await on()), await on());
      for (let i = 0; i < 8 && (await on()) !== 'More'; i++) await press('right', 1, 200);
      await press('ok', 1, 900);
      for (let i = 0; i < 6 && (await on()) !== 'Posters'; i++) await press('down', 1, 200);
      ok('posters under More', (await on()) === 'Posters', await on());
      await press('ok', 1, 1800);
      ok('the posters', (await path()) === '/gallery' && (await text()).includes('1 / 4'), [await path(), (await text()).slice(0, 80)]);
      await press('right', 2, 500);
      ok('along them', (await text()).includes('3 / 4'), (await text()).slice(0, 80));
      await shot('tv-posters');
      await press('back', 1, 1200);
      ok('Back: the film again', (await path()) === '/discover/movie/402' && (await on()) === 'More', [await path(), await on()]);
      for (let i = 0; i < 12 && !/^Part of/.test(await on()); i++) await press('down', 1, 450);
      await press('down', 1, 600);
      await shot('tv-film-details');
      await press('up', 1, 600);
      await press('ok', 1, 2000);
      ok('opens, starting on Play', (await path()) === '/franchises/collection-77' && /^(Play|Resume)$/.test(await on()), [await path(), await on()]);
      ok('with its films', (await text()).includes('4 films') && (await text()).includes(names[3]), (await text()).slice(0, 400));
      await shot('tv-collection');
      await press('back', 1, 1500);
      ok('Back: on the banner again', /^Part of/.test(await on()), await on());
      await go('/franchises', 3000);
      ok('franchises', /^The Sea Stories/.test(await on()), await on());
      await press('ok', 1, 2000);
      ok('one, starting on Play', (await path()) === '/franchises/sea' && /^(Play|Resume)$/.test(await on()), [await path(), await on()]);
      await shot('tv-franchise');
      for (let i = 0; i < 4 && !names.includes(await on()); i++) await press('down', 1, 450);
      await press('right', 1, 400);
      ok('along a chapter', (await on()) === names[1], await on());
      await go('/spin/w1', 6500);
      ok('the wheel, on Spin', (await on()) === 'Spin' && (await inView()), await on());
      await press('right', 1);
      ok('and Edit beside it', (await on()) === 'Edit', await on());
      await shot('tv-wheel');
      await press('left', 1);
      await press('ok', 1, 1500);
      ok('spinning: still on it', /^Spinning/.test(await on()), await on());
      for (let i = 0; i < 40 && !(await text()).includes('Spin again'); i++) await zz(300);
      await zz(300);
      ok('landed: on Open', (await on()) === 'Open', await on());
      await press('ok', 1, 2500);
      ok('which opens it', /^\/discover\/movie\/4\d\d$/.test(await path()), await path());
      await go('/settings', 2000);
      ok('settings, without a phone’s', (await text()).includes('Section Order') && !(await text()).includes('Notifications'), await text());
      await go('/settings/playback', 2000);
      ok('and its playback', (await text()).includes('Highest resolution') && !/mobile data|Match frame rate/i.test(await text()), await text());
      for (let i = 0; i < 14 && !/^Size/.test(await on()); i++) await press('down', 1);
      await press('ok', 1, 900);
      ok('a menu starts on what is set', (await on()) === 'Normal', await on());
      await press('back', 1, 700);
      // A page inside another: Back closes that one first.
      for (const [page, row] of [
        ['/settings/admin', 'Den TV'],
        ['/settings/users', 'Robin'],
      ]) {
        await go(page, 2500);
        for (let i = 0; i < 12 && !(await on()).startsWith(row); i++) await press('down', 1);
        await press('ok', 1, 900);
        ok(row + ' opens', (await text()).includes('Back to'), await text());
        await press('back', 1, 900);
        ok('Back closes it, not ' + page, (await path()) === page && !(await text()).includes('Back to'), await path());
        ok('and is where it was', (await on()).startsWith(row), await on());
      }
      return;
    }
    if (way === 'show') {
      await go('/discover/movie/401', 3000);
      await press('right', 1);
      for (let i = 0; i < 3 && (await on()) !== 'Choose release'; i++) await press('right', 1);
      await press('ok', 1, 3500);
      ok('choose release, still looking', (await text()).includes('Searching'), (await text()).slice(0, 200));
      await zz(2500);
      ok('on the first once they’re in', (await on()).includes('Some.Film.1080p'), await on());
      await go('/discover/tv/801', 3500);
      ok('starts on Play', /^(Play|Resume)/.test(await on()), await on());
      await shot('tv-show');
      for (let i = 0; i < 7 && (await on()) !== 'Details'; i++) await press('down', 1, 450);
      await zz(600);
      await shot('tv-show-details');
      await go('/discover/tv/801', 3500);
      for (let i = 0; i < 4 && !/^\d\. /.test(await on()); i++) await press('down', 1, 450);
      ok('down to the episodes', (await on()) === '1. Harbour Lights', await on());
      await press('right', 2, 500);
      ok('the one it’s on has its story at the top', (await text()).includes('The story of Paper Boats.'), (await text()).slice(0, 300));
      await shot('tv-episodes');
      // Down through a page and up again is the same way back, however far along each row.
      const gone = () => ev(`(() => { const was = window.was; window.was = document.activeElement; return was !== window.was; })()`);
      for (const page of ['/discover/tv/801', '/discover/movie/400', '/franchises/sea'])
        for (const along of [1, 2]) {
          await go(page, 3000);
          const down = [];
          for (;;) {
            await press('right', along);
            down.push(await on());
            await gone();
            if (down.length === 9) break;
            await press('down', 1, 400);
            if (!(await gone())) break;
          }
          const up = [await on()];
          while (up.length < down.length) {
            await press('up', 1, 400);
            up.unshift(await on());
          }
          ok(`${page}: back up the way you came, ${along} along`, down.length > 2 && up.join() === down.join(), [down, up]);
        }
      await go('/discover/episode/801?s=1&e=3', 3000);
      ok('an episode starts on Play', (await on()) === 'Play', await on());
      await shot('tv-episode');
      return;
    }
    if (way === 'dolby') {
      await S('Page.addScriptToEvaluateOnNewDocument', { source: `const was=MediaSource.isTypeSupported.bind(MediaSource);MediaSource.isTypeSupported=(t)=>/ac-3|ec-3/.test(t)||was(t)` });
      await go('/discover/movie/401', 3000);
      await press('ok', 1, 7000);
      ok('asked for with Dolby sound', plays[0]?.sound === 'eac3', plays);
      ok('then plain stereo, the picture still as it is', plays.length === 2 && !plays[1].sound && plays[1].q === plays[0].q && plays[1].start === plays[0].start, plays);
      ok('and it plays', (await ev(`document.querySelector('video')?.currentTime`)) > 0.5 && !(await text()).includes('Playback stopped'), (await text()).slice(0, 200));
      return;
    }
    if (UA) {
      const video = (x) => ev(`(()=>{const v=document.querySelector('video');return v&&(${x})})()`);
      await go('/discover/movie/401', 3000);
      await press('ok', 1, 4500);
      ok('asks for the file itself', files[0] === '/x/a.mkv', files);
      if (way === 'lg') {
        ok('which it can’t play: converted instead', plays.length === 1 && plays[0].start === 0, plays);
        ok('and it does', (await video('v.currentTime')) > 0.5, await video('v.currentTime'));
        await buttonsGone();
        await press('up', 1, 400);
        await press('right', 1, 900);
        await press('ok', 1, 1500);
        ok('not tried again', files.length === 1, files);
        return;
      }
      ok('in the TV’s own player', (await video('v.src')).endsWith('/api/cast/tok/file') && (await video('v.currentTime')) > 0.5 && !plays.length, [await video('v.src'), await video('v.currentTime'), plays]);
      await buttonsGone();
      await press('up', 1, 400);
      ok('with our buttons over it', (await on()) === 'Pause', await on());
      ok('and nothing converted', !(await text()).includes('→') && !(await text()).includes('Converting'), (await text()).slice(0, 300));
      ok('subtitles, drawn here', words.length === 1 && words[0].sub === 0 && (await text()).includes('All hands on deck'), [words, (await text()).slice(0, 200)]);
      await shot('tv-direct');
      await press('toggle', 1, 300);
      await press('right', 1, 300);
      await press('ok', 1, 1600);
      ok('jumps in it', (await video('v.currentTime')) > 11 && !plays.length, [await video('v.currentTime'), plays]);
      ok('and so do the subtitles', words.length === 2 && words[1].start >= 1, words);
      for (let i = 0; i < 6 && (await on()) !== 'Subtitles'; i++) await press('right', 1, 250);
      await press('ok', 1, 500);
      ok('their menu', /English/.test(await on()), await on());
      await press('up', 1, 250);
      await press('ok', 1, 800);
      ok('turned off without starting again', !(await text()).includes('All hands') && words.length === 2 && files.length === 1 && !plays.length, [words, files, plays]);
      await shot('tv-direct-words');
      for (let i = 0; i < 4 && (await path()) === '/player'; i++) await press('back', 1, 600);
      ok('tidied up after', ended.length === 1, ended);
      return;
    }
    await go('/discover/movie/400', 3000);
    await press('ok', 1, 2500);
    ok('plays', (await path()) === '/player' && plays.length === 1 && plays[0].net === 'fast', [plays, await path(), (await text()).slice(0, 300)]);
    ok('a computer isn’t taken for a 4K TV', plays[0].tall === null && sent[0].caps.maxHeight === 1080 && sent[0].caps.isTV === true, [plays, sent[0].caps]);
    await buttonsGone();
    await press('up', 1, 400);
    ok('a press brings the buttons up, on Pause', (await shown()) && /^(Pause|Play)$/.test(await on()), await on());
    await shot('tv-player');
    for (let i = 0; i < 9 && (await on()) !== 'Settings'; i++) await press('right', 1, 250);
    await press('ok', 1, 500);
    for (let i = 0; i < 20 && !/^Stats for nerds/.test(await on()); i++) await press('down', 1, 150);
    await press('ok', 1, 2500);
    const stats = await text();
    ok('stats under headings', ['FILE', 'PLAYING', 'DEVICE', 'CONNECTION', 'Ends at', 'Started in', 'Passthrough'].every((h) => stats.includes(h)), stats);
    await shot('tv-stats');
    await press('down', 1, 300);
    const first = await on();
    await press('down', 1, 300);
    ok('down to the timeline', (await on()) === 'Timeline', [first, await on()]);
    const n = plays.length;
    await press('right', 2, 120);
    await shot('tv-timeline');
    await zz(1300);
    ok('right on it jumps', plays.length === n + 1 && plays[n].start >= plays[0].start + 55, plays);
    await press('up', 1, 400);
    for (let i = 0; i < 6 && (await on()) !== 'Audio'; i++) await press('right', 1, 250);
    ok('reaches Audio', (await on()) === 'Audio', await on());
    await press('ok', 1, 500);
    ok('its menu takes the remote, on what’s playing', /English/.test(await on()), await on());
    await shot('tv-audio');
    await press('down', 3);
    ok('stays in the menu', /French/.test(await on()), await on());
    await press('back', 1, 400);
    ok('Back closes the menu only', (await path()) === '/player' && !(await text()).includes('French'));
    await press('back', 1, 400);
    await zz(400);
    if (await shown()) await press('back', 1, 400);
    ok('then the buttons', (await path()) === '/player' && !(await shown()));
    const m = plays.length;
    await press('right', 1, 200);
    ok('right skips with them down', !(await shown()));
    await shot('tv-skip');
    await zz(1200);
    ok('once', plays.length === m + 1, plays);
    await zz(1500);
    await press('toggle', 1, 400);
    ok('play/pause', await ev(`document.querySelector('video').paused`));
    await press('back', 1, 900);
    ok('Back leaves', (await path()) === '/discover/movie/400', await path());
  },
});
