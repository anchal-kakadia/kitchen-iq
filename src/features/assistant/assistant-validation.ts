import { list, object, parseRecommendation, shoppingInput, text } from '@/features/meals/meal-validation';
import type { AssistantReply } from './assistant-service';
const TOOLS = ['search_pantry', 'search_recipes', 'get_meal_plan', 'propose_pantry_change', 'propose_shopping_list_change', 'propose_recipe_replacement', 'find_nearby_stores', 'refuse', 'clarify'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(value: unknown) { const result = text(value, 36); if (!UUID.test(result)) throw new Error('Invalid proposal identifier.'); return result; }
export function parseAssistantReply(value: unknown): AssistantReply {
  const row = object(value);
  if (row.schema_version !== '1' || !TOOLS.includes(String(row.tool))) throw new Error('Unsupported assistant response.');
  let proposal: AssistantReply['proposal'] = null;
  if (row.proposal !== null) {
    const proposed = object(row.proposal);
    const payload = object(proposed.payload);
    if (proposed.kind === 'shopping_add') { list(payload.items, shoppingInput); if (row.tool !== 'propose_shopping_list_change') throw new Error('Unexpected write proposal.'); }
    else if (proposed.kind === 'pantry_status') { id(payload.item_id); if (payload.status !== 'consumed' || row.tool !== 'propose_pantry_change') throw new Error('Unexpected pantry change.'); object(payload.before); }
    else if (proposed.kind === 'recipe_replace') { id(payload.plan_id); if (!Number.isInteger(payload.version) || (payload.version as number) < 1 || row.tool !== 'propose_recipe_replacement') throw new Error('Invalid plan version.'); list(payload.entries, (entry) => { const row = object(entry); text(row.recipe_id, 80); text(row.date, 10); return row; }, 21); }
    else throw new Error('Unsupported proposal type.');
    proposal = { id: id(proposed.id), kind: proposed.kind, payload };
  }
  let storeResult: Partial<AssistantReply> = {};
  if (row.stores !== undefined || row.store_source !== undefined || row.store_retrieved_at !== undefined) {
    if (row.tool !== 'find_nearby_stores' || row.store_source !== 'Geoapify / OpenStreetMap') throw new Error('Unexpected store source.');
    const retrieved = text(row.store_retrieved_at, 40);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(retrieved) || !Number.isFinite(Date.parse(retrieved))) throw new Error('Invalid store retrieval time.');
    storeResult = { stores: list(row.stores, (item) => { const store = object(item); return { name: text(store.name, 200), address: text(store.address, 500) }; }, 5), store_source: row.store_source, store_retrieved_at: retrieved };
  }
  return { ...storeResult, schema_version: '1', message: text(row.message, 8000), tool: row.tool as string, recipes: list(row.recipes, parseRecommendation, 3), proposal };
}
