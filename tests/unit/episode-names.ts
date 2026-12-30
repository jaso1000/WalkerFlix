// Checks a release is recognised by its episode's name when shows are numbered differently.
// Run: server/node_modules/.bin/tsx tests/unit/episode-names.ts
import { addName, EpisodeNames, judge, nameQuery } from '../../server/src/episodeNames';

let failed = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (got ${got}, wanted ${want})`}`);
  if (!ok) failed++;
}
const show = (title: string, eps: [number, number, string][]): EpisodeNames => {
  const n: EpisodeNames = { id: 1, title, by: new Map(), key: '' };
  for (const [s, e, name] of eps) addName(n, s, e, name);
  return n;
};
const poke = show('Pokémon', [
  [1, 3, 'Ash Catches a Pokémon'],
  [1, 59, 'Volcanic Panic (2)'],
  [1, 60, 'Beach Blank-Out Blastoise'],
  [2, 1, 'Pallet Party Panic'],
  [2, 4, 'The Lost Lapras'],
  [2, 5, 'Fit To Be Tide'],
]);
const is = (n: EpisodeNames, r: string, season: number, episode: number) => {
  const v = judge(n, r, { season, episode });
  return v.is === 'right' ? (v.sure ? 'right' : 'right?') : v.is;
};
check(
  'same number, another episode',
  is(poke, 'Pokemon.the.Series.The.Beginning.S02E04.Volcanic.Panic.1080p.DSNP.USA.USA.US.WEB-DL.AAC2.0.x264-AndreMor', 2, 4),
  'wrong',
);
check(
  'hyphens in the name',
  is(poke, 'Pokemon.the.Series.The.Beginning.S02E05.Beach.Blank-out.Blastoise.1080p.DSNP.WEB-DL.AAC2.0.x264-AndreMor', 2, 5),
  'wrong',
);
check(
  'another number, right episode',
  is(poke, 'Pokemon.the.Series.The.Beginning.S02E30.The.Lost.Lapras.1080p.DSNP.USA.USA.WEB-DL.AAC2.0.x264-AndreMor', 2, 4),
  'right',
);
check('numbered 2x32', is(poke, 'Pokemon - 084-2x32 - Fit To Be Tide [ColdFusion][15816135]', 2, 5), 'right');
check('counted from the first episode', is(poke, '[TESHI].Pokemon-084-The.Lost.Lapras-[TRP]', 2, 4), 'right');
check('accents', is(poke, 'Pokemon.S01E03.Ash.Catches.a.Pokemon.1080p.WEB-DL', 1, 3), 'right');
check('no name', is(poke, 'Pokemon.S02E04.DVDRip.x264-QCF', 2, 4), 'unknown');
check('name in another language', is(poke, 'Pokemon 2x04 [086] El Lapras Perdido [DVDRip][spanish]', 2, 4), 'unknown');
check('a file in a season pack', is(poke, 'Pokemon - S02E31 - Fit to Be Tide.mkv', 2, 5), 'right');
check('search words', nameQuery({ ...poke, wanted: 'The Lost Lapras' }), 'pokemon lost lapras');
const other = show('A Show', [
  [1, 1, 'Home'],
  [1, 2, 'Home Again'],
  [1, 3, 'The Trial (1)'],
  [1, 4, 'The Trial (2)'],
  [1, 5, 'Episode 5'],
  [1, 6, 'Extended'],
  [1, 7, "Don't Look"],
]);
check('longer name wins', is(other, 'A.Show.S01E02.Home.Again.720p.WEB', 1, 1), 'wrong');
check('only starts like another', is(other, 'A.Show.S01E09.Home.Truths.720p.WEB', 1, 5), 'unknown');
check('only starts like the right one', is(other, 'A.Show.S01E09.Home.Truths.720p.WEB', 1, 1), 'right?');
check('two halves go by the number', is(other, 'A.Show.S01E04.The.Trial.1080p.WEB', 1, 3), 'unknown');
check('Extended is about the file', is(other, 'A.Show.S01E01.Extended.1080p.WEB', 1, 1), 'unknown');
check('apostrophes', is(other, 'A.Show.S01E07.Dont.Look.1080p.WEB', 1, 7), 'right');
console.log(failed ? `${failed} failed` : 'All passed');
process.exit(failed ? 1 : 0);
