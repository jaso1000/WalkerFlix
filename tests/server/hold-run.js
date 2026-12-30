// What hold.js checks, once its server is up.
module.exports = async ({ h, B, ok, idy, zz, http }) => {
  h.store.setServiceConfig('u1', 'default', 'infinidysk', { baseUrl: `http://127.0.0.1:${idy.address().port}`, apiKey: 'k' });
  const M = 1024 * 1024,
    open = (q, d = 1) =>
      new Promise((res, rej) => {
        const r = http.get(
          `${B}/play?path=${encodeURIComponent('/content/a.mkv')}&start=0&${q}`,
          { headers: { 'x-d': d } },
          (m) => {
            const o = { status: m.statusCode, got: 0, ended: false, stop: () => r.destroy(), pause: () => m.pause() };
            m.on('data', (b) => (o.got += b.length));
            m.on('end', () => (o.ended = true));
            m.on('error', () => {});
            res(o);
          },
        );
        r.on('error', () => {});
      });
  const used = async (sid, bytes, u = 'u1') => {
    const r = await fetch(B + '/used', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-u': u },
      body: JSON.stringify({ sid, bytes }),
    });
    return { s: r.status, b: await r.json() };
  };
  const stock = await open('sid=old1234');
  await zz(1500);
  ok('before: a browser that takes everything is flooded', stock.got > 200 * M, stock.got / M);
  stock.stop();
  await zz(200);
  const a = await open('sid=new1234&hold=1', 2);
  await zz(1500);
  ok('now: stops at 32 MB', a.status === 200 && a.got >= 31 * M && a.got <= 32.1 * M, a.got / M);
  await zz(1000);
  ok('and stays there', a.got <= 32.1 * M, a.got / M);
  ok('news is taken', (await used('new1234', 10 * M)).b.ok === true);
  await zz(400);
  ok('10 MB used: 10 MB more', a.got >= 41 * M && a.got <= 42.1 * M, a.got / M);
  await used('new1234', 5 * M);
  await zz(300);
  ok('older news changes nothing', a.got <= 42.1 * M, a.got / M);
  await used('new1234', 9e15);
  await zz(400);
  ok('claiming too much gets only a window', a.got <= 74.2 * M && a.got > 73 * M, a.got / M);
  ok('another account can’t move it', (await used('new1234', 9e15, 'u2')).b.ok === false);
  ok(
    'bad news refused',
    (await used('x', 1)).s === 400 && (await used('new1234', '1')).s === 400 && (await used('new1234', -1)).s === 400,
  );
  a.stop();
  await zz(300);
  ok('forgotten once closed', (await used('new1234', 1)).b.ok === false);
  global.SIZE = 50 * M;
  const b = await open('sid=end1234&hold=1', 3);
  await zz(600);
  ok('held near the end too', b.got < 33 * M && !b.ended);
  for (let i = 0; i < 20 && !b.ended; i++) {
    await used('end1234', b.got);
    await zz(60);
  }
  ok('all of it arrives and it ends', b.ended && b.got === 50 * M, [b.ended, b.got / M]);
  h.store.setUserLimits?.('u1', { maxMbps: 80 });
  global.SIZE = Infinity;
};
