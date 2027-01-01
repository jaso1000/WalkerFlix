// A page of posters on a TV: a category, or everything someone's been in.
import { Stack } from 'expo-router';
import { ReactElement, ReactNode } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import { tvFirst } from './tv';
import { CARD_GAP, SIDE } from './TvParts';
import { TvLine } from './TvLibrary';

export function TvGrid<T>({ title, chips, head, items, loading, more, onMore, empty, keyOf, card }: { title: string; chips?: ReactNode; head?: ReactElement | null; items: T[]; loading: boolean; more?: boolean; onMore?: () => void; empty: string; keyOf: (i: T) => string; card: (i: T) => ReactElement }) {
  return (
    <View style={styles.page}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.top}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        {chips}
      </View>
      <View style={{ flex: 1 }} {...tvFirst}>
        <FlatList
          data={items}
          keyExtractor={keyOf}
          numColumns={7}
          columnWrapperStyle={{ gap: CARD_GAP + 11 }}
          contentContainerStyle={{ paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 30, gap: 18 }}
          ListHeaderComponent={head}
          renderItem={({ item }) => card(item)}
          onEndReachedThreshold={1}
          onEndReached={onMore}
          ListFooterComponent={more ? <ActivityIndicator color={colors.brand} style={{ marginVertical: 16 }} /> : null}
          ListEmptyComponent={loading ? <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} /> : <TvLine text={empty} />}
          showsVerticalScrollIndicator={false}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: SIDE, paddingTop: 14, minHeight: 56 },
  title: { color: colors.textPrimary, fontSize: 24, lineHeight: 30, fontWeight: '700', marginRight: 10 },
});
