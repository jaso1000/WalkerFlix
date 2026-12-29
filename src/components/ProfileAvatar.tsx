// A profile's picture: its uploaded photo, else its default picture (an emoji) on its colour, else
// its initial on its colour. Used by the Who's watching screen, the sidebar and the TV rail.
import { Image } from 'expo-image';
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Profile, profileColor } from '../lib/profiles';

export function ProfileAvatar({ profile, index = 0, size, radius, style }: { profile: Profile; index?: number; size: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const r = radius ?? Math.round(size * 0.12);
  const box = { width: size, height: size, borderRadius: r, backgroundColor: profileColor(profile, index) };
  return (
    <View style={[styles.box, box, style]}>
      {profile.photo ? (
        <Image source={{ uri: profile.photo }} style={{ width: size, height: size, borderRadius: r }} contentFit="cover" />
      ) : profile.avatar ? (
        <Text style={{ fontSize: size * 0.58, lineHeight: size * 0.76 }} allowFontScaling={false}>
          {profile.avatar}
        </Text>
      ) : (
        <Text style={[styles.initial, { fontSize: size * 0.45 }]} allowFontScaling={false}>
          {profile.name.trim().charAt(0).toUpperCase()}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { color: '#fff', fontWeight: '800' },
});
