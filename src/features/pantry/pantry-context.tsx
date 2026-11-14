import { track } from '@/lib/telemetry';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { getSupabaseClient } from '@/lib/supabase';

import { createPantryRepository } from './pantry-repository';
import type { PantryInput, PantryItem, PantryStatus } from './pantry-types';

type PantryContextValue = {
  addItem: (item: PantryInput) => Promise<void>;
  updateItem: (id: string, item: PantryInput) => Promise<void>;
  setStatus: (id: string, status: PantryStatus) => Promise<void>;
  removeItem: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  items: PantryItem[];
  householdId: string | null;
  loading: boolean;
  error: string | null;
};
const PantryContext = createContext<PantryContextValue | null>(null);

export function PantryProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const [items, setItems] = useState<PantryItem[]>([]);
  const [householdId, setHouseholdId] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(() => {
    const request = ++generation.current;
    if (!userId) return Promise.resolve();
    return fetchPantry(userId).then(({ householdId, items }) => {
      if (alive.current && request === generation.current) {
        setHouseholdId(householdId); setItems(items); setError(null);
      }
    }).catch(() => {
      if (alive.current && request === generation.current) setError('Could not load your pantry. Check your connection and try again.');
    }).finally(() => {
      if (alive.current && request === generation.current) setLoading(false);
    });
  }, [userId]);
  useEffect(() => { void load(); }, [load]);
  async function refresh() { setLoading(true); setError(null); await load(); }

  const repository = useMemo(() => householdId ? createPantryRepository(getSupabaseClient(), householdId) : null, [householdId]);
  function requireRepository() {
    if (!repository) throw new Error('Your household is still loading. Please try again.');
    generation.current++;
    setLoading(false);
    return repository;
  }
  function accept(item: PantryItem) {
    track('pantry_saved');
    if (!alive.current) return;
    generation.current++;
    setItems((current) => [item, ...current.filter((entry) => entry.id !== item.id)]);
  }
  return <PantryContext.Provider value={{ items, householdId, loading, error, refresh,
    addItem: async (item) => accept(await requireRepository().add(item)),
    updateItem: async (id, item) => accept(await requireRepository().update(id, item)),
    setStatus: async (id, status) => accept(await requireRepository().setStatus(id, status)),
    removeItem: async (id) => { await requireRepository().remove(id); generation.current++; if (alive.current) setItems((current) => current.filter((entry) => entry.id !== id)); },
  }}>{children}</PantryContext.Provider>;
}

export function usePantry() {
  const context = useContext(PantryContext);
  if (!context) throw new Error('usePantry must be used within a PantryProvider.');
  return context;
}

async function fetchPantry(userId: string) {
  const client = getSupabaseClient();
  const { data, error } = await client.from('household_members').select('household_id').eq('user_id', userId).single();
  if (error || !data) throw error ?? new Error('No household found.');
  const items = await createPantryRepository(client, data.household_id).list();
  return { householdId: data.household_id as string, items };
}
