// Settings > Playback & Quality: what "Play" picks on this device, and how the profile likes its video.
import { useEffect, useState } from 'react';
import { ActionSheet } from '../../src/components/ActionSheet';
import { CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { describeCaps, getDeviceCaps } from '../../src/lib/deviceCaps';
import { mobileBy } from '../../src/lib/mobileData';
import { forMobile, HEIGHT_OPTIONS, MBPS_OPTIONS, useAdminSet, usePlaybackPrefs } from '../../src/lib/playbackPrefs';
import { AUDIO_LANGS, getTrackPrefs, language, NEXT_AFTER, PREF_LABEL, saveTrackPrefs, STILL_AFTER, SUB_OPTIONS, TrackPrefs, usePlayerPrefs } from '../../src/lib/subtitlePrefs';
import { isTv } from '../../src/tv/tv';

export default function PlaybackSettingsScreen() {
  const { prefs, setPrefs, cell, setCell, here, setHere } = usePlaybackPrefs();
  // The admin's choice shows here in place of this device's own, so both see the same.
  const admin = useAdminSet();
  const byAdmin = 'Set by the admin';
  const [sheet, setSheet] = useState<'where' | 'cellHeight' | 'cellMbps' | 'height' | 'mbps' | 'audio' | 'subLang' | 'nextAfter' | 'stillAfter' | keyof typeof SUB_OPTIONS | null>(null);
  const [subs, updateSubs] = usePlayerPrefs();
  const [track, setTrack] = useState<TrackPrefs>({});
  useEffect(() => {
    void getTrackPrefs().then(setTrack);
  }, []);
  const pickSubLang = (subLang: string | null | undefined) => {
    setTrack({ ...track, subLang });
    void saveTrackPrefs({ subLang });
  };
  const subLangLabel =
    track.subLang === null ? 'Off' : track.subLang === undefined ? 'Foreign parts only' : track.subLang ? `On (${language(track.subLang) || track.subLang})` : 'On';
  // Also what the player starts in, when a file has several.
  const pickAudio = (needAudio: string) => {
    updateSubs({ needAudio });
    if (needAudio !== 'any') void saveTrackPrefs({ audioLang: needAudio });
  };
  const caps = getDeviceCaps();
  const heightLabel = HEIGHT_OPTIONS.find((o) => o.value === prefs.maxHeight)?.label ?? '';
  const mbpsLabel = MBPS_OPTIONS.find((o) => o.value === prefs.maxMbps)?.label.replace(/ \(.*\)$/, '') ?? '';

  return (
    <SettingsPage title="Playback & Quality">
      <Hint>{`This device: ${describeCaps(caps)}`}</Hint>

      <GroupLabel>QUALITY</GroupLabel>
      <CardBlock>
        <ListRow label="Highest resolution" detail={admin.height && byAdmin} value={admin.height ?? heightLabel} chevron={!admin.height} onPress={() => (admin.height ? undefined : setSheet('height'))} />
        <ListRow label="Bitrate limit" detail={admin.mbps && byAdmin} value={admin.mbps ?? mbpsLabel} chevron={!admin.mbps} onPress={() => (admin.mbps ? undefined : setSheet('mbps'))} />
        <ListRow label="Use these limits on" value={here ? 'This device only' : 'All your devices'} onPress={() => setSheet('where')} />
      </CardBlock>
      <Hint>Set a bitrate limit if video buffers.</Hint>

      {isTv ? null : (
        <>
          <GroupLabel>ON MOBILE DATA</GroupLabel>
          <CardBlock>
            <ListRow label="Resolution on mobile data" detail={admin.onMobile.height ? byAdmin : undefined} chevron={!admin.onMobile.height} value={admin.onMobile.height ? admin.height : forMobile(HEIGHT_OPTIONS).find((o) => o.value === cell.height)?.label} onPress={() => (admin.onMobile.height ? undefined : setSheet('cellHeight'))} />
            <ListRow label="Bitrate on mobile data" detail={admin.onMobile.mbps ? byAdmin : undefined} chevron={!admin.onMobile.mbps} value={admin.onMobile.mbps ? admin.mbps : forMobile(MBPS_OPTIONS).find((o) => o.value === cell.mbps)?.label.replace(/ \(.*\)$/, '')} onPress={() => (admin.onMobile.mbps ? undefined : setSheet('cellMbps'))} />
          </CardBlock>
          {mobileBy() === 'network' ? null : <Hint>{mobileBy() === 'away' ? 'Used whenever you’re away from home. This browser can’t tell mobile data from Wi-Fi.' : 'For your phones and tablets.'}</Hint>}
        </>
      )}

      <GroupLabel>AUDIO</GroupLabel>
      <CardBlock>
        <ListRow label="Audio language" value={subs.needAudio === 'any' ? 'Any' : language(subs.needAudio)} onPress={() => setSheet('audio')} />
      </CardBlock>
      <Hint>{subs.needAudio === 'any' ? 'Plays whatever language is found.' : `Play skips releases without ${language(subs.needAudio)} audio if it can.`}</Hint>

      <GroupLabel>NEXT EPISODE</GroupLabel>
      <CardBlock>
        <ListRow label="Auto-play next episode" detail="During the end credits" toggle={subs.autoPlay} onPress={() => updateSubs({ autoPlay: !subs.autoPlay })} />
        {subs.autoPlay ? <ListRow label="Countdown" value={NEXT_AFTER.find((o) => o.value === subs.nextAfter)?.label} onPress={() => setSheet('nextAfter')} /> : null}
        {subs.autoPlay ? <ListRow label="Ask if you’re still watching" value={STILL_AFTER.find((o) => o.value === subs.stillAfter)?.label} onPress={() => setSheet('stillAfter')} /> : null}
      </CardBlock>

      <GroupLabel>SUBTITLES</GroupLabel>
      <CardBlock>
        <ListRow label="Subtitles" value={subLangLabel} onPress={() => setSheet('subLang')} />
        <ListRow label="Size" value={PREF_LABEL[subs.subSize]} onPress={() => setSheet('subSize')} />
        <ListRow label="Colour" value={PREF_LABEL[subs.subColor]} onPress={() => setSheet('subColor')} />
        <ListRow label="Style" value={PREF_LABEL[subs.subLook]} onPress={() => setSheet('subLook')} />
        <ListRow label="Position" value={PREF_LABEL[subs.subPos]} onPress={() => setSheet('subPos')} />
      </CardBlock>

      {isTv ? null : (
        <>
          <GroupLabel>TV</GroupLabel>
          <CardBlock>
            <ListRow label="Match frame rate" detail="Smoother motion" toggle={subs.fitFps} onPress={() => updateSubs({ fitFps: !subs.fitFps })} />
          </CardBlock>
          <Hint>For the Android TV app. The TV may go black for a moment.</Hint>
        </>
      )}

      <ActionSheet
        visible={sheet === 'audio'}
        title="Audio language"
        options={['any', ...AUDIO_LANGS].map((l) => ({ label: l === 'any' ? 'Any (don’t check)' : language(l), selected: l === subs.needAudio, onPress: () => pickAudio(l) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'subLang'}
        title="Subtitles"
        options={[
          { label: 'Off', selected: track.subLang === null, onPress: () => pickSubLang(null) },
          { label: 'Foreign parts only', selected: track.subLang === undefined, onPress: () => pickSubLang(undefined) },
          { label: 'On - English', selected: !!track.subLang && ['eng', 'en'].includes(track.subLang), onPress: () => pickSubLang('eng') },
          ...(track.subLang && !['eng', 'en'].includes(track.subLang)
            ? [{ label: `On - ${language(track.subLang) || track.subLang}`, selected: true, onPress: () => pickSubLang(track.subLang) }]
            : []),
        ]}
        onClose={() => setSheet(null)}
      />
      {(Object.keys(SUB_OPTIONS) as (keyof typeof SUB_OPTIONS)[]).map((k) => (
        <ActionSheet
          key={k}
          visible={sheet === k}
          title={{ subSize: 'Subtitle size', subColor: 'Subtitle colour', subLook: 'Subtitle style', subPos: 'Subtitle position' }[k]}
          options={SUB_OPTIONS[k].map((v) => ({ label: PREF_LABEL[v], selected: subs[k] === v, onPress: () => updateSubs({ [k]: v }) }))}
          onClose={() => setSheet(null)}
        />
      ))}

      <ActionSheet
        visible={sheet === 'nextAfter'}
        title="Countdown"
        options={NEXT_AFTER.map((o) => ({ label: o.label, selected: o.value === subs.nextAfter, onPress: () => updateSubs({ nextAfter: o.value }) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'stillAfter'}
        title="Ask if you’re still watching"
        options={STILL_AFTER.map((o) => ({ label: o.label, selected: o.value === subs.stillAfter, onPress: () => updateSubs({ stillAfter: o.value }) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'cellHeight'}
        title="Resolution on mobile data"
        options={forMobile(HEIGHT_OPTIONS).map((o) => ({ label: o.label, selected: o.value === cell.height, onPress: () => setCell({ ...cell, height: o.value }) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'cellMbps'}
        title="Bitrate on mobile data"
        options={forMobile(MBPS_OPTIONS).map((o) => ({ label: o.label, selected: o.value === cell.mbps, onPress: () => setCell({ ...cell, mbps: o.value }) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'where'}
        title="Use these limits on"
        options={[
          { label: 'All your devices', detail: 'Saved with your profile', selected: !here, onPress: () => setHere(false) },
          { label: 'This device only', detail: 'Your other devices keep their own', selected: here, onPress: () => setHere(true) },
        ]}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'height'}
        title="Highest resolution"
        options={HEIGHT_OPTIONS.map((o) => ({ label: o.label, selected: o.value === prefs.maxHeight, onPress: () => setPrefs({ ...prefs, maxHeight: o.value }) }))}
        onClose={() => setSheet(null)}
      />
      <ActionSheet
        visible={sheet === 'mbps'}
        title="Bitrate limit"
        options={MBPS_OPTIONS.map((o) => ({ label: o.label, selected: o.value === prefs.maxMbps, onPress: () => setPrefs({ ...prefs, maxMbps: o.value }) }))}
        onClose={() => setSheet(null)}
      />
    </SettingsPage>
  );
}
