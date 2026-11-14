import { parseAssistantReply } from './assistant-validation';
import { apiRequest } from '@/lib/api';
import { getSupabaseClient } from '@/lib/supabase';
import { reportFailure, track } from '@/lib/telemetry';
import type { MealSlot, Recommendation } from '@/features/meals/meal-types';

export type AssistantInput = { request_id: string; message: string; date: string; meal_slot: MealSlot; rejected_recipe_id?: string; plan_id?: string; location?: string };
export type AssistantReply = {
  stores?: { name: string; address: string }[]; store_source?: string; store_retrieved_at?: string;
  schema_version: '1'; message: string; tool: string; recipes: Recommendation[];
  proposal: { id: string; kind: 'pantry_status' | 'shopping_add' | 'recipe_replace'; payload: Record<string, unknown> } | null;
};
export async function askAssistant(input: AssistantInput) {
  try {
    const value = parseAssistantReply(await apiRequest<unknown>('/v1/assistant/messages', { method: 'POST', body: input }));
    if (value.proposal) track('assistant_tool_proposed');
    return value;
  } catch (error) { reportFailure('assistant', error); throw error; }
}
export async function confirmProposal(id: string) {
  const { error } = await getSupabaseClient().rpc('confirm_assistant_proposal', { p_id: id, p_confirmed: true });
  if (error) throw new Error('This proposal could not be applied. It may have expired or your data may have changed. Ask again to review a fresh proposal.');
  track('assistant_proposal_confirmed');
}
export async function clearAssistantHistory() {
  const { error } = await getSupabaseClient().rpc('clear_assistant_history', { p_confirmed: true });
  if (error) throw new Error('Could not clear saved assistant data. Please try again.');
}
export async function dismissProposal(id: string) {
  const { error } = await getSupabaseClient().rpc('dismiss_assistant_proposal', { p_id: id });
  if (error) throw new Error('Could not dismiss this proposal. Please try again.');
}
