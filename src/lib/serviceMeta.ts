import { Ionicons } from '@expo/vector-icons';
import { ServiceName } from '../api/types';
import { colors } from '../theme/colors';
import { StartupSectionId } from './startupScreen';

// Static per-service metadata driving the Settings screen: what each
// service's config page shows (description, placeholder URL, examples),
// which nav section it owns (if any), and a couple of auth-shape flags for
// services that don't fit the common "URL + API key" mold (qBittorrent's
// username/password session auth).
export interface ServiceMeta {
  name: ServiceName;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  description: string;
  requiresUrl: boolean;
  placeholder: string;
  /**
   * The shape of the URL, in placeholder form, shown above `urlExamples` on
   * the config page. Testers reported the concrete examples alone
   * (`http://192.168.1.10:8989`) read as a literal address to copy rather
   * than a pattern to adapt, so this spells out which part is theirs to
   * fill in before the worked examples follow.
   */
  urlTemplate?: string;
  urlExamples?: string[];
  signupUrl?: string;
  /** The nav section this service drives — lets its config page own that section's rename + startup-screen controls. */
  sectionId?: StartupSectionId;
  /** Shows Username/Password fields for services (qBittorrent) whose WebUI authenticates via session login instead of an API key. */
  usesCredentials?: boolean;
  /** When true, the API Key field isn't required to save/test (e.g. it's just an alternate auth path for a reverse proxy). */
  apiKeyOptional?: boolean;
  /** Shows the cert-trust section (Settings screen) for services whose self-signed HTTPS cert may need an explicit, user-reviewed trust decision - see `ServiceConfig.trustedCertFingerprint`. */
  supportsCertTrust?: boolean;
}

// One entry per supported service, in the order they appear on the Settings
// list. Order here is purely display order and has no other effect.
export const SERVICE_META: ServiceMeta[] = [
  {
    name: 'infinidysk',
    label: 'InfiniDysk',
    icon: 'infinite',
    tint: colors.infinidysk,
    description:
      "InfiniDysk is the streaming backend: WalkerFlix hands it the release you pick and it streams the file straight from your Usenet provider, with nothing downloaded. Its section shows what's playing right now, recent streams, file health and your provider connections. Use its admin API key (from InfiniDysk's own settings), not the SABnzbd-style key.",
    requiresUrl: true,
    placeholder: 'http://192.168.1.10:3000',
    urlTemplate: 'http://[your-ip-address]:[infinidysk-port]',
    urlExamples: ['http://192.168.1.10:3000 — another device on your network (default port 3000)', 'http://localhost:3000 — same device as this app'],
    sectionId: 'infinidysk',
  },
  {
    name: 'indexer1',
    label: 'Indexer 1',
    icon: 'search',
    tint: colors.info,
    description: "A Usenet indexer (Newznab API - NZBGeek, DrunkenSlug, NZBFinder and so on). WalkerFlix searches it by IMDb/TVDB id when you press Play. Use the indexer's address (its API lives at <address>/api) and your API key from the indexer's profile page. You can add up to three; they're all searched together.",
    requiresUrl: true,
    placeholder: 'https://api.nzbgeek.info',
    urlTemplate: 'https://[indexer-address]',
    urlExamples: ['https://api.nzbgeek.info', 'https://drunkenslug.com'],
  },
  {
    name: 'indexer2',
    label: 'Indexer 2',
    icon: 'search',
    tint: colors.info,
    description: 'Another Newznab indexer, searched together with the others when you press Play.',
    requiresUrl: true,
    placeholder: 'https://api.nzbgeek.info',
    urlTemplate: 'https://[indexer-address]',
    urlExamples: ['https://api.nzbgeek.info', 'https://drunkenslug.com'],
  },
  {
    name: 'indexer3',
    label: 'Indexer 3',
    icon: 'search',
    tint: colors.info,
    description: 'Another Newznab indexer, searched together with the others when you press Play.',
    requiresUrl: true,
    placeholder: 'https://api.nzbgeek.info',
    urlTemplate: 'https://[indexer-address]',
    urlExamples: ['https://api.nzbgeek.info', 'https://drunkenslug.com'],
  },
  {
    name: 'tmdb',
    label: 'TMDB (Discover)',
    icon: 'film',
    tint: colors.sectionGreen,
    description:
      'The Movie Database (TMDB) powers Discover - search, trending/popular/upcoming rows, posters, cast & crew, seasons and episodes.',
    requiresUrl: false,
    placeholder: '',
    signupUrl: 'https://www.themoviedb.org/settings/api',
    sectionId: 'discover',
  },
  {
    name: 'omdb',
    label: 'OMDb (Rotten Tomatoes)',
    icon: 'star',
    tint: colors.accent,
    description:
      "OMDb supplies the extra IMDb, Rotten Tomatoes, and Metacritic ratings shown on movie and TV detail pages - TMDB alone doesn't provide RT or Metacritic scores.",
    requiresUrl: false,
    placeholder: '',
    signupUrl: 'https://www.omdbapi.com/apikey.aspx',
  },
];

// Whether a nav section should show at all, given which services are
// currently enabled - lets AdaptiveNav (and the section-order screen) hide
// a section entirely when nothing backs it. Every section today has exactly
// one owning service (`SERVICE_META.sectionId`), but this checks ALL of a
// section's owners rather than just the first one a plain `.find()` would
// have returned - written this way after SABnzbd/NZBGet briefly shared one
// "Downloads" section (since reverted to their own sections, each
// independently toggleable, per the user's own preference) exposed that a
// single-owner assumption baked into the original code wasn't safe to keep
// if that ever changes again.
export function sectionEnabled(sectionId: StartupSectionId, isEnabled: (name: ServiceName) => boolean): boolean {
  const owners = SERVICE_META.filter((s) => s.sectionId === sectionId);
  return owners.length === 0 || owners.some((o) => isEnabled(o.name));
}
