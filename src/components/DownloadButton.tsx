// The Download button on a title's page (web): saves a movie or a season into this browser, to watch without
// internet. The apps have their own (native/.../ui/DownloadsScreen.kt); same words and choices.
import { useState } from 'react';
import { Platform } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useServers } from '../context/ServersContext';
import { alert } from '../lib/alert';
import { formatBytes } from '../lib/format';
import { PlayRequest } from '../lib/playSession';
import { addDownloads, DOWNLOAD_QUALITY, downloadSize, downloadSupport, downloadText, FilmView, openDownload, openDownloads, pauseDownloads, removeDownloads, startDownloads } from '../lib/webDownloads';
import { colors } from '../theme/colors';
import { ActionSheet, ActionSheetOption } from './ActionSheet';
import { PageButton } from './PageButton';

export interface Wanted {
  request: PlayRequest;
  image?: string | null;
  airDate?: string | null;
}
const why = () =>
  downloadSupport() === 'http'
    ? alert('Not at this address', 'Browsers only save videos from a secure https address. Open WalkerFlix at its https address (the one that works away from home), or use the Android app.')
    : alert('Not in this browser', 'It can’t keep videos to watch offline. Chrome, Edge, Firefox and Safari can when they’re up to date, or use the Android app.');

/** Asks for the quality, then downloads. `sheet` goes in the page; `ask` opens it. */
export function useDownloader(): { sheet: React.ReactNode; ask: (what: string, get: () => Promise<Wanted[]> | Wanted[], minutes: number) => void } {
  const [asked, setAsked] = useState<{ what: string; get: () => Promise<Wanted[]> | Wanted[]; minutes: number } | null>(null);
  const { servers } = useServers();
  const { limits } = useAuth();
  const small = !!limits && ((!!limits.maxHeight && limits.maxHeight < 1080) || (!!limits.maxMbps && limits.maxMbps < 10));
  const begin = async (quality: '1080' | '720') => {
    const services = servers.infinidysk?.profileId;
    if (!asked) return;
    if (!services) return alert('Couldn’t download it', 'InfiniDysk isn’t set up yet. Add it under Settings.');
    try {
      await addDownloads(await asked.get(), quality, services, servers.tmdb);
    } catch (e) {
      alert('Couldn’t download it', e instanceof Error ? e.message : 'Something went wrong.');
    }
  };
  return {
    ask: (what, get, minutes) => (downloadSupport() === 'ok' ? setAsked({ what, get, minutes }) : why()),
    sheet: (
      <ActionSheet
        visible={!!asked}
        title={asked ? `Download ${asked.what}` : ''}
        options={DOWNLOAD_QUALITY.filter((q) => !small || q.value === '720').map((q) => ({
          label: q.label,
          detail: asked?.minutes ? `About ${formatBytes(downloadSize(asked.minutes, q.mbps))}` : undefined,
          icon: 'arrow-down-circle-outline',
          onPress: () => void begin(q.value),
        }))}
        onClose={() => setAsked(null)}
      />
    ),
  };
}

/** What can be done with one that's here or on its way. */
export function downloadOptions(f: FilmView): ActionSheetOption[] {
  const active = f.state === 'waiting' || f.state === 'finding' || f.state === 'going';
  return [
    ...(f.state === 'ready' ? [{ label: 'Play download', detail: 'Works without internet', icon: 'play' as const, onPress: () => openDownload(f.id) }] : []),
    ...(active ? [{ label: 'Pause download', icon: 'pause' as const, onPress: () => void pauseDownloads([f.id]) }] : []),
    ...(f.state === 'paused' ? [{ label: 'Carry on downloading', icon: 'arrow-down-circle-outline' as const, onPress: () => void startDownloads([f.id]) }] : []),
    ...(f.state === 'failed' ? [{ label: 'Try the download again', detail: f.note, icon: 'refresh' as const, onPress: () => void startDownloads([f.id]) }] : []),
    { label: 'Delete download', icon: 'trash-outline', destructive: true, onPress: () => void removeDownloads([f.id]) },
  ];
}

