import { track } from '@/lib/telemetry';
import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { getSupabaseClient } from '@/lib/supabase';

import { OTHER_CUISINE, type CookingTimeRange } from './preferences';
import { EMPTY_PROFILE, parseProfile, type OnboardingProfile } from './profile-types';
import { toggleSelection } from './selection';

export type { OnboardingProfile } from './profile-types';
type OnboardingContextValue = {
  profile: OnboardingProfile;
  completed: boolean;
  loading: boolean;
  error: string | null;
  retry: () => void;
  saveProfile: (profile: OnboardingProfile) => Promise<void>;
  setCustomCuisine: (cuisine: string) => void;
  setPrepTime: (prepTime: CookingTimeRange) => void;
  toggleCuisine: (cuisine: string) => void;
  toggleGoal: (goal: string) => void;
};
const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [profile, setProfile] = useState<OnboardingProfile>(EMPTY_PROFILE);
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function load() {
      try {
        const client = getSupabaseClient();
        const membership = await client.from('household_members').select('household_id').eq('user_id', userId!).single();
        if (membership.error) throw membership.error;
        const id = membership.data.household_id as string;
        const result = await client.from('household_preferences').select('profile,onboarding_completed').eq('household_id', id).maybeSingle();
        if (result.error) throw result.error;
        if (active) {
          setHouseholdId(id);
          if (result.data) { setProfile(parseProfile(result.data.profile)); setCompleted(result.data.onboarding_completed); }
          setError(null);
        }
      } catch { if (active) setError('Could not load your kitchen preferences. Check your connection and try again.'); }
      finally { if (active) setLoading(false); }
    }
    void load();
    return () => { active = false; };
  }, [userId, attempt]);

  const saveProfile = useCallback(async (next: OnboardingProfile) => {
    parseProfile(next);
    if (!householdId) throw new Error('Your household is unavailable. Please reload and try again.');
    const { error } = await getSupabaseClient().from('household_preferences').upsert({ household_id: householdId, profile: next, onboarding_completed: true });
    if (error) throw error;
    setProfile(next); setCompleted(true); track('onboarding_completed');
  }, [householdId]);

  return <OnboardingContext.Provider value={{ profile, completed, loading, error, saveProfile,
    retry: () => { setLoading(true); setAttempt((value) => value + 1); },
    setCustomCuisine: (customCuisine) => setProfile((current) => ({ ...current, customCuisine })),
    setPrepTime: (prepTime) => setProfile((current) => ({ ...current, prepTime })),
    toggleGoal: (goal) => setProfile((current) => ({ ...current, goals: toggleSelection(current.goals, goal) })),
    toggleCuisine: (cuisine) => setProfile((current) => {
      const cuisines = toggleSelection(current.cuisines, cuisine);
      return { ...current, cuisines, customCuisine: cuisines.includes(OTHER_CUISINE) ? current.customCuisine : '' };
    }),
  }}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding() {
  const value = useContext(OnboardingContext);
  if (!value) throw new Error('useOnboarding must be used within an OnboardingProvider.');
  return value;
}
