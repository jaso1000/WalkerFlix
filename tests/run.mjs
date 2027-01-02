// Runs the web and server tests, several at once.
//
//   npm test                    everything (export the web app first: npx expo export -p web)
//   npm test server             one folder
//   npm test web/kids lists     the ones whose names contain these
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const LIMIT = 150_000;
/** Each web test runs a browser, so half the processors is plenty. */
const JOBS = Math.min(8, Math.max(4, availableParallelism() >> 1));

/** Tests that run more than once, and what each is told. */
const WAYS = {
  'web/admin': ['phone', 'wide'],
  'web/airplay': ['', 'none'],
  'web/backups': ['phone', 'wide'],
  'web/episodes': ['choose', 'epi', 'lock', 'kid', 'wide'],
  'web/hevc': ['plays', 'broken'],
  'web/kept': ['phone', 'wide'],
  'web/kids': ['who', 'kid'],
  'web/mobile-data': ['chrome', 'iphone', 'pc'],
  'web/sections': ['sect'],
  'web/skip-bar': ['', 'wide'],
  'web/stuck': ['big', 'small'],
  'web/spin': ['phone', 'small', 'cover', 'side', 'fold', 'tablet', 'computer'],
  'web/tv': ['around', 'play', 'login', 'show', 'pages', 'samsung', 'lg', 'dolby'],
  'web/windows-server': ['phone', 'wide'],
};
const DIRS = ['unit', 'server', 'web'];
const HELPERS = new Set(['web/lib', 'server/hold-run']);

const all = ['unit', 'server', 'web']
  .flatMap((dir) =>
    readdirSync(path.join(HERE, dir))
      .filter((f) => /\.(js|ts)$/.test(f))
      .map((f) => ({ name: `${dir}/${f.replace(/\.\w+$/, '')}`, file: path.join(HERE, dir, f) }))
      .filter((t) => !HELPERS.has(t.name)),
  )
  .flatMap((t) => {
    // Their ports are fixed, so two that mention the same one take turns. A browser uses the port after its page's.
    const ports = new Set((readFileSync(t.file, 'utf8').match(/\b9[3-9]\d\d\b/g) ?? []).flatMap((p) => [+p, +p + 1]));
    return (WAYS[t.name] ?? ['']).map((way) => ({ ...t, way, ports, label: way ? `${t.name} ${way}` : t.name }));
  });

const wanted = process.argv.slice(2);
const todo = all.filter((t) => !wanted.length || wanted.some((w) => (DIRS.includes(w) ? t.name.startsWith(w + '/') : t.label.includes(w))));
if (!todo.length) {
  console.log('No test is called that. There are:\n' + all.map((t) => '  ' + t.label).join('\n'));
  process.exit(1);
}
const web = process.env.WEB || path.join(ROOT, 'dist');
if (todo.some((t) => t.name.startsWith('web/')) && !existsSync(path.join(web, 'index.html'))) {
  console.log('Export the web app first: npx expo export -p web');
  process.exit(1);
}

// PART=2/3 runs the second third, to share them between machines.
const [part, parts] = (process.env.PART || '1/1').split('/').map(Number);
todo.splice(0, todo.length, ...todo.filter((_, i) => i % parts === part - 1));

const busy = new Set(),
  running = new Set(),
  failed = [],
  skipped = [];
const total = todo.length,
  began = Date.now();
let done = 0;

function start(t) {
  t.ports.forEach((p) => busy.add(p));
  running.add(t);
  const from = Date.now();
  const tsx = path.join(ROOT, 'server/node_modules/tsx/dist/cli.mjs');
  const p = spawn(process.execPath, [...(t.file.endsWith('.ts') ? [tsx] : []), t.file, ...(t.way ? [t.way] : [])], { cwd: ROOT });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  const late = setTimeout(() => ((out += '\nTook too long.'), p.kill()), LIMIT);
  p.on('close', (code) => {
    clearTimeout(late);
    running.delete(t);
    t.ports.forEach((x) => busy.delete(x));
    done++;
    const skip = code === 0 && /^SKIPPED/m.test(out);
    if (code !== 0) failed.push({ ...t, out });
    if (skip) skipped.push(t.label);
    console.log(
      `${code !== 0 ? 'FAIL' : skip ? 'skip' : 'ok  '} ${t.label}  ${Math.round((Date.now() - from) / 1000)} s  (${done}/${total})`,
    );
    next();
  });
}

function next() {
  while (running.size < JOBS) {
    const i = todo.findIndex((t) => ![...t.ports].some((p) => busy.has(p)));
    if (i < 0) break;
    start(todo.splice(i, 1)[0]);
  }
  if (running.size || todo.length) return;
  for (const f of failed) console.log(`\n===== ${f.label}\n${f.out.trim().slice(-4000)}`);
  console.log(
    `\n${total - failed.length - skipped.length} passed, ${failed.length} failed, ${skipped.length} skipped, in ${Math.round((Date.now() - began) / 1000)} s`,
  );
  process.exit(failed.length ? 1 : 0);
}
next();
