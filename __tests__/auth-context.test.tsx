import type { Session } from '@supabase/supabase-js';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button, Text, View } from 'react-native';

import { AuthProvider, useAuth } from '../src/features/auth/auth-context';

const mockGetSession = jest.fn();
const mockSignOut = jest.fn();
const mockUnsubscribe = jest.fn();
let mockAuthEvent: (_event: string, session: Session | null) => void;
const mockClient = { rpc: jest.fn().mockResolvedValue({ error: null }), auth: {
  getSession: mockGetSession, signOut: mockSignOut,
  onAuthStateChange: jest.fn((callback) => { mockAuthEvent = callback; return { data: { subscription: { unsubscribe: mockUnsubscribe } } }; }),
  startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn(),
} };
jest.mock('../src/lib/supabase', () => ({ get supabase() { return mockClient; }, getSupabaseClient: () => mockClient }));

function Probe() {
  const { session, loading, error, signOut } = useAuth();
  return <View><Text>{loading ? 'Loading' : session?.user.id ?? 'Signed out'}</Text>
    {error && <Text>{error}</Text>}<Button title="Sign out" onPress={() => void signOut()} /></View>;
}
const session = { user: { id: 'user-a' } } as Session;
beforeEach(() => { jest.clearAllMocks(); mockGetSession.mockResolvedValue({ data: { session }, error: null }); mockSignOut.mockResolvedValue({ error: null }); });

test('restores an existing account and clears it on sign out', async () => {
  const screen = await render(<AuthProvider><Probe /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('user-a')).toBeTruthy());
  await fireEvent.press(screen.getByText('Sign out'));
  await waitFor(() => expect(screen.getByText('Signed out')).toBeTruthy());
  expect(mockSignOut).toHaveBeenCalledWith({ scope: 'local' });
  await screen.unmount();
  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
});

test('a late restore cannot overwrite a newer signed-out event', async () => {
  let restore!: (result: unknown) => void;
  mockGetSession.mockReturnValue(new Promise((resolve) => { restore = resolve; }));
  const screen = await render(<AuthProvider><Probe /></AuthProvider>);
  await act(async () => { mockAuthEvent('SIGNED_OUT', null); });
  await act(async () => { restore({ data: { session }, error: null }); });
  expect(screen.getByText('Signed out')).toBeTruthy();
  expect(screen.queryByText('user-a')).toBeNull();
});

test('a restoration failure ends loading and permits a new sign in', async () => {
  mockGetSession.mockRejectedValue(new Error('Offline'));
  const screen = await render(<AuthProvider><Probe /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('Could not restore your session. Please sign in again.')).toBeTruthy());
  expect(screen.getByText('Signed out')).toBeTruthy();
});
