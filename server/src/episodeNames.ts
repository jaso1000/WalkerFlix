// Is this release the episode that was asked for? Numbers alone don't say: shows like Pokémon are split into
// seasons differently by TMDB, TheTVDB, the streaming services and disc sets, so "S02E04" can be another
// episode altogether. Most releases also carry the episode's name, and TMDB has all of a show's names, so a
// release that names a different episode is passed over and one that names the right one counts whatever its number.
import { tmdb } from './services/tmdbClient';
import type { SearchTarget } from './services/newznab';

export interface EpisodeNames {
  id: number;
  title: string;
  wanted?: string;
  /** Squeezed-together name -> the episodes called that ("season:episode"), and how it's written. */
  by: Map<string, { eps: Set<string>; name: string }>;
  key: string;
}
type Tv = Extract<SearchTarget, { type: 'tv' }>;

const words = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’`]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** As words, with "|" where a bracket opens: a name never runs on into "[Group]". */
const marked = (s: string) => s.split(/[[(]/).flatMap((p, i) => (i ? ['|', ...words(p)] : words(p)));
const squeeze = (s: string) => words(s).join('');
/** What follows the name in a release: the end of it. */
const TECH = /^(\d{3,4}[pi]|(19|20)\d\d|4k|uhd|sd|hd|web|webdl|webrip|blu|bluray|bdrip|brrip|hdtv|pdtv|sdtv|dvd\w*|dl|rip|remux|nf|netflix|amzn|dsnp|hmax|max|atvp|hulu|pcok|pmtp|cr|red|it|stan|binge|ip|usa?|uk|au|real|repack\d?|rerip|proper|internal|dubbed|dub|subbed|subs?|dual|multi|audio|remastered|extended|uncut|uncensored|unrated|readnfo|nfo|dirfix|complete|custom|hybrid|10bit|8bit|hdr\w*|dv|dovi|sdr|aac\w*|ac3|ddp?\w*|eac3|dts\w*|flac|opus|mp3|truehd|atmos|x26\d|h26\d|h|x|hevc|avc|av1|xvid|divx|vc1|mpeg2|english|eng|german|french|ita|italian|spanish|castellano|latino|truefrench|vostfr|nordic|swedish|danish|norwegian|finnish|dutch|flemish|polish|pl|czech|hungarian|russian|hindi|hebrew|hebdub|japanese|jpn|korean|chinese|portuguese|brazilian)$/;

/** TMDB numbers the halves of a story: "Volcanic Panic (2)". Releases mostly don't. */
const plainName = (s: string) => s.replace(/\s*\((part\s*)?\d+\)\s*$/i, '');

export function addName(to: EpisodeNames, season: number, episode: number, name: string): boolean {
  const w = words(plainName(name));
  const k = w.join('');
  // "Episode 4" says nothing, and "Extended" or "1984" could be about the file.
  if (k.length < 3 || /^(episode|ep|part|chapter|folge)?\d+$/.test(k) || w.every((x) => TECH.test(x))) return false;
  const had = to.by.get(k) ?? { eps: new Set<string>(), name: plainName(name) };
  had.eps.add(`${season}:${episode}`);
  to.by.set(k, had);
  return true;
}

/** All of the show's episode names, or null when they can't be had: then it goes by the numbers as before. */
export async function episodeNames(apiKey: string | undefined, target: Tv): Promise<EpisodeNames | null> {
  if (!apiKey || target.episode === undefined) return null;
  const late = new Promise<null>((r) => setTimeout(() => r(null), 5000).unref());
  return Promise.race([load(apiKey, target).catch(() => null), late]);
}

async function load(key: string, t: Tv): Promise<EpisodeNames | null> {
  const find = async (id: string, source: string) => (await tmdb.get<{ tv_results?: { id: number }[] }>(key, `/find/${id}`, { external_source: source })).tv_results?.[0]?.id;
  const id = (t.tvdbId ? await find(String(t.tvdbId), 'tvdb_id') : undefined) ?? (t.imdbId ? await find(t.imdbId.startsWith('tt') ? t.imdbId : `tt${t.imdbId}`, 'imdb_id') : undefined);
  if (!id) return null;
  const show = await tmdb.get<{ name?: string; seasons?: { season_number: number }[] }>(key, `/tv/${id}`);
  const seasons = (show.seasons ?? []).map((s) => s.season_number);
  const out: EpisodeNames = { id, title: show.name ?? t.title, by: new Map(), key };
  // TMDB takes up to 20 parts to a request.
  const parts: number[][] = [];
  for (let i = 0; i < seasons.length; i += 20) parts.push(seasons.slice(i, i + 20));
  const pages = await Promise.all(parts.map((p) => tmdb.get<Record<string, { episodes?: { episode_number: number; name?: string }[] } | undefined>>(key, `/tv/${id}`, { append_to_response: p.map((n) => `season/${n}`).join(',') })));
  parts.forEach((p, i) => {
    for (const n of p)
      for (const e of pages[i][`season/${n}`]?.episodes ?? []) if (addName(out, n, e.episode_number, e.name ?? '') && n === t.season && e.episode_number === t.episode) out.wanted = plainName(e.name!);
  });
  return out.wanted ? out : null;
}

/** The show's part of a release's name, and what comes after the number. */
function split(release: string, title: string): { show: string[]; rest: string[] } {
  const plain = release.replace(/^(\s*\[[^\]]*\])+/, '').replace(/\.(mkv|mp4|m4v|avi|ts|m2ts|mov|webm|wmv|nzb)$/i, '');
  const m = /(?:^|[^a-z0-9])s\d{1,2}[ ._-]?e\d{1,4}(?:[ ._-]?-?e\d{1,4})*(?![0-9])/i.exec(plain) ?? /(?:^|[^a-z0-9])\d{1,2}x\d{2,3}(?![0-9])/i.exec(plain);
  if (m) return { show: words(plain.slice(0, m.index)), rest: marked(plain.slice(m.index + m[0].length)) };
  // "Show - 086 - Name": the show's own title, then perhaps a number.
  const all = marked(plain).filter((w, i) => w !== '|' || i > 0);
  const own = words(title);
  if (!own.every((w, i) => all[i] === w)) return { show: all, rest: [] };
  let at = own.length;
  while (/^(ep|episode|e?\d{1,4}(v\d)?)$/.test(all[at] ?? '') && !TECH.test(all[at])) at++;
  return { show: own, rest: all.slice(at) };
}

/** `right`: `sure` when that's all of the name there is, not just how it starts. */
export type Verdict = { is: 'right'; sure: boolean } | { is: 'unknown' } | { is: 'wrong'; name: string };

/** Goes by the name in it: the right episode, a different one, or it doesn't say. */
export function judge(names: EpisodeNames, release: string, wanted: { season: number; episode: number }): Verdict {
  const { rest } = split(release, names.title);
  let found: { eps: Set<string>; name: string } | undefined;
  let next = 0;
  let k = '';
  for (let i = 0; i < Math.min(rest.length, 16); i++) {
    k += rest[i];
    const hit = names.by.get(k);
    if (hit) [found, next] = [hit, i + 1];
  }
  if (!found) return { is: 'unknown' };
  const sure = next >= rest.length || rest[next] === '|' || TECH.test(rest[next]);
  // Several episodes called that (two halves of a story): the number has to say which.
  if (found.eps.has(`${wanted.season}:${wanted.episode}`)) return found.eps.size > 1 ? { is: 'unknown' } : { is: 'right', sure };
  return sure ? { is: 'wrong', name: found.name } : { is: 'unknown' };
}

const SAME = /^((19|20)\d\d|usa?|uk|au|nz|ca|jp|the|series|tv|show|anime|animated|dub|dubbed|uncut|complete)$/;
/** Names of other shows among these releases' ("Pokemon Horizons" when it's "Pokémon"), squeezed together. */
export async function otherShows(names: EpisodeNames, releases: string[]): Promise<(release: string) => boolean> {
  const own = words(names.title);
  const showOf = (r: string) => split(r, names.title).show;
  const longer = new Map<string, string>();
  for (const r of releases) {
    const s = showOf(r);
    if (s.length > own.length && own.every((w, i) => s[i] === w) && !s.slice(own.length).every((w) => SAME.test(w))) longer.set(s.join(''), s.join(' '));
  }
  const end = (s: string) => squeeze(s).replace(/(the|tv|animated)?series$/, '');
  const others = new Set<string>();
  await Promise.all(
    [...longer].slice(0, 6).map(async ([k, q]) => {
      const r = await tmdb.get<{ results?: { id: number; name?: string; original_name?: string }[] }>(names.key, '/search/tv', { query: q }).catch(() => null);
      if (r?.results?.some((x) => x.id !== names.id && [x.name, x.original_name].some((n) => n && end(n) === end(k)))) others.add(k);
    })
  );
  return (r) => others.has(showOf(r).join(''));
}

/** What to ask an indexer for by name: "pokemon lost lapras". Nothing if the name is too plain to find it by. */
export function nameQuery(names: EpisodeNames): string | undefined {
  // Release names lose apostrophes in different ways, so those words are left out.
  const n = words((names.wanted ?? '').split(/\s+/).filter((w) => !/['’`]/.test(w)).join(' ')).filter((w, i) => i > 0 || !/^(the|a|an)$/.test(w));
  return n.join('').length >= 4 ? [...words(names.title.replace(/\((19|20)\d\d\)/, '')), ...n].join(' ') : undefined;
}
