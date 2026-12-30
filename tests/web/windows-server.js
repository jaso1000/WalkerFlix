// Settings > Admin on a Windows server: what's new, updating, and one that didn't work. Docker shows none of it.
const P = process.argv[2] ?? 'phone',
  sent = [];
let server = { version: '0.3.87', auto: false, busy: false },
  down = false;
require('./lib')({
  port: P === 'phone' ? 9871 : 9873,
  size: P === 'phone' ? [390, 1150] : [1280, 1000],
  h: (u, q, b, j) => {
    if (u === '/api/admin') {
      if (down) {
        return false;
      }
      return (
        j({
          watching: [],
          kept: { ready: { movie: false, tv: false }, free: 0, size: 0, titles: 0, saving: 0, stuck: 0 },
          accounts: 1,
          devices: [],
          server,
        }),
        true
      );
    }
    if (u.startsWith('/api/admin/server/')) {
      const w = u.split('/').pop();
      sent.push(q.method + ' ' + w + ' ' + (b || ''));
      if (w === 'look') server = { ...server, newest: '0.3.88' };
      if (w === 'auto') server = { ...server, auto: JSON.parse(b).on };
      if (w === 'update') server = { ...server, busy: true, step: 'downloading' };
      return (j(server), true);
    }
  },
  run: async ({ see, click, shot, go, ok, zz, text, ev }) => {
    await go('/settings/admin', 2500);
    await see('WINDOWS SERVER (BETA)');
    await see('0.3.87');
    await click('Check for updates', 900);
    await see('0.3.88 is out');
    await click('Update by itself', 700);
    ok('at night', sent.at(-1) === 'PUT auto {"on":true}', sent);
    await ev(`window.scrollTo(0,9999);[...document.querySelectorAll('div')].forEach(e=>e.scrollTop=9999)`);
    await shot('win87-' + P);
    await click('Update to 0.3.88', 700);
    await see('Update to 0.3.88?');
    await see('The server is away for a minute or two.');
    ok('asks first', !sent.some((s) => s.startsWith('POST update')));
    await ev(`[...document.querySelectorAll('[role=button],button')].filter(e=>e.textContent.trim()==='Update').pop().click()`);
    await zz(900);
    ok('updating', sent.at(-1).startsWith('POST update'), sent);
    await see('Downloading the update…');
    ok('not twice', !(await text()).includes('Update to 0.3.88'));
    server = { ...server, busy: false, step: undefined, failed: '0.3.88 didn’t start here, so 0.3.87 was put back.' };
    await zz(11000);
    await see('so 0.3.87 was put back');
    await see('Update to 0.3.88');
    server = undefined;
    await go('/settings/admin', 2500);
    await see('STORAGE');
    ok('Docker shows none of it', !(await text()).includes('WINDOWS SERVER'));
  },
});
