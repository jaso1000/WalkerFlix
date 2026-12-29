// Settings > Playback & Quality: what "Play" picks on this device, and how the profile likes its video.
import { useEffect, useState } from 'react';
import { ActionSheet } from '../../src/components/ActionSheet';
import { CardBlock, GroupLabel, Hint, ListRow, SettingsPage } from '../../src/components/SettingsKit';
import { describeCaps, getDeviceCaps } from '../../src/lib/deviceCaps';
import { mobileBy } from '../../src/lib/mobileData';
import { forMobile, HEIGHT_OPTIONS, MBPS_OPTIONS, usePlaybackPrefs } from '../../src/lib/playbackPrefs';
import { AUDIO_LANGS, getTrackPrefs, language, NEXT_AFTER, PREF_LABEL, saveTrackPrefs, STILL_AFTER, SUB_OPTIONS, TrackPrefs, usePlayerPrefs } from '../../src/lib/subtitlePrefs';

export default function PlaybackSettingsScreen() {
  const { prefs, setPrefs, cell, setCell, here, setHere } = usePlaybackPrefs();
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
      <Hint>{`This device: ${describeCaps(caps)}. Play picks the best release that suits it.`}</Hint>
      <Hint>Everything here belongs to your profile and follows it onto every device, unless you set the quality limits for this device only.</Hint>

      <GroupLabel>QUALITY</GroupLabel>
      <CardBlock>
        <ListRow label="Highest resolution" value={heightLabel} onPress={() => setSheet('height')} />
        <ListRow label="Bitrate limit" value={mbpsLabel} onPress={() => setSheet('mbps')} />
        <ListRow label="Use these limits on" value={here ? 'This device only' : 'All your devices'} onPress={() => setSheet('where')} />
      </CardBlock>
      <Hint>Play picks the best release within these limits. Set a bitrate limit if video buffers. Choose release still lists everything.</Hint>

      <GroupLabel>ON MOBILE DATA</GroupLabel>
      <CardBlock>
        <ListRow label="Resolution on mobile data" value={forMobile(HEIGHT_OPTIONS).find((o) => o.value === cell.height)?.label} onPress={() => setSheet('cellHeight')} />
        <ListRow label="Bitrate on mobile data" value={forMobile(MBPS_OPTIONS).find((o) => o.value === cell.mbps)?.label.replace(/ \(.*\)$/, '')} onPress={() => setSheet('cellMbps')} />
      </CardBlock>
      <Hint>
        {
          {
            network: 'Used instead of the limits above whenever this device is on mobile data. Checked each time you press Play.',
            away: 'This browser can’t tell mobile data from Wi-Fi, so here these are used whenever you’re away from your home network. Checked each time you press Play.',
            never: 'Used instead of the limits above on phones and tablets when they’re on mobile data. Checked each time you press Play.',
          }[mobileBy()]
        }
      </Hint>

      <GroupLabel>AUDIO</GroupLabel>
      <CardBlock>
        <ListRow label="Audio language" value={subs.needAudio === 'any' ? 'Any' : language(subs.needAudio)} onPress={() => setSheet('audio')} />
      </CardBlock>
      <Hint>{subs.needAudio === 'any' ? 'Play doesn’t check which languages a release has.' : `Play skips releases without ${language(subs.needAudio)} audio. If none has it, the best one plays anyway.`}</Hint>

      <GroupLabel>NEXT EPISODE</GroupLabel>
      <CardBlock>
        <ListRow label="Auto-play next episode" detail="Starts the next one during the end credits" toggle={subs.autoPlay} onPress={() => updateSubs({ autoPlay: !subs.autoPlay })} />
        {subs.autoPlay ? <ListRow label="Countdown" value={NEXT_AFTER.find((o) => o.value === subs.nextAfter)?.label} onPress={() => setSheet('nextAfter')} /> : null}
        {subs.autoPlay ? <ListRow label="Ask if you’re still watching" value={STILL_AFTER.find((o) => o.value === subs.stillAfter)?.label} onPress={() => setSheet('stillAfter')} /> : null}
      </CardBlock>
      <Hint>{subs.autoPlay ? 'Touching the screen, mouse or keyboard starts the count again.' : 'Up next still shows during the credits, and waits for you.'}</Hint>

      <GroupLabel>SUBTITLES</GroupLabel>
      <CardBlock>
        <ListRow label="Subtitles" value={subLangLabel} onPress={() => setSheet('subLang')} />
        <ListRow label="Size" value={PREF_LABEL[subs.subSize]} onPress={() => setSheet('subSize')} />
        <ListRow label="Colour" value={PREF_LABEL[subs.subColor]} onPress={() => setSheet('subColor')} />
        <ListRow label="Style" value={PREF_LABEL[subs.subLook]} onPress={() => setSheet('subLook')} />
        <ListRow label="Position" value={PREF_LABEL[subs.subPos]} onPress={() => setSheet('subPos')} />
      </CardBlock>

      <GroupLabel>TV</GroupLabel>
      <CardBlock>
        <ListRow label="Match frame rate" detail="Switches the TV to the video’s frame rate for smoother motion" toggle={subs.fitFps} onPress={() => updateSubs({ fitFps: !subs.fitFps })} />
      </CardBlock>
      <Hint>For the Android TV app. Most TVs go black for a few seconds when a video starts and when you leave it.</Hint>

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
