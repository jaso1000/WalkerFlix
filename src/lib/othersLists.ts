// Adding a title to another profile's My List (on the same account), for the admin's own profile and any the admin turned it
// on for (Settings > Add to Others' Lists). The server decides who may.
import { suitsKids } from '../api/tmdb';
import { ServiceConfig } from '../api/types';
import { alert, menu } from './alert';
import { apiFetch } from './backendApi';
import { KIDS_LEVELS, KidsLevel, kidsLevelLabel } from './contentRating';
import { ListItem } from './watchState';

interface Other {
  key: string;
  name: string;
  kids?: KidsLevel;
  has: boolean;
}

/** Asks whose list, and stays open so it can go on more than one. */
export async function addForOthers(profileId: string, item: Omit<ListItem, 'addedAt'>, tmdb?: ServiceConfig) {
  const path = `/api/lists/${profileId}/others`;
  const fail = (e: unknown) => alert('Couldn’t add it', e instanceof Error ? e.message : 'Something went wrong.');
  const add = async (to: Other, over = false) => {
    try {
      if (to.kids && !over) {
        const ok = tmdb ? await suitsKids(tmdb, item.type, item.tmdbId, to.kids) : false;
        if (!ok)
          return alert(`Add it for ${to.name} anyway?`, `${item.title} is rated above what ${to.name} can watch, or has no rating. They’re set to ${kidsLevelLabel(to.kids)} (${KIDS_LEVELS.find((l) => l.value === to.kids)?.detail}). They’ll be able to find and play this one.`, [
            { text: 'Add anyway', style: 'destructive', onPress: () => void add(to, true) },
            { text: 'Cancel', style: 'cancel' },
          ]);
      }
      show(await apiFetch<Other[]>(path, { method: 'POST', body: { key: to.key, over: over || undefined, item: { tmdbId: item.tmdbId, type: item.type, title: item.title, poster: item.poster, year: item.year } } }));
    } catch (e) {
      fail(e);
    }
  };
  const show = (list: Other[]) => {
    if (!list.length) return alert('Nobody else yet', 'There are no other profiles on this account.');
    menu(
      `Add ${item.title} to whose list?`,
      list.map((o) => ({
        text: o.name,
        detail: o.has ? 'On their list' : o.kids ? `Kids: ${kidsLevelLabel(o.kids)}` : undefined,
        icon: 'person-outline' as const,
        selected: o.has,
        onPress: () => (o.has ? show(list) : void add(o)),
      }))
    );
  };
  try {
    show(await apiFetch<Other[]>(`${path}?type=${item.type}&id=${item.tmdbId}`));
  } catch (e) {
    fail(e);
  }
}
