// Sort titles into profiles: everything in this profile's My List and watch history, with the profiles
// to tick for each. Ticks are only notes (kept in this browser) until Apply; then the server moves the
// list entry and history together (server/src/watchStore.ts moveTitles) and keeps a copy first.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { sortTitle } from '../../src/components/LetterStrip';
import { ProfileAvatar } from '../../src/components/ProfileAvatar';
import { ActionButton, Hint, SettingsPage } from '../../src/components/SettingsKit';
import { useProfiles } from '../../src/context/ProfilesContext';
import { alert } from '../../src/lib/alert';
import { apiFetch } from '../../src/lib/backendApi';
import { profileKey } from '../../src/lib/profileStorage';
import { usesServer } from '../../src/lib/serverMode';
import { useTabBarClearance } from '../../src/lib/tabBarClearance';
import { MediaType, refreshWatchState, useWatchState } from '../../src/lib/watchState';
import { colors } from '../../src/theme/colors';

interface Title {
  key: string;
  type: MediaType;
  tmdbId: number;
  title: string;
  year?: string;
  poster?: string | null;
  seen: number;
  started: boolean;
}
/** Profiles ticked for a title; `done` once applied. */
type Picks = Record<string, { to: string[]; done?: boolean }>;
type View_ = 'all' | 'todo' | 'picked';

const seenLabel = (t: Title) =>
  t.type === 'tv' ? (t.seen ? `${t.seen} episode${t.seen === 1 ? '' : 's'} watched` : t.started ? 'Started' : 'Not watched') : t.seen ? 'Watched' : t.started ? 'Part watched' : 'Not watched';

