// Gates the whole app behind a login: checks the server's session state once on mount and renders the
// first-run setup wizard or the login screen in place of `children` until authenticated. Kept outside
// `ProfilesProvider` in app/_layout.tsx (see the file's own provider-order comment) since nothing
// profile-scoped should even try to load before then.
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { knownLocked } from '../lib/backendApi';
import { LoginScreen } from '../screens/web/LoginScreen';
import { SetupWizardScreen } from '../screens/web/SetupWizardScreen';
import { Limits } from '../lib/users';
import { forgetDownloads } from '../lib/webDownloads';
import { colors } from '../theme/colors';

type SessionState = 'loading' | 'needs-setup' | 'needs-login' | 'authenticated';

interface AuthContextValue {
  username?: string;
  role?: 'admin' | 'user';
  /** Uses the admin's services: there's nothing to set up. */
  shared?: boolean;
  limits?: Limits;
  /** The one profile this device is locked to (src/components/DeviceLock.tsx). */
  lock?: { id: string; name: string };
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({ logout: async () => {} });

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>('loading');
  const [account, setAccount] = useState<Omit<AuthContextValue, 'logout'> | null>(null);

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'include' });
      const body = await res.json();
      knownLocked(!!body.lock);
      setState(body.state);
      setAccount(body.state === 'authenticated' ? { username: body.username, role: body.role, shared: body.shared, limits: body.limits, lock: body.lock } : null);
    } catch {
      // Backend unreachable (e.g. a plain `expo start --web` dev session
      // with no Node backend running alongside it) - fail toward "needs
      // login" rather than an infinite spinner.
      setState('needs-login');
      setAccount(null);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    void forgetDownloads().catch(() => {});
    setState('needs-login');
    setAccount(null);
  }, []);

  const value = useMemo(
    () => ({ username: account?.username, role: account?.role, shared: account?.shared, limits: account?.limits, lock: account?.lock, logout }),
    [account, logout]
  );

  if (state === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.brand} />
      </View>
    );
  }
  if (state === 'needs-setup') return <SetupWizardScreen onComplete={checkSession} />;
  if (state === 'needs-login') return <LoginScreen onComplete={checkSession} />;

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
});
