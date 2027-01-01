import { Ionicons } from '@expo/vector-icons';
import { ServiceName } from '../api/types';
import { colors } from '../theme/colors';
import { StartupSectionId } from './startupScreen';

// Static per-service metadata driving the Settings screen: what each
// service's config page shows (description, placeholder URL, examples),
// and which nav section it owns (if any).
export interface ServiceMeta {
  name: ServiceName;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
  description: string;
  requiresUrl: boolean;
  placeholder: string;
  /** The address with the parts to fill in, shown above the examples. */
  urlTemplate?: string;
  urlExamples?: string[];
  signupUrl?: string;
  /** The nav section this service drives — lets its config page own that section's rename + startup-screen controls. */
  sectionId?: StartupSectionId;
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
    tint: colors.brand,
    description:
      'The Movie Database (TMDB) powers Discover - search, trending/popular/upcoming rows, posters, cast & crew, seasons and episodes.',
    requiresUrl: false,
    placeholder: '',
    signupUrl: 'https://www.themoviedb.org/settings/api',
    sectionId: 'discover',
  },
  {
    name: 'mdblist',
    label: 'MDBList (ratings)',
    icon: 'star',
    tint: colors.accent,
    description: 'IMDb, Rotten Tomatoes (critics and audience) and Metacritic scores on every title, with one free key. Get it on MDBList under Preferences.',
    requiresUrl: false,
    placeholder: '',
    signupUrl: 'https://mdblist.com/preferences/',
  },
  {
    name: 'omdb',
    label: 'OMDb (episode ratings)',
    icon: 'star',
    tint: colors.accent,
    description: 'IMDb scores for single episodes. Without MDBList, also the IMDb, Rotten Tomatoes and Metacritic scores of films and shows.',
    requiresUrl: false,
    placeholder: '',
    signupUrl: 'https://www.omdbapi.com/apikey.aspx',
  },
];

// Whether a nav section should show at all: when nothing it needs is switched off.
export function sectionEnabled(sectionId: StartupSectionId, isEnabled: (name: ServiceName) => boolean): boolean {
  const owners = SERVICE_META.filter((s) => s.sectionId === sectionId);
  return owners.length === 0 || owners.some((o) => isEnabled(o.name));
}
