// Server-side mirrors of the shapes already defined client-side in
// src/api/types.ts, src/lib/profiles.ts, src/lib/sectionNames.ts, and
// src/lib/startupScreen.ts. Duplicated rather than imported: the server is a
// standalone Node project (own package.json/tsconfig, no shared module
// resolution with the Expo app), and these types are small and change rarely
// - if you touch one side, check the other stays in sync.

export type ServiceName = 'tmdb' | 'omdb' | 'infinidysk' | 'indexer1' | 'indexer2' | 'indexer3';

export const INDEXER_SERVICES = ['indexer1', 'indexer2', 'indexer3'] as const;
export type IndexerService = (typeof INDEXER_SERVICES)[number];
export function isIndexerService(value: unknown): value is IndexerService {
  return typeof value === 'string' && (INDEXER_SERVICES as readonly string[]).includes(value);
}

export interface ServiceConfig {
  baseUrl: string;
  apiKey: string;
  username?: string;
  password?: string;
  trustedCertFingerprint?: string;
}

export type SectionId = 'discover' | 'library' | 'shows' | 'movies' | 'spin' | 'stats' | 'franchises' | 'infinidysk' | 'settings';

export type StartupSectionId = Exclude<SectionId, 'settings'>;

export interface Profile {
  id: string;
  name: string;
  /** Kids profile rating limit (enforced by the app). */
  kids?: 'little' | 'older' | 'preteens' | 'teens';
  /** 4-digit switch PIN (a household lock). */
  pin?: string;
  /** A kids profile that only gets what's on its My List: no search, and it can't add to it (watchRoutes.ts). */
  listOnly?: boolean;
  /** Sections a kids profile goes without. */
  noSpin?: boolean;
  noFranchises?: boolean;
  /** Uses this other profile's service configs. */
  servicesFrom?: string;
  color?: number;
  /** A default picture (an emoji). */
  avatar?: string;
  /** An uploaded photo: small square image as a data: URL (resized on the device, ~20 KB). */
  photo?: string;
}

// Only known fields, with sane values, are stored.
export function cleanProfile(p: Profile): Profile {
  const out: Profile = { id: p.id, name: String(p.name).slice(0, 60) };
  if (p.kids === 'little' || p.kids === 'older' || p.kids === 'preteens' || p.kids === 'teens') out.kids = p.kids;
  if (out.kids && p.listOnly === true) out.listOnly = true;
  if (out.kids && p.noSpin === true) out.noSpin = true;
  if (out.kids && p.noFranchises === true) out.noFranchises = true;
  if (typeof p.pin === 'string' && /^\d{4}$/.test(p.pin)) out.pin = p.pin;
  if (isSafeId(p.servicesFrom) && p.servicesFrom !== p.id) out.servicesFrom = p.servicesFrom;
  if (Number.isInteger(p.color) && (p.color as number) >= 0 && (p.color as number) < 100) out.color = p.color;
  if (typeof p.avatar === 'string' && p.avatar.length > 0 && p.avatar.length <= 16 && !/[<>"'&\s]/.test(p.avatar)) out.avatar = p.avatar;
  // Only a base64 image data: URL (never a link the browser would fetch), capped well under the body limit.
  if (typeof p.photo === 'string' && p.photo.length <= 200_000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(p.photo)) out.photo = p.photo;
  return out;
}

// How a profile likes its video: quality limits, subtitles, languages and what happens between
// episodes. Follows the profile onto every device.
export interface PlayerPrefs {
  subSize?: 'xsmall' | 'small' | 'normal' | 'large' | 'huge';
  subColor?: 'white' | 'yellow';
  subLook?: 'outline' | 'shadow' | 'box';
  subPos?: 'bottom' | 'raised';
  autoPlay?: boolean;
  nextAfter?: number;
  stillAfter?: number;
  audioLang?: string;
  /** Play passes over releases without sound in this language. 'any' = don't check; English to begin with. */
  needAudio?: string;
  /** 'off', 'forced' (foreign parts only) or a language code. */
  subs?: string;
  /** Match the TV to the video's frame rate. `matchFps` is what apps before 0.3.21 send. */
  fitFps?: boolean;
  matchFps?: boolean;
  /** 0 = no limit */
  maxHeight?: number;
  /** 0 = no limit */
  maxMbps?: number;
  /** The same on mobile data. -1 = as on Wi-Fi. */
  cellHeight?: number;
  cellMbps?: number;
}

const PLAYER_CHOICES = {
  subSize: ['xsmall', 'small', 'normal', 'large', 'huge'],
  subColor: ['white', 'yellow'],
  subLook: ['outline', 'shadow', 'box'],
  subPos: ['bottom', 'raised'],
} as const;

// Only known fields, with sane values, are stored.
export function cleanPlayerPrefs(body: unknown): PlayerPrefs {
  const p = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, values] of Object.entries(PLAYER_CHOICES)) if ((values as readonly unknown[]).includes(p[k])) out[k] = p[k];
  for (const k of ['autoPlay', 'fitFps', 'matchFps']) if (typeof p[k] === 'boolean') out[k] = p[k];
  const number = (k: string, min: number, max: number) => {
    const v = p[k];
    if (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max) out[k] = v;
  };
  number('nextAfter', 3, 60);
  number('stillAfter', 0, 20);
  number('maxHeight', 0, 4320);
  number('maxMbps', 0, 1000);
  number('cellHeight', -1, 4320);
  number('cellMbps', -1, 1000);
  for (const k of ['audioLang', 'needAudio', 'subs']) if (typeof p[k] === 'string' && /^[A-Za-z]{2,8}([-_][A-Za-z0-9]{1,8}){0,3}$/.test(p[k] as string)) out[k] = p[k];
  return out as PlayerPrefs;
}

