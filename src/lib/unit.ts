// This browser's own id, so the server knows it when it signs in again (store.ts's createSession) instead of
// listing it twice in Settings > Admin. It's only for that: it opens nothing.
const KEY = 'walkerflix.device';
export function deviceUnit(): string | undefined {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return undefined; // Storage is off: it's a new device every time.
  }
}
