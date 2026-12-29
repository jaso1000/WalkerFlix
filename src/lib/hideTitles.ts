// Hiding a film or show from a kids profile, whatever its rating. Offered to grown-up profiles, on a title's
// menu and under Manage profiles. The server keeps what's hidden (server/src/listRoutes.ts) and leaves it out
// of that profile's My List and Continue Watching; contentRating.ts leaves it out of everything else.
import { useProfiles } from '../context/ProfilesContext';
import { alert, menu } from './alert';
import { apiFetch } from './backendApi';
import { KidsLevel, kidsLevelLabel } from './contentRating';
import { usesServer } from './serverMode';
import type { ListItem } from './watchState';

type Item = Omit<ListItem, 'addedAt'>;
interface Kid {
  id: string;
  name: string;
  kids: KidsLevel;
  titles: ListItem[];
}
const PATH = '/api/lists/hidden';
const fail = (e: unknown) => alert('Couldn’t change that', e instanceof Error ? e.message : 'Something went wrong.');
const put = (profileId: string, { tmdbId, type, title, poster, year }: Item, hidden: boolean) => apiFetch<Kid[]>(PATH, { method: 'PUT', body: { profileId, hidden, item: { tmdbId, type, title, poster, year } } });

/** Whether there's a kids profile to hide things from, and this isn't one. */
export function useCanHide(): boolean {
  const { profiles, activeProfile } = useProfiles();
  return usesServer() && !activeProfile.kids && profiles.some((p) => p.kids);
}

/** Asks who from, and stays open so it can be more than one. */
export async function hideFromKids(item: Item) {
  const show = (kids: Kid[]) =>
    menu(
      `Hide ${item.title} from who?`,
      kids.map((k) => {
        const on = k.titles.some((t) => t.type === item.type && t.tmdbId === item.tmdbId);
        return { text: k.name, detail: on ? 'Hidden. Tap to show it again' : kidsLevelLabel(k.kids), icon: on ? ('eye-off-outline' as const) : ('person-outline' as const), selected: on, onPress: () => void put(k.id, item, !on).then(show).catch(fail) };
      })
    );
  await apiFetch<Kid[]>(PATH).then(show).catch(fail);
}

/** Lets a kids profile open everything on its list now, whatever the rating (its level was lowered since, say). */
export function allowTheirList(profileId: string, name: string) {
  const allow = () =>
    apiFetch<{ count: number }>('/api/lists/allow', { method: 'POST', body: { profileId } })
      .then(({ count }) => (count ? alert('Done', `${name} can open and play ${count === 1 ? 'the one title' : `all ${count} titles`} on their list.`) : alert('Nothing on their list', `Add something to ${name}’s list first.`)))
      .catch(fail);
  alert(`Allow everything on ${name}’s list?`, `${name} will be able to open and play what’s on their My List now, even if it’s rated above what they can watch. Their rating stays the same for everything else.`, [
    { text: 'Allow it all', onPress: () => void allow() },
    { text: 'Cancel', style: 'cancel' },
  ]);
}

/** Everything hidden from one of them, to show again. */
export async function hiddenFrom(profileId: string, name: string) {
  const show = (kids: Kid[]) => {
    const titles = kids.find((k) => k.id === profileId)?.titles ?? [];
    if (!titles.length) return alert('Nothing hidden', `To hide something from ${name}, open it on your own profile and choose Hide from kids under More.`);
    menu(
      `Hidden from ${name}`,
      titles.map((t) => ({ text: t.title, detail: [t.year, 'Tap to show it again'].filter(Boolean).join(' · '), icon: t.type === 'tv' ? ('tv-outline' as const) : ('film-outline' as const), onPress: () => void put(profileId, t, false).then(show).catch(fail) }))
    );
  };
  await apiFetch<Kid[]>(PATH).then(show).catch(fail);
}
