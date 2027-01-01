// Watch Stats: who watched what, when and on which device, across every account and profile on this
// server (server/src/history.ts). A nav section for the admin and whoever they let see it.
// Laid out like the native apps' (native/.../ui/StatsScreen.kt).
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, GestureResponderEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { ActionSheet } from '../src/components/ActionSheet';
import { ActionButton, CardBlock, Field, GroupLabel, Hint, ListRow, SettingsPage } from '../src/components/SettingsKit';
import { useSectionNames } from '../src/context/SectionNamesContext';
import { apiFetch } from '../src/lib/backendApi';
import { chunk, useContentWidth } from '../src/lib/responsive';
import { SECTION_META } from '../src/lib/sectionMeta';
import { statGroups } from '../src/lib/statGroups';
import { useStatsAccess } from '../src/lib/statsAccess';
import { colors } from '../src/theme/colors';

interface Viewing {
  who: string;
  type: 'movie' | 'tv';
  id: number;
  title: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  poster?: string;
  start: number;
  end: number;
  played: number;
  percent: number;
  finished: boolean;
  device: string;
  away: boolean;
  quality?: string;
}
/** `state` and `details` come from the player itself: missing from apps before 0.3.64. */
interface Now extends Viewing {
  key: string;
  position: number;
  duration: number;
  state?: 'playing' | 'paused' | 'loading';
  details?: [string, string][];
}
interface Top {
  key: string;
  name: string;
  seconds: number;
  plays: number;
  finished: number;
  people: number;
  last: number;
  id?: number;
  type?: 'movie' | 'tv';
  poster?: string;
}
interface Stats {
  now: Now[];
  people: { key: string; name: string }[];
  /** None from a server older than 0.3.67. */
  accounts?: { key: string; name: string; people: { key: string; name: string }[] }[];
  byAccount?: Top[];
  dates: { day: number; plays: number }[];
  total: { plays: number; seconds: number; away: number };
  movies: Top[];
  shows: Top[];
  active: Top[];
  devices: Top[];
  peak: { streams: number; at: number };
  daily: number[];
  weekday: number[];
  hour: number[];
  history: Viewing[];
  more: boolean;
  storage: { viewings: number; bytes: number; since: number | null };
}

