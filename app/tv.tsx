// /tv: where the Samsung and LG apps start, and how to try the TV version in any browser. public/tv.js has
// already turned it on by the time this shows.
import { Redirect } from 'expo-router';

export default function Tv() {
  return <Redirect href="/library" />;
}
