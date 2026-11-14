import type { SupabaseClient } from '@supabase/supabase-js';

import { createPantryRepository, pantryFromRow, pantryToRow } from '../src/features/pantry/pantry-repository';
import { getExpiryState, validatePantryInput } from '../src/features/pantry/pantry-types';

const input = { name: '  Milk ', category: 'Dairy' as const, expiryDate: '2026-11-02', quantity: 2, unit: ' bottles ' };
const row = { id: 'item-1', name: 'Milk', category: 'dairy', added_on: '2026-10-24', expiry_date: '2026-11-02', expiry_source: 'user_entered' as const, quantity: 2, unit: 'bottles', status: 'active' as const };

function clientFixture(result: { data: unknown; error: unknown }) {
  const query = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), insert: jest.fn().mockReturnThis(),
    update: jest.fn().mockReturnThis(), delete: jest.fn().mockReturnThis(),
    single: jest.fn().mockResolvedValue(result), order: jest.fn().mockResolvedValue(result),
  };
  const from = jest.fn().mockReturnValue(query);
  return { client: { from } as unknown as SupabaseClient, query, from };
}

test('normalizes fields and preserves the provenance of unchanged estimated dates', () => {
  expect(pantryToRow(input)).toEqual({ name: 'Milk', category: 'dairy', expiry_date: '2026-11-02', expiry_source: 'user_entered', expiry_assumption: null, quantity: 2, unit: 'bottles' });
  expect(pantryToRow({ ...input, expirySource: 'ai_inferred' }).expiry_source).toBe('ai_inferred');
  expect(pantryToRow({ ...input, expiryDate: null, expirySource: 'ai_inferred' }).expiry_source).toBeNull();
  expect(pantryFromRow(row)).toMatchObject({ name: 'Milk', category: 'Dairy', quantity: 2, status: 'active' });
});

test.each([0, -1, NaN, Infinity, 100000000])('rejects invalid quantity %s before making a write', async (quantity) => {
  const { client, query } = clientFixture({ data: row, error: null });
  await expect(createPantryRepository(client, 'household-a').add({ ...input, quantity })).rejects.toThrow('Quantity');
  expect(query.insert).not.toHaveBeenCalled();
});

test('rejects blank names and impossible expiry dates', () => {
  expect(() => validatePantryInput({ ...input, name: ' ' })).toThrow('name');
  expect(() => validatePantryInput({ ...input, expiryDate: '2026-02-30' })).toThrow('real date');
});

test.each(['update', 'setStatus', 'remove'] as const)('%s scopes writes to both item and household', async (operation) => {
  const { client, query } = clientFixture({ data: row, error: null });
  const repo = createPantryRepository(client, 'household-a');
  if (operation === 'update') await repo.update('item-1', input);
  else if (operation === 'setStatus') await repo.setStatus('item-1', 'consumed');
  else await repo.remove('item-1');
  expect(query.eq.mock.calls).toEqual([['household_id', 'household-a'], ['id', 'item-1']]);
});

test('propagates denied database writes and never claims a missing row was deleted', async () => {
  const denied = clientFixture({ data: null, error: new Error('RLS denied') });
  await expect(createPantryRepository(denied.client, 'household-a').add(input)).rejects.toThrow('RLS denied');
  const missing = clientFixture({ data: null, error: null });
  await expect(createPantryRepository(missing.client, 'household-a').remove('gone')).rejects.toThrow('no longer available');
});

test('expiry filters include today and the third day, across daylight-saving changes', () => {
  expect(getExpiryState(null, '2026-10-31')).toBe('undated');
  expect(getExpiryState('2026-10-30', '2026-10-31')).toBe('expired');
  expect(getExpiryState('2026-10-31', '2026-10-31')).toBe('use-soon');
  expect(getExpiryState('2026-11-03', '2026-10-31')).toBe('use-soon');
  expect(getExpiryState('2026-11-04', '2026-10-31')).toBe('fresh');
});
