// Settings > Add to Others' Lists: the admin lets other profiles add titles to other people's My List.
import { AccessPage } from '../../src/components/AccessPage';

export default function ListAccessScreen() {
  return (
    <AccessPage
      title="Add to Others’ Lists"
      path="/api/lists/adders"
      intro="Your own profile can always add movies and shows to the My List of your account’s other profiles. Turn it on for anyone else who should be able to."
      note="It only reaches profiles on the same account. They can only add, not remove, and a kids profile’s list only takes what it’s allowed to watch."
    />
  );
}
