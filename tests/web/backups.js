// Settings > Admin > Backups: the list, making one, the second folder's password, downloading, a file from elsewhere and restoring.
const P = process.argv[2] ?? 'phone',
  sent = [];
const day = 86400000,
  now = Date.now();
const one = (id, kind, ago, more) => ({ id, kind, at: now - ago, version: '0.3.98', size: 812000, locked: false, here: true, there: false, ...more });
const B = { auto: true, second: { ready: true, on: false }, list: [one('n1', 'auto', day / 3), one('u1', 'update', day * 2), one('f1', 'manual', day * 5, { here: false, there: true, locked: true })] };
let signedOut = false;
require('./lib')({
  port: P === 'phone' ? 9891 : 9893,
  size: P === 'phone' ? [390, 900] : [1280, 900],
  h: (u, q, b, j, r) => {
    if (u === '/api/auth/session' && signedOut) return (j({ state: 'needs-login' }), true);
    if (!u.startsWith('/api/admin/backups')) return;
    const to = q.method + u.slice('/api/admin/backups'.length);
    if (q.method !== 'GET') sent.push(to + ' ' + String(b).slice(0, 80));
    if (to === 'POST') B.list.unshift(one('m1', 'manual', 0));
    if (to === 'PUT/auto') B.auto = JSON.parse(b).on;
    if (to === 'PUT/second') B.second.on = !!JSON.parse(b).password;
    if (to === 'POST/upload') return (B.list.unshift(one('x1', 'upload', day * 30, { locked: true })), j({ id: 'x1', ...B }), true);
    if (/download$/.test(to)) return (r.writeHead(200, { 'content-type': 'application/octet-stream' }), r.end('locked'), true);
    if (to === 'POST/x1/restore' && !/right/.test(b)) return (r.writeHead(400, { 'content-type': 'application/json' }), r.end('{"error":"Wrong password, or the file is damaged."}'), true);
    if (/restore$/.test(to)) return ((signedOut = true), j({ ok: true }), true);
    if (q.method === 'DELETE') B.list = B.list.filter((x) => x.id !== to.split('/')[1]);
    return (j(B), true);
  },
  run: async ({ see, click, shot, go, ok, zz, text, ev }) => {
    const press = (t) => ev(`[...document.querySelectorAll('[role=button],button')].filter(e=>e.textContent.trim().startsWith(${JSON.stringify(t)})).pop().click()`).then(() => zz(700));
    const open = (t) => ev(`[...document.querySelectorAll('[role=button],button')].find(e=>e.textContent.includes(${JSON.stringify(t)})).click()`).then(() => zz(800));
    const type = (t) => ev(`(()=>{const e=document.querySelector('input[type=password]');e.focus();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(t)});e.dispatchEvent(new Event('input',{bubbles:true}))})()`).then(() => zz(200));
    await go('/settings/backups', 2500);
    await see('BACKUPS (3)');
    await see('Before an update');
    await see('Second folder · Needs its password');
    await shot('backups-' + P);
    await click('Back up now', 900);
    ok('made one', sent.at(-1).startsWith('POST ') && (await text()).includes('BACKUPS (4)'), sent);
    await click('Back up every night', 700);
    ok('nightly off', sent.at(-1) === 'PUT/auto {"on":false}', sent);
    await click('Save a copy in the second folder', 800);
    await see('Choose a password');
    await type('short');
    await press('Next');
    await see('at least 8 characters');
    ok('not a short one', !sent.some((s) => s.startsWith('PUT/second')), sent);
    await click('Save a copy in the second folder', 800);
    await type('a good long one');
    await shot('backups-password-' + P);
    await press('Next');
    await see('Type it again');
    await type('a good lnog one');
    await press('Turn on');
    await see('weren’t the same');
    ok('a slip is caught', !sent.some((s) => s.startsWith('PUT/second')), sent);
    await click('Save a copy in the second folder', 800);
    await type('a good long one');
    await press('Next');
    await type('a good long one');
    await press('Turn on');
    ok('copies on', sent.at(-1) === 'PUT/second {"password":"a good long one"}' && (await text()).includes('Locked with your password'), sent);
    await ev(`window.saved=[];HTMLAnchorElement.prototype.click=function(){saved.push(this.download+' '+this.href.slice(0,5))}`);
    await open('Nightly');
    await shot('backups-one-' + P);
    await press('Download');
    await type('for the download');
    await press('Next');
    await type('for the download');
    await press('Download');
    ok('downloaded, with a password', sent.at(-1) === 'POST/n1/download {"password":"for the download"}' && (await ev('saved.join()')) === 'n1 blob:', [sent, await ev('saved.join()')]);
    await open('Before an update');
    await press('Delete');
    await see('Delete this backup?');
    ok('asks first', !sent.some((s) => s.startsWith('DELETE')));
    await press('Delete');
    ok('deleted', sent.at(-1).startsWith('DELETE/u1'), sent);
    await ev(`HTMLInputElement.prototype.click=function(){const d=new DataTransfer();d.items.add(new File(['abc'],'x.wfbackup'));this.files=d.files;this.onchange()}`);
    await click('Restore from a file', 1000);
    await see('Everyone has to sign in again');
    ok('sent the file', sent.at(-1) === 'POST/upload abc', sent);
    await shot('backups-restore-' + P);
    await press('Restore');
    await see('This backup’s password');
    await type('wrong');
    await press('Restore');
    await see('Wrong password, or the file is damaged.');
    await open('Uploaded');
    await press('Restore');
    await press('Restore');
    await type('the right one');
    await press('Restore');
    await zz(2500);
    ok('restored, and back to signing in', sent.at(-1) === 'POST/x1/restore {"password":"the right one"}' && (await ev('location.pathname')) === '/' && /Password|Sign in|Log in/i.test(await text()), [sent.at(-1), await text()]);
  },
});
