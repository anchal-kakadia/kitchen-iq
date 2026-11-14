import { resetAnalytics } from '@/lib/telemetry';
import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState, Platform } from 'react-native';

import { getSupabaseClient, supabase } from '@/lib/supabase';

type AuthState = { session: Session | null; loading: boolean; error: string | null; signOut: () => Promise<void> };
const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    let receivedEvent = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, next) => {
      receivedEvent = true;
      if (active) { setSession(next); setLoading(false); setError(null); }
    });
    void client.auth.getSession().then(({ data, error: failure }) => {
      if (!active || receivedEvent) return;
      setSession(data.session);
      setError(failure ? 'Could not restore your session. Please sign in again.' : null);
      setLoading(false);
    }).catch(() => {
      if (active && !receivedEvent) { setError('Could not restore your session. Please sign in again.'); setLoading(false); }
    });
    const refresh = (state: string) => {
      if (state === 'active') client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    };
    const listener = Platform.OS !== 'web' ? AppState.addEventListener('change', refresh) : null;
    if (Platform.OS !== 'web') refresh(AppState.currentState);
    return () => { active = false; subscription.unsubscribe(); listener?.remove(); if (Platform.OS !== 'web') client.auth.stopAutoRefresh(); };
  }, []);

  async function signOut() {
    const tokenKey = session ? `push-token:${session.user.id}` : null;
    const deviceToken = tokenKey && typeof localStorage !== 'undefined' ? localStorage.getItem(tokenKey) : null;
    if (deviceToken) {
      const { error: deviceError } = await getSupabaseClient().rpc('unregister_push_device', { p_token: deviceToken });
      if (deviceError) throw new Error('Could not disconnect reminders. Please try signing out again.');
      localStorage.removeItem(tokenKey!);
    }
    const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' });
    if (error) throw error;
    resetAnalytics();
    setSession(null);
  }
  return <AuthContext.Provider value={{ session, loading, error, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider.');
  return value;
}
