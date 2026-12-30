// Settings, page by page.
require('./lib.js')({
  port: 9531,
  size: [420, 1700],
  run: async ({ text, see, go, ok, shot, click }) => {
    await go('/settings', 3000);
    await see('Devices, accounts');
    ok('no Users left', !/\bUsers\b/.test(await text()));
    await shot('accounts-settings');
    await go('/spin/builder', 2500);
    const t = await text();
    ok('wheel switch', !t.includes('Share with everyone'));
    console.log(t.replace(/\s+/g, ' ').slice(0, 300));
  },
});
