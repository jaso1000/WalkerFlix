// Settings > InfiniDysk when it came with the Windows server
const sent = [];
let conf = { isConfigured: true, baseUrl: 'http://127.0.0.1:3002', hasApiKey: true, builtIn: true };
require('./lib')({
  port: 9771,
  size: [390, 900],
  h: (u, q, b, j) => {
    if (u === '/api/config/default/infinidysk') {
      if (q.method === 'PUT') {
        sent.push(b);
        conf = { isConfigured: true, baseUrl: JSON.parse(b).baseUrl, hasApiKey: true };
        j({ ok: true });
        return true;
      }
      j(conf);
      return true;
    }
  },
  run: async ({ see, click, shot, go, ok, text }) => {
    await go('/settings/infinidysk', 2500);
    await see('BUILT IN');
    await see('http://localhost:3002');
    let t = await text();
    ok('nothing to fill in', !/API key|Save|Remove/.test(t), t);
    await shot('b88-built');
    await click('Use another', 600);
    t = await text();
    ok('a different one can be used', /API key/.test(t) && /Save/.test(t) && !/BUILT IN/.test(t), t);
    await shot('b88-other');
  },
});
