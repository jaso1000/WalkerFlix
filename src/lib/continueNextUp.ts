// Continue Watching's "Up next" / "New season": for a show whose last episode you finished, the next
// one - S1 E6 after S1 E5, or S2 E1 after the season 1 finale - once it has aired. An episode finished
// in the app carries on from there, even on a rewatch; with only imported or hand-ticked history it's
// the one after the furthest you've watched. A new season moves to the front when it premieres. Shows
// you dropped long ago don't come back: an entry needs you to have watched in the last 60 days, or be
// a new season that premiered after you last watched (in the last 4 months). Removing one just hides
// that episode (`dismissNextUp`), it doesn't touch your history. A show in My List you haven't started
// is there too for the first 30 days after it premieres (`premieres`). Season data comes from TMDB's show
// details, cached on the device for 12 hours. The native apps have the same rules (data/Watch.kt).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { tmdbApi } from '../api/tmdb';
import type { ServiceConfig } from '../api/types';
import { airDay, episodeAfter, latestOut, Seen } from './nextUp';
import { titleInfo } from './recentReleases';
import { itemKey, Progress, progressKey, registerNextUp, State, touchWatchState } from './watchState';

interface ShowInfo {
  at: number;
  seasons: { n: number; count: number; air?: string }[];
  last?: { s: number; e: number };
  next?: string; // when the one after airs
}
const KEY = 'walkerplay_nextup_v1';
const HIDDEN_KEY = 'walkerplay_nextup_hidden';
const TTL = 12 * 3600_000;
const DAY = 86_400_000;
const RECENT = 60 * DAY;
const NEW_SEASON = 120 * DAY;
const NEW_SHOW = 30 * DAY;

let cache: Record<number, ShowInfo> = {};
let hidden = new Set<string>();
let loaded: Promise<void> | null = null;
const load = () =>
  (loaded ??= (async () => {
    try {
      cache = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}');
      hidden = new Set(JSON.parse((await AsyncStorage.getItem(HIDDEN_KEY)) ?? '[]') as string[]);
    } catch {
      // start empty
    }
  })());

const order = (s?: number, e?: number) => (s ?? 0) * 10_000 + (e ?? 0);

/** The finished episodes of each show. */
function finished(s: State): Map<number, Seen[]> {
  const shows = new Map<number, Seen[]>();
  for (const p of Object.values(s.progress)) {
    if (p.type !== 'tv' || !p.watched || p.season === undefined || p.episode === undefined) continue;
    const l = shows.get(p.tmdbId);
    if (l) l.push(p as Seen);
    else shows.set(p.tmdbId, [p as Seen]);
  }
  return shows;
}

/** Shows in My List that have just started, and that you haven't: their first episode. */
function premieres(state: State, latest: Map<string, Progress>, now: number) {
  const begun = new Set(Object.values(state.progress).filter((p) => p.type === 'tv').map((p) => p.tmdbId));
  for (const i of state.list) {
    const info = i.type === 'tv' && !begun.has(i.tmdbId) ? titleInfo(i) : undefined;
    // Something of it has to be out, and not from a season after the first.
    if (!info?.first || !info.episode || info.season !== 1 || hidden.has(`${i.tmdbId}:1:1`)) continue;
    const at = Date.parse(`${info.first}T00:00:00`);
    if (!(at <= now) || now - at > NEW_SHOW) continue;
    latest.set(itemKey('tv', i.tmdbId), {
      tmdbId: i.tmdbId, type: 'tv', title: i.title, poster: i.poster, season: 1, episode: 1, position: 0, duration: 0, watched: false,
      // At the front when it premieres, or when you add it after that.
      updatedAt: Math.min(now, Math.max(at, i.addedAt)), imdbId: info.imdbId, tvdbId: info.tvdbId, year: i.year ? Number(i.year) : undefined, nextUp: true,
    });
  }
}

