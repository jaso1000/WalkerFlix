// Discover is part of Home on the TV too (tv/components/LibraryView.tsx: search, My List, then
// Discover's rows). Kept as a route so old links and /discover/... pages still work.
import { Redirect } from 'expo-router';

export default function TvDiscover() {
  return <Redirect href="/" />;
}
