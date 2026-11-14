import * as Notifications from 'expo-notifications';

import { saveReminders } from '../src/features/reminders/reminder-service';

const mockRpc = jest.fn();
jest.mock('expo-constants', () => ({ __esModule: true, default: { easConfig: { projectId: 'project-id' } } }));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: jest.fn(), requestPermissionsAsync: jest.fn(), getExpoPushTokenAsync: jest.fn(), setNotificationChannelAsync: jest.fn(), AndroidImportance: { DEFAULT: 3 } }));
jest.mock('../src/lib/supabase', () => ({ getSupabaseClient: () => ({ rpc: mockRpc, auth: { getSession: async () => ({ data: { session: { user: { id: 'user-a' } } } }) } }) }));
const prefs = { enabled: true, reminder_days: [3, 1], timezone: 'America/New_York' };
beforeEach(() => {
  jest.clearAllMocks(); mockRpc.mockResolvedValue({ error: null });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem: jest.fn() } });
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
  jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({ data: 'ExpoPushToken[test]', type: 'expo' });
});

test('permission denial does not register a token or enable reminders', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({ granted: false } as never);
  await expect(saveReminders(prefs)).rejects.toThrow('Notifications are disabled');
  expect(mockRpc).not.toHaveBeenCalled();
});

test('enables preferences only after successfully registering the device', async () => {
  await saveReminders(prefs);
  expect(mockRpc.mock.calls.map((call) => call[0])).toEqual(['register_push_device', 'save_reminder_preferences']);
});

test('failed registration cannot report enabled preferences', async () => {
  mockRpc.mockResolvedValue({ error: new Error('offline') });
  await expect(saveReminders(prefs)).rejects.toThrow('register this phone');
  expect(mockRpc).toHaveBeenCalledTimes(1);
});

test('disabling works without permission requests or selected reminder windows', async () => {
  await saveReminders({ ...prefs, enabled: false, reminder_days: [] });
  expect(Notifications.getPermissionsAsync).not.toHaveBeenCalled();
  expect(mockRpc).toHaveBeenCalledWith('save_reminder_preferences', { p_enabled: false, p_days: [3, 1], p_timezone: prefs.timezone });
});