export default function SortScreen() {
  const { profiles, activeProfileId, activeProfile } = useProfiles();
  const watch = useWatchState(activeProfileId);
  const clearance = useTabBarClearance();
  const [picks, setPicks] = useState<Picks | null>(null);
  const [view, setView] = useState<View_>('all');
  // Which titles a view shows is settled when it's opened, so one doesn't jump away as you tick it.
  const [within, setWithin] = useState<Set<string> | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const store = profileKey(activeProfileId, 'walkerflix_sort_picks');

  useEffect(() => {
    let on = true;
    setPicks(null);
    void AsyncStorage.getItem(store).then((raw) => {
      if (!on) return;
      try {
        setPicks(raw ? (JSON.parse(raw) as Picks) : {});
      } catch {
        setPicks({});
      }
    });
    return () => {
      on = false;
    };
  }, [store]);
  const save = (next: Picks) => {
    setPicks(next);
    void AsyncStorage.setItem(store, JSON.stringify(next));
  };

  const titles = useMemo(() => {
    const m = new Map<string, Title>();
    for (const i of watch.list) m.set(`${i.type}:${i.tmdbId}`, { key: `${i.type}:${i.tmdbId}`, type: i.type, tmdbId: i.tmdbId, title: i.title, year: i.year, poster: i.poster, seen: 0, started: false });
    for (const p of Object.values(watch.progress)) {
      const key = `${p.type}:${p.tmdbId}`;
      const t = m.get(key) ?? { key, type: p.type, tmdbId: p.tmdbId, title: p.title, year: p.year ? String(p.year) : undefined, poster: p.poster, seen: 0, started: false };
      if (p.watched) t.seen++;
      else if (p.position > 0) t.started = true;
      m.set(key, t);
    }
    return [...m.values()].sort((a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title)));
  }, [watch]);

  const ids = useMemo(() => new Set(profiles.map((p) => p.id)), [profiles]);
  // A profile deleted since doesn't count.
  const pickOf = (key: string) => (picks?.[key]?.to ?? []).filter((id) => ids.has(id));
  const picked = titles.filter((t) => pickOf(t.key).length);
  const waiting = picked.filter((t) => !picks?.[t.key].done);
  const q = query.trim().toLowerCase();
  const shown = titles.filter((t) => (!within || within.has(t.key)) && (!q || t.title.toLowerCase().includes(q)));

  const open = (v: View_) => {
    setView(v);
    setWithin(v === 'all' ? null : new Set(titles.filter((t) => !!pickOf(t.key).length === (v === 'picked')).map((t) => t.key)));
  };
  const tick = (t: Title, id: string) => {
    const cur = pickOf(t.key);
    const to = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    const next = { ...picks };
    if (to.length) next[t.key] = { to };
    else delete next[t.key];
    save(next);
  };

  const apply = async () => {
    setBusy(true);
    try {
      await refreshWatchState();
      const moves = waiting.map((t) => ({ type: t.type, tmdbId: t.tmdbId, to: pickOf(t.key) }));
      const r = await apiFetch<{ moved: number; copied: number }>(`/api/watch/${activeProfileId}/move`, { method: 'POST', body: { moves } });
      const next: Picks = { ...picks };
      for (const t of waiting) next[t.key] = { to: pickOf(t.key), done: true };
      save(next);
      await refreshWatchState();
      alert('Done', `${r.moved} moved, and ${r.copied} kept in ${activeProfile.name} too. Other devices catch up when they’re next opened.`);
    } catch (e) {
      alert('Nothing was moved', e instanceof Error ? e.message : 'The server couldn’t be reached.');
    } finally {
      setBusy(false);
    }
  };
  const confirm = () => {
    const lines = profiles.map((p) => ({ p, n: waiting.filter((t) => pickOf(t.key).includes(p.id)).length })).filter((x) => x.n);
    const leaving = waiting.filter((t) => !pickOf(t.key).includes(activeProfileId)).length;
    alert(
      `Sort ${waiting.length} title${waiting.length === 1 ? '' : 's'}?`,
      `${lines.map((x) => `${x.p.name}: ${x.n}`).join('\n')}\n\n${leaving ? `${leaving} will leave ${activeProfile.name}. ` : `Nothing leaves ${activeProfile.name}. `}Anything you haven’t picked stays as it is.`,
      [{ text: 'Apply', onPress: () => void apply() }, { text: 'Cancel', style: 'cancel' }]
    );
  };

  if (!usesServer()) return <SettingsPage title="Sort titles into profiles"><Hint>This works on your WalkerFlix server. Connect to it in Settings first.</Hint></SettingsPage>;
  return (
    <SettingsPage title="Sort titles into profiles" scroll={false}>
      <Hint>{`Tap who each title belongs to, as many as you like. If ${activeProfile.name} isn’t one of them, it leaves ${activeProfile.name}. Nothing moves until you press Apply.`}</Hint>
      <View style={styles.bar}>
        <Text style={styles.count}>{`${picked.length} of ${titles.length} picked`}</Text>
        <ActionButton label={waiting.length ? `Apply ${waiting.length}` : 'Apply'} icon="checkmark" primary busy={busy} disabled={!waiting.length} onPress={confirm} />
      </View>
      <View style={styles.search}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput style={styles.input} value={query} onChangeText={setQuery} placeholder="Search titles" placeholderTextColor={colors.textMuted} autoCorrect={false} accessibilityLabel="Search titles" />
      </View>
      <View style={styles.views}>
        {([['all', 'All'], ['todo', 'Still to do'], ['picked', 'Picked']] as const).map(([id, label]) => (
          <Pressable key={id} style={[styles.view, view === id && styles.on]} onPress={() => open(id)} accessibilityRole="button" accessibilityState={{ selected: view === id }}>
            <Text style={[styles.viewText, view === id && styles.onText]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={picks ? shown : []}
        keyExtractor={(t) => t.key}
        extraData={picks}
        initialNumToRender={12}
        contentContainerStyle={{ gap: 10, paddingBottom: clearance + 16 }}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Hint>{!picks ? 'Loading…' : q ? 'No titles match.' : view === 'todo' ? 'All done.' : 'Nothing here.'}</Hint>}
        renderItem={({ item: t }) => {
          const to = pickOf(t.key);
          return (
            <View style={styles.row}>
              {t.poster ? <Image source={{ uri: t.poster.replace(/\/w(342|780)\//, '/w154/') }} style={styles.poster} /> : <View style={styles.poster} />}
              <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
                <View>
                  <Text style={styles.title} numberOfLines={2}>
                    {t.title}
                  </Text>
                  <Text style={styles.detail}>{[t.type === 'tv' ? 'Show' : 'Movie', t.year, seenLabel(t), picks?.[t.key]?.done ? 'Sorted' : ''].filter(Boolean).join(' · ')}</Text>
                </View>
                <View style={styles.people}>
                  {profiles.map((p, i) => {
                    const on = to.includes(p.id);
                    return (
                      <Pressable key={p.id} style={[styles.person, on && styles.on]} onPress={() => tick(t, p.id)} disabled={busy} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${t.title}: ${p.name}`}>
                        <ProfileAvatar profile={p} index={i} size={20} radius={5} />
                        <Text style={[styles.personText, on && styles.onText]}>{p.name}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          );
        }}
      />
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface },
  input: { flex: 1, minWidth: 0, paddingVertical: 10, color: colors.textPrimary, fontSize: 16, outlineWidth: 0 },
  views: { flexDirection: 'row', gap: 8 },
  view: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  viewText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  on: { backgroundColor: colors.brand },
  onText: { color: '#fff' },
  row: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 14, backgroundColor: colors.surface },
  poster: { width: 56, height: 84, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  title: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
  detail: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  people: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 9, borderRadius: 8, backgroundColor: colors.surfaceAlt },
  personText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
});
