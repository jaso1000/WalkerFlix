// Settings > Who Can See Stats: the admin turns the Stats section on for other profiles and accounts.
import { AccessPage } from '../../src/components/AccessPage';

export default function StatsAccessScreen() {
  return (
    <AccessPage
      title="Who Can See Stats"
      path="/api/stats/viewers"
      intro="Your own profile always has Stats in its nav bar. Turn it on for anyone else who should see what everyone watches."
      note="Kids profiles never see it."
    />
  );
}
