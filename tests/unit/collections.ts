// TMDB's collections as franchises (server/src/franchises.ts), and how money is written. The apps' money is tested in FranchisesTest.kt.
import { collectionFor } from '../../server/src/franchises';
import { formatMoney } from '../../src/lib/format';

let failed = 0;
function check(name: string, ok: boolean, got?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  (${JSON.stringify(got)})`}`);
  if (!ok) failed++;
}
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const film = (id: number, title: string, release_date?: string, genre_ids = [28]) => ({ id, title, release_date, genre_ids });
const answers: Record<string, Any> = {
  '/collection/1': { name: 'Thunder Collection', overview: 'Two brothers.', backdrop_path: '/c.jpg', parts: [film(4, 'Fourth'), film(3, 'Third', '2027-05-01'), film(1, 'First', '2011-04-21'), film(2, 'Second', '2013-10-30')] },
  '/movie/1': { title: 'First', release_date: '2011-04-21', poster_path: '/1.jpg', runtime: 115, release_dates: { results: [{ iso_3166_1: 'US', release_dates: [{ type: 4, release_date: '2011-09-13T00:00:00Z', certification: 'PG-13' }] }] } },
  '/movie/3': { title: 'Third', release_date: '2027-05-01' },
  '/movie/4': { title: 'Fourth' },
  '/collection/2': { name: 'Just One', parts: [film(1, 'First', '2011-04-21')] },
  '/collection/3': { name: 'Dolls', parts: [film(1, 'First', '2011-04-21', [27]), film(4, 'Fourth')] },
};
const get = (async (_: string, p: string) => {
  if (!answers[p]) throw new Error('not there');
  return answers[p];
}) as Any;
(async () => {
  const a = (await collectionFor('k', 1, 'US', '2027-01-02', { get })) as Any;
  const f = a.franchises[0];
  const items = f.orders[0].chapters[0].items;
  check('in the order they came out, undated last', items.map((i: Any) => i.key).join() === 'movie:1,movie:2,movie:3,movie:4', items);
  check('which are out', items.map((i: Any) => i.state).join() === 'out,out,soon,unknown', items);
  check('its name, story and artwork', f.id === 'collection-1' && f.name === 'Thunder Collection' && f.orders[0].about === 'Two brothers.' && f.art === '/c.jpg' && f.line === '4 films', f);
  check('ratings, for kids profiles', a.titles['movie:1'].certs.US[0] === 'PG-13', a.titles);
  check('one that couldn’t be looked up is there, unrated', a.titles['movie:2'].title === 'Second' && !Object.keys(a.titles['movie:2'].certs).length, a.titles);
  check('one film isn’t a collection', !((await collectionFor('k', 2, 'US', '2027-01-02', { get })) as Any).franchises.length);
  check('horror is on that shelf', ((await collectionFor('k', 3, 'US', '2027-01-02', { get })) as Any).franchises[0].shelf === 'Horror');
  const money = [0, 12, 850_000, 999_600, 1_500_000, 180_000_000, 855_301_806, 999_960_000, 1_349_926_083, 2_000_000_000].map((n) => formatMoney(n));
  check('money', money.join() === ',,US$850K,US$1M,US$1.5M,US$180M,US$855.3M,US$1B,US$1.35B,US$2B', money);
  process.exit(failed ? 1 : 0);
})();
