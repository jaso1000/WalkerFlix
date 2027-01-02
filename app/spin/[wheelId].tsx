// Spinning a wheel: a strip of its posters runs under a pointer that ticks past each one, and slows to
// a stop on a title picked beforehand. How it moves (near misses and all) is planSpin in src/lib/wheels.ts.
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { HeaderTitle } from '../../src/components/HeaderTitle';
import { useProfiles } from '../../src/context/ProfilesContext';
import { alert } from '../../src/lib/alert';
import { useTabBarClearance } from '../../src/lib/tabBarClearance';
import { getWheels, lapsFor, planSpin, saveWheel, SpinMove, Wheel, WheelItem, wheelItemHref } from '../../src/lib/wheels';
import { colors } from '../../src/theme/colors';
import { isTv, tvButtons } from '../../src/tv/tv';

const GAP = 20;
/** Spare posters before the first lap and after the last, so neither end of the strip ever shows. */
const SPARE = 8;
/** TMDB's size for big posters. */
const larger = (url?: string) => url?.replace('/t/p/w342/', '/t/p/w780/');
const EASE = { out: Easing.out(Easing.cubic), inOut: Easing.inOut(Easing.cubic), inOutQuad: Easing.inOut(Easing.quad) };

export default function SpinWheelScreen() {
  const { wheelId } = useLocalSearchParams<{ wheelId: string }>();
  const { activeProfileId, activeProfile } = useProfiles();
  const kids = !!activeProfile.kids;
  const clearance = useTabBarClearance();
  const [box, setBox] = useState({ width: 0, height: 0 });
  // As big as fits with the title and buttons below it (a folded phone's cover screen, a phone on its side),
  // and in the middle of what's left. With room to spare (a tablet, a computer) the title grows too.
  const roomy = box.width >= 600 && box.height >= 600;
  const tall = box.height >= 700;
  const tile = Math.round(Math.max(80, Math.min(480, box.width * (roomy ? 0.55 : 0.8), (box.height - clearance - (roomy || tall ? 230 : 180)) / 1.5)));
  const step = tile + GAP;

  const [wheel, setWheel] = useState<Wheel | null | undefined>(undefined); // null: gone
  const [error, setError] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<WheelItem | null>(null);
  /** Titles whose bigger picture is ready: the ones at rest under the pointer. Every poster that size is too much for an iPad. */
  const [sharp, setSharp] = useState<ReadonlySet<string>>(new Set());
  const sharpen = (items: WheelItem[], middle: number) => {
    for (let d = -2; d <= 2; d++) {
      const item = items[(((middle + d) % items.length) + items.length) % items.length];
      const url = larger(item.posterUrl);
      if (url && url !== item.posterUrl) Image.prefetch(url, 'memory-disk').then((ok) => ok && setSharp((s) => (s.has(item.id) ? s : new Set(s).add(item.id))), () => undefined);
    }
  };
  const first = wheel?.items;
  useEffect(() => {
    if (tile > 260 && first?.length) sharpen(first, 0);
  }, [first, tile > 260]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Landed on and taken off the wheel. They stay in the strip until this page is opened again. */
  const landed = useRef(new Set<string>());

  // Where the strip is, in posters: 0 is the first title under the pointer.
  const at = useSharedValue(0);
  const width = box.width;
  const stripStyle = useAnimatedStyle(() => ({ transform: [{ translateX: width / 2 - (at.value + SPARE) * step - step / 2 }] }), [width, step]);

  // The pointer flicks aside as each poster passes and springs back, so it slows down with the strip.
  const tilt = useSharedValue(0);
  useAnimatedReaction(
    () => Math.floor(at.value + 0.5),
    (now, before) => {
      if (before !== null && now !== before) tilt.value = withSequence(withTiming(26, { duration: 45 }), withSpring(0, { damping: 5, stiffness: 300 }));
    }
  );
  const pointerStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${tilt.value}deg` }] }));

  const shown = useRef('');
  useFocusEffect(
    useCallback(() => {
      let gone = false;
      (async () => {
        try {
          const found = (await getWheels(activeProfileId, kids)).find((w) => w.id === wheelId) ?? null;
          // Every poster is in the strip many times over: fetch each once first.
          const posters = [...new Set((found?.items ?? []).map((i) => i.posterUrl).filter((u): u is string => !!u))];
          await Promise.race([Image.prefetch(posters, 'memory-disk').catch(() => false), new Promise((r) => setTimeout(r, 4000))]);
          if (gone) return;
          const ids = found?.items.map((i) => i.id).join() ?? '';
          if (ids !== shown.current) {
            shown.current = ids;
            landed.current.clear();
            at.value = 0;
            setResult(null);
          }
          setSpinning(false);
          setWheel(found);
          setError(null);
        } catch (e) {
          if (!gone) setError(e instanceof Error ? e.message : 'Couldn’t load this wheel');
        }
      })();
      return () => {
        gone = true;
      };
    }, [activeProfileId, kids, wheelId, at])
  );

  const settled = (item: WheelItem) => {
    setSpinning(false);
    setResult(item);
    if (!wheel?.removeAfterSpin) return;
    landed.current.add(item.id);
    // Off the saved wheel now, from its latest copy (someone else may have changed a shared one).
    (async () => {
      const latest = (await getWheels(activeProfileId, kids)).find((w) => w.id === wheel.id);
      if (latest) await saveWheel(activeProfileId, { ...latest, items: latest.items.filter((i) => !landed.current.has(i.id)), updatedAt: new Date().toISOString() });
    })().catch((e) => alert('Couldn’t take that off the wheel', e instanceof Error ? e.message : undefined));
  };

  const spin = () => {
    if (!wheel || spinning) return;
    const left = wheel.items.filter((i) => !landed.current.has(i.id));
    if (!left.length) {
      alert('That’s all of them', 'Every title on this wheel has come up. Add some more to keep spinning.');
      return;
    }
    const target = left[Math.floor(Math.random() * left.length)];
    const plan = planSpin(wheel.items.length, wheel.items.indexOf(target));
    setResult(null);
    setSpinning(true);
    if (tile > 260) sharpen(wheel.items, wheel.items.indexOf(target));
    const done = () => settled(target);
    const run = (m: SpinMove, last: boolean) =>
      withTiming(
        m.to,
        { duration: m.ms, easing: EASE[m.ease] },
        last
          ? (finished) => {
              'worklet';
              if (finished) runOnJS(done)();
            }
          : undefined
      );
    // Carries on from the same title as it's resting on, back in the first lap.
    at.value = Math.round(at.value) % wheel.items.length;
    at.value = plan.length > 1 ? withSequence(...plan.map((m, i) => run(m, i === plan.length - 1))) : run(plan[0], true);
  };

  const items = wheel?.items;
  const strip = useMemo(() => {
    if (!items?.length) return [];
    const n = items.length;
    return Array.from({ length: lapsFor(n) * n + SPARE * 2 }, (_, i) => items[(((i - SPARE) % n) + n) % n]);
  }, [items]);

  // It's landed: a TV's remote goes to it.
  const open = useRef<View>(null);
  useEffect(() => {
    if (isTv && result) open.current?.focus();
  }, [result]);
  const edit = () => router.push(`/spin/builder?wheelId=${wheelId}` as never);
  return (
    <View style={styles.screen} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: true,
          headerStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
          headerTintColor: colors.textPrimary,
          headerTitleAlign: 'left',
          headerTitle: () => <HeaderTitle icon="shuffle" tint={colors.spin} title={wheel?.name ?? 'Wheel'} />,
          headerRight: () =>
            wheel && !isTv ? (
              <TouchableOpacity style={styles.edit} onPress={edit} accessibilityLabel="Edit wheel">
                <Ionicons name="create-outline" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            ) : null,
        }}
      />
      {error || !wheel || !box.width ? (
        <View style={styles.center}>
          {error || wheel === null ? <Text style={styles.message}>{error ?? 'This wheel isn’t here any more.'}</Text> : <ActivityIndicator color={colors.spin} />}
        </View>
      ) : !wheel.items.length ? (
        <View style={styles.center}>
          <Text style={styles.message}>There’s nothing left on this wheel.</Text>
          <TouchableOpacity style={[styles.button, styles.main]} onPress={edit}>
            <Text style={styles.buttonText}>Add titles</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', paddingBottom: clearance }}>
          <View style={{ height: tile * 1.5 + 40, marginTop: 8, overflow: 'hidden', justifyContent: 'flex-end' }}>
            <Animated.View style={[{ flexDirection: 'row', width: strip.length * step }, stripStyle]}>
              {strip.map((item, i) => (
                <View key={i} style={{ width: step, alignItems: 'center' }}>
                  <View style={[styles.poster, { width: tile, height: tile * 1.5 }]}>
                    {item.posterUrl ? <Image source={{ uri: tile > 260 && sharp.has(item.id) ? larger(item.posterUrl) : item.posterUrl }} style={StyleSheet.absoluteFill} cachePolicy="memory-disk" /> : <Text style={styles.noPoster}>{item.title}</Text>}
                  </View>
                </View>
              ))}
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.pointer, pointerStyle, { left: width / 2 - 15 }]}>
              <Ionicons name="caret-down" size={30} color={colors.spin} />
            </Animated.View>
          </View>
          <View style={styles.below}>
            <Text style={[styles.title, (roomy || tall) && styles.titleBig]} numberOfLines={2}>
              {result?.title ?? ' '}
            </Text>
            <View style={styles.buttons} {...tvButtons}>
              {result ? (
                <TouchableOpacity ref={open} style={[styles.button, styles.main]} onPress={() => router.push(wheelItemHref(result) as never)}>
                  <Text style={styles.buttonText}>Open</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity style={[styles.button, result || spinning ? styles.quiet : styles.main]} onPress={spin} disabled={spinning && !isTv}>
                <Text style={styles.buttonText}>{spinning ? 'Spinning…' : result ? 'Spin again' : 'Spin'}</Text>
              </TouchableOpacity>
              {isTv ? (
                <TouchableOpacity style={[styles.button, styles.quiet]} onPress={edit}>
                  <Text style={styles.buttonText}>Edit</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
  edit: { paddingHorizontal: 16, paddingVertical: 4 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  message: { color: colors.textSecondary, fontSize: 15, textAlign: 'center' },
  poster: { borderRadius: 10, backgroundColor: colors.surfaceAlt, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  noPoster: { color: colors.textSecondary, fontSize: 14, fontWeight: '700', textAlign: 'center', padding: 8 },
  pointer: { position: 'absolute', top: 2, transformOrigin: 'top' },
  below: { alignItems: 'center', paddingHorizontal: 16, paddingTop: 18, gap: 14 },
  title: { color: colors.textPrimary, fontSize: 20, lineHeight: 26, minHeight: 26, fontWeight: '700', textAlign: 'center', maxWidth: 420 },
  titleBig: { fontSize: 28, lineHeight: 34, minHeight: 34, maxWidth: 640 },
  buttons: { flexDirection: 'row', gap: 12 },
  button: { minWidth: 120, alignItems: 'center', paddingHorizontal: 22, paddingVertical: 13, borderRadius: 10 },
  main: { backgroundColor: colors.spin },
  quiet: { backgroundColor: colors.surfaceAlt },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
