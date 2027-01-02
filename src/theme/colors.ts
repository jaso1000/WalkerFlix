// Central dark-theme color palette for the whole app. Every screen/component
// pulls its colors from here rather than hardcoding hex values, so a palette
// change only has to happen in one place.
export const colors = {
  // Primary brand accent, used sparingly (e.g. splash/onboarding).
  brand: '#5B8CFF',
  brandMuted: 'rgba(91,140,255,0.15)',

  // Base surface layers, darkest to lightest, plus the hairline border color
  // used between cards/list rows.
  background: '#131419',
  surface: '#1D1F27',
  surfaceAlt: '#22242E',
  // Semi-transparent variant of `surface` for FloatingPill's glass effect.
  surfaceGlass: 'rgba(29,31,39,0.7)',
  border: 'rgba(255,255,255,0.08)',

  // Text hierarchy: primary (headings/values), secondary (labels), muted
  // (least important, e.g. placeholder/disabled text).
  textPrimary: '#FFFFFF',
  textSecondary: '#9498A3',
  textMuted: '#6B6E79',

  // Movies' amber, and what stands out on a screen without a colour of its own.
  accent: '#F5A623',
  accentMuted: 'rgba(245,166,35,0.15)',

  // Generic positive-state color (e.g. "continuing" status, success toasts).
  success: '#34D399',
  successMuted: 'rgba(52,211,153,0.15)',

  // Generic destructive/error-state color (delete actions, failed states).
  danger: '#F0574F',
  dangerMuted: 'rgba(240,87,79,0.15)',

  info: '#8C7CF0',
  infoMuted: 'rgba(140,124,240,0.18)',

  // Stats' green, for its place in the menu.
  stats: '#3FDA84',

  // TV Shows blue.
  sonarr: '#3AB4EA',
  sonarrMuted: 'rgba(58,180,234,0.15)',

  // Watch Stats gold.
  tautulli: '#E5A00D',

  franchises: '#13C4CC',

  // InfiniDysk (Usenet streaming) - the blue end of its logo's gradient.
  infinidysk: '#0194F7',

  spin: '#EC4899',
};

/** A fade over a picture's edges, a little past them: scaled to a TV or a phone, one that stops where the picture does can leave a line of it showing. */
export const overEdges = { position: 'absolute', top: 0, left: -2, right: -2, bottom: -2 } as const;
