import { initializeTelemetry, withErrorBoundary } from '@/lib/telemetry';

import { Stack } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { Button, ErrorMessage, Screen } from '@/components/ui';
import { AuthProvider, useAuth } from '@/features/auth/auth-context';
import { OnboardingProvider, useOnboarding } from '@/features/onboarding/onboarding-context';
import { NotificationNavigation } from '@/features/reminders/notification-navigation';
import { PantryProvider } from '@/features/pantry/pantry-context';

initializeTelemetry();

function RootLayout() {
  return <AuthProvider><AuthenticatedApp /></AuthProvider>;
}

function AuthenticatedApp() {
  const { session, loading } = useAuth();
  if (loading) return <Screen title="Welcome"><ActivityIndicator accessibilityLabel="Restoring your session" /></Screen>;
  return <OnboardingProvider key={session?.user.id ?? 'signed-out'}><PantryProvider><Navigation /></PantryProvider></OnboardingProvider>;
}

function Navigation() {
  const { session, signOut } = useAuth();
  const { completed, loading, error, retry } = useOnboarding();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  if (loading) return <Screen title="Your kitchen"><ActivityIndicator accessibilityLabel="Loading preferences" /></Screen>;
  if (error) return <Screen title="Your kitchen"><ErrorMessage message={error} /><Button label="Try again" onPress={retry} />
    <ErrorMessage message={signOutError} /><Button label="Sign out" onPress={() => { void signOut().catch(() => setSignOutError('Could not sign out. Please try again.')); }} /></Screen>;
  return <><NotificationNavigation enabled={!!session && completed} /><Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#F5F7F0' } }}>
    <Stack.Protected guard={!session}>
      <Stack.Screen name="index" /><Stack.Screen name="sign-in" />
    </Stack.Protected>
    <Stack.Protected guard={!!session && completed}>
      <Stack.Screen name="pantry" /><Stack.Screen name="assistant" /><Stack.Screen name="meals" /><Stack.Screen name="meal-plan" /><Stack.Screen name="recipe" /><Stack.Screen name="shopping-list" /><Stack.Screen name="scan" /><Stack.Screen name="reminders" /><Stack.Screen name="add-pantry-item" />
    </Stack.Protected>
    <Stack.Protected guard={!!session}>
      <Stack.Screen name="onboarding" /><Stack.Screen name="onboarding-profile" /><Stack.Screen name="household-settings" />
    </Stack.Protected>
  </Stack></>;
}

export default withErrorBoundary(RootLayout);
