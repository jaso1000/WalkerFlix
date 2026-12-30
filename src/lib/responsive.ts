import { useWindowDimensions } from 'react-native';
import { useNavChrome } from './navChrome';

// Actual available content width - full window width, minus whichever nav
// rail is currently pinned and reserving real layout space (NavChrome's own
// `sidebarWidth` - see navChrome.ts for exactly what that resolves to per
// tier, including the tabletMedium tier's own compact-vs-expanded toggle).
// Phone width's FloatingPill is absolutely positioned and reserves nothing,
// so sidebarWidth is 0 there and content width equals the full window.
//
// Screens with pages to swipe between MUST size them by this and not by the window: next to a sidebar
// a page as wide as the window has to be scrolled sideways to see all of it.
export function useContentWidth(): number {
  const { width } = useWindowDimensions();
  const { sidebarWidth } = useNavChrome();
  return width - sidebarWidth;
}

// Splits a flat array into an array of arrays of at most `size` items each -
// used to turn a single-column data source into rows of N cards for a
// SectionList/FlatList to render side by side. `size <= 1` is a no-op
// (each item stays in its own row).
export function chunk<T>(items: T[], size: number): T[][] {
  if (size <= 1) return items.map((item) => [item]);
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    result.push(items.slice(i, i + size));
  }
  return result;
}
