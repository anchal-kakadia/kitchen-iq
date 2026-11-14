import { useState } from 'react';
import { Text } from 'react-native';

import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';

export default function SignInScreen() {
  const { error: sessionError } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setError(null); setNotice(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim()) || password.length < 8) {
      setError('Enter a valid email and a password of at least eight characters.'); return;
    }
    setBusy(true);
    try {
      const credentials = { email: email.trim(), password };
      const client = getSupabaseClient();
      const { data, error } = createAccount
        ? await client.auth.signUp(credentials)
        : await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      if (createAccount && !data.session) setNotice('Check your email to confirm your account, then sign in here.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to sign in. Please try again.');
    } finally { setBusy(false); }
  }

  return <Screen title={createAccount ? 'Create your account' : 'Welcome back'}>
    <Text style={ui.text}>Sign in to keep your pantry and household preferences together.</Text>
    {!isSupabaseConfigured && <ErrorMessage message="Account services are not configured for this build. Please contact the app owner." />}
    <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" editable={!busy} />
    <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={createAccount ? 'new-password' : 'current-password'} editable={!busy} />
    <ErrorMessage message={error || sessionError} />
    {notice && <Text accessibilityRole="alert" style={ui.text}>{notice}</Text>}
    <Button label={createAccount ? 'Create account' : 'Sign in'} onPress={() => void submit()} busy={busy} disabled={!isSupabaseConfigured} />
    <Button label={createAccount ? 'Already have an account? Sign in' : 'New here? Create an account'} disabled={busy} onPress={() => { setCreateAccount(!createAccount); setError(null); setNotice(null); }} />
  </Screen>;
}