export const DEFAULT_PROFILE_ID = 'default';

// One saved Spin wheel - see src/lib/wheels.ts for the client-side
// mirror and the "why" (denormalized snapshot, not a live Sonarr/Radarr
// reference, keyed by each service's own local id rather than tmdbId
// since Sonarr series carry no tmdbId at all).
export type WheelItemMediaType = 'movie' | 'tv';

export interface WheelItem {
  id: string;
  mediaType: WheelItemMediaType;
  tmdbId: number;
  title: string;
  posterUrl?: string;
}

export interface Wheel {
  id: string;
  name: string;
  items: WheelItem[];
  removeAfterSpin: boolean;
  // The account's other profiles can see and change it too. Never another
  // account. Kids profiles don't show shared wheels (the apps do that).
  shared: boolean;
  createdAt: string;
  updatedAt: string;
}

// One login account. Every profile/service-config/etc. below is scoped
// under a user's own id, not global - multiple people can each have their
// own set of Server Profiles on one instance. `role` gates the admin-only
// user-management endpoints (create/delete other users) - there's exactly
// one admin per instance (whoever completed first-run setup), everyone
// else is a plain 'user'.
export interface UserRecord {
  id: string;
  username: string;
  passwordHash: string;
  role: 'admin' | 'user';
  createdAt: string;
  /** Uses the admin's services instead of its own (limits.ts). */
  shared?: boolean;
  limits?: Limits;
}

/** What the admin allows an account; anything missing isn't limited. */
export interface Limits {
  maxHeight?: number;
  /** For each device playing. */
  maxMbps?: number;
  /** Devices playing at once. */
  maxStreams?: number;
}
export function cleanLimits(raw: unknown): Limits {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Limits = {};
  if (r.maxHeight === 1080 || r.maxHeight === 720 || r.maxHeight === 480) out.maxHeight = r.maxHeight;
  if (Number.isInteger(r.maxMbps) && (r.maxMbps as number) >= 1 && (r.maxMbps as number) <= 1000) out.maxMbps = r.maxMbps as number;
  if (Number.isInteger(r.maxStreams) && (r.maxStreams as number) >= 1 && (r.maxStreams as number) <= 20) out.maxStreams = r.maxStreams as number;
  return out;
}