const PERIODS = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 0, label: 'All time' },
];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const span = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.max(s > 0 ? 1 : 0, Math.round(s / 60))}m`);
const plays = (n: number) => `${n} ${n === 1 ? 'play' : 'plays'}`;
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (t: number) => {
  const d = new Date(t);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
/** Days since 1970 as a date here. */
const dateOf = (d: number) => new Date(new Date(d * 86_400_000).getUTCFullYear(), new Date(d * 86_400_000).getUTCMonth(), new Date(d * 86_400_000).getUTCDate()).getTime();
const nameOf = (v: Viewing) => (v.season !== undefined ? `${v.title} · S${v.season} E${v.episode}` : v.title);
const open = (type: string, id: number) => router.push(`/discover/${type}/${id}`);

export default function StatsScreen() {
  const allowed = useStatsAccess();
  const { names } = useSectionNames();
  const [days, setDays] = useState(30);
  const [who, setWho] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<number | null>(null);
  const [picking, setPicking] = useState<'who' | 'day' | null>(null);
  // Each period's stats as last loaded, so a swipe to one shows it straight away.
  const cache = useRef(new Map<string, Stats>());
  const [data, setData] = useState<{ url: string; stats: Stats } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [older, setOlder] = useState<{ list: Viewing[]; more: boolean } | null>(null);
  const asked = useRef(0);
  // "Watching now" with a card open is asked for on its own, every few seconds.
  const [opened, setOpened] = useState<string | null>(null);
  const [fast, setFast] = useState<{ at: number; now: Now[] } | null>(null);
  useEffect(() => {
    if (!opened || !allowed) return;
    let stop = false;
    let id: ReturnType<typeof setTimeout>;
    const ask = async () => {
      const d = await apiFetch<{ now: Now[] }>('/api/stats/now').catch(() => null);
      if (stop) return;
      if (d) setFast({ at: Date.now(), now: d.now });
      id = setTimeout(ask, 3000);
    };
    void ask();
    return () => {
      stop = true;
      clearTimeout(id);
      setFast(null);
    };
  }, [opened, allowed]);

  const urlFor = useCallback((days: number, extra = '') => `/api/stats?days=${days}&who=${encodeURIComponent(who)}&search=${encodeURIComponent(search)}${date === null ? '' : `&day=${date}`}&tz=${-new Date().getTimezoneOffset()}${extra}`, [who, search, date]);
  const url = useCallback((extra = '') => urlFor(days, extra), [urlFor, days]);
  // Once typing stops. A search is through everything kept; the period can then be narrowed again.
  useEffect(() => {
    const id = setTimeout(() => {
      const next = typed.trim();
      if (next === search) return;
      setSearch(next);
      if (next && !search) setDays(0);
    }, 400);
    return () => clearTimeout(id);
  }, [typed, search]);
  const load = useCallback(async () => {
    const n = ++asked.current;
    try {
      const d = await apiFetch<Stats>(url());
      if (n !== asked.current) return;
      if (cache.current.size > 16) cache.current.clear();
      cache.current.set(url(), d);
      setData({ url: url(), stats: d });
      setError(null);
      if (date !== null) return;
      for (const p of PERIODS) {
        const other = urlFor(p.days);
        if (!cache.current.has(other)) void apiFetch<Stats>(other).then((x) => cache.current.set(other, x)).catch(() => undefined);
      }
    } catch (e) {
      if (n === asked.current) setError(e instanceof Error ? e.message : 'Couldn’t load the stats.');
    }
  }, [url, urlFor, date]);
  useEffect(() => {
    if (!allowed) return;
    setOlder(null);
    const had = cache.current.get(url());
    if (had) setData({ url: url(), stats: had });
    void load();
    const id = setInterval(() => void load(), 15_000);
    return () => {
      clearInterval(id);
      asked.current++;
    };
  }, [allowed, load, url]);

  const s = data?.stats;
  const now = (opened && fast?.now) || s?.now || [];
  const history = s ? [...s.history, ...(older?.list ?? []).filter((v) => v.start < (s.history[s.history.length - 1]?.start ?? 0))] : [];
  const width = useContentWidth();
  const latest = useRef(url);
  latest.current = url;
  const loadOlder = async () => {
    setBusy(true);
    try {
      const d = await apiFetch<Stats>(url(`&before=${history[history.length - 1].start}`));
      // Not if the period or person changed meanwhile.
      if (latest.current === url) setOlder({ list: [...(older?.list ?? s!.history), ...d.history], more: d.more });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t load more.');
    }
    setBusy(false);
  };

  if (allowed === false) return <Redirect href="/library" />;
  const pickPeriod = (d: number) => (setDays(d), setDate(null));
  const at = PERIODS.findIndex((p) => p.days === days);
  // `who` is a whole account's key, or one profile's (`account|profile`).
  const account = s?.accounts?.find((a) => a.key === who);
  const several = (s?.accounts?.length ?? 0) > 1;
  const people = (!who || account) && s?.active.length ? <TopList title={account ? `${account.name.toUpperCase()}, BY PROFILE` : 'MOST ACTIVE PEOPLE'} list={s.active} onPick={setWho} /> : null;
  const devices = s?.devices.length ? <TopList title="MOST ACTIVE DEVICES" list={s.devices} /> : null;
  const cols = width >= 1300 ? 3 : width >= 800 ? 2 : 1;
  return (
    <>
      <SettingsPage wide title={names.stats} icon={SECTION_META.stats.icon} tint={SECTION_META.stats.tint}>
        <View style={styles.tabs}>
          {PERIODS.map((p) => (
            <Pressable key={p.days} style={[styles.tab, date === null && days === p.days && styles.tabOn]} onPress={() => pickPeriod(p.days)} accessibilityRole="tab" aria-selected={date === null && days === p.days}>
              <Text style={[styles.tabText, date === null && days === p.days && { color: colors.textPrimary }]}>{p.label}</Text>
            </Pressable>
          ))}
        </View>
        {error ? <Hint color={colors.danger}>{error}</Hint> : null}
        {!s ? (
          error ? null : <ActivityIndicator color={colors.brand} style={{ marginTop: 40 }} />
        ) : (
          <Swipe width={width} back={at > 0} on={at < PERIODS.length - 1} onSwipe={(by) => pickPeriod(PERIODS[at + by].days)} faded={data!.url !== url()}>
            <GroupLabel>WATCHING NOW</GroupLabel>
            {now.length ? (
              <Columns n={cols} fill={now.length > 1}>{now.map((v) => (
                <View key={v.key} style={styles.nowCard}>
                <Pressable style={styles.now} onPress={() => setOpened(opened === v.key ? null : v.key)} accessibilityRole="button" aria-expanded={opened === v.key} accessibilityLabel={`${nameOf(v)}, ${v.who}. Playback details`}>
                  <Poster uri={v.poster} type={v.type} width={52} />
                  <View style={styles.words}>
                    <Text style={styles.strong} numberOfLines={2}>
                      {nameOf(v)}
                    </Text>
                    <Text style={styles.small}>{[v.who, v.device, v.quality].filter(Boolean).join(' · ')}</Text>
                    <Text style={styles.small}>{v.state === 'paused' ? 'Paused · ' : v.state === 'loading' ? 'Loading · ' : ''}{v.finished ? 'In the credits' : `${span(v.position)} of ${span(v.duration)}`} · {v.away ? 'Over the internet' : 'Home network'}</Text>
                    <View style={styles.track}>
                      <View style={[styles.fill, { width: `${v.percent}%` }]} />
                    </View>
                  </View>
                  <Ionicons name={opened === v.key ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                </Pressable>
                {opened === v.key ? <Details v={v} /> : null}
                </View>
              ))}</Columns>
            ) : (
              <Hint>Nobody is watching right now.</Hint>
            )}

            <Columns n={Math.min(cols, 2)}>
            <Field label="Search the history" value={typed} onChangeText={setTyped} placeholder="A movie, show or episode" />
            <CardBlock>
              <ListRow label="Who" value={account ? `${account.name} (whole account)` : (s.people.find((p) => p.key === who)?.name ?? (several ? 'All accounts' : 'Everyone'))} icon="people-outline" tint={colors.brand} onPress={() => setPicking('who')} />
              <ListRow label="Day" value={date === null ? 'Any day' : day(dateOf(date))} icon="calendar-outline" tint={colors.brand} onPress={() => setPicking('day')} />
            </CardBlock>
            </Columns>

            <View style={styles.tiles}>
              <Tile value={span(s.total.seconds)} label="Watched" />
              <Tile value={`${s.total.plays}`} label={s.total.plays === 1 ? 'Play' : 'Plays'} />
              <Tile value={`${s.peak.streams}`} label="Most at once" />
              <Tile value={s.total.plays ? `${Math.round((s.total.away / s.total.plays) * 100)}%` : '0%'} label="Over the internet" />
            </View>

            {!who && s.byAccount?.length ? <TopList title="USAGE BY ACCOUNT" list={s.byAccount} onPick={setWho} note={(t) => `${plays(t.plays)} · ${t.people} ${t.people === 1 ? 'profile' : 'profiles'} watched`} /> : null}
            {account ? people : null}
            {s.total.plays ? (
              <>
                <Columns n={cols}>
                  {s.movies.length ? <TopList title="MOST WATCHED MOVIES" list={s.movies} /> : null}
                  {s.shows.length ? <TopList title="MOST WATCHED TV SHOWS" list={s.shows} /> : null}
                  {account ? null : cols === 3 ? <>{people}{devices}</> : people}
                  {cols === 3 && !account ? null : devices}
                </Columns>
                <Columns n={cols}>
                {s.daily.length ? <Bars title={`TIME WATCHED, LAST ${s.daily.length} DAYS`} values={s.daily} label={(i) => new Date(Date.now() - (s.daily.length - 1 - i) * 86_400_000).toLocaleDateString([], { day: 'numeric', month: 'short' })} every={Math.ceil(s.daily.length / 6)} /> : null}
                {s.weekday.length ? <Bars title="BY DAY OF THE WEEK" values={s.weekday} label={(i) => WEEK[i]} every={1} /> : null}
                <Bars title="BY TIME OF DAY" values={s.hour} label={(i) => `${i % 12 || 12}${i < 12 ? 'am' : 'pm'}`} every={6} />
                </Columns>
                <GroupLabel>HISTORY</GroupLabel>
                <CardBlock>
                  {chunk(history, Math.min(cols, 2)).map((pair) => <View key={`${pair[0].who}${pair[0].start}`} style={{ flexDirection: 'row' }}>{pair.map((v) => (
                    <Pressable key={`${v.who}${v.start}${v.id}${v.episode}`} style={(st) => [styles.row, { flex: 1, minWidth: 0 }, st.pressed && { backgroundColor: colors.surfaceAlt }]} onPress={() => open(v.type, v.id)} accessibilityRole="button">
                      <Poster uri={v.poster} type={v.type} width={38} />
                      <View style={styles.words}>
                        <Text style={styles.label} numberOfLines={2}>
                          {nameOf(v)}
                        </Text>
                        <Text style={styles.small}>{`${v.who} · ${day(v.start)}, ${clock(v.start)} – ${clock(v.end)}`}</Text>
                        <Text style={styles.small}>{[v.device, v.quality, v.away ? 'Over the internet' : 'Home network'].filter(Boolean).join(' · ')}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 3 }}>
                        <Text style={styles.time}>{span(v.played)}</Text>
                        {v.finished ? <Ionicons name="checkmark-circle" size={16} color={colors.success} accessibilityLabel="Finished" /> : <Text style={styles.small}>{v.percent}%</Text>}
                      </View>
                    </Pressable>
                  ))}{pair.length < Math.min(cols, 2) ? <View style={{ flex: 1 }} /> : null}</View>)}
                </CardBlock>
                {(older ? older.more : s.more) ? <ActionButton label="Show more" icon="chevron-down" busy={busy} onPress={() => void loadOlder()} /> : null}
              </>
            ) : (
              <Hint>{search ? `Nothing watched matches “${search}”${who || date !== null || days ? ' with these filters' : ''}.` : `Nothing watched ${days || date !== null ? 'in this time' : 'yet'}.`}</Hint>
            )}
            <Hint color={colors.textMuted}>
              {`History: ${s.storage.viewings.toLocaleString()} ${s.storage.viewings === 1 ? 'viewing' : 'viewings'} using ${size(s.storage.bytes)}. Plex and Jellyfin aren’t counted.`}
            </Hint>
          </Swipe>
        )}
      </SettingsPage>
      <ActionSheet
        visible={picking === 'who'}
        title="Who"
        options={[
          { label: several ? 'All accounts' : 'Everyone', selected: !who, onPress: () => setWho('') },
          ...(several
            ? s!.accounts!.flatMap((a) => [
                { label: a.name, detail: 'Everyone on this account', icon: 'people-outline' as const, tint: colors.brand, selected: who === a.key, onPress: () => setWho(a.key) },
                ...a.people.map((p) => ({ label: p.name, icon: 'person-outline' as const, selected: who === p.key, onPress: () => setWho(p.key) })),
              ])
            : (s?.people ?? []).map((p) => ({ label: p.name, selected: who === p.key, onPress: () => setWho(p.key) }))),
        ]}
        onClose={() => setPicking(null)}
      />
      <ActionSheet
        visible={picking === 'day'}
        title="Day"
        options={[{ label: 'Any day', selected: date === null, onPress: () => setDate(null) }, ...(s?.dates ?? []).map((d) => ({ label: `${day(dateOf(d.day))} · ${plays(d.plays)}`, selected: date === d.day, onPress: () => setDate(d.day) }))]}
        onClose={() => setPicking(null)}
      />
    </>
  );
}

const size = (b: number) => (b < 1000 ? 'no space yet' : b < 1e6 ? `${Math.round(b / 1000)} KB` : `${(b / 1e6).toFixed(1)} MB`);

function Poster({ uri, type, width }: { uri?: string; type: string; width: number }) {
  return (
    <View style={[styles.poster, { width, height: width * 1.5 }]}>
      {uri ? <Image source={{ uri: uri.startsWith('/') ? `https://image.tmdb.org/t/p/w185${uri}` : uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Ionicons name={type === 'tv' ? 'tv-outline' : 'film-outline'} size={18} color={colors.textMuted} />}
    </View>
  );
}

