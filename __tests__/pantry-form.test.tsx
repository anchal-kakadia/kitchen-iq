import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import PantryItemScreen from '../src/app/add-pantry-item';

const mockAddItem = jest.fn();
jest.mock('expo-router', () => ({ router: { replace: jest.fn(), back: jest.fn() }, useLocalSearchParams: () => ({}) }));
jest.mock('../src/features/pantry/pantry-context', () => ({ usePantry: () => ({
  items: [], loading: false, error: null, householdId: 'household-a', addItem: mockAddItem, updateItem: jest.fn(),
}) }));

beforeEach(() => { jest.clearAllMocks(); });

test('retains user edits and stays on the form when persistence fails', async () => {
  mockAddItem.mockRejectedValue(new Error('Network unavailable'));
  const screen = await render(<PantryItemScreen />);
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Spinach');
  await fireEvent.changeText(screen.getByLabelText('Quantity (optional)'), '2');
  await fireEvent.press(screen.getByText('Add to pantry'));
  await waitFor(() => expect(screen.getByText('Network unavailable')).toBeTruthy());
  expect(screen.getByDisplayValue('Spinach')).toBeTruthy();
  expect(screen.getByDisplayValue('2')).toBeTruthy();
  expect(router.replace).not.toHaveBeenCalled();
});

test('navigates only after the database confirms the save', async () => {
  let resolve!: () => void;
  mockAddItem.mockReturnValue(new Promise<void>((done) => { resolve = done; }));
  const screen = await render(<PantryItemScreen />);
  await fireEvent.changeText(screen.getByLabelText('Item name'), 'Rice');
  await fireEvent.press(screen.getByText('Add to pantry'));
  expect(router.replace).not.toHaveBeenCalled();
  resolve();
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/pantry'));
  expect(mockAddItem).toHaveBeenCalledTimes(1);
});
