import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Button, Text, View } from 'react-native';

import { PantryProvider, usePantry } from '../src/features/pantry/pantry-context';
import type { PantryItem } from '../src/features/pantry/pantry-types';

let mockUserId = 'user-a';
const mockList = jest.fn();
const mockAdd = jest.fn();
const mockMembership = jest.fn();
jest.mock('../src/features/auth/auth-context', () => ({ useAuth: () => ({ session: { user: { id: mockUserId } } }) }));
jest.mock('../src/lib/supabase', () => ({ getSupabaseClient: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: mockMembership }) }) }) }) }));
jest.mock('../src/features/pantry/pantry-repository', () => ({ createPantryRepository: () => ({ list: mockList, add: mockAdd }) }));

const item: PantryItem = { id: 'milk', name: 'Milk', category: 'Dairy', addedOn: '2026-10-24', expiryDate: null, expirySource: null, quantity: 1, unit: 'bottle', status: 'active' };
function Probe() {
  const { items, loading, error, refresh, addItem } = usePantry();
  return <View><Text>{loading ? 'Loading' : 'Ready'}</Text>{error && <Text>{error}</Text>}
    {items.map((entry) => <Text key={entry.id}>{entry.name}</Text>)}
    <Button title="Refresh" onPress={() => void refresh()} />
    <Button title="Add" onPress={() => void addItem(item)} />
  </View>;
}

beforeEach(() => {
  jest.clearAllMocks(); mockUserId = 'user-a';
  mockMembership.mockResolvedValue({ data: { household_id: 'household-a' }, error: null });
  mockList.mockResolvedValue([]); mockAdd.mockResolvedValue(item);
});

test('a stale refresh cannot erase an item confirmed by a newer write', async () => {
  const screen = await render(<PantryProvider><Probe /></PantryProvider>);
  await waitFor(() => expect(screen.getByText('Ready')).toBeTruthy());
  let finishRefresh!: (items: PantryItem[]) => void;
  mockList.mockReturnValueOnce(new Promise<PantryItem[]>((resolve) => { finishRefresh = resolve; }));
  await fireEvent.press(screen.getByText('Refresh'));
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  await fireEvent.press(screen.getByText('Add'));
  await waitFor(() => expect(screen.getByText('Milk')).toBeTruthy());
  await act(async () => { finishRefresh([]); });
  expect(screen.getByText('Milk')).toBeTruthy();
});

test('account-keyed providers discard the previous household and ignore its late response', async () => {
  let finishFirst!: (items: PantryItem[]) => void;
  mockList.mockReturnValueOnce(new Promise<PantryItem[]>((resolve) => { finishFirst = resolve; }));
  const screen = await render(<PantryProvider key="user-a"><Probe /></PantryProvider>);
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(1));
  mockUserId = 'user-b';
  mockMembership.mockResolvedValue({ data: { household_id: 'household-b' }, error: null });
  await screen.rerender(<PantryProvider key="user-b"><Probe /></PantryProvider>);
  await waitFor(() => expect(screen.getByText('Ready')).toBeTruthy());
  await act(async () => { finishFirst([item]); });
  expect(screen.queryByText('Milk')).toBeNull();
});