/** Everything the player and the server know about one stream. */
function Details({ v }: { v: Now }) {
  return (
    <View style={styles.details}>
      {v.details ? (
        statGroups(v.details).map((g) => (
          <View key={g.name} style={{ gap: 7, marginBottom: 6 }}>
            <Text style={styles.detailHeading}>{g.name.toUpperCase()}</Text>
            {g.rows.map(([k, x]) => (
              <View key={k} style={styles.detail}>
                <Text style={styles.detailName}>{k}</Text>
                <Text style={styles.detailValue} selectable>
                  {x}
                </Text>
              </View>
            ))}
          </View>
        ))
      ) : (
        <Text style={styles.small}>No details from this player yet. They come within a few seconds of it starting, and need version 0.3.64 or newer of the app.</Text>
      )}
      <ActionButton label={v.type === 'tv' ? 'Open the show' : 'Open the movie'} icon="open-outline" onPress={() => open(v.type, v.id)} />
    </View>
  );
}

const Tile = ({ value, label }: { value: string; label: string }) => (
  <View style={styles.tile}>
    <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>
      {value}
    </Text>
    <Text style={styles.small}>{label}</Text>
  </View>
);

/** Side by side where there's room, otherwise one under the other. */
function Columns({ n, fill, children }: { n: number; /** Leaves a short last row's space empty instead of stretching it. */ fill?: boolean; children: React.ReactNode }) {
  const all = React.Children.toArray(children);
  // An odd one out goes first, on its own row (the day by day chart gains the most from the width).
  const rows = n === 2 && all.length === 3 && !fill ? [[all[0]], all.slice(1)] : chunk(all, n);
  return (
    <>
      {rows.map((row, i) => (
        <View key={i} style={n > 1 ? styles.columns : styles.stack}>
          {row.map((c, j) => (
            <View key={j} style={[styles.stack, n > 1 && styles.column]}>
              {c}
            </View>
          ))}
          {fill && n > 1 ? Array.from({ length: n - row.length }, (_, j) => <View key={`gap${j}`} style={styles.column} />) : null}
        </View>
      ))}
    </>
  );
}

