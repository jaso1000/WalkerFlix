// Canonical per-section icon/tint/route data - the single source of truth
// both the persistent Sidebar and the floating pill build their nav items
// from (see src/components/Sidebar.tsx and FloatingPill.tsx).
// `src/lib/serviceMeta.ts` is a deliberately separate, NOT-duplicate
// concern: it's keyed by `ServiceName` (not `SectionId`, and includes
// services with no section at all, like OMDb), and intentionally uses
// outline icon variants for the Settings "SERVICES" list's different
// visual context - don't fold it into this file.
import { Ionicons } from '@expo/vector-icons';
import { SectionId } from './sectionNames';
import { colors } from '../theme/colors';

export interface SectionMeta {
  icon: keyof typeof Ionicons.glyphMap;
  // Settings has no per-section accent color (its rows use the neutral
  // colors.textSecondary throughout), unlike every real nav section.
  tint?: string;
  href: string;
  // Extra path prefixes (beyond `href` itself) that should still count as
  // this section being active - only needed for the two sections whose
  // detail routes use a genuinely different word than their own href
  // (Movies' href is the plural `/movies`, but detail/add pages are the
  // singular `/movie/*`; TV Shows' href is the root `/`, which
  // isSectionActive() deliberately exact-matches rather than prefix-matches
  // - see that file's own comment - so `/series/*` needs to be listed
  // explicitly too). Every other section's detail routes are already
  // nested directly under its own href (`/discover/movie/*`,
  // `/containers/[id]`, `/tautulli/user/[id]`, etc.), so the normal prefix
  // match in isSectionActive() already covers them without this.
  activePrefixes?: string[];
}

export const SECTION_META: Record<SectionId, SectionMeta> = {
  discover: { icon: 'compass', tint: colors.sectionGreen, href: '/discover' },
  library: { icon: 'home', tint: colors.accent, href: '/library' },
  shows: { icon: 'tv', tint: colors.sonarr, href: '/shows' },
  movies: { icon: 'film', tint: colors.info, href: '/movies' },
  spin: { icon: 'shuffle', tint: colors.spin, href: '/spin' },
  // Only for profiles the admin lets see it (src/lib/statsAccess.ts).
  stats: { icon: 'stats-chart', tint: colors.sectionGreen, href: '/stats' },
  franchises: { icon: 'map', tint: colors.franchises, href: '/franchises' },
  infinidysk: { icon: 'infinite', tint: colors.infinidysk, href: '/infinidysk' },
  settings: { icon: 'settings-outline', href: '/settings' },
};

// Default/fallback full display order (Settings always last) - used as the
// starting point for the user-configurable tab order (see
// `src/lib/tabOrder.ts`) and anywhere a canonical "all sections" list is
// needed before any per-profile preference has loaded.
// Discover isn't a nav section any more: its rows and search are part of Home (the library
// section - src/components/LibraryView.tsx); /discover redirects there.
export const SECTION_ORDER: SectionId[] = ['library', 'shows', 'movies', 'spin', 'stats', 'franchises', 'infinidysk', 'settings'];
