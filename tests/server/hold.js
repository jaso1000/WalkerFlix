// The real /play route with a pretend ffmpeg that never runs out, read by a browser that takes everything (Safari) .
const fs = require('fs'),
  os = require('os'),
  path = require('path'),
  http = require('http'),
  R = require('../paths').ROOT;
const D = fs.mkdtempSync(path.join(require('../paths').TMP, 'ho'));
process.env.WALKERLAB_DATA_DIR = D;
fs.writeFileSync(
  D + '/cp.js',
  `const {PassThrough,Readable}=require('stream'),E=require('events');
exports.spawn=(cmd,args)=>{ const p=new E(); p.kill=()=>{ if(!p.dead){p.dead=true;p.stdout.destroy();setImmediate(()=>p.emit('close',255));} }; p.stderr=new PassThrough(); p.stdin=new PassThrough();
 if(cmd==='ffmpeg'&&args.includes('pipe:1')){ let left=global.SIZE??Infinity; p.stdout=new Readable({read(){ if(left<=0)return void this.push(null); const n=Math.min(left,65536); left-=n; this.push(Buffer.alloc(n,1)); }}); p.stdout.on('end',()=>p.emit('close',0)); }
 else { p.stdout=new PassThrough(); setImmediate(()=>{ p.stdout.end(cmd==='ffprobe'?JSON.stringify({format:{duration:'3600',bit_rate:'7000000'},streams:[{index:0,codec_type:'video',codec_name:'h264',width:1920,height:1080},{index:1,codec_type:'audio',codec_name:'aac',channels:2}]}):''); setTimeout(()=>p.emit('close',cmd==='ffprobe'?0:1),30); }); }
 p.stdio=[null,p.stdout,p.stderr,new PassThrough()]; return p; }; exports.execFile=(...a)=>a.at(-1)(new Error('no')); exports.ChildProcess=class{};`,
);
fs.writeFileSync(
  D + '/e.ts',
  `export * from '${R}server/src/streamRoutes'; export * as store from '${R}server/src/store'; export * as lim from '${R}server/src/limits'; export {default as express} from '${R}server/node_modules/express';`,
);
(async () => {
  await require(R + 'server/node_modules/esbuild').build({
    entryPoints: [D + '/e.ts'],
    bundle: true,
    platform: 'node',
    outfile: D + '/o.js',
    logLevel: 'error',
    absWorkingDir: R + 'server',
    plugins: [
      {
        name: 'cp',
        setup(b) {
          b.onResolve({ filter: /^(node:)?child_process$/ }, () => ({ path: D + '/cp.js' }));
        },
      },
    ],
  });
  const h = require(D + '/o.js');
  h.store.initStore();
  let bad = 0;
  const ok = (n, c, x = '') => {
    if (!c) bad++;
    console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x));
  };
  h.store.createUser({ id: 'u1', username: 'a', role: 'admin', passwordHash: 'x', createdAt: 'x' });
  const idy = http
    .createServer((q, r) => {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ url: '/x', token: 't', status: true }));
    })
    .listen(0);
  await new Promise((r) => idy.on('listening', r));
  for (const f of ['setServiceConfig', 'saveService', 'setConfig', 'setService']) if (h.store[f]) console.log('store has', f);
  const app = h.express();
  app.use(h.express.json());
  app.use((q, r, n) => {
    q.userId = q.get('x-u') ?? 'u1';
    q.userRole = 'admin';
    q.device = 'd' + (q.get('x-d') ?? 1);
    n();
  });
  app.use('/s', h.streamRouter);
  global.H = h;
  const s = app.listen(0);
  await new Promise((r) => s.on('listening', r));
  const B = `http://127.0.0.1:${s.address().port}/s/default`;
  require('./hold-run')({ h, B, ok, idy, zz: (ms) => new Promise((r) => setTimeout(r, ms)), http })
    .catch((e) => {
      console.log('FAIL', e);
      bad++;
    })
    .finally(() => {
      console.log(bad + ' failed');
      process.exit(bad ? 1 : 0);
    });
})();
