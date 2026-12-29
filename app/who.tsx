// Who's watching? (profile picker) - see src/components/WhoIsWatching.tsx.
import { SafeAreaView } from 'react-native-safe-area-context';
import { WhoIsWatching } from '../src/components/WhoIsWatching';
import { colors } from '../src/theme/colors';

export default function WhoScreen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
      <WhoIsWatching />
    </SafeAreaView>
  );
}
