import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import SignIn from '@/app/sign-in';
import { OnboardingProvider, useOnboarding } from '@/features/onboarding/onboarding-context';
import { EMPTY_PROFILE } from '@/features/onboarding/profile-types';
import { track } from '@/lib/telemetry';

jest.mock('@/lib/supabase', () => ({ getSupabaseClient: () => mockDb, isSupabaseConfigured: true }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ session: { user: { id: 'member' } } }) }));
const auth = { signInWithPassword: jest.fn(), signUp: jest.fn() };
const mockDb = {
  auth, from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(),
  eq: jest.fn().mockReturnThis(), single: jest.fn(), maybeSingle: jest.fn(), upsert: jest.fn(),
};
const profile = { ...EMPTY_PROFILE, cuisines: ['Indian'] };
beforeEach(() => {
  jest.clearAllMocks();
  mockDb.single.mockResolvedValue({ data: { household_id: 'home' } });
  mockDb.maybeSingle.mockResolvedValue({ data: null });
});

async function fillCredentials() {
  await fireEvent.changeText(screen.getByLabelText('Email'), '  test@example.org ');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'sample-pass');
}

test('invalid input stays local and valid credentials can be retried after failure', async () => {
  await render(<SignIn />);
  await fireEvent.press(screen.getByText('Sign in'));
  expect(screen.getByText(/Enter a valid email/)).toBeTruthy();
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  await fillCredentials();
  auth.signInWithPassword.mockResolvedValueOnce({ error: new Error('Offline') }).mockResolvedValueOnce({ data: {} });
  await fireEvent.press(screen.getByText('Sign in'));
  await screen.findByText('Offline');
  await fireEvent.press(screen.getByText('Sign in'));
  expect(auth.signInWithPassword).toHaveBeenLastCalledWith({ email: 'test@example.org', password: 'sample-pass' });
  expect(screen.queryByText('Offline')).toBeNull();
});

test('signup without a session requests email confirmation and clears the notice on mode switch', async () => {
  auth.signUp.mockResolvedValueOnce({ data: { session: null } });
  await render(<SignIn />);
  await fireEvent.press(screen.getByText(/New here/));
  await fillCredentials();
  await fireEvent.press(screen.getByText('Create account'));
  await screen.findByText(/Check your email/);
  expect(auth.signInWithPassword).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText(/Already have/));
  expect(screen.queryByText(/Check your email/)).toBeNull();
});

const mount = () => renderHook(() => useOnboarding(), { wrapper: OnboardingProvider });

test('membership failure prevents writes until retry resolves the correct household', async () => {
  mockDb.single.mockResolvedValueOnce({ error: new Error('Offline') });
  mockDb.maybeSingle.mockResolvedValueOnce({ data: { profile, onboarding_completed: true } });
  const { result } = await mount();
  await waitFor(() => expect(result.current.error).toMatch(/Could not load/));
  await expect(result.current.saveProfile(profile)).rejects.toThrow(/unavailable/);
  expect(mockDb.upsert).not.toHaveBeenCalled();
  await act(async () => result.current.retry());
  await waitFor(() => expect(result.current.completed).toBe(true));
  expect(result.current.profile).toEqual(profile);
  expect(result.current.error).toBeNull();
  expect(mockDb.eq.mock.calls.slice(-2)).toEqual([['user_id', 'member'], ['household_id', 'home']]);
});

test('removing Other clears the custom cuisine and a failed save preserves the draft', async () => {
  const { result } = await mount();
  await waitFor(() => expect(result.current.loading).toBe(false));
  await act(async () => {
    result.current.toggleCuisine('Indian');
    result.current.toggleCuisine('Other');
    result.current.setCustomCuisine('Gujarati');
    result.current.setPrepTime({ minimumMinutes: 15, maximumMinutes: 45 });
    result.current.toggleGoal('Save time');
  });
  expect(result.current.profile.customCuisine).toBe('Gujarati');
  await act(async () => result.current.toggleCuisine('Other'));
  const draft = result.current.profile;
  expect(draft).toMatchObject({ cuisines: ['Indian'], customCuisine: '', goals: ['Save time'], prepTime: { maximumMinutes: 45 } });
  mockDb.upsert.mockResolvedValueOnce({ error: new Error('Offline') }).mockResolvedValueOnce({ error: null });
  await expect(result.current.saveProfile(draft)).rejects.toThrow('Offline');
  expect(result.current.completed).toBe(false);
  expect(track).not.toHaveBeenCalled();
  await act(async () => result.current.saveProfile(result.current.profile));
  expect(mockDb.upsert).toHaveBeenLastCalledWith({ household_id: 'home', profile: draft, onboarding_completed: true });
  expect(result.current.completed).toBe(true);
  expect(track).toHaveBeenCalledTimes(1);
});
