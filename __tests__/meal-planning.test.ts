import { chooseWeeklyRecipe, shoppingForPlan, weekDates, type Recipe, type Recommendation } from '@/features/meals/meal-types';

const recipe = { id: 'rice', servings: 2, ingredients: [{ name: 'rice', quantity: 100, unit: 'g', optional: false }] } as Recipe;
const pantry = [{ name: 'rice', quantity: 150, unit: 'g', status: 'active', expiryDate: null }];
const entries = [
  { date: '2026-10-26', meal_slot: 'dinner' as const, recipe_id: 'rice' },
  { date: '2026-10-27', meal_slot: 'dinner' as const, recipe_id: 'rice' },
];

test('weekly shopping consumes pantry stock only once across meals', () => {
  expect(shoppingForPlan(entries, [recipe], 2, pantry)).toEqual([{ name: 'rice', quantity: 50, unit: 'g' }]);
});
test('weekly shopping excludes expired and consumed pantry and refuses unavailable recipes', () => {
  expect(shoppingForPlan(entries, [recipe], 2, [{ ...pantry[0], expiryDate: '2026-10-26' }])[0].quantity).toBe(100);
  expect(shoppingForPlan(entries, [recipe], 2, [{ ...pantry[0], status: 'consumed' }])[0].quantity).toBe(200);
  expect(() => shoppingForPlan(entries, [], 2, pantry)).toThrow('unavailable');
});
test('calendar dates cross DST and month boundaries without duplicate days', () => {
  expect(weekDates('2026-10-30')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
  expect(() => weekDates('2026-02-30')).toThrow();
});
test('weekly choice prefers variety without inventing an eligible recipe', () => {
  const options = [{ recipe }, { recipe: { ...recipe, id: 'beans' } }] as Recommendation[];
  expect(chooseWeeklyRecipe(options, entries)?.recipe.id).toBe('beans');
  expect(chooseWeeklyRecipe([], entries)).toBeUndefined();
});
