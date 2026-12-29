// "/" has no screen of its own - My List is home (Settings can pick another start screen).
import { Redirect } from 'expo-router';

export default function Index() {
  return <Redirect href="/library" />;
}
