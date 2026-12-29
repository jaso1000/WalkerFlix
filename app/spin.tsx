// Spin: the profile's saved wheels. Tap one to spin it; its menu edits or deletes it.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HeaderTitle } from '../src/components/HeaderTitle';
import { sectionErrorBoundary } from '../src/components/SectionErrorBoundary';
import { useProfiles } from '../src/context/ProfilesContext';
import { useSectionNames } from '../src/context/SectionNamesContext';
import { alert, menu } from '../src/lib/alert';
import { SECTION_META } from '../src/lib/sectionMeta';
import { useTabBarClearance } from '../src/lib/tabBarClearance';
import { deleteWheel, getWheels, Wheel } from '../src/lib/wheels';
import { colors } from '../src/theme/colors';

export const ErrorBoundary = sectionErrorBoundary('Spin', colors.spin);

export default function SpinScreen() {
  const { names } = useSectionNames();
  const { activeProfileId, activeProfile } = useProfiles();
  const clearance = useTabBarClearance();
  const kids = !!activeProfile.kids;
  const [wheels, setWheels] = useState<Wheel[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Again each time it's shown: a wheel may just have been made, changed or spun down.
  const load = useCallback(() => {
    getWheels(activeProfileId, kids)
      .then((w) => {
        setWheels(w);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Couldn’t load your wheels'));
  }, [activeProfileId, kids]);
  useFocusEffect(load);

  const edit = (w?: Wheel) => router.push((w ? `/spin/builder?wheelId=${w.id}` : '/spin/builder') as never);
  const remove = (w: Wheel) =>
    alert('Delete this wheel?', `“${w.name}” will be gone for good.${w.shared ? ' It’s shared, so it goes for your other profiles too.' : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteWheel(activeProfileId, w.id)
            .catch((e) => alert('Couldn’t delete the wheel', e instanceof Error ? e.message : undefined))
            .finally(load);
        },
      },
    ]);
  const openMenu = (w: Wheel) =>
    menu(w.name, [
      { text: 'Edit', icon: 'pencil', onPress: () => edit(w) },
      { text: 'Delete', icon: 'trash-outline', style: 'destructive', onPress: () => remove(w) },
    ]);

  return (
    <View style={styles.screen}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: false,
          headerLeft: () => null,
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.textPrimary,
          headerTitleAlign: 'left',
          headerTitle: () => <HeaderTitle icon={SECTION_META.spin.icon} tint={colors.spin} title={names.spin} />,
        }}
      />
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: clearance + 24 }]}>
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {!wheels && !error ? <ActivityIndicator color={colors.spin} style={{ marginTop: 40 }} /> : null}
        {wheels && !wheels.length ? <Text style={styles.empty}>Can’t decide what to watch? Make a wheel from My List, or any titles you like, and let it pick.</Text> : null}
        {(wheels ?? []).map((w) => (
          <Pressable key={w.id} style={(s) => [styles.card, ((s as { hovered?: boolean }).hovered || s.pressed) && { backgroundColor: colors.surfaceAlt }]} onPress={() => router.push(`/spin/${w.id}` as never)}>
            <View style={styles.stack}>
              {w.items.filter((i) => i.posterUrl).slice(0, 4).map((i, n) => (
                <Image key={i.id} source={{ uri: i.posterUrl }} style={[styles.thumb, { left: n * 14 }]} cachePolicy="memory-disk" />
              ))}
              {w.items.some((i) => i.posterUrl) ? null : (
                <View style={[styles.thumb, styles.noThumb]}>
                  <Ionicons name="shuffle" size={20} color={colors.textMuted} />
                </View>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name} numberOfLines={1}>
                {w.name}
              </Text>
              <Text style={styles.count}>
                {w.items.length} title{w.items.length === 1 ? '' : 's'}
                {w.shared ? ' · Shared' : ''}
              </Text>
            </View>
            <TouchableOpacity style={styles.more} onPress={() => openMenu(w)} accessibilityLabel={`More for ${w.name}`}>
              <Ionicons name="ellipsis-vertical" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </Pressable>
        ))}
        {wheels ? (
          <TouchableOpacity style={styles.add} onPress={() => edit()}>
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addText}>New wheel</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: 16, gap: 10, width: '100%', maxWidth: 720 },
  empty: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, paddingVertical: 8 },
  error: { color: colors.danger, fontSize: 14 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 14, padding: 12 },
  stack: { width: 82, height: 60 },
  thumb: { position: 'absolute', width: 40, height: 60, borderRadius: 6, backgroundColor: colors.surfaceAlt, borderWidth: 2, borderColor: colors.surface },
  noThumb: { alignItems: 'center', justifyContent: 'center' },
  name: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  count: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  more: { padding: 10 },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.spin, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 18, alignSelf: 'flex-start', marginTop: 4 },
  addText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
