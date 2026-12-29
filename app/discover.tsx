// Discover is part of Home now (src/components/LibraryView.tsx: My List and Discover's rows, with
// search on top). Kept as a route so old links and the detail pages under /discover/... still work.
import { Redirect } from 'expo-router';

export default function DiscoverScreen() {
  return <Redirect href="/library" />;
}
