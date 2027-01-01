// Settings > Accounts.
let users = [
    { id: '1', username: 'sam', role: 'admin', shared: false, limits: {} },
    { id: '2', username: 'guest', role: 'user', shared: true, limits: { maxHeight: 1080, maxMbps: 15, maxStreams: 2 } },
  ],
  sent = [],
  as = null;
require('./lib')({
  port: 9401,
  h: (u, q, b, j) => {
    if (as && u === '/api/auth/session') return (j(as), true);
    if (!u.startsWith('/api/auth/users')) return;
    const id = u.split('/')[4];
    if (q.method !== 'GET') sent.push([q.method, id, b && JSON.parse(b)]);
    if (q.method === 'POST') {
      users.push({ id: '3', role: 'user', ...JSON.parse(b) });
      return (j(users.at(-1)), true);
    }
    if (q.method === 'PATCH') {
      const x = users.find((z) => z.id === id);
      Object.assign(x, JSON.parse(b));
      return (j(x), true);
    }
    if (q.method === 'DELETE') {
      users = users.filter((z) => z.id !== id);
      return (j({ ok: true }), true);
    }
    return (j(users), true);
  },
  run: async ({ click, see, type, shot, go, ok, text }) => {
    await go('/settings/admin');
    // Accounts moves down when the list above it comes in.
    await see('WATCHING NOW');
    await click('Accounts');
    await see('Uses your services · 1080p · 15 Mbps · 2 devices');
    await shot('users');
    await click('Add account');
    await click('Username');
    await type('pat');
    await click('Password (at least 8 characters)');
    await type('password9');
    await click('Highest quality');
    await shot('users-menu');
    await click('1080p');
    await click('Bandwidth for each device');
    await click('8 Mbps');
    await shot('users-add');
    await click('Add account', 900);
    ok(
      'added',
      JSON.stringify(sent[0]) ===
        '["POST",null,{"username":"pat","password":"password9","shared":true,"home":false,"limits":{"maxHeight":1080,"maxMbps":8}}]',
      sent,
    );
    await see('Uses your services · 1080p · 8 Mbps');
    await click('pat');
    await click('Playing at once');
    await click('1 device');
    await click('Can reach my home network');
    ok('allowed on the home network', JSON.stringify(sent.at(-1)[2]) === '{"home":true}', sent.at(-1));
    await click('Use my services');
    await see('need their own InfiniDysk');
    await click('Highest quality');
    await click('No limit');
    ok('changed', JSON.stringify(sent.at(-1)[2]) === '{"limits":{"maxMbps":8,"maxStreams":1}}', sent.at(-1));
    await click('New password (at least 8 characters)');
    await type('another99');
    await click('Change password');
    await see('signed out everywhere');
    await shot('users-edit');
    await click('Delete account');
    await see('Delete pat?');
    await click('Delete account', 900);
    ok('deleted', sent.at(-1)[0] === 'DELETE');
    await see('guest');
    as = { state: 'authenticated', username: 'pat', role: 'user', shared: true, limits: { maxHeight: 1080 } };
    await go('/settings');
    await see('Limited to 1080p');
    const t = await text();
    ok('nothing to set up for a shared account', !t.includes('SERVICES') && !t.includes('Other sign-ins'), t);
    await shot('users-shared');
  },
});
