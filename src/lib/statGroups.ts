// Stats for nerds and the details in Watch Stats, under headings. The Android apps' are in native/.../ui/StatGroups.kt:
// change them together.
const GROUPS: [string, string[]][] = [
  ['File', ['File', 'Release', 'Size', 'Coming from', 'Container', 'Video', 'Bit rate', 'Tracks', 'Chapters']],
  ['Playing', ['Delivery', 'Playing on', 'Audio', 'Audio out', 'Passthrough', 'Subtitles', 'Position', 'Ends at', 'Speed', 'Skip intro']],
  ['Device', []], // and anything not named here
  ['Connection', ['Buffered ahead', 'Started in', 'Downloading', 'Stalls', 'Connection', 'Server', 'Server sending', 'Limited to', 'Address']],
];
export type StatRow = [string, string];
export interface StatGroup { name: string; rows: StatRow[] }

/** The rows by heading, in each heading's own order. Headings with nothing under them are left out. */
export function statGroups(rows: StatRow[]): StatGroup[] {
  const named = new Set(GROUPS.flatMap(([, keys]) => keys));
  return GROUPS.map(([name, keys]) => ({
    name,
    rows: keys.length ? keys.flatMap((k) => rows.filter((r) => r[0] === k)) : rows.filter((r) => !named.has(r[0])),
  })).filter((g) => g.rows.length);
}

/** In two columns: the file and what's playing, then the device and its connection. */
export const statColumns = (rows: StatRow[], two: boolean): StatGroup[][] => {
  const all = statGroups(rows);
  const left = all.filter((g) => g.name === 'File' || g.name === 'Playing');
  return two && left.length && left.length < all.length ? [left, all.filter((g) => !left.includes(g))] : [all];
};
