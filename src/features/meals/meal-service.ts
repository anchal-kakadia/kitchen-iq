import { list, parseRecipe, parseRecommendations } from './meal-validation';
import { track } from '@/lib/telemetry';
import { apiRequest } from '@/lib/api';
import { getSupabaseClient } from '@/lib/supabase';
import type { MealPlan, MealSlot, PlanEntry, Recipe, ShoppingInput, ShoppingItem } from './meal-types';

export async function recommendMeals(date: string, meal_slot: MealSlot, exclude_ids: string[] = []) {
  return parseRecommendations(await apiRequest<unknown>('/v1/recipes/recommendations', { method: 'POST', body: { date, meal_slot, exclude_ids } }));
}
export async function readRecipes(): Promise<Recipe[]> {
  const { data, error } = await getSupabaseClient().from('recipes').select('*').eq('status', 'published').order('id').limit(200);
  if (error) throw error;
  return list(data ?? [], parseRecipe, 200);
}
export async function readPlan(householdId: string, week: string): Promise<MealPlan | null> {
  const { data, error } = await getSupabaseClient().from('meal_plans').select('*').eq('household_id', householdId).eq('week_start', week).maybeSingle();
  if (error) throw error;
  return data;
}
export async function savePlan(week: string, entries: PlanEntry[], version: number): Promise<MealPlan> {
  const { data, error } = await getSupabaseClient().rpc('save_meal_plan', { p_week: week, p_entries: entries, p_version: version, p_confirmed: true });
  if (error) throw new Error('Could not save this plan. Preferences or the saved plan may have changed. Reload and review before trying again.');
  track('meal_plan_saved', { item_count: entries.length });
  return data;
}
export async function confirmShopping(id: string, items: ShoppingInput[]) {
  const { error } = await getSupabaseClient().rpc('confirm_shopping_batch', { p_id: id, p_items: items, p_confirmed: true });
  if (error) throw new Error('Could not save your shopping list. Your proposal is retained; try again.');
}
export async function readShopping(householdId: string): Promise<ShoppingItem[]> {
  const { data, error } = await getSupabaseClient().from('shopping_list_items').select('*').eq('household_id', householdId).order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  return data ?? [];
}
export async function updateShopping(id: string, householdId: string, checked: boolean) {
  const { error } = await getSupabaseClient().from('shopping_list_items').update({ checked }).eq('id', id).eq('household_id', householdId).select('id').single();
  if (error) throw error;
}
export async function deleteShopping(id: string, householdId: string) {
  const { error } = await getSupabaseClient().from('shopping_list_items').delete().eq('id', id).eq('household_id', householdId).select('id').single();
  if (error) throw error;
}
