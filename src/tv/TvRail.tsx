// The menu down the left of the TV's main pages: only icons, until the remote gets to it (src/tv/remote.ts) and it
// opens over the page. The Android TV app's is TvShell in native/.../ui/Chrome.kt: change them together.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, usePathname } from 'expo-router';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useUnlock } from '../components/DeviceLock';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { useProfiles } from '../context/ProfilesContext';
import { useSectionNames } from '../context/SectionNamesContext';
import { onlyList } from '../lib/profiles';
import { SECTION_META } from '../lib/sectionMeta';
import { navigateToSection } from '../lib/sectionReset';
import { StartupSectionId } from '../lib/startupScreen';
import { colors } from '../theme/colors';
import { TV_NAV_WIDTH, tvLabel } from './tv';

const WIDE = 250;
/** The pages it's on. The rest have the whole screen. */
export const hasRail = (path: string) => Object.values(SECTION_META).some((s) => s.href === path);

export function TvRail({ order }: { order: StartupSectionId[] }) {
  const path = usePathname();
  const { names } = useSectionNames();
  const { activeProfile, profiles } = useProfiles();
  const { lock, ask, sheet } = useUnlock();

  const row = (key: string, name: string, icon: keyof typeof Ionicons.glyphMap, tint: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity key={key} {...({ dataSet: { tvOn: active ? '1' : '0' } } as object)} style={[styles.row, active && { backgroundColor: `${tint}26` }]} onPress={onPress} accessibilityLabel={name}>
      <View style={[styles.circle, { backgroundColor: active ? tint : `${tint}26` }]}>
        <Ionicons name={icon} size={19} color={active ? colors.background : tint} />
      </View>
      <Text {...tvLabel} style={[styles.label, active && { color: colors.textPrimary, fontWeight: '700' }]} numberOfLines={1}>
        {name}
      </Text>
    </TouchableOpacity>
  );

  return (
    <View style={{ width: TV_NAV_WIDTH, zIndex: 50 }}>
      <View style={styles.rail} {...({ dataSet: { tvRegion: 'nav' } } as object)}>
        <View style={styles.inside}>
          <View style={styles.brand}>
            <Image source={require('../../assets/walkerflix-icon.png')} style={styles.logo} />
            <Text {...tvLabel} style={styles.brandText}>
              Walker<Text style={{ color: colors.brand }}>Flix</Text>
            </Text>
          </View>
          <View style={styles.list}>
            {onlyList(activeProfile) ? null : row('search', 'Search', 'search', colors.brand, false, () => router.push('/search'))}
            {order.map((id) => row(id, names[id], SECTION_META[id].icon, SECTION_META[id].tint ?? colors.textSecondary, path === SECTION_META[id].href, () => navigateToSection(SECTION_META[id].href)))}
          </View>
          <View style={styles.line} />
          {!activeProfile.kids && !lock ? row('settings', names.settings, 'settings-outline', colors.textSecondary, path === '/settings', () => router.navigate('/settings')) : null}
          <TouchableOpacity style={styles.row} onPress={() => (lock ? ask() : router.push('/who'))} accessibilityLabel={lock ? `Locked to ${lock.name}` : 'Switch profile'}>
            <ProfileAvatar profile={activeProfile} index={profiles.indexOf(activeProfile)} size={32} radius={8} />
            <Text {...tvLabel} style={[styles.label, { flex: 1 }]} numberOfLines={1}>
              {activeProfile.name}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      {sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { position: 'absolute', top: 0, bottom: 0, left: 0, width: TV_NAV_WIDTH, backgroundColor: colors.background, borderRightWidth: 1, borderRightColor: colors.border },
  inside: { width: WIDE, flex: 1, paddingVertical: 18, paddingHorizontal: 12 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 8, paddingBottom: 12 },
  logo: { width: 34, height: 34, borderRadius: 8 },
  brandText: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  list: { flex: 1, gap: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 14, paddingHorizontal: 9, paddingVertical: 6 },
  circle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textSecondary, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  line: { height: 1, backgroundColor: colors.border, marginVertical: 6, width: TV_NAV_WIDTH - 24 },
});
