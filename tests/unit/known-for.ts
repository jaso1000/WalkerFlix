// What a person's page opens on (src/lib/knownFor.ts). The apps' has the same tests: KnownForTest.kt.
import type { TmdbPersonCredit } from '../../src/api/tmdb';
import { knownFor } from '../../src/lib/knownFor';

let failed = 0;
function check(name: string, ok: boolean, got?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${JSON.stringify(got)})`}`);
  if (!ok) failed++;
}
const cast: TmdbPersonCredit[] = [
  { id: 1, media_type: 'movie', title: 'Little short', character: 'Man', vote_average: 10, vote_count: 2 },
  { id: 2, media_type: 'movie', title: 'Big film', character: 'Hero', vote_average: 7.1, vote_count: 9000, order: 0 },
  { id: 3, media_type: 'tv', name: 'Late show', character: 'Self - Guest', vote_count: 20000, popularity: 900, episode_count: 9, genre_ids: [10767] },
  { id: 4, media_type: 'tv', name: 'Cartoon', character: 'Voice', vote_count: 9500, episode_count: 1 },
  { id: 5, media_type: 'tv', name: 'Own series', character: 'Lead', vote_count: 4000, episode_count: 60 },
  { id: 6, media_type: 'movie', title: 'Small part', character: 'Waiter', vote_count: 10000, order: 40 },
];
const crew: TmdbPersonCredit[] = [
  { id: 2, media_type: 'movie', title: 'Big film', job: 'Producer', department: 'Production', vote_count: 9000 },
  { id: 7, media_type: 'movie', title: 'Directed it', job: 'Director', department: 'Directing', vote_count: 8000 },
];
const l = knownFor(cast, crew, 'Acting');
check('an actor: what they’re known for first, visits and small parts after', l.map((c) => c.id).join() === '2,5,6,7,4,3,1', l);
check('as the part they played, rather than what they produced', l[0].character === 'Hero', l[0]);
check('a director: what they directed', knownFor(cast, crew, 'Directing')[0].id === 7, knownFor(cast, crew, 'Directing'));
check('nothing at all', knownFor([], []).length === 0);
process.exit(failed ? 1 : 0);
