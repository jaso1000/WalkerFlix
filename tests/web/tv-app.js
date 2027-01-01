// What's inside the Samsung and LG apps (tv/shared): asks for the server, opens /tv there, and closes when come back to.
const path = require('path'),
  url = require('url').pathToFileURL(path.join(__dirname, '../../tv/shared/index.html')).href;
require('./lib')({
  port: 9817,
  size: [1920, 1080],
  h: (u, q, b, j) => {
    if (u.startsWith('/api/watch/') && q.method === 'GET') return (j({ list: [], progress: {} }), true);
  },
  run: async ({ S, ev, ok, zz, see, shot, type }) => {
    const press = async (code, key, wait = 400) => {
      for (const t of ['keyDown', 'keyUp']) await S('Input.dispatchKeyEvent', { type: t, key, code: key, windowsVirtualKeyCode: code, ...(code === 13 && t === 'keyDown' ? { text: '\r' } : {}) });
      await zz(wait);
    };
    const open = () => S('Page.navigate', { url });
    await S('Page.addScriptToEvaluateOnNewDocument', { source: `window.webOSSystem={platformBack(){window.name+='closed,'}}` });
    await open();
    await see('Your WalkerFlix server');
    ok('straight to the address', await ev(`document.activeElement.id === 'address'`));
    await shot('tv-app');
    await type('localhost:1');
    await press(13, 'Enter', 800);
    await see('didn\u2019t answer there', 15000);
    ok('keeps what was typed', (await ev(`document.getElementById('address').value`)) === 'localhost:1' && (await ev(`document.activeElement.id`)) === 'go');
    await shot('tv-app-wrong');
    await press(38, 'ArrowUp');
    await ev(`document.getElementById('address').value=''`);
    await type('127.0.0.1:9817/'); // as people type it: no http://, which a browser's own check of an address turns away
    await press(40, 'ArrowDown');
    await press(13, 'Enter', 500);
    await see('Connecting to');
    await shot('tv-app-connecting');
    for (let i = 0; i < 40 && !(await ev(`location.pathname === '/library'`)); i++) await zz(200);
    ok('opens the TV version', (await ev('location.origin')) === 'http://127.0.0.1:9817' && !!(await ev('window.wfTv')), await ev('location.href'));
    // Next time it knows; OK in the meantime changes it.
    await ev('sessionStorage.clear()');
    await S('Page.navigate', { url: 'about:blank' });
    await open();
    await zz(600);
    ok('came back to: closes', (await ev('window.name')).includes('closed'), await ev('window.name'));
    await open();
    await see('Connecting to');
    await press(13, 'Enter');
    ok('OK changes the server', await ev(`!document.getElementById('form').hidden && document.getElementById('address').value === 'http://127.0.0.1:9817'`));
    await zz(1800);
    ok('and it stays', (await ev('location.protocol')) === 'file:');
    await press(461, 'GoBack');
    ok('Back closes', (await ev(`window.name.split('closed').length`)) >= 3, await ev('window.name'));
  },
});
