import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';
import Household from '@/app/household-settings';
import Pantry from '@/app/pantry';
import Reminders from '@/app/reminders';
import { EMPTY_PROFILE, validateProfile } from '@/features/onboarding/profile-types';
import { loadReminders, saveReminders } from '@/features/reminders/reminder-service';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() } }));
jest.mock('@/features/auth/auth-context', () => ({ useAuth: () => ({ session: { user: { id: 'user' } } }) }));
jest.mock('@/features/reminders/reminder-service', () => ({
  defaultReminders: () => ({ enabled: false, reminder_days: [3, 1], timezone: 'America/New_York' }),
  loadReminders: jest.fn(), saveReminders: jest.fn(),
}));
const mockSave = jest.fn();
const mockProfile = { ...EMPTY_PROFILE, cuisines: ['Indian'] };
jest.mock('@/features/onboarding/onboarding-context', () => ({
  useOnboarding: () => ({ profile: mockProfile, saveProfile: mockSave }),
}));
const mockPantry = {
  items: [
    { name: 'Milk', id: 'a', status: 'active', category: 'Dairy', expiryDate: '2001-01-01' },
    { name: 'Rice', id: 'b', status: 'active', category: 'Grains', expiryDate: null },
    { name: 'Peas', id: 'c', status: 'consumed', category: 'Vegetables', expiryDate: null },
  ],
  householdId: 'home', loading: false, refresh: jest.fn(), setStatus: jest.fn(), removeItem: jest.fn(),
};
jest.mock('@/features/pantry/pantry-context', () => ({ usePantry: () => mockPantry }));
const press = async (name: string) => fireEvent.press(await screen.findByText(name));
beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockImplementation(validateProfile);
});
afterEach(() => { jest.restoreAllMocks(); });

test('invalid budget keeps member-specific restrictions editable and prevents navigation', async () => {
  await render(<Household />);
  await press('Milk');
  await press('Monday');
  await press('Add household member');
  await fireEvent.changeText(screen.getByLabelText('Member 2 name'), 'Sam');
  await fireEvent.press(screen.getAllByText('Peanuts')[1]);
  await fireEvent.press(screen.getAllByText('Vegetarian')[0]);
  const budget = screen.getByLabelText(/Weekly food budget/);
  await fireEvent.changeText(budget, '-1');
  await press('Save my kitchen');
  await screen.findByText(/Enter a weekly budget/);
  expect(router.replace).not.toHaveBeenCalled();
  await fireEvent.changeText(budget, '45.50');
  await press('Save my kitchen');
  expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
    budgetWeekly: 45.5, dietaryPatterns: ['Vegetarian'], cheatDays: ['Monday'],
    members: [expect.objectContaining({ name: 'Me', allergens: ['Milk'] }),
      expect.objectContaining({ name: 'Sam', allergens: ['Peanuts'] })],
  }));
  expect(router.replace).toHaveBeenCalledWith('/pantry');
});

test('a removed member is excluded and a blank budget stays unset', async () => {
  await render(<Household />);
  await press('Add household member');
  await press('Remove member 2');
  await press('Save my kitchen');
  expect(mockSave).toHaveBeenCalledWith(mockProfile);
});

test('reminders recover from a load failure and save the selected window in the phone time zone', async () => {
  jest.mocked(loadReminders).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    preferences: { enabled: false, reminder_days: [1], timezone: 'UTC' },
    history: [{ id: 'event', reminder_days: 1, scheduled_for: '2026-10-10T12:00:00Z', delivery_status: 'unknown', error_code: null }],
  });
  await render(<Reminders />);
  await press('Reload reminders');
  await screen.findByText(/Delivery could not be confirmed/);
  expect(loadReminders).toHaveBeenCalledWith('user');
  await press('3 days before expiry');
  await press('✓ 1 day before expiry');
  expect(saveReminders).not.toHaveBeenCalled();
  jest.mocked(saveReminders).mockRejectedValueOnce(new Error('Permission denied'));
  await press('Enable and save on this phone');
  await screen.findByText('Permission denied');
  expect(screen.getByText('Reminders are disabled')).toBeTruthy();
  await press('Enable and save on this phone');
  await screen.findByText('Reminders enabled on this phone.');
  expect(saveReminders).toHaveBeenLastCalledWith({ enabled: true, reminder_days: [3], timezone: 'America/New_York' });
  await press('Disable reminders');
  await screen.findByText('Reminders disabled.');
  expect(saveReminders).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
});

test('pantry separates expired items and history, and exposes recoverable status failures', async () => {
  mockPantry.setStatus.mockRejectedValueOnce(new Error('offline'));
  await render(<Pantry />);
  expect(screen.getByText('2 active items')).toBeTruthy();
  expect(screen.queryByText('Peas')).toBeNull();
  await press('Expired');
  expect(screen.queryByText('Rice')).toBeNull();
  await press('Mark consumed');
  expect(mockPantry.setStatus).toHaveBeenCalledWith('a', 'consumed');
  await screen.findByText(/That change could not be saved/);
  await press('History');
  expect(screen.queryByText('Milk')).toBeNull();
  await press('Restore to pantry');
  expect(mockPantry.setStatus).toHaveBeenLastCalledWith('c', 'active');
  expect(screen.queryByText(/That change could not be saved/)).toBeNull();
});

test('permanent removal needs explicit confirmation for the correct pantry record', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<Pantry />);
  await press('Remove Rice');
  expect(mockPantry.removeItem).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2];
  const confirm = buttons?.find(button => button.style === 'destructive');
  await act(async () => { confirm?.onPress?.(); });
  expect(mockPantry.removeItem).toHaveBeenCalledWith('b');
});
