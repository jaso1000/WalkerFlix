// One-off import of an existing library into My List / watch progress:
//  - Radarr movies and Sonarr series -> My List (everything they track)
//  - Plex -> every movie and show in its libraries also into My List, and watch progress: watched movies/episodes, anything part-watched (with its position),
//    and Plex's On Deck (the next episode of shows you're partway through) as Continue Watching.
// URLs and keys come from the request and are used only for this call - nothing is stored.
// Everything is matched to TMDB ids (what the rest of the app uses): Radarr has them; Sonarr v4
// and Plex usually do, with a TMDB lookup by TVDB id as the fallback.
import { ListItem, Progress } from '../watchStore';
import { noSlash, ServiceConfig } from '../types';
import { fetchFor } from './homeGuard';
import { tmdb as tmdbShared, TmdbError } from './tmdbClient';

export interface ImportSources {
  radarr?: { url: string; apiKey: string };
  sonarr?: { url: string; apiKey: string };
  plex?: { url: string; token: string };
}
export interface ImportResult {
  list: ListItem[];
  progress: Progress[];
  counts: { movies: number; shows: number; plexTitles: number; watched: number; inProgress: number; onDeck: number; fromHistory: number };
  warnings: string[];
}

const TIMEOUT = 60_000;
const trim = noSlash;

