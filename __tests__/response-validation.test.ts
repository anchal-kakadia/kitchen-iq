import { parseAssistantReply } from '@/features/assistant/assistant-validation';
import { parseRecommendations, shoppingInput } from '@/features/meals/meal-validation';

const id = '00000000-0000-4000-8000-000000000001';
const base = { schema_version: '1', message: 'Review adding rice.', tool: 'propose_shopping_list_change', recipes: [], proposal: { id, kind: 'shopping_add', payload: { items: [{ name: 'rice', quantity: 1, unit: 'kg' }] } } };

test('valid proposals survive parsing without automatic writes', () => {
  expect(parseAssistantReply(base).proposal?.id).toBe(id);
});
test('unsupported schema, tools, malformed ids and invalid quantities fail closed', () => {
  for (const value of [null, { ...base, schema_version: '2' }, { ...base, tool: 'execute_sql' }, { ...base, proposal: { ...base.proposal, id: 'bad' } }, { ...base, proposal: { ...base.proposal, payload: { items: [{ name: 'rice', quantity: -1, unit: 'kg' }] } } }]) {
    expect(() => parseAssistantReply(value)).toThrow();
  }
  expect(() => shoppingInput({ name: 'rice', quantity: Infinity, unit: 'kg' })).toThrow();
});
test('read-only tools cannot return write proposals', () => {
  expect(() => parseAssistantReply({ ...base, tool: 'search_pantry' })).toThrow('Unexpected write');
});
test('malformed recipe results cannot reach recipe screens', () => {
  expect(() => parseRecommendations({ schema_version: '1', clarification: null, recommendations: [{ recipe: { id: 'rice' } }] })).toThrow();
  expect(parseRecommendations({ schema_version: '1', clarification: 'Review restrictions.', recommendations: [] }).clarification).toBe('Review restrictions.');
});

test('store listings require an allowed source, valid retrieval time and bounded structured fields', () => {
  const reply = { schema_version: '1', message: 'General listings', tool: 'find_nearby_stores', recipes: [], proposal: null,
    stores: [{ name: 'Shop', address: '1 Test Street' }], store_source: 'Geoapify / OpenStreetMap', store_retrieved_at: '2026-10-26T12:00:00Z' };
  expect(parseAssistantReply(reply).stores).toEqual(reply.stores);
  for (const change of [{ store_source: 'unknown' }, { store_retrieved_at: 'yesterday' }, { stores: [{ name: 'Shop' }] }, { tool: 'search_pantry' }]) {
    expect(() => parseAssistantReply({ ...reply, ...change })).toThrow();
  }
});
