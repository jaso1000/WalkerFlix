// How Top Picks for You chooses. Android's is in native/.../data/Discover.kt, with the same rules.
import type { State } from './watchState';

export type Seed = { type: 'movie' | 'tv'; id: number };
interface Item { id: number; media_type?: string; poster_path?: string | null; genre_ids?: number[] }
const keyOf = (x: Item) => `${x.media_type}:${x.id}`;

/** Any order, but the same one all day. */
function shuffled(keys: string[], day: number): string[] {
  const at = (s: string) => {
    let h = 0x811c9dc5 ^ day;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return h ^ (h >>> 13);
  };
  return [...keys].sort((a, b) => at(a) - at(b));
}

/**
 * What it goes by: every film and episode you've finished, however long ago, and everything in My List, taking turns between what you watched
 * last, what you added last and any of it from any time, other ones each day. None of it is ever a pick, and nor is
 * something you've only started.
 */
export function picksInput(watch: Pick<State, 'progress' | 'list'>, day = Math.floor(Date.now() / 86_400_000)): { seeds: Seed[]; exclude: Set<string> } {
  const keys = (items: { type: 'movie' | 'tv'; tmdbId: number }[]) => [...new Set(items.map((i) => `${i.type}:${i.tmdbId}`))];
  const watched = keys(Object.values(watch.progress).filter((p) => p.watched).sort((a, b) => b.updatedAt - a.updatedAt));
  const added = keys([...watch.list].sort((a, b) => b.addedAt - a.addedAt));
  const any = shuffled([...new Set([...watched, ...added])], day);
  const order = new Set<string>();
  any.forEach((k, i) => [watched[i], added[i], k].forEach((x) => x && order.add(x)));
  const seeds = [...order].map((k): Seed => {
    const [type, id] = k.split(':');
    return { type: type as Seed['type'], id: Number(id) };
  });
  return { seeds, exclude: new Set([...order, ...keys(Object.values(watch.progress))]) };
}

/**
 * Puts what each title led to in one order. Being suggested by several of them helps, but each pick makes the
 * next from the same titles, or of the same kind, wait its turn: one animated film doesn't fill the row.
 */
export function mixPicks<T extends Item>(lists: T[][], skip: Set<string>): T[] {
  const all = new Map<string, { item: T; best: number; from: number[] }>();
  lists.forEach((l, n) =>
    l.forEach((item, i) => {
      if (!item.poster_path || skip.has(keyOf(item))) return;
      const was = all.get(keyOf(item));
      if (was) (was.from.push(n), (was.best = Math.max(was.best, 30 - i)));
      else all.set(keyOf(item), { item, best: 30 - i, from: [n] });
    })
  );
  const left = [...all.values()];
  const used = lists.map(() => 0);
  const out: T[] = [];
  while (left.length) {
    const near = out.slice(-5);
    let top = 0;
    let most = -Infinity;
    left.forEach((x, i) => {
      const turns = x.from.reduce((a, n) => a + used[n], 0) / x.from.length;
      const alike = near.reduce((a, o) => a + likeness(x.item.genre_ids, o.genre_ids), 0) / 5;
      const v = ((x.best + 4 * Math.min(x.from.length - 1, 3)) / (1 + turns)) * (1 - 0.8 * alike);
      if (v > most) (most = v), (top = i);
    });
    const [pick] = left.splice(top, 1);
    pick.from.forEach((n) => used[n]++);
    out.push(pick.item);
  }
  return out;
}
/** 0 to 1: how many of their genres two titles share. */
function likeness(a: number[] = [], b: number[] = []): number {
  const both = a.filter((g) => b.includes(g)).length;
  return both ? both / (a.length + b.length - both) : 0;
}
