import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import Plan from '@/app/meal-plan';
import Meals from '@/app/meals';
import RecipeScreen from '@/app/recipe';
import Shopping from '@/app/shopping-list';
import { apiRequest } from '@/lib/api';
import { getSupabaseClient } from '@/lib/supabase';
import type { Recipe } from '@/features/meals/meal-types';

jest.mock('@/lib/api', () => ({ apiRequest: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ getSupabaseClient: jest.fn() }));
jest.mock('@/lib/telemetry', () => ({ track: jest.fn() }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: 'dal', slot: 'dinner', date: '2026-12-28' }),
}));
const mockBatchId = jest.fn();
jest.mock('expo-crypto', () => ({ randomUUID: () => mockBatchId() }));
jest.mock('@/features/pantry/pantry-context', () => ({ usePantry: () => ({ householdId: 'home', items: [] }) }));
jest.mock('@/features/onboarding/onboarding-context', () => ({ useOnboarding: () => ({ profile: { members: [{}] } }) }));

const week = '2026-12-28';
const rice = { name: 'Rice', quantity: 1, unit: 'cup' };
const dal: Recipe = {
  id: 'dal', title: 'Dal', cuisine: 'Indian', prep_minutes: 30, servings: 1,
  cost_band: 'low', diet_tags: ['Vegetarian'], allergen_tags: [], meal_slots: ['lunch', 'dinner'],
  ingredients: [{ ...rice, optional: false }], instructions: ['Steam rice.'],
};
const soup = { ...dal, id: 'soup', title: 'Soup' };
const entry = { recipe_id: 'dal', date: week, meal_slot: 'dinner' };
const plan = { id: 'plan', week_start: week, entries: [entry], version: 4 };
const response = (recipe: Recipe) => ({
  schema_version: '1', clarification: null, recommendations: [{
    recipe, servings: 2, score: 10, matches: [], missing: [rice], reasons: ['Uses pantry items'], substitutions: [],
  }],
});
const api = jest.mocked(apiRequest);
const query = {
  select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), order: jest.fn().mockReturnThis(),
  update: jest.fn().mockReturnThis(), delete: jest.fn().mockReturnThis(),
  limit: jest.fn(), maybeSingle: jest.fn(), single: jest.fn(),
};
const rpc = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  mockBatchId.mockReset().mockReturnValueOnce('batch').mockReturnValue('different-batch');
  api.mockReset().mockResolvedValue(response(dal));
  rpc.mockReset().mockResolvedValue({ error: null });
  query.limit.mockReset().mockResolvedValue({ data: [dal, soup] });
  query.maybeSingle.mockReset().mockResolvedValue({ data: plan });
  query.single.mockReset().mockResolvedValue({ error: null });
  jest.mocked(getSupabaseClient).mockReturnValue({ from: () => query, rpc } as unknown as ReturnType<typeof getSupabaseClient>);
});
const press = async (name: string) => fireEvent.press(await screen.findByText(name));
async function loadWeek() {
  await render(<Plan />);
  await fireEvent.changeText(screen.getByLabelText('Week starts (YYYY-MM-DD)'), week);
  await press('Load week');
  await screen.findByText('Dal');
  expect(query.eq).toHaveBeenCalledWith('household_id', 'home');
  expect(query.eq).toHaveBeenCalledWith('week_start', week);
}

test('replacement excludes the original recipe and survives a version conflict until confirmed', async () => {
  await loadWeek();
  api.mockResolvedValueOnce(response(soup));
  await press('Replace this meal');
  await screen.findByText('Soup');
  expect(api).toHaveBeenCalledWith('/v1/recipes/recommendations', {
    method: 'POST', body: { date: week, meal_slot: 'dinner', exclude_ids: ['dal'] },
  });
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: 'conflict' }).mockResolvedValueOnce({ data: { ...plan, entries: [{ ...entry, recipe_id: 'soup' }], version: 5 } });
  await press('Confirm and save this plan');
  await screen.findByText(/Reload and review/);
  expect(screen.getByText('Soup')).toBeTruthy();
  await press('Confirm and save this plan');
  await screen.findByText('Your plan is saved.');
  expect(rpc).toHaveBeenLastCalledWith('save_meal_plan', {
    p_week: week, p_version: 4, p_entries: [{ ...entry, recipe_id: 'soup' }], p_confirmed: true,
  });
});

