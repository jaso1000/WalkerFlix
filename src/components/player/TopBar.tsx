// Along the top: the title's logo, what's playing and how it's being sent, and ways to put it somewhere else.
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, Pressable, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { PlayRequest } from '../../lib/playSession';
import { language } from '../../lib/subtitlePrefs';
import { colors } from '../../theme/colors';
import { isTv } from '../../tv/tv';
import { styles } from './styles';
import type { Probe, Quality, ServerAudio, SoundSent } from './types';
import type { TitleInfo } from './useTitleInfo';
import { CHANNELS, CODEC, CODEC_V } from './words';

const longRuntime = (min: number) => {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return [h ? `${h} hour${h > 1 ? 's' : ''}` : '', m ? `${m} minute${m > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ');
};
const resLabel = (w = 0, h = 0) => (h >= 2000 || w >= 3600 ? '4K' : h >= 1000 || w >= 1800 ? '1080p' : h >= 700 || w >= 1200 ? '720p' : h ? `${h}p` : '');

const pipSupported = !isTv && typeof document !== 'undefined' && !!(document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled;
const pictureInPicture = () => {
  const v = document.querySelector('video') as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
  if ((document as Document & { pictureInPictureElement?: Element }).pictureInPictureElement) void (document as Document & { exitPictureInPicture: () => Promise<void> }).exitPictureInPicture();
  else void v?.requestPictureInPicture?.().catch(() => undefined);
};

interface Props {
  request: PlayRequest;
  isEpisode: boolean;
  title: TitleInfo;
  probe: Probe | null;
  /** The track that's playing. */
  audio?: ServerAudio;
  sending: Quality;
  sound: SoundSent;
  minutes: number;
  width: number;
  /** Shows the poster, if there's no logo. */
  art: boolean;
  onTv: boolean;
  insets: EdgeInsets;
  onAirPlay?: () => void;
  onCast?: () => void;
  onClose?: () => void;
}

export function TopBar({ request, isEpisode, title, probe, audio, sending, sound, minutes, width, art, onTv, insets, onAirPlay, onCast, onClose }: Props) {
  const { logo } = title;
  const logoH = isTv || width < 700 ? 64 : 96;
  const airDate = title.airDate ? new Date(`${title.airDate}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const metaLine = (
    isEpisode
      ? [`S${request.season}`, `E${request.episode}`, request.episodeTitle, airDate, minutes ? `${minutes} minutes` : '']
      : [request.year ? String(request.year) : '', minutes ? longRuntime(minutes) : '']
  )
    .filter(Boolean)
    .join(' • ');
  const formatChips = probe?.video
    ? [
        [resLabel(probe.video.width, probe.video.height), probe.video.hdr ? 'HDR' : '', CODEC_V[probe.video.codec] ?? probe.video.codec.toUpperCase()].filter(Boolean).join(' ') +
          (sending !== 'original' ? ` → ${sending}p H.264` : ''),
        ...(audio
          ? [
              [language(audio.language), CODEC[audio.codec] ?? audio.codec.toUpperCase(), audio.channels ? CHANNELS[audio.channels] ?? `${audio.channels}ch` : '']
                .filter(Boolean)
                .join(' ') + { same: '', ac3: ' → Dolby Digital 5.1', aac: ' → AAC Stereo' }[sound],
            ]
          : []),
      ]
    : [];
  const screen = isTv ? 'this TV' : 'this browser';
  const formatNote = onTv
    ? 'Playing over AirPlay'
    : sending === 'original'
      ? sound === 'same'
        ? ''
        : `Converting the audio because ${screen} can’t play it as it is.`
      : `Converting the video to ${sending}p${probe?.gpu ? ' on the GPU' : ''} because ${screen} can’t play it as it is.`;
  return (
    <LinearGradient
      colors={['rgba(0,0,0,0.88)', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0)']}
      locations={[0, 0.6, 1]}
      style={[styles.topShade, { paddingTop: 20 + insets.top, paddingLeft: 24 + insets.left, paddingRight: 24 + insets.right }]}
      pointerEvents="box-none"
    >
      {!logo && request.poster && art ? (
        <Image source={{ uri: request.poster }} style={[styles.art, width < 700 && { width: 56, height: 84 }]} />
      ) : null}
      <View style={styles.header} pointerEvents="box-none">
        {logo ? (
          <Image
            source={{ uri: logo.uri }}
            style={{ height: logoH, width: Math.min(logoH * logo.aspect, width * 0.5) }}
            resizeMode="contain"
            accessibilityLabel={request.title}
          />
        ) : (
          <Text style={styles.title} numberOfLines={1}>
            {request.title}
          </Text>
        )}
        {metaLine ? (
          <Text style={styles.meta} numberOfLines={width < 600 ? 2 : 1}>
            {metaLine}
          </Text>
        ) : null}
        {formatChips.length && width >= 360 ? (
          <View style={styles.fmtRow}>
            {formatChips.map((c) => (
              <Text key={c} style={styles.fmtChip} numberOfLines={1}>
                {c}
              </Text>
            ))}
          </View>
        ) : null}
        {formatNote ? <Text style={styles.fmtNote}>{formatNote}</Text> : null}
      </View>
      <View style={styles.topRight}>
        {onAirPlay ? (
          <Pressable style={styles.topIcon} onPress={onAirPlay} hitSlop={8} accessibilityLabel="AirPlay">
            <MaterialIcons name="airplay" size={26} color={onTv ? colors.brand : '#fff'} />
          </Pressable>
        ) : null}
        {onCast ? (
          <Pressable style={styles.topIcon} onPress={onCast} hitSlop={8} accessibilityLabel="Cast to a TV">
            <MaterialIcons name="cast" size={26} color="#fff" />
          </Pressable>
        ) : null}
        {pipSupported ? (
          <Pressable style={styles.topIcon} onPress={pictureInPicture} hitSlop={8} accessibilityLabel="Picture in picture">
            <MaterialIcons name="picture-in-picture-alt" size={26} color="#fff" />
          </Pressable>
        ) : null}
        {onClose ? (
          <Pressable style={styles.topIcon} onPress={onClose} hitSlop={8} accessibilityLabel="Close">
            <Ionicons name="close" size={32} color="#fff" />
          </Pressable>
        ) : null}
      </View>
    </LinearGradient>
  );
}
