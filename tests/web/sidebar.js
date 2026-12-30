// The wide layout's sidebar.

require('./lib')({
  port: 9619,
  size: [1360, 800],
  h: () => false,
  run: async ({ ev, click, go, ok, zz, view, shot }) => {
    const open = () => ev(`!!document.querySelector('[aria-label="Shrink the sidebar"]')`),
      small = () => ev(`!!document.querySelector('[aria-label="Expand the sidebar"]')`);
    await go('/', 2500);
    ok('wide: expanded at first', await open());
    await view(900, 800);
    await zz(500);
    ok('narrower: small, nothing picked', await small());
    await view(1360, 800);
    await zz(500);
    await click('Shrink the sidebar', 600);
    ok('shrunk', await small());
    await go('/', 2500);
    ok('still shrunk after reopening', await small());
    await view(900, 800);
    await zz(400);
    await view(1360, 800);
    await zz(500);
    ok('and after a turn', await small());
    await shot('side75');
    await click('Expand the sidebar', 600);
    await view(900, 800);
    await zz(500);
    ok('expanded stays, narrower too', await open());
    await go('/', 2500);
    ok('and after reopening', await open());
  },
});
