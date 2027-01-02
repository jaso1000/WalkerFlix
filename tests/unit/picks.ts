// Top Picks for You: a mix of everything you've watched and listed, not more of the last thing. Android's: PicksTest.kt.
import { mixPicks, picksInput } from '../../src/lib/picks';

let failed = 0;
function check(name: string, ok: boolean, got?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${JSON.stringify(got)})`}`);
  if (!ok) failed++;
}
const range = (a: number, z: number) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
const state = (watched: number[], added: number[]) =>
  ({
    progress: Object.fromEntries(watched.map((n) => [`movie:${n}`, { type: 'movie', tmdbId: n, title: 'W', position: 0, duration: 0, updatedAt: n, watched: true }])),
    list: added.map((n) => ({ type: 'movie', tmdbId: n, title: 'L', addedAt: n })),
  }) as unknown as Parameters<typeof picksInput>[0];
const ids = (day: number) => picksInput(state(range(1, 60), range(101, 160)), day).seeds.map((s) => s.id);

const first = ids(1).slice(0, 12);
check('the last few watched', [60, 59, 58].every((n) => first.includes(n)), first);
check('the last few added', [160, 159, 158].every((n) => first.includes(n)), first);
check('and some from any time', first.filter((n) => n < 55 || (n > 100 && n < 155)).length >= 2, first);
check('the same all day', ids(1).join() === ids(1).join());
check('others tomorrow', ids(1).slice(0, 12).join() !== ids(2).slice(0, 12).join());
check('all of it, once', new Set(ids(1)).size === 120 && ids(1).length === 120, ids(1).length);
const part = state([1, 2], [5]);
part.progress['movie:3'] = { ...part.progress['movie:1'], tmdbId: 3, updatedAt: 9, watched: false };
part.progress['tv:4:1:1'] = { ...part.progress['movie:1'], type: 'tv', tmdbId: 4, season: 1, episode: 1, updatedAt: 8 };
part.progress['tv:4:1:2'] = { ...part.progress['tv:4:1:1'], episode: 2, updatedAt: 10, watched: false };
part.progress['tv:6:1:1'] = { ...part.progress['tv:4:1:1'], tmdbId: 6, watched: false };
const only = picksInput(part, 1);
check('only what was finished, and My List', only.seeds.map((s) => s.id).sort().join() === '1,2,4,5', only.seeds);
check('what was only started isn’t picked either', only.exclude.has('movie:3') && only.exclude.has('tv:6') && only.exclude.size === 6, [...only.exclude]);
check('nothing watched or listed', picksInput(state([], []), 1).seeds.length === 0);

// One animated film just watched, three others from before, and six titles of other kinds.
const film = (id: number, genre_ids: number[]) => ({ id, media_type: 'movie', poster_path: '/p.jpg', genre_ids });
const cartoons = range(1, 20).map((n) => film(n, [16, 10751, 35]));
const kinds = [[28, 53], [18], [27, 53], [878, 28], [35, 10749], [80, 18]];
const lists = [cartoons, [...cartoons].reverse(), cartoons.slice(3), cartoons.slice(6), ...kinds.map((g, k) => range(1, 20).map((n) => film(1000 * (k + 1) + n, g)))];
const row = mixPicks(lists, new Set(['movie:1']));
const animated = (n: number) => row.slice(0, n).filter((x) => x.genre_ids.includes(16)).length;
check('an animated film doesn’t fill the row', animated(6) >= 1 && animated(6) <= 2 && animated(20) <= 8, row.slice(0, 20).map((x) => x.id));
check('each of the others gets a look in', new Set(row.slice(0, 10).map((x) => x.genre_ids.join())).size === 7, row.slice(0, 10).map((x) => x.id));
check('never one you have', !row.some((x) => x.id === 1));
check('and the rest still come', row.length === 19 + 120, row.length);
const shared = mixPicks([[film(1, [18]), film(2, [18])], [film(3, [18]), film(2, [18])]], new Set());
check('suggested twice still counts', shared[0].id === 2, shared.map((x) => x.id));
check('only cartoons watched: still cartoons', mixPicks([cartoons], new Set()).length === 20);
process.exit(failed ? 1 : 0);
