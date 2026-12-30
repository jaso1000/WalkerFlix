// What the admin set shows on the device in place of its own, live; and the device says what it has.
let limits = '0,0,0,0';
const told = [];
require('./lib')({
  port: 9411,
  h: (u, q, b, j, r) => {
    r.setHeader('X-WalkerFlix-Limits', limits);
    if (u === '/api/device/own') {
      told.push(b);
      return (j({ ok: true }), true);
    }
    if (u.startsWith('/api/player-prefs/')) return (j({ prefs: { maxHeight: 720, maxMbps: 10 } }), true);
  },
  run: async ({ click, see, shot, go, ok, text, ev, zz }) => {
    await go('/settings/playback', 2500);
    await see('720p');
    ok('nothing by the admin', !(await text()).includes('Set by the admin'));
    ok('said at the start', told.length > 0, told);
    await click('Use these limits on', 600);
    await click('This device only', 900);
    ok('says its own', /"limits":\{"default":\{"maxHeight":720,"maxMbps":10/.test(told.at(-1)), told);
    limits = '1080,0,0,0';
    await ev(`fetch('/api/stats/access')`);
    await go('/settings/playback', 2500);
    await see('Set by the admin');
    let t = await text();
    ok(
      'shows the admin’s, and its own where not set',
      /Highest resolution\s*Set by the admin\s*1080p/.test(t) && /Bitrate limit\s*10 Mbps/.test(t),
      t.slice(0, 600),
    );
    await shot('own83');
    await click('Highest resolution', 600);
    ok('can’t be changed here', !(await text()).includes('Best for this screen'));
    limits = '0,0,0,0';
    await go('/settings/playback', 2500);
    t = await text();
    ok('back to its own', !t.includes('Set by the admin') && /Highest resolution\s*720p/.test(t), t.slice(0, 600));
  },
});
