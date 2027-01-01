// Adding to someone else's list, and the admin's setting for it.
const profiles = [
    { id: 'default', name: 'Jamie' },
    { id: 'ken', name: 'Kit' },
    { id: 'kid', name: 'Kids', kids: 'little' },
  ],
  added = [];
let active = 'default',
  adder = false;
const others = () => [
  { key: 'u|ken', name: 'Kit', has: added.includes('u|ken') },
  { key: 'u|kid', name: 'Kids', kids: 'little', has: added.includes('u|kid') },
];
const list = [{ tmdbId: 50, type: 'movie', title: 'Harbour Film', poster: null, year: '2020', addedAt: 1 }],
  asks = [];
require('./lib')({
  port: 9471,
  size: [390, 844],
  h: (u, q, b, j) => {
    if (u.startsWith('/api/lists/access')) return (j({ profiles: ['default', ...(adder ? ['ken'] : [])] }), true);
    if (u.startsWith('/api/lists/adders')) {
      if (q.method === 'PUT') adder = JSON.parse(b).on;
      return (
        j([
          { key: 'u|ken', name: 'Kit', on: adder },
          { key: 'u|kid', name: 'Kids', on: false },
        ]),
        true
      );
    }
    if (u.startsWith('/api/lists/')) {
      if (q.method === 'POST') {
        const x = JSON.parse(b);
        asks.push(x);
        added.push(x.key);
      }
      return (j(others()), true);
    }
    if (u.startsWith('/api/profiles/active')) {
      if (q.method === 'PUT') active = JSON.parse(b).id;
      return (j({ id: active }), true);
    }
    if (u === '/api/profiles') return (j(profiles), true);
    if (u.startsWith('/api/watch/')) return (j({ list, progress: {} }), true);
    if (/proxy.*tmdb/.test(u)) {
      const s = JSON.stringify([u, b, q.headers]);
      if (/50\/release_dates/.test(s))
        return (
          j({
            results: [
              { iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'R', release_date: '2020-01-01T00:00:00.000Z' }] },
            ],
          }),
          true
        );
      if (/movie\/50/.test(s))
        return (
          j({
            id: 50,
            title: 'Harbour Film',
            release_date: '2020-01-01',
            runtime: 110,
            genres: [{ id: 16, name: 'Animation' }],
            credits: { cast: [], crew: [] },
            external_ids: {},
            release_dates: {
              results: [
                { iso_3166_1: 'US', release_dates: [{ type: 4, certification: 'R', release_date: '2020-01-01T00:00:00.000Z' }] },
              ],
            },
            status: 'Released',
            results: [],
            overview: 'x',
          }),
          true
        );
      return (j({ results: [], genres: [], logos: [] }), true);
    }
  },
  run: async ({ S, ev, click, see, shot, go, ok, zz, view }) => {
    const open = async (p, ms) => {
      await go(p, ms);
      for (const n of [active === 'ken' ? 'Kit' : 'Jamie'])
        if (await ev(`document.body.innerText.includes('Who’s watching?')`)) {
          await click(n, 1500);
          if ((await ev(`location.pathname`)) !== p) {
            await ev(`history.pushState({},'',${JSON.stringify(p)});dispatchEvent(new PopStateEvent('popstate',{state:{}}))`);
            await zz(1800);
          }
        }
    };
    const has = (t) => ev(`document.body.innerText.includes(${JSON.stringify(t)})`);
    await open('/discover/movie/50', 2500);
    await see('Releases');
    await see('2020 · 110m');
    ok('its age rating', await ev(`!!document.querySelector('[aria-label="Rated R"]')`));
    await shot('lists-page');
    await click('More options', 900);
    await see('Add to someone else’s list');
    await shot('lists-more');
    await click('Add to someone else’s list', 900);
    await see('whose list?');
    ok(
      'not yourself',
      !(await ev(`[...document.querySelectorAll('[role=button],button')].some(b=>b.textContent.trim()==='Jamie')`)),
    );
    await shot('lists-menu');
    await click('Kit', 900);
    await see('On their list');
    ok(
      'added',
      asks.length === 1 && asks[0].key === 'u|ken' && asks[0].item.tmdbId === 50 && asks[0].item.title === 'Harbour Film',
      asks,
    );
    await shot('lists-added');
    await click('Kids', 1200);
    await see('Add it for Kids anyway?');
    await see('Little kids (G, TV-Y, TV-G)');
    ok('asks before an R film goes on a kids list', asks.length === 1, asks);
    await shot('lists-kids');
    await click('Cancel', 800);
    ok('cancelled', asks.length === 1, asks);
    await open('/discover/movie/50', 2500);
    await click('More options', 900);
    await click('Add to someone else’s list', 900);
    await click('Kids', 1200);
    await click('Add anyway', 1200);
    ok(
      'added, saying so',
      asks.length === 2 && asks[1].key === 'u|kid' && asks[1].over === true && asks[0].over === undefined,
      asks,
    );
    await see('whose list?');
    await click('Cancel', 600);
    await open('/discover/movie/50', 2500);
    for (const how of ['hold', 'right-click']) {
      const b = await ev(
        `(()=>{const r=document.querySelector('[aria-label="My List"]').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      );
      const button = how === 'hold' ? 'left' : 'right';
      await S('Input.dispatchMouseEvent', { type: 'mousePressed', ...b, button, clickCount: 1 });
      await zz(how === 'hold' ? 900 : 60);
      await S('Input.dispatchMouseEvent', { type: 'mouseReleased', ...b, button, clickCount: 1 });
      await zz(700);
      await see('Add to someone else’s list');
      ok(how + ' opens it', (await has('Add to My List')) || (await has('Remove from My List')));
      if (how === 'hold') await shot('lists-hold');
      else {
        await click('Add to someone else’s list', 900);
        await see('whose list?');
      }
      await click('Cancel', 700);
    }
    await open('/settings/admin', 2000);
    await see('WATCHING NOW');
    await click('Add to Others’ Lists', 1200);
    await see('Kit');
    await click('Kit', 900);
    for (let i = 0; i < 50 && adder !== true; i++) await zz(100);
    ok('turned on', adder === true);
    await shot('lists-setting');
    await view(1360, 800);
    await open('/discover/movie/50', 2000);
    await shot('lists-wide');
    adder = false;
    active = 'ken';
    await open('/discover/movie/50', 2500);
    await see('Harbour Film');
    await click('More options', 900);
    await see('Hide from kids');
    ok('not offered when off', !(await has('Add to someone else’s list')));
    await open('/settings/admin', 2000);
    ok('setting is the admin’s own', !(await has('Add to Others’ Lists')));
  },
});
