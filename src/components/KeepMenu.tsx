// The menu behind "Keep on server" on a title's page. Admin only.
import { router } from 'expo-router';
import { useState } from 'react';
import { alert } from '../lib/alert';
import { chooseKeep, dropKeep, itemText, KEEP_QUALITY, KeepInfo, KeepPart, retryKeep, saveKeep } from '../lib/keep';
import { setPlayRequest } from '../lib/playSession';
import { ActionSheet, ActionSheetOption } from './ActionSheet';

export function KeepMenu({ open, onClose, info, titleKey, title, year, poster, season, episode, onChange }: { open: boolean; onClose: () => void; info: KeepInfo; titleKey: string; title: string; year?: number; poster?: string; /** The season showing. */ season: number | null; /** Just this one of its episodes. */ episode?: number; onChange: () => void }) {
  const [menu, setMenu] = useState<'quality' | 'stop' | 'season' | null>(null);
  const t = info.title;
  const tv = titleKey.startsWith('tv');
  const run = (p: Promise<unknown>) => p.then(onChange, (e) => alert('Couldn’t do that', e instanceof Error ? e.message : 'Something went wrong.'));
  const save = (more: { quality?: number; seasons?: number[]; all?: boolean; from?: string }) =>
    run(saveKeep(titleKey, { title, year, poster, quality: t?.quality ?? 1080, seasons: t?.seasons ?? [], all: t?.all, from: t?.from, ...more }));
  const quality = KEEP_QUALITY.find((q) => q.value === (t?.quality ?? 1080))!;
  const name = season === 0 ? 'Specials' : `Season ${season}`;

  // Choosing one yourself: for the film, the season showing, or the episode.
  const part: KeepPart = !tv ? {} : { season: season ?? undefined, episode };
  const pick = () => {
    const type = tv ? 'tv' : 'movie';
    setPlayRequest({ type, tmdbId: Number(titleKey.split(':')[1]), title, ...part, keep: { key: titleKey, title, year, poster, ...part } });
    router.push('/releases');
  };
  const automatic = () => run(chooseKeep(titleKey, { title, year, poster, ...part }));
  const mine = (t?.items ?? []).filter((i) => !tv || (i.season === season && (episode === undefined || i.episode === episode)));
  const one = tv && episode === undefined ? undefined : mine[0];
  const stopped = mine.some((i) => i.stopped);

  const main: ActionSheetOption[] = [];
  const choose = (label: string, detail: string) => main.push({ label, detail, icon: 'list', onPress: pick });
  if (stopped) main.push({ label: 'Let WalkerFlix choose', detail: 'The one you chose didn’t work', icon: 'sparkles-outline', onPress: automatic });
  if (episode !== undefined) {
    if (!one) main.push({ label: 'Keep this episode', detail: `Saves it in ${quality.label}`, icon: 'server-outline', onPress: automatic });
    if (one?.state !== 'soon') choose(one ? 'Choose a different release' : 'Choose a release to keep', one?.release ? `Now: ${one.release}` : 'Pick exactly which one is saved');
  } else if (!tv) {
    if (!t) main.push({ label: 'Keep this movie', detail: `Saves it in ${quality.label}`, icon: 'server-outline', onPress: () => save({}) });
    choose(t ? 'Choose a different release' : 'Choose a release to keep', one?.release ? `Now: ${one.release}` : 'Pick exactly which one is saved');
  } else {
    if (season !== null && !(t?.all && season > 0)) {
      const on = !!t?.seasons.includes(season);
      main.push(
        on
          ? { label: `Stop keeping ${name}`, icon: 'close-circle-outline', onPress: () => setTimeout(() => setMenu('season'), 250) }
          : { label: `Keep ${name}`, detail: 'Including episodes still to come', icon: 'server-outline', onPress: () => save({ seasons: [...(t?.seasons ?? []), season] }) }
      );
    }
    // Single episodes of a season that isn't kept as a whole.
    if (season !== null && mine.length && !t?.seasons.includes(season) && !t?.all && !t?.from) main.push({ label: `Stop keeping ${name}`, icon: 'close-circle-outline', onPress: () => setTimeout(() => setMenu('season'), 250) });
    if (season !== null) choose(`Choose a release for ${name}`, 'One release with the whole season in it');
    if (!t?.all) main.push({ label: 'Keep the whole show', detail: 'Including new seasons', icon: 'albums-outline', onPress: () => save({ all: true }) });
    if (!t?.all && !t?.from) main.push({ label: 'Keep new episodes', detail: 'Only what comes out from today on', icon: 'calendar-outline', onPress: () => save({ from: new Date().toISOString().slice(0, 10) }) });
  }
  // An episode kept with its season is let go with its season.
  const single = episode !== undefined && !!t?.episodes?.includes(`${season}:${episode}`);
  if (episode !== undefined) {
    if (one?.state === 'waiting') main.push({ label: 'Try again now', detail: 'Looks for it again', icon: 'refresh', onPress: () => run(retryKeep(titleKey)) });
    if (single) main.push({ label: 'Stop keeping it', icon: 'trash-outline', destructive: true, onPress: () => setTimeout(() => setMenu('stop'), 250) });
  } else if (t) {
    main.push({ label: 'Quality', detail: `${quality.label}. Changes what’s fetched from now on.`, icon: 'options-outline', onPress: () => setTimeout(() => setMenu('quality'), 250) });
    if (t.waiting) main.push({ label: 'Try again now', detail: 'Looks for what’s missing', icon: 'refresh', onPress: () => run(retryKeep(titleKey)) });
    main.push({ label: tv ? 'Stop keeping the show' : 'Stop keeping it', icon: 'trash-outline', destructive: true, onPress: () => setTimeout(() => setMenu('stop'), 250) });
  }
  // A whole show or film, one season of it, or one episode.
  const scope: KeepPart = menu === 'season' ? { season: season ?? undefined } : episode === undefined ? {} : part;
  const stop: ActionSheetOption[] = [
    { label: 'Leave the files on the drive', detail: 'WalkerFlix goes back to streaming it', onPress: () => run(dropKeep(titleKey, scope)) },
    { label: 'Delete the files too', detail: 'Only ones WalkerFlix saved', destructive: true, onPress: () => run(dropKeep(titleKey, { files: true, ...scope })) },
  ];
  return (
    <>
      <ActionSheet visible={open} title={episode === undefined ? title : [`${title} S${season} E${episode}`, one ? itemText(one) : null].filter(Boolean).join('\n')} options={main} onClose={onClose} />
      <ActionSheet visible={menu === 'quality'} title="Quality to keep" options={KEEP_QUALITY.map((q) => ({ label: q.label, detail: q.detail, selected: q.value === t?.quality, onPress: () => save({ quality: q.value }) }))} onClose={() => setMenu(null)} />
      <ActionSheet visible={menu === 'stop' || menu === 'season'} title={`Stop keeping ${title}${menu === 'season' ? ` ${name}` : episode === undefined ? '' : ` S${season} E${episode}`}?`} options={stop} onClose={() => setMenu(null)} />
    </>
  );
}
