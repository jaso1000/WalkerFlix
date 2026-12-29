// Saves films into this browser: asks the server for one (the same Play as watching), then for it
// converted to what browsers play, and writes that to a file as it comes. The stream can't be asked
// for from a byte onwards, so carrying on after a break starts a new part from the last picture had.
importScripts('/offline-lib.js?v=42');
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
let now = null; // { id, stop }
WF.on((m) => { if (now && m.stop?.includes(now.id)) now.stop.abort(); });

class Final extends Error {} // no use trying again
const api = async (path, body, signal) => {
  const r = await fetch(path, { credentials: 'include', signal, ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new (r.status >= 500 || r.status === 429 || r.status === 401 ? Error : Final)(j.error ?? `The server said ${r.status}`); e.status = r.status; throw e; }
  return j;
};
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const lang = (c) => { try { return c && c !== 'und' ? names.of(c) : ''; } catch { return ''; } };
const same = (a, b) => !!lang(a) && lang(a) === lang(b);

/** The release, its file, and which sound and subtitles to take. */
async function find(f, signal) {
  await WF.patch(f.id, { state: 'finding' }, WF.ACTIVE);
  WF.tell({ list: true });
  const { id } = await api(`/api/play/${f.services}/start`, { ...f.ask, release: f.release?.link ? f.release : undefined, fallback: true }, signal);
  let j;
  try {
    for (;;) {
      j = await api(`/api/play/${f.services}/start/${id}`, null, signal);
      if (j.error) throw new Final(j.error);
      if (j.stream) break;
      await zz(700);
      signal.throwIfAborted();
    }
  } catch (e) {
    if (signal.aborted) fetch(`/api/play/${f.services}/start/${id}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
    throw e;
  }
  const q = encodeURIComponent(j.stream.path);
  const p = await api(`/api/stream/${f.services}/probe?path=${q}`, null, signal);
  const audio = p.audio ?? [];
  let a = audio.findIndex((x) => same(x.language, f.audioLang));
  if (a < 0) a = Math.max(0, audio.findIndex((x) => x.default));
  const subs = (p.subs ?? []).filter((x) => !x.image);
  // subLang: null = off, '' = foreign parts only, or a language. Kept either way, so they can be turned on.
  const s = (f.subLang ? subs.find((x) => same(x.language, f.subLang) && !x.forced) : subs.find((x) => x.forced && same(x.language, audio[a]?.language))) ?? subs.find((x) => same(x.language, 'eng') && !x.forced);
  const segments = await api(`/api/segments?tmdb=${f.tmdbId}${f.imdbId ? `&imdb=${f.imdbId}` : ''}${f.tvdbId ? `&tvdb=${f.tvdbId}` : ''}${f.season !== undefined ? `&season=${f.season}&episode=${f.episode}` : ''}`, null, signal).catch(() => null);
  const got = { path: j.stream.path, release: j.stream.release, duration: p.duration || (f.runtimeMinutes ?? 0) * 60, audio: a, sub: s ? s.index : -1, video: p.video, bitrate: p.bitrate, track: audio[a], chapters: p.chapters ?? [], subLabel: s ? lang(s.language) || 'On' : '', segments };
  // Another file than the one that's half here: start over.
  const other = f.parts?.length && (f.release?.title !== got.release?.title || f.audio !== got.audio);
  await WF.patch(f.id, { ...got, ...(other ? { parts: [] } : {}) }, WF.ACTIVE);
  return WF.film(f.id);
}

const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const type = (b, i) => String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
/** Calls `see(type, from, to)` for each box inside. */
function boxes(b, from, to, see) {
  for (let i = from; i + 8 <= to; ) { const n = u32(b, i) || to - i; if (n < 8) return; see(type(b, i), i + 8, Math.min(to, i + n)); i += n; }
}
/** Ticks a second for each track, from the moov box. */
function scales(b) {
  const out = {};
  boxes(b, 8, b.length, (t, a, z) => {
    if (t !== 'trak') return;
    let id, sc;
    boxes(b, a, z, (t2, a2, z2) => {
      if (t2 === 'tkhd') id = u32(b, a2 + (b[a2] ? 20 : 12));
      if (t2 === 'mdia') boxes(b, a2, z2, (t3, a3) => { if (t3 === 'mdhd') sc = u32(b, a3 + (b[a3] ? 20 : 12)); });
    });
    out[id] = sc;
  });
  return out;
}
/** When a moof's first track starts, in seconds. */
function startOf(b, sc) {
  let at;
  boxes(b, 8, b.length, (t, a, z) => {
    if (t !== 'traf' || at !== undefined) return;
    let id, d;
    boxes(b, a, z, (t2, a2) => {
      if (t2 === 'tfhd') id = u32(b, a2 + 4);
      if (t2 === 'tfdt') d = b[a2] ? u32(b, a2 + 4) * 2 ** 32 + u32(b, a2 + 8) : u32(b, a2 + 4);
    });
    if (d !== undefined && sc[id]) at = d / sc[id];
  });
  return at ?? 0;
}

/** Copies from where it's up to until the stream ends. True if that was the end of the film. */
async function copy(f, signal) {
  const handle = await (await WF.dir()).getFileHandle(f.id, { create: true });
  const file = await handle.createSyncAccessHandle();
  let part;
  let subsTimer;
  try {
    const parts = (f.parts ?? []).filter((p) => p.frags.length);
    // The last piece may be cut short: fetch it again.
    const back = parts.at(-1)?.frags;
    const from = back ? Math.max(0, Math.floor(back.at(-1)[0])) : 0;
    if (back) { back.pop(); if (!back.length) parts.pop(); }
    let at = parts.at(-1)?.frags.at(-1)?.[2] ?? 0;
    file.truncate(at);
    const sid = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
    const res = await fetch(`/api/stream/${f.services}/play?save=1&path=${encodeURIComponent(f.path)}&start=${from}&audio=${f.audio}&q=${f.quality}&sub=${f.sub}&sid=${sid}`, { credentials: 'include', signal });
    if (!res.ok || !res.body) { const e = new Error((await res.json().catch(() => ({}))).error ?? `The server said ${res.status}`); e.status = res.status; throw e; }
    const zero = parseFloat(res.headers.get('X-Stream-Start') ?? '') || 0;
    part = { zero, init: [at, at], frags: [], subsAt: parseFloat(res.headers.get('X-Subs-Start') ?? '') || 0, subs: '' };
    parts.push(part);
    // The words come alongside.
    let heard = 0, words = f.sub < 0;
    let asking = null; // one at a time, or the same words come twice
    const listen = () => (asking ??= (async () => {
      if (words) return;
      const s = await api(`/api/stream/${f.services}/subs?sid=${sid}&from=${heard}`, null, signal).catch(() => null);
      if (s) { part.subs += s.text; heard = s.next; words = s.done; }
    })().finally(() => (asking = null)));
    subsTimer = setInterval(listen, 15000);

    if (!(await WF.patch(f.id, { state: 'going', note: '' }, WF.ACTIVE))) return false;
    WF.tell({ list: true });
    const reader = res.body.getReader();
    let chunks = [], held = 0, need = 8, sc = {}, moof = null, kept = 0, told = 0;
    const save = () => WF.patch(f.id, { parts, size: at }, WF.ACTIVE);
    const write = (b) => {
      let n;
      try { n = file.write(b, { at }); } catch (e) { throw new Final('There’s no room left in this browser'); }
      if (n < b.length) throw new Final('There’s no room left in this browser');
      at += n;
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      held += value.length;
      while (held >= need) {
        // Whole boxes only: joined up once there's enough for one.
        let b = chunks[0];
        if (chunks.length > 1) { b = new Uint8Array(held); let o = 0; for (const c of chunks) { b.set(c, o); o += c.length; } chunks = [b]; }
        const n = u32(b, 0);
        if (n < 8) throw new Error('The stream made no sense');
        if (held < n) { need = n; break; }
        const box = b.subarray(0, n), what = type(b, 0);
        if (what === 'moov') { sc = scales(box); write(box); part.init[1] = at; }
        else if (what === 'moof') { moof = [zero + startOf(box, sc), at]; write(box); }
        else { write(box); if (what === 'mdat' && moof) { part.frags.push([moof[0], moof[1], at]); moof = null; } else if (!part.frags.length) part.init[1] = Math.max(part.init[1], what === 'ftyp' ? at : 0); }
        chunks = [b.subarray(n)]; held -= n; need = 8;
      }
      const t = Date.now();
      if (t - told > 1000) { told = t; WF.tell({ id: f.id, size: at, t: part.frags.at(-1)?.[0] ?? from }); }
      if (t - kept > 4000) { kept = t; file.flush(); if (!(await save())) { await reader.cancel().catch(() => {}); return false; } }
    }
    for (let i = 0; i < 10 && !words; i++) { await listen(); if (!words) await zz(300); }
    file.flush();
    await save();
    const last = part.frags.at(-1)?.[0] ?? 0;
    // The server ends the stream the same way whether it finished or gave up.
    return !f.duration || last > f.duration - Math.max(20, f.duration * 0.01);
  } catch (e) {
    if (part?.frags.length) await WF.patch(f.id, { parts: (f.parts = [...(f.parts ?? []).filter((p) => p !== part && p.frags.length), part]), size: part.frags.at(-1)[2] }, WF.ACTIVE).catch(() => {});
    throw e;
  } finally {
    clearInterval(subsTimer);
    file.close();
  }
}
const reach = (f) => f?.parts?.at(-1)?.frags.at(-1)?.[0] ?? 0;

async function work() {
  for (;;) {
    const f = (await WF.films()).filter((x) => WF.ACTIVE.includes(x.state)).sort((a, b) => a.addedAt - b.addedAt)[0];
    if (!f) return;
    const stop = new AbortController();
    now = { id: f.id, stop };
    try {
      const g = f.path ? f : await find(f, stop.signal);
      if (!g || !g.path) continue;
      const before = reach(g);
      const whole = await copy(g, stop.signal);
      const h = await WF.film(f.id);
      if (!h || !WF.ACTIVE.includes(h.state)) continue;
      if (whole) await WF.patch(f.id, { state: 'ready', slips: 0, savedAt: Date.now() }, WF.ACTIVE);
      else {
        const slips = reach(h) > before + 5 ? 1 : (h.slips ?? 0) + 1;
        // It stops at the same place each time. Nearly all of it is better than none; else say so.
        if (slips >= 4 && reach(h) > h.duration * 0.95) await WF.patch(f.id, { state: 'ready' }, WF.ACTIVE);
        else if (slips >= 4) {
          // Marked as bad, so the next one found is another.
          await api(`/api/play/${h.services}/failed`, { release: h.release, reason: 'Stopped while downloading' }, stop.signal).catch(() => {});
          const tried = (h.tried ?? 0) + 1;
          await WF.patch(f.id, { parts: [], size: 0, path: null, release: null, slips: 0, tried, ...(tried >= 6 ? { state: 'failed', note: 'Every release tried is missing pieces', tried: 0 } : { state: 'waiting' }) }, WF.ACTIVE);
        }
        else { await WF.patch(f.id, { state: 'waiting', slips }, WF.ACTIVE); await zz(3000); }
      }
    } catch (e) {
      if (stop.signal.aborted) { WF.tell({ list: true }); continue; }
      if (e instanceof Final) await WF.patch(f.id, { state: 'failed', note: e.message, slips: 0 }, WF.ACTIVE);
      else if (e.status === 401) return;
      // Its link has gone: find it again.
      else if (e.status === 404 || e.status === 400) await WF.patch(f.id, (x) => ((x.slips ?? 0) >= 2 ? { state: 'failed', note: e.message } : { state: 'waiting', path: null, slips: (x.slips ?? 0) + 1 }), WF.ACTIVE);
      else {
        // No connection, or a busy server. Keep at it for as long as this page is open.
        await WF.patch(f.id, { state: 'waiting', note: navigator.onLine === false ? 'Waiting for a connection' : e.status === 429 || e.status >= 500 ? e.message : 'Waiting for a connection' }, WF.ACTIVE);
        WF.tell({ list: true });
        await Promise.race([zz(8000), new Promise((r) => self.addEventListener('online', r, { once: true }))]);
      }
    } finally {
      now = null;
    }
    WF.tell({ list: true });
  }
}
// Another tab may be on it already: then this one waits its turn.
(navigator.locks ? navigator.locks.request('wf-dl', work) : work()).catch((e) => console.error('[downloads]', e)).finally(() => postMessage('done'));
