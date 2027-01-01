// The TV version's search page. Everywhere else, search is at the top of Home.
import { Redirect } from 'expo-router';
import { useProfiles } from '../src/context/ProfilesContext';
import { onlyList } from '../src/lib/profiles';
import { isTv } from '../src/tv/tv';
import { TvSearch } from '../src/tv/TvSearch';

export default function SearchScreen() {
  const { activeProfile } = useProfiles();
  return isTv && !onlyList(activeProfile) ? <TvSearch /> : <Redirect href="/library" />;
}
