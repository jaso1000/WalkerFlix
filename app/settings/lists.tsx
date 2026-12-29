// Settings > Add to Others' Lists: the admin lets other profiles add titles to other people's My List.
import { AccessPage } from '../../src/components/AccessPage';

export default function ListAccessScreen() {
  return (
    <AccessPage
      title="Add to Others’ Lists"
      path="/api/lists/adders"
      intro="Who can add to other profiles’ My List."
      note="They can’t remove anything."
    />
  );
}
