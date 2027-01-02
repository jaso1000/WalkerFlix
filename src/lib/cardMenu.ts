// The menu from holding a title's card: opening it, My List, other people's lists and hiding it from kids.
import { router } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useProfiles } from '../context/ProfilesContext';
import { useServers } from '../context/ServersContext';
import { AppAlertButton, menu } from './alert';
import { hideFromKids, useCanHide } from './hideTitles';
import { addForOthers } from './othersLists';
import { onlyList } from './profiles';
import { useListAccess } from './statsAccess';
import { ListItem, toggleList, useWatchState } from './watchState';

type CardItem = Omit<ListItem, 'addedAt'>;

/** `first` and `last` are the card's own choices, above and below these. The function never changes, so memoized cards can have it. */
export function useCardMenu() {
  const { activeProfileId, activeProfile } = useProfiles();
  const { servers } = useServers();
  const watch = useWatchState(activeProfileId);
  const forOthers = useListAccess();
  const canHide = useCanHide();
  const open = (item: CardItem, first: AppAlertButton[] = [], last: AppAlertButton[] = []) => {
    const listed = watch.list.some((i) => i.type === item.type && i.tmdbId === item.tmdbId);
    const show = first.length > 0 && item.type === 'tv';
    menu(item.title, [
      ...first,
      { text: show ? 'Open show' : 'Open', icon: show ? 'tv-outline' : 'information-circle-outline', onPress: () => router.push(`/discover/${item.type}/${item.tmdbId}`) },
      ...(onlyList(activeProfile) && !listed ? [] : [{ text: listed ? 'Remove from My List' : 'Add to My List', icon: listed ? ('close' as const) : ('add' as const), onPress: () => toggleList(item) }]),
      ...(forOthers ? [{ text: 'Add to someone else’s list', icon: 'person-add-outline' as const, onPress: () => void addForOthers(activeProfileId, item, servers.tmdb) }] : []),
      ...(canHide ? [{ text: 'Hide from kids', icon: 'eye-off-outline' as const, onPress: () => void hideFromKids(item) }] : []),
      ...last,
    ]);
  };
  const latest = useRef(open);
  latest.current = open;
  return useCallback((...a: Parameters<typeof open>) => latest.current(...a), []);
}
