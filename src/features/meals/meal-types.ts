export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'] as const;
export type MealSlot = typeof MEAL_SLOTS[number];
export type Ingredient = { name: string; quantity: number; unit: string; optional: boolean };
export type Recipe = {
  id: string; title: string; cuisine: string; prep_minutes: number; servings: number;
  cost_band: 'low' | 'medium' | 'high'; allergen_tags: string[]; diet_tags: string[];
  meal_slots: MealSlot[]; ingredients: Ingredient[]; instructions: string[];
};
export type ShoppingInput = Pick<Ingredient, 'name' | 'quantity' | 'unit'>;
export type Recommendation = {
  recipe: Recipe; score: number; reasons: string[]; matches: string[]; missing: ShoppingInput[];
  substitutions: (ShoppingInput & { ingredient: string; notes: string })[]; servings: number;
};
export type Recommendations = { schema_version: '1'; clarification: string | null; recommendations: Recommendation[] };
export type PlanEntry = { date: string; meal_slot: MealSlot; recipe_id: string };
export type MealPlan = { id: string; week_start: string; version: number; entries: PlanEntry[] };
export type ShoppingItem = ShoppingInput & { id: string; checked: boolean };

export function weekDates(start: string) {
  const epoch = Date.parse(`${start}T00:00:00Z`);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString().slice(0, 10) !== start) throw new Error('Enter a real date in YYYY-MM-DD format.');
  return Array.from({ length: 7 }, (_, index) => new Date(epoch + index * 86400000).toISOString().slice(0, 10));
}

// Use a different unused recipe first; never relax server dietary filters for variety.
export function chooseWeeklyRecipe(options: Recommendation[], entries: PlanEntry[]) {
  return options.find((option) => !entries.some((entry) => entry.recipe_id === option.recipe.id)) ?? options[0];
}

export function shoppingForPlan(entries: PlanEntry[], recipes: Recipe[], people: number,
  pantry: { name: string; quantity: number | null; unit: string | null; status: string; expiryDate: string | null }[]) {
  const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  const totals = new Map<string, ShoppingInput>();
  const available = new Map<string, number>();
  // Pantry is consumed once across the whole plan, not once for every recipe.
  for (const entry of [...entries].sort((a, b) => a.date.localeCompare(b.date))) {
    const recipe = recipes.find((recipe) => recipe.id === entry.recipe_id);
    if (!recipe) throw new Error('A planned recipe is unavailable. Replace it before preparing a shopping list.');
    for (const ingredient of recipe.ingredients.filter((ingredient) => !ingredient.optional)) {
      const key = `${normalize(ingredient.name)}:${normalize(ingredient.unit)}`;
      if (!available.has(key)) available.set(key, pantry.filter((item) => item.status === 'active' && (!item.expiryDate || item.expiryDate >= entry.date) && normalize(item.name) === normalize(ingredient.name) && normalize(item.unit ?? '') === normalize(ingredient.unit)).reduce((sum, item) => sum + (item.quantity ?? 0), 0));
      // For later dates, expire inventory conservatively; never promise expired stock.
      const valid = pantry.filter((item) => item.status === 'active' && (!item.expiryDate || item.expiryDate >= entry.date) && normalize(item.name) === normalize(ingredient.name) && normalize(item.unit ?? '') === normalize(ingredient.unit)).reduce((sum, item) => sum + (item.quantity ?? 0), 0);
      const stock = Math.min(available.get(key)!, valid);
      const required = ingredient.quantity * people / recipe.servings;
      available.set(key, Math.max(0, stock - required));
      const missing = Math.max(0, required - stock);
      if (missing) totals.set(key, { name: ingredient.name, unit: ingredient.unit, quantity: Math.round(((totals.get(key)?.quantity ?? 0) + missing) * 1000) / 1000 });
    }
  }
  return [...totals.values()];
}