/** Where the finger is: a browser's touch event keeps it on the touch itself. */
const place = (e: GestureResponderEvent) => {
  const t = e.nativeEvent.touches[0] ?? e.nativeEvent;
  return { x: t.pageX, y: t.pageY };
};

/** Follows a sideways finger, then slides on to the period before or after. */
function Swipe({ width, back, on, onSwipe, faded, children }: { width: number; back: boolean; on: boolean; onSwipe: (by: -1 | 1) => void; faded: boolean; children: React.ReactNode }) {
  const x = useRef(new Animated.Value(0)).current;
  const from = useRef<{ x: number; y: number; t: number; side: boolean | null; dx: number } | null>(null);
  const slide = (to: number, then?: () => void) => Animated.timing(x, { toValue: to, duration: 160, useNativeDriver: false }).start(() => then?.());
  const start = (e: GestureResponderEvent) => {
    from.current = e.nativeEvent.touches.length > 1 ? null : { ...place(e), t: Date.now(), side: null, dx: 0 };
  };
  const move = (e: GestureResponderEvent) => {
    const f = from.current;
    if (!f) return;
    const p = place(e);
    const dx = p.x - f.x, dy = p.y - f.y;
    if (f.side === null && Math.max(Math.abs(dx), Math.abs(dy)) > 10) f.side = Math.abs(dx) > Math.abs(dy) * 1.3;
    if (!f.side) return;
    f.dx = dx;
    // Nothing further that way: it only gives a little.
    x.setValue((dx > 0 ? back : on) ? dx : dx / 6);
  };
  const end = () => {
    const f = from.current;
    from.current = null;
    if (!f?.side) return;
    const by = f.dx > 0 ? -1 : 1;
    const far = Math.abs(f.dx) > width * 0.25 || (Math.abs(f.dx) > 40 && Math.abs(f.dx) / (Date.now() - f.t) > 0.4);
    if (!far || !(by < 0 ? back : on)) return slide(0);
    slide(-by * width, () => {
      onSwipe(by);
      x.setValue(by * width);
      slide(0);
    });
  };
  return (
    <Animated.View style={[styles.stack, { transform: [{ translateX: x }], opacity: faded ? 0.5 : 1 }, { touchAction: 'pan-y' } as object]} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
      {children}
    </Animated.View>
  );
}

