// How sizes, speeds and dates are shown.

// "1.2 TB", "3.4 GB" or "560 MB".
export function formatBytes(bytes?: number): string {
  if (!bytes) return '0 GB';
  const tb = bytes / 1024 ** 4;
  if (tb >= 1) return `${tb.toFixed(1)} TB`;
  const gb = bytes / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / 1024 ** 2;
  return `${mb.toFixed(0)} MB`;
}

// Bytes per second -> "84 Mbit/s", the unit people compare with their internet plan.
export function formatBitrate(bytesPerSec: number): string {
  const mbit = (bytesPerSec * 8) / 1_000_000;
  if (mbit >= 1000) return `${(mbit / 1000).toFixed(1)} Gbit/s`;
  return `${mbit >= 10 ? Math.round(mbit) : mbit.toFixed(1)} Mbit/s`;
}

// Formats an ISO date string as e.g. "Jan 5, 2026", or `null` if missing/
// unparseable so callers can decide how to render an absent date.
export function formatDate(date?: string): string | null {
  if (!date) return null;
  // A plain day means that day here; on its own it's read as midnight UTC, the day before in the Americas.
  const d = new Date(/^\d{4}-\d\d-\d\d$/.test(date) ? `${date}T00:00:00` : date);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Formats a past ISO timestamp as a short relative-time string ("5m ago",
// "3hr ago", "2d ago") - used for history/activity rows.
export function formatRelativeTime(date?: string): string {
  if (!date) return '';
  const diffMs = Date.now() - new Date(date).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 60) return `${Math.max(minutes, 0)}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}hr ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

/** What a film cost or took: "US$180M", "US$1.35B". Null for nothing, or for the odd few dollars TMDB has for some. */
export function formatMoney(usd?: number): string | null {
  if (!usd || usd < 1000) return null;
  const short = (n: number, digits: number) => String(Number(n.toFixed(digits)));
  // By what it rounds to, so it's never "US$1000M".
  if (usd >= 999_950_000) return `US$${short(usd / 1e9, 2)}B`;
  if (usd >= 999_500) return `US$${short(usd / 1e6, 1)}M`;
  return `US$${short(usd / 1e3, 0)}K`;
}
