import type { SupabaseClient } from '@supabase/supabase-js';

import { CATEGORY_CODES, PANTRY_CATEGORIES, validatePantryInput, type ExpirySource, type PantryInput, type PantryItem, type PantryStatus } from './pantry-types';

type PantryRow = {
  id: string; name: string; category: string; added_on: string; expiry_date: string | null;
  expiry_assumption?: string | null; expiry_source: ExpirySource | null; quantity: number | null; unit: string | null; status: PantryStatus;
};

export function pantryFromRow(row: PantryRow): PantryItem {
  const category = PANTRY_CATEGORIES.find((label) => CATEGORY_CODES[label] === row.category);
  if (!category) throw new Error('An item has an unsupported category. Please update the app.');
  return { id: row.id, name: row.name, category, addedOn: row.added_on, expiryDate: row.expiry_date,
    expirySource: row.expiry_source, expiryAssumption: row.expiry_assumption ?? null, quantity: row.quantity, unit: row.unit, status: row.status };
}

export function pantryToRow(input: PantryInput) {
  validatePantryInput(input);
  return { name: input.name.trim(), category: CATEGORY_CODES[input.category], expiry_date: input.expiryDate,
    expiry_source: input.expiryDate ? input.expirySource ?? 'user_entered' : null,
    expiry_assumption: input.expiryDate && input.expirySource === 'ai_inferred' ? input.expiryAssumption ?? null : null,
    quantity: input.quantity ?? null, unit: input.unit?.trim() || null };
}

// Client filters limit accidental access; database RLS is the authorization boundary.
export function createPantryRepository(client: SupabaseClient, householdId: string) {
  return {
    async list(): Promise<PantryItem[]> {
      const { data, error } = await client.from('pantry_items').select('*').eq('household_id', householdId).order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map(pantryFromRow);
    },
    async add(input: PantryInput): Promise<PantryItem> {
      const { data, error } = await client.from('pantry_items').insert({ ...pantryToRow(input), household_id: householdId }).select('*').single();
      if (error) throw error;
      return pantryFromRow(data);
    },
    async update(id: string, input: PantryInput): Promise<PantryItem> {
      const { data, error } = await client.from('pantry_items').update(pantryToRow(input)).eq('household_id', householdId).eq('id', id).select('*').single();
      if (error) throw error;
      return pantryFromRow(data);
    },
    async setStatus(id: string, status: PantryStatus): Promise<PantryItem> {
      const { data, error } = await client.from('pantry_items').update({ status }).eq('household_id', householdId).eq('id', id).select('*').single();
      if (error) throw error;
      return pantryFromRow(data);
    },
    async remove(id: string): Promise<void> {
      const { data, error } = await client.from('pantry_items').delete().eq('household_id', householdId).eq('id', id).select('id').single();
      if (error) throw error;
      if (!data) throw new Error('This item is no longer available. Refresh your pantry.');
    },
  };
}
