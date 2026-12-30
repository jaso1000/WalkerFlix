// Settings > Admin: watching now, the devices, and changing one.
const P = process.argv[2] ?? 'phone',
  now = Date.now(),
  sent = [];
const base = {
  account: 'sam',
  profiles: [
    { id: 'default', name: 'Sam' },
    { id: 'pkid', name: 'Pip' },
  ],
  limits: {},
  awayLimits: {},
  limitText: '',
  prefer: true,
  own: { known: true, noDts: false, profiles: [] },
  noDts: undefined,
  blocked: false,
  here: false,
  away: false,
};
let devices = [
  {
    ...base,
    own: {
      known: true,
      noDts: true,
      now: { maxHeight: 720, maxMbps: 10, cellHeight: -1, cellMbps: -1 },
      profiles: [
        { id: 'pkid', name: 'Pip', text: '720p and 10 Mbps', only: true },
        { id: 'default', name: 'Sam', text: '1080p', only: false },
      ],
    },
    id: 'a1',
    name: 'Lounge TV',
    model: 'TV app - Sony BRAVIA 4K',
    kind: 'tv',
    version: '0.3.81',
    seen: now - 20e3,
    profile: 'Sam',
    watching: 'Harbour Lights S1 E2',
    limits: { maxMbps: 25 },
    limitText: '25 Mbps',
    noDts: true,
  },
  {
    ...base,
    id: 'b2',
    name: 'Chrome on Windows',
    model: 'Chrome on Windows',
    kind: 'computer',
    seen: now,
    profile: 'Sam',
    here: true,
  },
  {
    ...base,
    id: 'c3',
    name: 'Safari on iPad',
    model: 'Safari on iPad',
    kind: 'tablet',
    seen: now - 3 * 36e5,
    profile: 'Pip',
    lock: { id: 'pkid', name: 'Pip' },
  },
  {
    ...base,
    id: 'd4',
    name: 'Phone app - Pixel 8',
    model: 'Phone app - Pixel 8',
    kind: 'phone',
    version: '0.3.80',
    account: 'robin',
    seen: now - 26 * 36e5,
    away: true,
    blocked: true,
    profile: 'Robin',
  },
  { ...base, id: 'e5', name: 'Firefox on Linux', model: 'Firefox on Linux', kind: 'computer', seen: now - 20 * 864e5, old: true },
  {
    ...base,
    id: 'f6',
    name: 'Unknown device',
    model: 'Unknown device',
    kind: 'unknown',
    own: { known: false, noDts: false, profiles: [] },
    old: true,
  },
];
let refuse = null;
require('./lib')({
  port: P === 'phone' ? 9671 : 9673,
  size: P === 'phone' ? [390, 1150] : [1280, 1000],
  h: (u, q, b, j) => {
    if (refuse && u.startsWith('/api/watch/')) {
      q.res;
      return false;
    }
    if (u === '/api/admin')
      return (
        j({
          watching: [
            {
              key: 'k',
              who: 'Sam',
              title: 'Harbour Lights',
              type: 'tv',
              season: 1,
              episode: 2,
              device: 'Lounge TV',
              state: 'playing',
              percent: 42,
              away: false,
            },
          ],
          kept: { ready: { movie: true, tv: true }, free: 89e9, size: 1.9e12, titles: 12, saving: 2, stuck: 1 },
          accounts: 2,
          devices,
        }),
        true
      );
    if (u.startsWith('/api/admin/devices/')) {
      const id = u.split('/').pop();
      sent.push(q.method + ' ' + id + ' ' + b);
      if (q.method === 'DELETE') devices = devices.filter((d) => (id === 'old' ? !d.old : d.id !== id));
      else {
        const c = JSON.parse(b);
        devices = devices.map((d) =>
          d.id !== id
            ? d
            : {
                ...d,
                ...c,
                name: c.name === undefined ? d.name : c.name || d.model,
                limitText: c.limits?.maxHeight ? c.limits.maxHeight + 'p' : d.limitText,
                lock: c.lock === undefined ? d.lock : c.lock ? d.profiles.find((p) => p.id === c.lock) : undefined,
              },
        );
      }
      return (j(devices), true);
    }
  },
  run: async ({ see, click, shot, go, ok, zz, text, ev, type }) => {
    await go('/settings', 2500);
    await see('Devices, accounts and storage');
    ok('the rest moved', !(await text()).includes('Who Can See Stats'));
    await click('Admin', 1500);
    await see('Harbour Lights · S1 E2');
    await see('DEVICES (5)');
    await see('Lounge TV');
    await see('Prefers 25 Mbps · Avoids DTS');
    await see('Playing is off');
    await see('Locked to Pip');
    await see('12 titles · 82.9 GB free · 2 to save · 1 stuck');
    ok('old ones out of the way', !(await text()).includes('Firefox on Linux'));
    await shot('a82-list-' + P);
    await click('Show 1 not used this week', 400);
    await see('Firefox on Linux');
    await click('Lounge TV', 700);
    await see('TV app - Sony BRAVIA 4K');
    await see('At home · App 0.3.81');
    await see('Watching Harbour Lights S1 E2');
    await shot('a82-device-' + P);
    await click('Highest quality', 600);
    await click('1080p', 700);
    ok('quality, and the bandwidth stays', sent.at(-1) === 'PATCH a1 {"limits":{"maxMbps":25,"maxHeight":1080}}', sent);
    await see('720p and 10 Mbps');
    await click('If only bigger is found', 600);
    await click('Shrink it to fit', 700);
    ok('a limit', sent.at(-1) === 'PATCH a1 {"prefer":false}', sent);
    await click('Avoid DTS', 600);
    await click('Up to the device', 700);
    ok('DTS', sent.at(-1) === 'PATCH a1 {"noDts":null}', sent);
    await click('Turn off playing', 500);
    ok('blocked', sent.at(-1) === 'PATCH a1 {"blocked":true}', sent);
    await click('Lock to a profile', 600);
    await shot('a82-lock-' + P);
    await click('Pip', 700);
    ok('locked', sent.at(-1) === 'PATCH a1 {"lock":"pkid"}', sent);
    await click('Lock to a profile', 600);
    await click('Off', 700);
    ok('let go', sent.at(-1) === 'PATCH a1 {"lock":null}', sent);
    await click('Name', 700);
    await ev(
      `(()=>{const i=document.activeElement.tagName==='INPUT'?document.activeElement:[...document.querySelectorAll('input')].pop();i.focus();i.select()})()`,
    );
    await type('Den TV');
    await click('Save', 800);
    ok('named', sent.at(-1) === 'PATCH a1 {"name":"Den TV"}', sent);
    await see('Den TV');
    await click('Sign out', 700);
    await see('Sign out Den TV?');
    await shot('a82-out-' + P);
    await ev(`[...document.querySelectorAll('[role=button],button')].filter(e=>e.textContent.trim()==='Sign out').pop().click()`);
    await zz(900);
    ok('signed out', sent.at(-1).startsWith('DELETE a1'), sent);
    await see('DEVICES (4)');
    await click('Chrome on Windows', 700);
    await see('You’re using this one');
    ok('nothing to lock yourself out with', !/Sign out|Turn off playing|Lock to/.test(await text()));
    ok('no DTS for a browser', !(await text()).includes('Avoid DTS'));
    await ev(
      `[...document.querySelectorAll('[role=button],[tabindex]')].filter(e=>e.textContent.startsWith('Highest quality')).pop().click()`,
    );
    await zz(600);
    await click('720p', 700);
    ok('away from home', sent.at(-1) === 'PATCH b2 {"awayLimits":{"maxHeight":720}}', sent);
    await shot('a82-here-' + P);
    await click('Back to Admin', 500);
    await see('WATCHING NOW');
    ok('nameless ones aren’t listed', !(await text()).includes('Unknown device'));
    await click('Sign out 2 old sign-ins', 700);
    await see('Sign out 2 old sign-ins?');
    await shot('a82-old-' + P);
    await ev(`[...document.querySelectorAll('[role=button],button')].filter(e=>e.textContent.trim()==='Sign out').pop().click()`);
    await zz(900);
    ok('old ones out', sent.at(-1).startsWith('DELETE old'), sent);
    await see('DEVICES (3)');
    ok('nothing left to clear', !(await text()).includes('old sign-in'));
  },
});
