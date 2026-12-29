// Whether a section is the one you're in: its own page or anything under it (/settings/navigation is
// Settings). `activePrefixes` (sectionMeta.ts) adds pages of a section that aren't under its address.
// '/' only counts exactly, as every address starts with it.
export function isSectionActive(pathname: string, href: string, activePrefixes: string[] = []): boolean {
  const matchesPrefix = (prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);
  if (href === '/' ? pathname === '/' : matchesPrefix(href)) return true;
  return activePrefixes.some(matchesPrefix);
}
