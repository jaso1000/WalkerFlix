// The spin wheel at each screen's size: big enough to fill it, with the title and buttons always in sight.
const SIZES = { phone: [390, 844], small: [360, 640], cover: [360, 980], side: [740, 360], fold: [780, 960], tablet: [1180, 820], computer: [1920, 1000] };
const mode = process.argv[2],
  size = SIZES[mode],
  big = !['small', 'side'].includes(mode),
  asked = [];
const picture = require('path').join(__dirname, '../../assets/icon.png');
const items = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: `movie-${n}`, mediaType: 'movie', tmdbId: n, title: `Film ${n}`, posterUrl: `/t/p/w342/${n}.png` }));
require('./lib.js')({
  port: 9541,
  size,
  file: (u) => (u.startsWith('/t/p/') ? (asked.push(u), picture) : undefined),
  h: (u, q, b, j) => {
    if (!u.startsWith('/api/wheels/')) return false;
    j([{ id: 'w1', name: 'Film night', items, removeAfterSpin: false, shared: false, createdAt: '', updatedAt: '' }]);
    return true;
  },
  run: async ({ S, ev, see, go, ok, shot, text, zz }) => {
    await go('/spin/w1', 3000);
    await see('Film night');
    /** The poster in the middle, and the button. */
    const look = () =>
      ev(`(()=>{const mid=innerWidth/2,box=[...document.querySelectorAll('img')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,w:r.width,h:r.height,src:e.currentSrc}}).filter(r=>r.w>60&&r.x<innerWidth&&r.x+r.w>0);
        const b=[...document.querySelectorAll('div[dir=auto]')].filter(e=>/^Spin( again)?$/.test(e.textContent)&&e.getBoundingClientRect().height&&e.getBoundingClientRect().y>100).pop().getBoundingClientRect();
        return{posters:box.length,tile:Math.max(...box.map(r=>r.w)),top:Math.min(...box.map(r=>r.y)),bottom:b.bottom,x:b.x+b.width/2,y:b.y+b.height/2,h:innerHeight,srcs:box.map(r=>new URL(r.src).pathname)}})()`);
    const a = await look();
    await shot(`spin-${mode}`);
    const share = (a.tile * 1.5) / a.h;
    ok('fills the screen', big ? a.tile > 280 && (share > 0.5 || a.tile >= size[0] * 0.79) : share > 0.3, a);
    ok('the button is in sight', a.bottom < a.h, a);
    ok('the ones beside it show', a.posters >= 3, a);
    if (big) ok('sits in the middle', Math.abs(a.top - (a.h - a.bottom)) < a.h * 0.22, a);
    // By place: the menu says Spin too.
    for (const type of ['mousePressed', 'mouseReleased']) await S('Input.dispatchMouseEvent', { type, x: a.x, y: a.y, button: 'left', clickCount: 1 });
    await zz(7500);
    await see('Spin again');
    const z = await look();
    await shot(`spin-${mode}-landed`);
    ok('nothing moved', Math.abs(z.tile - a.tile) < 1 && Math.abs(z.bottom - a.bottom) < 2, [a, z]);
    if (big || a.tile <= 260) ok(big ? 'sharp where it stops' : 'small pictures are enough', big ? z.srcs.every((s) => s.includes('/w780/')) : !asked.some((s) => s.includes('/w780/')), z.srcs);
    ok('says what it is', /Film \d/.test(await text()));
  },
});