export interface SessionRecord {
  userId: string;
  expiresAt: string;
  /** This device only gets this profile (deviceLock.ts). */
  lock?: string;
  /** The browser's or app's own id, so signing in there again takes this one's place. Never sent to anyone. */
  unit?: string;
  about?: DeviceAbout;
  rules?: DeviceRules;
  own?: DeviceOwn;
}
export const cleanUnit = (v: unknown) => (typeof v === 'string' && /^[a-f0-9]{32,64}$/.test(v) ? v : undefined);
/** What's been set on the device itself, as it told us. */
export interface DeviceOwn {
  noDts?: boolean;
  /** Quality limits for this device only, by profile. 0 = no limit; missing = as the profile has everywhere. */
  limits: Record<string, Partial<Record<'maxHeight' | 'maxMbps' | 'cellHeight' | 'cellMbps', number>>>;
}

/** What a signed-in device has said about itself (devices.ts). */
export interface DeviceAbout {
  /** "TV app - Sony BRAVIA 4K", "Chrome on Windows" */
  name: string;
  /** Of the app; a browser always has the server's. */
  version?: string;
  seen: number;
  away: boolean;
  /** The profile it last watched as. */
  profile?: string;
}
/** What the admin set for one device (Settings > Admin). It goes when the device is signed out. */
export interface DeviceRules {
  name?: string;
  limits?: Limits;
  /** Used instead when it isn't on the home network. Anything missing is the same as at home. */
  awayLimits?: Limits;
  /** The limits only say what to look for first: something bigger still plays when that's all there is. */
  prefer?: boolean;
  /** Always or never avoid DTS. Missing = up to the device. */
  noDts?: boolean;
  /** Nothing plays on it. */
  blocked?: boolean;
}

// One registered browser for web push notifications - a user can have more
// than one (multiple tabs/browsers), so this is an array, not a single
// value. `profileId` records which profile the subscription registered
// under (informational only - delivery is per-user, every registered
// subscription gets every notification relayed for that user, regardless
// of which profile is active on it at relay time). Web-only: native push
// (Expo push tokens) was replaced entirely by local polling - see
// src/lib/notificationPolling.ts's header comment for why - so this no
// longer needs to be a discriminated union of two platforms.
export interface PushDevice {
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
  profileId: string;
  /** The sign-in it belongs to (deviceOf): once that's signed out, nothing is sent. */
  device?: string;
  registeredAt: string;
}

// This server instance's own Web Push identity (not per-user - VAPID
// identifies the sending server, and every user on one instance shares the
// same server). Generated lazily on first use, same pattern as
// getOrCreateNotificationWebhookSecret.
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

// The address Sonarr/Radarr/Lidarr/Overseerr - which typically live on the
// same LAN as this server, not necessarily reachable via whatever public
// domain a browser happens to be using - should use to reach this
// WalkerFlix instance's own webhook receiver. Not per-user: this describes
// the deployment's own network reachability, the same fact regardless of
// which account is logged in. Must be explicitly set by the user (no
// sensible default to guess, unlike VapidKeys' lazy generation). One
// address for every service uniformly - not derived per-service from each
// *arr app's own baseUrl (an earlier design this session that added
// complexity for no real benefit in the common case: most home-lab setups
// have every service, including this one, reachable at the same host).
export interface WebhookCallback {
  scheme: 'http' | 'https';
  host: string;
  port: number;
}

