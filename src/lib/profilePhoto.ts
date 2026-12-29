// Picks a photo for a profile picture (phone and web; not the TV - no photo library there),
// centre-crops it square and shrinks it to 256px JPEG, returned as a data: URL (~15-30 KB) that's
// saved in the profile itself, so the server stores it and every device - TV included - shows it.
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

export const canPickPhoto = !Platform.isTV;
const SIZE = 256;

/** null when cancelled. */
export async function pickProfilePhoto(): Promise<string | null> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // Native shows a square crop step; the web has none, so it's centre-cropped below.
    allowsEditing: Platform.OS !== 'web',
    aspect: [1, 1],
    quality: 1,
  });
  const a = res.canceled ? undefined : res.assets?.[0];
  if (!a) return null;
  const s = Math.min(a.width, a.height);
  const crop = a.width && a.height && a.width !== a.height ? [{ crop: { originX: Math.floor((a.width - s) / 2), originY: Math.floor((a.height - s) / 2), width: s, height: s } }] : [];
  const out = await manipulateAsync(a.uri, [...crop, { resize: { width: SIZE, height: SIZE } }], { compress: 0.8, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error('Could not read that picture');
  return `data:image/jpeg;base64,${out.base64}`;
}