registerNextUp((state, latest) => {
  const now = Date.now();
  premieres(state, latest, now);
  const lastSeen = new Map<number, number>();
  for (const p of Object.values(state.progress)) if (p.type === 'tv') lastSeen.set(p.tmdbId, Math.max(lastSeen.get(p.tmdbId) ?? 0, p.updatedAt));
  for (const [id, seen] of finished(state)) {
    const far = seen.reduce((a, b) => (order(b.season, b.episode) > order(a.season, a.episode) ? b : a));
    const last = seen.reduce((a, b) => (b.updatedAt - a.updatedAt || order(b.season, b.episode) - order(a.season, a.episode)) > 0 ? b : a);
    // Finished in the app (it has a release), not imported or ticked by hand.
    const played = !!last.release;
    const key = itemKey('tv', id);
    const part = latest.get(key);
    if (part && (!played || part.updatedAt >= last.updatedAt)) continue;
    const from = played ? last : far;
    const info = cache[id];
    const next = info && episodeAfter(from, info.seasons, state.progress, played ? last.updatedAt - 14 * DAY : null);
    if (!next || !info.last || order(next.s, next.e) > order(info.last.s, info.last.e)) continue; // not out yet
    if (hidden.has(`${id}:${next.s}:${next.e}`)) {
      latest.delete(key);
      continue;
    }
    const lastAt = lastSeen.get(id) ?? last.updatedAt;
    const airAt = next.air ? Date.parse(`${next.air}T00:00:00`) : 0;
    const premiered = next.e === 1 && next.s !== from.season && airAt > lastAt && now - airAt < NEW_SEASON;
    if (now - lastAt >= RECENT && !premiered) continue;
    const updatedAt = Math.max(lastAt, airAt);
    // Already partway into that one: carry on where you stopped.
    const begun = state.progress[progressKey('tv', id, next.s, next.e)];
    if (begun && !begun.watched && begun.position > 0 && (begun.release || order(next.s, next.e) > order(far.season, far.episode))) {
      latest.set(key, { ...begun, updatedAt });
      continue;
    }
    latest.set(key, {
      tmdbId: id,
      type: 'tv',
      title: from.title,
      poster: from.poster,
      season: next.s,
      episode: next.e,
      position: 0,
      duration: 0,
      watched: false,
      updatedAt,
      imdbId: from.imdbId,
      tvdbId: from.tvdbId,
      year: from.year,
      nextUp: true,
    });
  }
});

/** "Remove from Continue Watching" on an Up next / New season card: hide that episode only. */
export function dismissNextUp(p: Progress) {
  hidden.add(`${p.tmdbId}:${p.season}:${p.episode}`);
  void AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify([...hidden].slice(-500)));
  touchWatchState();
}

let running = false;
/** Keeps the season data fresh for shows you've finished episodes of. Use on screens showing Continue Watching. */
export function useNextUp(watch: State, config: ServiceConfig | undefined) {
  // Looks again when a show joins them, which can happen while this page sits behind the player.
  const [round, setRound] = useState(0);
  const shows = finished(watch).size;
  useEffect(() => {
    if (!config) return;
    if (running) {
      const again = setTimeout(() => setRound((r) => r + 1), 1500);
      return () => clearTimeout(again);
    }
    running = true;
    void (async () => {
      try {
        await load();
        const ids = [...finished(watch).keys()].filter((id) => !cache[id] || Date.now() - cache[id].at > TTL || (cache[id].next && cache[id].next! <= airDay()));
        let i = 0;
        await Promise.all(
          Array.from({ length: Math.min(4, ids.length) }, async () => {
            while (i < ids.length) {
              const id = ids[i++];
              try {
                const d = await tmdbApi.tvLatestEpisode(config, id);
                const { last, next } = latestOut(d);
                cache[id] = {
                  at: Date.now(),
                  seasons: (d.seasons ?? []).filter((x) => x.season_number > 0).map((x) => ({ n: x.season_number, count: x.episode_count, air: x.air_date ?? undefined })),
                  last: last ? { s: last.season_number, e: last.episode_number } : undefined,
                  next,
                };
              } catch {
                // try again next time
              }
            }
          })
        );
        if (ids.length) void AsyncStorage.setItem(KEY, JSON.stringify(cache));
        touchWatchState();
      } finally {
        running = false;
      }
    })();
    // Only when the shows involved change, not on every progress tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, shows, round]);
}
