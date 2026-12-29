// Root of the Android TV build (EXPO_TV=1 points Expo Router here, see app.config.js). Same profile
// and server providers as the phone app, so a restored profile behaves exactly as it does there; no
// AdaptiveNav (phone/tablet chrome), notifications or background polling. The same native gate as
// the phone's AuthGate (src/context/AuthContext.tsx) sits outside them for the optional server mode
// (src/lib/serverMode.ts), drawing the TV's own login / can't-reach-server screen.
import { DarkTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ProfilesProvider, useProfiles } from '../../src/context/ProfilesContext';
import { SectionNamesProvider } from '../../src/context/SectionNamesContext';
import { ServersProvider } from '../../src/context/ServersContext';
import { ServiceEnabledProvider } from '../../src/context/ServiceEnabledContext';
import { colors } from '../../src/theme/colors';
import { NativeAuthGate } from '../../src/context/AuthContext';
import { TvServerGateScreen } from '../components/ServerConnect';
import { TvAlertHost } from '../components/TvAlertHost';
import { KidsGuard } from '../../src/components/KidsGuard';
import { TvSearchBridge } from '../components/TvSearchBridge';

const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: colors.background,
    card: colors.background,
    text: colors.textPrimary,
    border: colors.border,
    primary: colors.accent,
  },
};

// Keyed by profile: switching (e.g. to a kids profile) reloads every screen, so nothing loaded for
// the previous profile stays on screen.
function ProfileStack() {
  const { activeProfileId } = useProfiles();
  return <Stack key={activeProfileId} screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: colors.background } }} />;
}

export default function TvRootLayout() {
  return (
    <SafeAreaProvider>
      <NativeAuthGate
        renderGate={(props) => (
          <>
            <StatusBar hidden />
            <TvServerGateScreen {...props} />
            <TvAlertHost />
          </>
        )}
      >
        <ProfilesProvider>
          <ServersProvider>
            <SectionNamesProvider>
              <ServiceEnabledProvider>
                <ThemeProvider value={navigationTheme}>
                  <StatusBar hidden />
                  <ProfileStack />
                  <KidsGuard />
                  <TvSearchBridge />
                  <TvAlertHost />
                </ThemeProvider>
              </ServiceEnabledProvider>
            </SectionNamesProvider>
          </ServersProvider>
        </ProfilesProvider>
      </NativeAuthGate>
    </SafeAreaProvider>
  );
}