test('a failed day leaves the saved week intact without persisting a partial draft', async () => {
  await loadWeek();
  api.mockResolvedValueOnce(response(soup)).mockResolvedValueOnce({ ...response(dal), recommendations: [] });
  await press('Generate weekly draft');
  await screen.findByText(/No reviewed recipe matches 2026-12-29/);
  expect(screen.getByText('Dal')).toBeTruthy();
  expect(screen.queryByText('Soup')).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

test('weekly shopping reflects selected days across the year boundary and closes on edits', async () => {
  await loadWeek();
  await press('✓ 2026-12-28');
  await press('lunch');
  await press('✓ dinner');
  await press('Generate weekly draft');
  await screen.findByText('2027-01-03 · lunch');
  expect(api).toHaveBeenCalledTimes(6);
  await press('Review weekly shopping additions');
  expect(screen.getByText('Rice · 6 cup')).toBeTruthy();
  await fireEvent.press(screen.getAllByText('Remove from draft')[0]);
  expect(screen.queryByText('Confirm shopping additions')).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

test('switching meal slots clears old recommendations and routes with the selected slot', async () => {
  await render(<Meals />);
  await press('What should I cook now?');
  await press('View Dal');
  expect(router.push).toHaveBeenCalledWith({ pathname: '/recipe', params: { id: 'dal', slot: 'dinner', date: expect.any(String) } });
  await press('lunch');
  expect(screen.queryByText('View Dal')).toBeNull();
  api.mockRejectedValueOnce(new Error('offline'));
  await press('What should I cook now?');
  await screen.findByText(/Could not load recommendations/);
  await press('What should I cook now?');
  await press('View Dal');
  expect(router.push).toHaveBeenLastCalledWith(expect.objectContaining({ params: expect.objectContaining({ slot: 'lunch' }) }));
});

test('recipe refresh rechecks dietary restrictions before allowing a shopping proposal', async () => {
  api.mockResolvedValueOnce({ ...response(dal), recommendations: [] });
  await render(<RecipeScreen />);
  await screen.findByText(/no longer available/);
  expect(screen.queryByText('Review missing ingredients for shopping')).toBeNull();
  await press('Retry recipe');
  await screen.findByText('Rice · 2 cup');
  await press('Review missing ingredients for shopping');
  expect(rpc).not.toHaveBeenCalled();
  rpc.mockResolvedValueOnce({ error: 'network' });
  await press('Confirm shopping additions');
  await screen.findByText(/retry safely/);
  await press('Confirm shopping additions');
  expect(rpc.mock.calls).toEqual(Array(2).fill(['confirm_shopping_batch', { p_id: 'batch', p_items: [rice], p_confirmed: true }]));
  expect(screen.queryByText('Confirm shopping additions')).toBeNull();
});

test('shopping changes are household-scoped and removal needs confirmation', async () => {
  query.limit.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: [{ ...rice, id: 'item', checked: false }] });
  await render(<Shopping />);
  await screen.findByText('Could not load shopping items.');
  await press('Refresh shopping list');
  await press('Check Rice');
  expect(query.update).toHaveBeenCalledWith({ checked: true });
  await screen.findByText('Uncheck Rice');
  await press('Remove Rice');
  await press('Keep item');
  expect(query.delete).not.toHaveBeenCalled();
  await press('Remove Rice');
  await press('Confirm removal of Rice');
  await screen.findByText(/Your shopping list is empty/);
  expect(query.delete).toHaveBeenCalledTimes(1);
  expect(query.eq.mock.calls.slice(-2)).toEqual([['id', 'item'], ['household_id', 'home']]);
});
