// Watching offline in the browser: what the app, offline.html, sw.js and dl-worker.js share.
// Plain JS, no build step. Films are files in this site's private storage (OPFS); what's known about
// them, and anything watched that the server hasn't heard yet, is in IndexedDB.
self.WF = (() => {
  let opened;
  const open = () =>
    (opened ??= new Promise((yes, no) => {
      const r = indexedDB.open('walkerflix-offline', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('films', { keyPath: 'id' });
        r.result.createObjectStore('unsent', { keyPath: 'n', autoIncrement: true });
        r.result.createObjectStore('kv');
      };
      r.onsuccess = () => yes(r.result);
      r.onerror = () => no(r.error);
    }));
  /** Runs `go(store)` in one transaction and gives back what its request found. */
  const tx = async (store, mode, go) => {
    const db = await open();
    return new Promise((yes, no) => {
      const t = db.transaction(store, mode);
      const r = go(t.objectStore(store));
      t.oncomplete = () => yes(r && r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('wf-films');
  // A channel doesn't hear itself, so pages also get told directly.
  const ears = new Set();
  const tell = (m) => { channel?.postMessage(m); ears.forEach((f) => f(m)); };
  if (channel) channel.onmessage = (e) => ears.forEach((f) => f(e.data));

  const films = () => tx('films', 'readonly', (s) => s.getAll());
  const film = (id) => tx('films', 'readonly', (s) => s.get(id));
  /** Changes some fields, if it's still there. `only`: and only while it's in one of these states. */
  const patch = async (id, fields, only) => {
    let ok = false;
    await tx('films', 'readwrite', (s) => {
      const r = s.get(id);
      r.onsuccess = () => {
        const f = r.result;
        if (!f || (only && !only.includes(f.state))) return;
        ok = true;
        s.put({ ...f, ...(typeof fields === 'function' ? fields(f) : fields) });
      };
    });
    return ok;
  };
  const dir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('films', { create: true });
  const ACTIVE = ['waiting', 'finding', 'going'];

  const add = async (list) => {
    const have = new Map((await films()).map((f) => [f.id, f]));
    for (const f of list) if (!have.has(f.id) || have.get(f.id).state === 'failed') await tx('films', 'readwrite', (s) => s.put(f));
    tell({ list: true });
    run();
  };
  const pause = async (ids) => {
    for (const id of ids) await patch(id, { state: 'paused', note: '' }, ACTIVE);
    tell({ list: true, stop: ids });
  };
  const start = async (ids) => {
    for (const id of ids) await patch(id, { state: 'waiting', note: '', slips: 0 }, ['paused', 'failed']);
    tell({ list: true });
    run();
  };
  const remove = async (ids) => {
    for (const id of ids) await tx('films', 'readwrite', (s) => s.delete(id));
    tell({ list: true, stop: ids });
    const d = await dir();
    for (const id of ids)
      // The worker may need a moment to let go of it.
      for (let i = 0; i < 20; i++) {
        try { await d.removeEntry(id); break; } catch (e) { if (e.name === 'NotFoundError') break; await new Promise((r) => setTimeout(r, 200)); }
      }
  };

  let worker = null;
  /** Carries on with whatever's waiting. One tab at a time does it (the worker takes a lock). */
  const run = async () => {
    if (typeof Worker === 'undefined' || worker) return;
    if (!(await films()).some((f) => ACTIVE.includes(f.state))) return;
    if (worker) return;
    worker = new Worker('/dl-worker.js?v=41');
    worker.onmessage = () => { worker?.terminate(); worker = null; }; // nothing left
    worker.onerror = () => { worker = null; };
  };

  /** Every piece of a film in playing order: when it starts (film seconds) and where it is in the file. */
  const pieces = (f) => {
    let out = [];
    (f.parts ?? []).forEach((p, n) => {
      if (!p.frags.length) return;
      // Carried on after a break: the new part starts a little before the old one ended.
      out = out.filter((x) => x.t < p.frags[0][0]);
      p.frags.forEach(([t, a, b]) => out.push({ t, a, b, part: n }));
    });
    return out;
  };

  // --- Player settings: the profile's, with changes made offline kept until they can be sent ---
  const kv = (key, change) => tx('kv', 'readwrite', (s) => { const r = s.get(key); r.onsuccess = () => s.put(change(r.result), key); });
  const whose = (me) => `${me.user}/${me.profile}`;
  const prefs = async (me) => {
    const waiting = (await tx('kv', 'readonly', (s) => s.get('unsentPrefs')))?.[whose(me)]?.patch;
    let got = null;
    if (navigator.onLine !== false && !waiting) got = await fetch(`/api/player-prefs/${me.profile}`, { credentials: 'include', signal: AbortSignal.timeout?.(3000) }).then((r) => (r.ok ? r.json() : null)).then((j) => j?.prefs ?? null).catch(() => null);
    if (got) await tx('kv', 'readwrite', (s) => s.put(got, `prefs ${whose(me)}`));
    return { ...(got ?? (await tx('kv', 'readonly', (s) => s.get(`prefs ${whose(me)}`)))), ...waiting };
  };
  const setPrefs = async (me, patch) => {
    await kv(`prefs ${whose(me)}`, (old) => ({ ...old, ...patch }));
    await kv('unsentPrefs', (all = {}) => ({ ...all, [whose(me)]: { user: me.user, profile: me.profile, at: Date.now() + Math.random(), patch: { ...all[whose(me)]?.patch, ...patch } } }));
    await flush();
  };

  // --- Telling the server what was watched ---
  const keyOf = (f) => (f.type === 'tv' ? `tv:${f.tmdbId}:${f.season}:${f.episode}` : `movie:${f.tmdbId}`);
  let last = null; // the save before this one: one a minute is plenty offline
  const watched = async (f, position, duration, played, now = Date.now()) => {
    if (!duration || (position < 60 && position / duration < 0.92)) return;
    const done = position / duration >= 0.92;
    const value = {
      tmdbId: f.tmdbId, type: f.type, title: f.title, poster: f.poster, season: f.season, episode: f.episode, episodeTitle: f.episodeTitle, imdbId: f.imdbId, tvdbId: f.tvdbId, year: f.year, runtimeMinutes: f.runtimeMinutes,
      // "disk": another device then picks a release that suits it, not this small one.
      release: { service: 'disk', title: f.release?.title ?? f.title, link: '', guid: '', size: f.size ?? 0 }, position, duration, watched: done, updatedAt: now,
    };
    await patch(f.id, { pos: { position, duration, watched: done, updatedAt: now } });
    const again = last && last.id === f.id && !last.done && now - last.kept < 60000 ? last.n : undefined;
    const n = await tx('unsent', 'readwrite', (s) => s.put({ ...(again ? { n: again } : {}), user: f.user, profile: f.profile, at: now, op: { op: 'progress-set', value, ...played } }));
    last = { id: f.id, n, done, kept: again ? last.kept : now };
    await flush();
  };
  /** True once there's nothing left to send. */
  const flush = async () => {
    const go = async () => {
      const rows = await tx('unsent', 'readonly', (s) => s.getAll());
      const sets = (await tx('kv', 'readonly', (s) => s.get('unsentPrefs'))) ?? {};
      if (!rows.length && !Object.keys(sets).length) return true;
      if (navigator.onLine === false) return false;
      const who = await fetch('/api/auth/session', { credentials: 'include' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (who?.state !== 'authenticated') return false;
      const now = Date.now();
      let ok = true;
      for (const [k, x] of Object.entries(sets)) {
        if (x.user !== who.username) continue;
        const res = await fetch(`/api/player-prefs/${x.profile}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(x.patch) }).catch(() => null);
        if (!res || (!res.ok && res.status !== 404)) { ok = false; continue; }
        // Changed again meanwhile: that goes next time.
        await kv('unsentPrefs', (all = {}) => { if (all[k]?.at === x.at) delete all[k]; return all; });
      }
      for (const profile of new Set(rows.filter((r) => r.user === who.username).map((r) => r.profile))) {
        const mine = rows.filter((r) => r.user === who.username && r.profile === profile);
        // Done a while ago: the server then keeps anything newer from another device.
        const late = now - mine[mine.length - 1].at > 90000 || now - mine[0].at > 600000;
        for (let i = 0; i < mine.length; i += 500) {
          const batch = mine.slice(i, i + 500);
          const res = await fetch(`/api/watch/${profile}/ops`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ops: batch.map((r) => (late ? { ...r.op, late: r.at } : r.op)) }) }).catch(() => null);
          if (!res || (!res.ok && res.status !== 400)) { ok = false; break; }
          // One changed since it was read stays for next time.
          await tx('unsent', 'readwrite', (s) => batch.forEach((r) => { const q = s.get(r.n); q.onsuccess = () => { if (q.result?.at === r.at) s.delete(r.n); }; }));
        }
      }
      return ok;
    };
    const ok = navigator.locks ? await navigator.locks.request('wf-sync', go) : await go();
    // Chrome then sends it once there's a connection, even with the page closed.
    if (!ok && self.document) navigator.serviceWorker?.ready.then((r) => r.sync?.register('wf-sync')).catch(() => {});
    return ok;
  };

  return {
    films, film, patch, dir, add, pause, start, remove, run, pieces, keyOf, watched, prefs, setPrefs, flush, tell, ACTIVE,
    on: (f) => { ears.add(f); return () => ears.delete(f); },
    get: (k) => tx('kv', 'readonly', (s) => s.get(k)),
    set: (k, v) => tx('kv', 'readwrite', (s) => s.put(v, k)),
    unsent: () => tx('unsent', 'readonly', (s) => s.getAll()),
  };
})();
