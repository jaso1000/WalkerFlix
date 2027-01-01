// Settings > Admin > Backups (server/src/backup.ts).
import { apiFetch } from './backendApi';

export interface Backup {
  id: string;
  at: number;
  version: string;
  kind: 'auto' | 'manual' | 'update' | 'restore' | 'upload';
  size: number;
  /** Needs the password it was made with. */
  locked: boolean;
  /** In the server's own folder, the second one, or both. */
  here: boolean;
  there: boolean;
}
export interface Backups {
  auto: boolean;
  /** Why the last one failed. */
  wrong?: string;
  /** Another folder, for a copy. `ready`: there is one. `on`: copies go there. */
  second: { ready: boolean; on: boolean; wrong?: string };
  list: Backup[];
}
export const MIN_PASSWORD = 8;
export const KIND: Record<Backup['kind'], string> = { auto: 'Nightly', manual: 'Made by you', update: 'Before an update', restore: 'Before a restore', upload: 'Uploaded' };

const at = '/api/admin/backups';
export const loadBackups = () => apiFetch<Backups>(at);
export const backUpNow = () => apiFetch<Backups>(at, { method: 'POST' });
export const setNightly = (on: boolean) => apiFetch<Backups>(`${at}/auto`, { method: 'PUT', body: { on } });
/** Null turns the copies off. */
export const setSecondPassword = (password: string | null) => apiFetch<Backups>(`${at}/second`, { method: 'PUT', body: { password } });
export const restoreBackup = (id: string, password?: string) => apiFetch(`${at}/${id}/restore`, { method: 'POST', body: { password } });
export const deleteBackup = (id: string) => apiFetch<Backups>(`${at}/${id}`, { method: 'DELETE' });

async function send(path: string, type: string, body: string | Blob) {
  const res = await fetch(`${at}${path}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': type }, body });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Couldn’t reach the server. Try again in a moment.');
  return res;
}
/** Saves it to this device, locked with the password unless it's locked already. */
export async function downloadBackup(id: string, password?: string) {
  const url = URL.createObjectURL(await (await send(`/${id}/download`, 'application/json', JSON.stringify({ password }))).blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: id });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** Asks for a file. Undefined if none was picked. */
export const pickFile = () =>
  new Promise<File | undefined>((done) => {
    // No `accept`: iPhones grey out a kind of file they don't know.
    const input = Object.assign(document.createElement('input'), { type: 'file' });
    input.onchange = () => done(input.files?.[0]);
    input.addEventListener('cancel', () => done(undefined));
    input.click();
  });
export const uploadBackup = async (file: File) => (await (await send('/upload', 'application/octet-stream', file)).json()) as Backups & { id: string };