/** Ranked, each with a bar against the first. */
function TopList({ title, list, onPick, note }: { title: string; list: Top[]; onPick?: (key: string) => void; note?: (t: Top) => string }) {
  if (!list.length) return null;
  return (
    <>
      <GroupLabel>{title}</GroupLabel>
      <CardBlock>
        {list.map((t, i) => {
          const go = t.type ? () => open(t.type!, t.id!) : onPick ? () => onPick(t.key) : undefined;
          return (
            <Pressable key={t.key} style={(st) => [styles.row, st.pressed && !!go && { backgroundColor: colors.surfaceAlt }]} onPress={go} disabled={!go} accessibilityRole={go ? 'button' : undefined}>
              <Text style={styles.rank}>{i + 1}</Text>
              {t.type ? <Poster uri={t.poster} type={t.type} width={38} /> : null}
              <View style={styles.words}>
                <Text style={styles.label} numberOfLines={2}>
                  {t.name}
                </Text>
                <Text style={styles.small}>{t.type ? `${plays(t.plays)}, ${t.finished} finished · ${t.people} ${t.people === 1 ? 'person' : 'people'} · Last: ${day(t.last)}` : (note ?? ((x: Top) => plays(x.plays)))(t)}</Text>
                <View style={styles.track}>
                  <View style={[styles.fill, { width: `${t.seconds ? Math.max(2, (t.seconds / list[0].seconds) * 100) : 0}%` }]} />
                </View>
              </View>
              <Text style={styles.time}>{span(t.seconds)}</Text>
            </Pressable>
          );
        })}
      </CardBlock>
    </>
  );
}