async function getJson<T>(home: boolean, url: string, headers: Record<string, string>): Promise<T> {
  const res = await fetchFor(home, url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json() as Promise<T>;
}

interface ArrImage {
  coverType: string;
  remoteUrl?: string;
}
const posterOf = (images?: ArrImage[]) => {
  const url = images?.find((i) => i.coverType === 'poster')?.remoteUrl;
  // Radarr's TMDB posters are the original size - the w342 copy is plenty for a grid.
  return url ? url.replace('image.tmdb.org/t/p/original/', 'image.tmdb.org/t/p/w342/') : null;
};

// --- TMDB fallback (TVDB id -> TMDB id) and details for Continue Watching cards ---

function tmdbClient(tmdb?: ServiceConfig) {
  const cache = new Map<string, unknown>();
  async function call<T>(path: string, params: Record<string, string> = {}): Promise<T | null> {
    if (!tmdb?.apiKey) return null;
    const key = `${path}?${new URLSearchParams(params)}`;
    if (cache.has(key)) return cache.get(key) as T;
    try {
      const body = await tmdbShared.get<T>(tmdb.apiKey, path, params);
      cache.set(key, body);
      return body;
    } catch (e) {
      if (e instanceof TmdbError) cache.set(key, null); // it really isn't there
      return null;
    }
  }
  return {
    async tvByTvdb(tvdbId: number): Promise<number | undefined> {
      const r = await call<{ tv_results?: { id: number }[] }>(`/find/${tvdbId}`, { external_source: 'tvdb_id' });
      return r?.tv_results?.[0]?.id;
    },
    async poster(type: 'movie' | 'tv', id: number): Promise<{ poster: string | null; title?: string } | null> {
      const r = await call<{ poster_path?: string; title?: string; name?: string }>(`/${type}/${id}`);
      return r ? { poster: r.poster_path ? `https://image.tmdb.org/t/p/w780${r.poster_path}` : null, title: r.title ?? r.name } : null;
    },
  };
}

// Small pool so a few hundred lookups don't fire at once.
async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

// --- Plex ---

interface PlexGuid {
  id: string;
}
interface PlexItem {
  ratingKey: string;
  type: string;
  title: string;
  year?: number;
  Guid?: PlexGuid[];
  viewOffset?: number;
  viewCount?: number;
  duration?: number;
  lastViewedAt?: number;
  updatedAt?: number;
  addedAt?: number;
  index?: number;
  parentIndex?: number;
  grandparentRatingKey?: string;
  grandparentTitle?: string;
  grandparentKey?: string; // history: "/library/metadata/123"
  viewedAt?: number; // history
  accountID?: number; // history
}
interface PlexContainer {
  MediaContainer: { Metadata?: PlexItem[]; Directory?: { key: string; type: string; title: string }[] };
}
// Plex can cut big library listings short, so read them a page at a time.
async function plexAll(home: boolean, base: string, path: string, h: Record<string, string>): Promise<PlexItem[]> {
  const out: PlexItem[] = [];
  const PAGE = 1000;
  for (let start = 0; start < 200_000; start += PAGE) {
    const sep = path.includes('?') ? '&' : '?';
    const page = (await getJson<PlexContainer>(home, `${base}${path}${sep}X-Plex-Container-Start=${start}&X-Plex-Container-Size=${PAGE}`, h)).MediaContainer.Metadata ?? [];
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

const guidId = (guids: PlexGuid[] | undefined, scheme: string) => {
  const g = guids?.find((x) => x.id.startsWith(`${scheme}://`));
  const n = g ? Number(g.id.slice(scheme.length + 3)) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

/** `home`: the addresses may be in the house. */
export async function runImport(src: ImportSources, tmdb: ServiceConfig | undefined, home: boolean): Promise<ImportResult> {
  const warnings: string[] = [];
  const list: ListItem[] = [];
  const progress: Progress[] = [];
  const counts = { movies: 0, shows: 0, plexTitles: 0, watched: 0, inProgress: 0, onDeck: 0, fromHistory: 0 };
  const t = tmdbClient(tmdb);
  const posters = new Map<string, string | null>(); // "type:tmdbId" -> poster, from Radarr/Sonarr
  const titles = new Map<string, string>();

  if (src.radarr) {
    try {
      const movies = await getJson<{ tmdbId: number; title: string; year?: number; images?: ArrImage[]; added?: string }[]>(
        home,
        `${trim(src.radarr.url)}/api/v3/movie`,
        { 'X-Api-Key': src.radarr.apiKey }
      );
      for (const m of movies) {
        if (!m.tmdbId) continue;
        const poster = posterOf(m.images);
        posters.set(`movie:${m.tmdbId}`, poster);
        list.push({ tmdbId: m.tmdbId, type: 'movie', title: m.title, poster, year: m.year ? String(m.year) : undefined, addedAt: Date.parse(m.added ?? '') || Date.now() });
      }
      counts.movies = list.length;
    } catch (e) {
      warnings.push(`Radarr: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  if (src.sonarr) {
    try {
      const series = await getJson<{ tmdbId?: number; tvdbId?: number; title: string; year?: number; images?: ArrImage[]; added?: string }[]>(
        home,
        `${trim(src.sonarr.url)}/api/v3/series`,
        { 'X-Api-Key': src.sonarr.apiKey }
      );
      const resolved = await pool(series, 6, async (s) => ({ s, tmdbId: s.tmdbId || (s.tvdbId ? await t.tvByTvdb(s.tvdbId) : undefined) }));
      let missing = 0;
      for (const { s, tmdbId } of resolved) {
        if (!tmdbId) {
          missing++;
          continue;
        }
        const poster = posterOf(s.images);
        posters.set(`tv:${tmdbId}`, poster);
        list.push({ tmdbId, type: 'tv', title: s.title, poster, year: s.year ? String(s.year) : undefined, addedAt: Date.parse(s.added ?? '') || Date.now() });
        counts.shows++;
      }
      if (missing) warnings.push(`Sonarr: ${missing} show${missing > 1 ? 's' : ''} had no TMDB match and were skipped.`);
    } catch (e) {
      warnings.push(`Sonarr: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }
  for (const i of list) titles.set(`${i.type}:${i.tmdbId}`, i.title);

  if (src.plex) {
    try {
      const base = trim(src.plex.url);
      const h = { 'X-Plex-Token': src.plex.token };
      const sections = (await getJson<PlexContainer>(home, `${base}/library/sections`, h)).MediaContainer.Directory ?? [];
      const showIds = new Map<string, { tmdbId: number; tvdbId?: number; title: string }>();
      const needsPoster: Progress[] = [];
      const listed = new Set(list.map((i) => `${i.type}:${i.tmdbId}`));
      const plexList: ListItem[] = [];
      const addToList = (type: 'movie' | 'tv', tmdbId: number, title: string, year?: number, addedAt?: number) => {
        const k = `${type}:${tmdbId}`;
        if (listed.has(k)) return;
        listed.add(k);
        plexList.push({ tmdbId, type, title, poster: posters.get(k) ?? null, year: year ? String(year) : undefined, addedAt: (addedAt ?? 0) * 1000 || Date.now() });
      };
      const add = (p: Progress) => {
        progress.push(p);
        if (!p.watched && !posters.has(`${p.type}:${p.tmdbId}`)) needsPoster.push(p);
      };

      for (const sec of sections) {
        if (sec.type === 'movie') {
          const items = await plexAll(home, base, `/library/sections/${sec.key}/all?type=1&includeGuids=1`, h);
          for (const m of items) {
            const tmdbId = guidId(m.Guid, 'tmdb');
            if (!tmdbId) continue;
            addToList('movie', tmdbId, m.title, m.year, m.addedAt);
            const duration = (m.duration ?? 0) / 1000;
            const watched = (m.viewCount ?? 0) > 0 && !m.viewOffset;
            if (!watched && !m.viewOffset) continue;
            const when = (m.lastViewedAt ?? m.addedAt ?? 0) * 1000 || 1;
            add({
              tmdbId, type: 'movie', title: titles.get(`movie:${tmdbId}`) ?? m.title, poster: posters.get(`movie:${tmdbId}`) ?? null,
              position: watched ? 0 : (m.viewOffset ?? 0) / 1000, duration: watched ? 0 : duration, updatedAt: when, watched,
              imdbId: m.Guid?.find((g) => g.id.startsWith('imdb://'))?.id.slice(7), year: m.year, runtimeMinutes: duration ? Math.round(duration / 60) : undefined,
            });
            if (watched) counts.watched++;
            else counts.inProgress++;
          }
        } else if (sec.type === 'show') {
          const shows = await plexAll(home, base, `/library/sections/${sec.key}/all?type=2&includeGuids=1`, h);
          await pool(shows, 6, async (s) => {
            const tvdbId = guidId(s.Guid, 'tvdb');
            const tmdbId = guidId(s.Guid, 'tmdb') ?? (tvdbId ? await t.tvByTvdb(tvdbId) : undefined);
            if (tmdbId) {
              showIds.set(s.ratingKey, { tmdbId, tvdbId, title: s.title });
              addToList('tv', tmdbId, s.title, s.year, s.addedAt);
            }
          });
          const eps = await plexAll(home, base, `/library/sections/${sec.key}/all?type=4`, h);
          // Furthest finished episode and last watch time per show, so an old part-play of an
          // earlier episode (Plex keeps those forever) isn't taken as where you're up to.
          const furthest = new Map<number, { order: number; at: number }>();
          for (const ep of eps) {
            const show = ep.grandparentRatingKey ? showIds.get(ep.grandparentRatingKey) : undefined;
            if (!show || ep.parentIndex === undefined || ep.index === undefined || !(ep.viewCount ?? 0)) continue;
            const cur = furthest.get(show.tmdbId) ?? { order: 0, at: 0 };
            furthest.set(show.tmdbId, { order: Math.max(cur.order, ep.parentIndex * 10_000 + ep.index), at: Math.max(cur.at, (ep.lastViewedAt ?? 0) * 1000) });
          }
          for (const ep of eps) {
            const show = ep.grandparentRatingKey ? showIds.get(ep.grandparentRatingKey) : undefined;
            if (!show || ep.parentIndex === undefined || ep.index === undefined) continue;
            const watched = (ep.viewCount ?? 0) > 0 && !ep.viewOffset;
            if (!watched && !ep.viewOffset) continue;
            const f = furthest.get(show.tmdbId);
            if (!watched && f && ep.parentIndex * 10_000 + ep.index < f.order) continue;
            const duration = (ep.duration ?? 0) / 1000;
            add({
              tmdbId: show.tmdbId, type: 'tv', title: titles.get(`tv:${show.tmdbId}`) ?? show.title, poster: posters.get(`tv:${show.tmdbId}`) ?? null,
              season: ep.parentIndex, episode: ep.index, episodeTitle: ep.title,
              position: watched ? 0 : (ep.viewOffset ?? 0) / 1000, duration: watched ? 0 : duration,
              updatedAt: (ep.lastViewedAt ?? 0) * 1000 || (f?.at ?? 0) + 2 || 1, watched, tvdbId: show.tvdbId,
              runtimeMinutes: duration ? Math.round(duration / 60) : undefined,
            });
            if (watched) counts.watched++;
            else counts.inProgress++;
          }
        }
      }

      // Plex's play history: keeps finished plays even after the file was deleted (watched a season,
      // then cleared it out) - the library itself forgets those. The server owner's plays only
      // (account 1), so other Plex users' viewing isn't mixed in. Matched to a show by Plex's key
      // when the show's still in Plex, else by title against My List; movies by title + year.
      try {
        const norm = (t: string) => t.toLowerCase().replace(/\(\d{4}\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
        const showByTitle = new Map<string, { tmdbId: number; tvdbId?: number; title: string }>();
        for (const v of showIds.values()) showByTitle.set(norm(v.title), v);
        for (const i of list) if (i.type === 'tv' && !showByTitle.has(norm(i.title))) showByTitle.set(norm(i.title), { tmdbId: i.tmdbId, title: i.title });
        const movieByTitle = new Map<string, ListItem>();
        for (const i of [...list, ...plexList]) if (i.type === 'movie') movieByTitle.set(`${norm(i.title)}|${i.year ?? ''}`, i);
        const have = new Set(progress.filter((p) => p.watched).map((p) => `${p.type}:${p.tmdbId}:${p.season ?? ''}:${p.episode ?? ''}`));
        const history = await plexAll(home, base, '/status/sessions/history/all?sort=viewedAt:desc&accountID=1', h);
        for (const hItem of history) {
          if (hItem.accountID !== undefined && hItem.accountID !== 1) continue;
          const at = (hItem.viewedAt ?? 0) * 1000 || 1;
          if (hItem.type === 'episode' && hItem.parentIndex !== undefined && hItem.index !== undefined) {
            const keyId = hItem.grandparentKey?.split('/').pop();
            const show = (keyId && showIds.get(keyId)) || (hItem.grandparentTitle ? showByTitle.get(norm(hItem.grandparentTitle)) : undefined);
            if (!show) continue;
            const k = `tv:${show.tmdbId}:${hItem.parentIndex}:${hItem.index}`;
            if (have.has(k)) continue;
            have.add(k);
            add({
              tmdbId: show.tmdbId, type: 'tv', title: titles.get(`tv:${show.tmdbId}`) ?? show.title, poster: posters.get(`tv:${show.tmdbId}`) ?? null,
              season: hItem.parentIndex, episode: hItem.index, episodeTitle: hItem.title, position: 0, duration: 0, updatedAt: at, watched: true, tvdbId: show.tvdbId,
            });
            counts.fromHistory++;
          } else if (hItem.type === 'movie') {
            const m = movieByTitle.get(`${norm(hItem.title)}|${hItem.year ?? ''}`);
            if (!m) continue;
            const k = `movie:${m.tmdbId}::`;
            if (have.has(k)) continue;
            have.add(k);
            add({ tmdbId: m.tmdbId, type: 'movie', title: m.title, poster: m.poster ?? null, position: 0, duration: 0, updatedAt: at, watched: true });
            counts.fromHistory++;
          }
        }
      } catch (e) {
        warnings.push(`Plex history: ${e instanceof Error ? e.message : 'failed'}`);
      }

      // On Deck: the next episode of shows you're partway through. Added as "not started" so it
      // shows in Continue Watching (and Play starts it from the beginning).
      const deck = (await getJson<PlexContainer>(home, `${base}/library/onDeck`, h)).MediaContainer.Metadata ?? [];
      const latestWatch = new Map<number, number>();
      for (const p of progress) if (p.type === 'tv') latestWatch.set(p.tmdbId, Math.max(latestWatch.get(p.tmdbId) ?? 0, p.updatedAt));
      for (const ep of deck) {
        if (ep.type !== 'episode' || ep.viewOffset) continue; // part-watched ones are already in
        const show = ep.grandparentRatingKey ? showIds.get(ep.grandparentRatingKey) : undefined;
        if (!show || ep.parentIndex === undefined || ep.index === undefined) continue;
        const duration = (ep.duration ?? 0) / 1000;
        add({
          tmdbId: show.tmdbId, type: 'tv', title: titles.get(`tv:${show.tmdbId}`) ?? show.title, poster: posters.get(`tv:${show.tmdbId}`) ?? null,
          season: ep.parentIndex, episode: ep.index, episodeTitle: ep.title, position: 0, duration,
          // Just after the last watched episode, so it sorts where that show was.
          updatedAt: (latestWatch.get(show.tmdbId) ?? Date.now()) + 1, watched: false, tvdbId: show.tvdbId,
          runtimeMinutes: duration ? Math.round(duration / 60) : undefined,
        });
        counts.onDeck++;
      }

      // Continue Watching cards need a picture: TMDB for the few not already known from Radarr/Sonarr.
      const unique = [...new Map(needsPoster.map((p) => [`${p.type}:${p.tmdbId}`, p])).values()].slice(0, 80);
      const found = await pool(unique, 6, (p) => t.poster(p.type, p.tmdbId));
      const byKey = new Map(unique.map((p, i) => [`${p.type}:${p.tmdbId}`, found[i]]));
      for (const p of needsPoster) {
        const f = byKey.get(`${p.type}:${p.tmdbId}`);
        if (f?.poster) p.poster = f.poster;
      }

      // Plex titles Radarr/Sonarr don't have: posters from TMDB (Plex's own artwork needs the token).
      const bare = plexList.filter((i) => !i.poster).slice(0, 1500);
      const art = await pool(bare, 8, (i) => t.poster(i.type, i.tmdbId));
      bare.forEach((i, n) => {
        const a = art[n];
        if (a?.poster) i.poster = a.poster.replace('/t/p/w780/', '/t/p/w342/');
      });
      list.push(...plexList);
      counts.plexTitles = plexList.length;
    } catch (e) {
      warnings.push(`Plex: ${e instanceof Error ? e.message : 'failed'}`);
    }
  }

  // Wide (w780) art reads better on Continue Watching cards than w342 grid posters.
  for (const p of progress) if (p.poster) p.poster = p.poster.replace('/t/p/w342/', '/t/p/w780/');
  return { list, progress, counts, warnings };
}