// The full at-rest shape, encrypted as one blob. Every field below `users`/
// `sessions` is keyed first by userId, then exactly the same way it was
// before multi-user support (profileId, then service/section/etc.) - see
// store.ts's own migration in initStore() for how an existing single-admin
// v1 file becomes this shape (the old admin becomes the first user, all
// their existing data moves under that user's new id, nothing is lost).
export interface StoreFile {
  v: 2;
  users: Record<string, UserRecord>;
  sessions: Record<string, SessionRecord>;
  profiles: Record<string, Profile[]>;
  activeProfileId: Record<string, string>;
  serviceConfigs: Record<string, Record<string, Partial<Record<ServiceName, ServiceConfig>>>>;
  sectionNames: Record<string, Record<string, Partial<Record<SectionId, string>>>>;
  serviceEnabled: Record<string, Record<string, Partial<Record<ServiceName, boolean>>>>;
  startupScreen: Record<string, Record<string, StartupSectionId>>;
  tabOrder: Record<string, Record<string, StartupSectionId[]>>;
  playerPrefs: Record<string, Record<string, PlayerPrefs>>;
  /** Profiles the admin let see Watch Stats, as `userId|profileId` (the admin's own always can). */
  statsViewers?: string[];
  /** Profiles the admin lets add to other people's My List, the same way. */
  listAdders?: string[];
  // Spin's saved wheels - the first per-profile ARRAY field in the store
  // (pushDevices below is array-shaped but keyed by userId only, not
  // per-profile). See src/lib/wheels.ts for the client-side mirror.
  wheels: Record<string, Record<string, Wheel[]>>;
  // Push notifications (see notificationRoutes.ts) - registered devices are
  // keyed by userId only (delivery is per-user); prefs and webhook secrets
  // follow the same userId -> profileId -> ServiceName shape as
  // serviceEnabled above, since "notify on new Sonarr episode" is a
  // per-profile-per-service concept (which Sonarr instance's webhook this
  // is) even though delivery itself isn't profile-scoped.
  pushDevices: Record<string, PushDevice[]>;
  notificationPrefs: Record<string, Record<string, Partial<Record<ServiceName, boolean>>>>;
  notificationWebhookSecrets: Record<string, Record<string, Partial<Record<ServiceName, string>>>>;
  // Not per-user - see VapidKeys' own comment above.
  vapidKeys: VapidKeys | null;
  // Not per-user - see WebhookCallback's own comment above.
  webhookCallback: WebhookCallback | null;
}

// Shape every web-only client fetch helper (arrFetch/qbittorrent/portainer)
// sends to POST /api/proxy/:profileId/:service - see src/api/webProxy.ts.
export interface ProxyRequestBody {
  path: string;
  method?: string;
  params?: Record<string, string>;
  body?: unknown;
  form?: Record<string, string>;
  // The client's own in-memory config at the time of the request, merged
  // over the profile's stored config (see mergeServiceConfig.ts) before
  // dispatching. For nearly every call site this exactly mirrors the
  // stored config already (secrets are always blank client-side, so the
  // merge is a no-op) - the one place it isn't is Settings' "Test
  // Connection," which sends whatever's currently typed but not yet saved,
  // so a test can probe those values instead of always hitting whatever
  // was last saved.
  configOverride?: Partial<ServiceConfig>;
}

export function isServiceName(value: string): value is ServiceName {
  return (SERVICE_NAMES as string[]).includes(value);
}

// Profile/user ids come straight from URL params and request bodies and are
// used as keys into store.ts's plain-object maps. Without this check, a
// logged-in user could send `__proto__` as a profile id
// (PUT /api/config/__proto__/sonarr) and write onto Object.prototype, which
// would affect every user's lookups until the process restarts. Real ids are
// short alphanumerics (`default`, `p<base36>`, `u<base36>`), so this
// allow-list rejects nothing legitimate.
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) && !RESERVED_KEYS.has(value);
}

export const SERVICE_NAMES: ServiceName[] = ['infinidysk', 'indexer1', 'indexer2', 'indexer3', 'tmdb', 'omdb'];

// Mirrors src/lib/profiles.ts's newProfileId() exactly - good enough for a
// self-hosted app with a handful of users, no need for a real UUID library.
export function newProfileId(): string {
  return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// Same scheme, different prefix, for user ids - kept visually distinct from
// profile ids in logs/debugging even though nothing parses the prefix.
export function newUserId(): string {
  return `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// Every new user (a brand new account, or an existing v1 install's admin
// being migrated into the first user - see store.ts's initStore()) starts
// with exactly one real, already-persisted profile, matching how a fresh
// install has always bootstrapped - src/lib/profiles.ts's client-side
// DEFAULT_PROFILES fallback only ever covers *rendering* before a real
// list is fetched, it doesn't persist anything on its own.
export const DEFAULT_PROFILES: Profile[] = [{ id: DEFAULT_PROFILE_ID, name: 'Home Lab' }];

export function emptyStore(): StoreFile {
  return {
    v: 2,
    users: {},
    sessions: {},
    profiles: {},
    activeProfileId: {},
    serviceConfigs: {},
    sectionNames: {},
    serviceEnabled: {},
    startupScreen: {},
    tabOrder: {},
    playerPrefs: {},
    wheels: {},
    pushDevices: {},
    notificationPrefs: {},
    notificationWebhookSecrets: {},
    vapidKeys: null,
    webhookCallback: null,
  };
}
