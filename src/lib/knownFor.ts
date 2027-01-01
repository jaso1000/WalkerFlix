// What a person's page opens on: what they're best known for first. The apps' is data/KnownFor.kt, with the same tests.
import type { TmdbPersonCredit } from '../api/tmdb';

/** Talk shows and the news. */
const CHAT = [10767, 10763];
const AS_SELF = /^(self|himself|herself|themselves)\b|archive footage|uncredited/i;

/** How much a title says about them: how many people have rated it, less for a visit or a small part. */
function weight(c: TmdbPersonCredit, department?: string): number {
  const mine = c.job === undefined ? department === undefined || department === 'Acting' : c.department === department;
  let w = (c.vote_count ?? 0) * (mine ? 1 : 0.2);
  if (c.genre_ids?.some((g) => CHAT.includes(g)) || AS_SELF.test(c.character ?? '')) w *= 0.02;
  else if (c.media_type === 'tv' && (c.episode_count ?? 9) <= 2) w *= 0.1;
  else if ((c.order ?? 0) > 15) w *= 0.3;
  return w;
}

/** Each title once, as what they did most on it. */
export function knownFor(cast: TmdbPersonCredit[], crew: TmdbPersonCredit[], department?: string): TmdbPersonCredit[] {
  const best = new Map<string, { c: TmdbPersonCredit; w: number }>();
  for (const c of [...cast, ...crew]) {
    const key = `${c.media_type}:${c.id}`;
    const w = weight(c, department);
    if (!best.has(key) || w > best.get(key)!.w) best.set(key, { c, w });
  }
  return [...best.values()].sort((a, b) => b.w - a.w || (b.c.popularity ?? 0) - (a.c.popularity ?? 0)).map((x) => x.c);
}