/** `one`: a movie, or an episode with its `name`. Otherwise `season`: what it's called, its episodes that are out, and which are watched. */
export function DownloadButton({ films, one, name, season }: { films: Map<string, FilmView>; one?: Wanted; name?: string; season?: { name: string; number: number; episodes: (Wanted & { watched: boolean })[] | null } }) {
  const [menu, setMenu] = useState(false);
  const { sheet, ask } = useDownloader();
  if (Platform.OS !== 'web') return null;
  const mine = one ? [...films.values()] : [...films.values()].filter((f) => f.season === season?.number);
  const ready = mine.filter((f) => f.state === 'ready').length;
  const going = mine.find((f) => f.state === 'going' || f.state === 'finding') ?? mine.find((f) => f.state === 'waiting' && f.note);
  const minutes = (l: Wanted[]) => l.reduce((n, w) => n + (w.request.runtimeMinutes ?? 0), 0);

  const options: ActionSheetOption[] = [];
  if (one && mine[0]) options.push(...downloadOptions(mine[0]));
  if (season?.episodes) {
    const left = season.episodes.filter((w) => !films.has(`${w.request.season}:${w.request.episode}`));
    const unseen = left.filter((w) => !w.watched);
    const count = (n: number) => `${n} episode${n === 1 ? '' : 's'}`;
    if (unseen.length && unseen.length < left.length) options.push({ label: 'Download unwatched', detail: count(unseen.length), icon: 'arrow-down-circle-outline', onPress: () => setTimeout(() => ask(`${count(unseen.length)}`, () => unseen, minutes(unseen)), 250) });
    if (left.length) options.push({ label: mine.length ? 'Download the rest' : `Download ${season.name}`, detail: count(left.length), icon: 'arrow-down-circle-outline', onPress: () => setTimeout(() => ask(season.name, () => left, minutes(left)), 250) });
    const active = mine.filter((f) => f.state === 'waiting' || f.state === 'finding' || f.state === 'going');
    const stopped = mine.filter((f) => f.state === 'paused' || f.state === 'failed');
    if (active.length) options.push({ label: 'Pause downloads', icon: 'pause', onPress: () => void pauseDownloads(active.map((f) => f.id)) });
    if (stopped.length) options.push({ label: 'Carry on downloading', icon: 'refresh', onPress: () => void startDownloads(stopped.map((f) => f.id)) });
    if (mine.length) options.push({ label: `Delete ${season.name} downloads`, icon: 'trash-outline', destructive: true, onPress: () => void removeDownloads(mine.map((f) => f.id)) });
  }
  if (mine.length) options.push({ label: 'See all downloads', icon: 'albums-outline', onPress: openDownloads });
  const text = !mine.length
    ? 'To watch without internet'
    : one
      ? downloadText(mine[0])
      : [going ? downloadText(going) : null, `${ready} of ${mine.length} downloaded`].filter(Boolean).join(' · ');
  const done = !!mine.length && ready === mine.length;
  const active = mine.some((f) => f.state === 'waiting' || f.state === 'finding' || f.state === 'going');
  const failed = !active && mine.some((f) => f.state === 'failed');
  const short = !mine.length ? 'Download' : done ? (one ? 'Saved' : `${ready} saved`) : active ? (mine.length > 1 ? `${ready} of ${mine.length}` : mine[0].state === 'finding' ? 'Finding…' : mine[0].state === 'going' ? `${mine[0].percent}%` : 'Waiting') : failed ? 'Failed' : 'Paused';
  const open = () => {
    if (downloadSupport() !== 'ok') return why();
    if (one && !mine.length) return ask(name ?? one.request.title, () => [one], minutes([one]));
    if (options.length) setMenu(true);
  };
  return (
    <>
      <PageButton
        label={short}
        full={short !== 'Download' ? short : season ? `Download ${season.name}` : 'Download'}
        icon={done ? 'checkmark-circle' : 'arrow-down-circle-outline'}
        tint={done ? colors.success : active ? colors.brand : failed ? colors.danger : undefined}
        onPress={open}
      />
      <ActionSheet visible={menu} title={[one ? (name ?? one.request.title) : season?.name, mine.length ? text : null].filter(Boolean).join(' · ')} options={options} onClose={() => setMenu(false)} />
      {sheet}
    </>
  );
}