/** A bar for each value; tap one for its number. */
function Bars({ title, values, label, every }: { title: string; values: number[]; label: (i: number) => string; every: number }) {
  const [on, setOn] = useState<number | null>(null);
  const top = Math.max(...values);
  const at = on ?? values.indexOf(top);
  return (
    <>
      <GroupLabel>{title}</GroupLabel>
      <View style={styles.chart}>
        <Text style={styles.small}>{on === null ? (top ? `Most: ${label(at)}, ${span(top)}` : 'Nothing yet') : `${label(at)}: ${span(values[at] ?? 0)}`}</Text>
        <View style={styles.bars}>
          {values.map((v, i) => (
            <Pressable key={i} style={styles.slot} onPress={() => setOn(on === i ? null : i)} onHoverIn={() => setOn(i)} onHoverOut={() => setOn(null)} accessibilityLabel={`${label(i)}: ${span(v)}`}>
              <View style={[styles.bar, { height: top && v ? `${Math.max(3, (v / top) * 100)}%` : 2, backgroundColor: v ? colors.brand : colors.border }, on !== null && on !== i && { opacity: 0.45 }]} />
            </Pressable>
          ))}
        </View>
        <View style={styles.axis}>
          {values.map((_, i) =>
            // Each name has the room up to the next one.
            i % every === 0 ? (
              <Text key={i} style={[styles.tick, { flex: Math.min(every, values.length - i) }]} numberOfLines={1}>
                {label(i)}
              </Text>
            ) : null
          )}
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10 },
  columns: { flexDirection: 'row', gap: 20 },
  column: { flex: 1, minWidth: 0 },
  tabs: { flexDirection: 'row', gap: 6, marginBottom: 2 },
  tab: { paddingHorizontal: 8, paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: colors.brand },
  tabText: { color: colors.textSecondary, fontSize: 14, fontWeight: '700' },
  nowCard: { borderRadius: 14, backgroundColor: colors.surface, overflow: 'hidden' },
  now: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  details: { paddingHorizontal: 14, paddingBottom: 14, paddingTop: 12, gap: 7, borderTopWidth: 1, borderTopColor: colors.border },
  detailHeading: { color: colors.brand, fontSize: 12, fontWeight: '800', letterSpacing: 0.5 },
  detail: { flexDirection: 'row', gap: 12 },
  detailName: { width: 112, color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  detailValue: { flex: 1, minWidth: 0, color: colors.textPrimary, fontSize: 12, lineHeight: 17, overflowWrap: 'anywhere' } as object,
  words: { flex: 1, minWidth: 0, gap: 3 },
  strong: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  label: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  small: { color: colors.textSecondary, fontSize: 12, lineHeight: 16 },
  time: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.surfaceAlt, overflow: 'hidden', marginTop: 4 },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.brand },
  poster: { borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: 130, padding: 14, borderRadius: 14, backgroundColor: colors.surface, gap: 2 },
  big: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  rank: { width: 18, color: colors.textMuted, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  chart: { borderRadius: 14, backgroundColor: colors.surface, padding: 14, gap: 10 },
  bars: { flexDirection: 'row', height: 110, alignItems: 'stretch' },
  slot: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 1 },
  bar: { borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  axis: { flexDirection: 'row' },
  tick: { color: colors.textMuted, fontSize: 10 },
});
