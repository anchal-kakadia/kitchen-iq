import { MEAL_SLOTS, type Ingredient, type Recipe, type Recommendation, type Recommendations, type ShoppingInput } from './meal-types';

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid service data.');
  return value as Record<string, unknown>;
}
export function text(value: unknown, max = 200, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) throw new Error('Invalid service text.');
  return value;
}
export function number(value: unknown, min = 0, max = 100000000): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value >= max) throw new Error('Invalid service quantity.');
  return value;
}
export function list<T>(value: unknown, parse: (value: unknown) => T, max = 100): T[] {
  if (!Array.isArray(value) || value.length > max) throw new Error('Invalid service list.');
  return value.map(parse);
}
export function shoppingInput(value: unknown): ShoppingInput {
  const row = object(value);
  return { name: text(row.name, 160), quantity: number(row.quantity, 0.001), unit: text(row.unit, 32) };
}
export function parseRecipe(value: unknown): Recipe {
  const row = object(value);
  const ingredients = list(row.ingredients, (value): Ingredient => {
    const row = object(value);
    if (typeof row.optional !== 'boolean') throw new Error('Invalid ingredient metadata.');
    return { ...shoppingInput(row), optional: row.optional };
  });
  const instructions = list(row.instructions, (value) => text(value, 2000), 50);
  if (!ingredients.length || !instructions.length || !['low', 'medium', 'high'].includes(String(row.cost_band))) throw new Error('Incomplete recipe.');
  const slots = list(row.meal_slots, (value) => {
    if (!MEAL_SLOTS.includes(value as typeof MEAL_SLOTS[number])) throw new Error('Invalid meal slot.');
    return value as typeof MEAL_SLOTS[number];
  }, 3);
  return { id: text(row.id, 80), title: text(row.title), cuisine: text(row.cuisine), prep_minutes: number(row.prep_minutes, 1, 481), servings: number(row.servings, 1, 21),
    cost_band: row.cost_band as Recipe['cost_band'], allergen_tags: list(row.allergen_tags, (value) => text(value), 20), diet_tags: list(row.diet_tags, (value) => text(value), 20), meal_slots: slots, ingredients, instructions };
}
export function parseRecommendation(value: unknown): Recommendation {
  const row = object(value);
  return { recipe: parseRecipe(row.recipe), score: number(row.score), servings: number(row.servings, 1, 21), reasons: list(row.reasons, (value) => text(value, 500), 20), matches: list(row.matches, (value) => text(value, 160)), missing: list(row.missing, shoppingInput),
    substitutions: list(row.substitutions, (value) => { const row = object(value); return { ...shoppingInput(row), ingredient: text(row.ingredient, 160), notes: text(row.notes, 1000, true) }; }) };
}
export function parseRecommendations(value: unknown): Recommendations {
  const row = object(value);
  if (row.schema_version !== '1') throw new Error('Update KitchenIQ to read this response.');
  return { schema_version: '1', clarification: row.clarification === null ? null : text(row.clarification, 2000), recommendations: list(row.recommendations, parseRecommendation, 20) };
}
