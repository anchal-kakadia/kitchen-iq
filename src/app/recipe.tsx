import { track } from '@/lib/telemetry';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, Screen, ui } from '@/components/ui';
import { recommendMeals } from '@/features/meals/meal-service';
import { MEAL_SLOTS, type MealSlot, type Recommendation } from '@/features/meals/meal-types';
import { ShoppingProposal } from '@/features/meals/shopping-proposal';
import { getLocalDateString } from '@/features/pantry/pantry-types';

export default function RecipeScreen() {
  const params = useLocalSearchParams<{ id: string; slot: string; date: string }>();
  const slot: MealSlot = MEAL_SLOTS.includes(params.slot as MealSlot) ? params.slot as MealSlot : 'dinner';
  const day = params.date ?? getLocalDateString();
  return <RecipeContent key={`${params.id}:${slot}:${day}`} id={params.id} slot={slot} day={day} />;
}

function RecipeContent({ id, slot, day }: { id: string; slot: MealSlot; day: string }) {
  const [value, setValue] = useState<Recommendation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void recommendMeals(day, slot).then((result) => {
      if (!active) return;
      const recipe = result.recommendations.find((value) => value.recipe.id === id);
      if (!recipe) setError(result.clarification ?? 'This recipe is no longer available for your household preferences.');
      else { setValue(recipe); track('recipe_viewed'); }
    }).catch(() => { if (active) setError('Could not load this recipe. Please try again.'); });
    return () => { active = false; };
  }, [id, slot, day, attempt]);
  return <Screen title={value?.recipe.title ?? 'Recipe'}>
    <Button label="Back to meals" onPress={() => router.replace('/meals')} />
    <ErrorMessage message={error} />
    {error && <Button label="Retry recipe" onPress={() => { setError(null); setAttempt((value) => value + 1); }} />}
    {!value && !error && <Text style={ui.text}>Checking recipe and household preferences…</Text>}
    {value && <>
      <Text style={ui.text}>{value.recipe.prep_minutes} minutes · {value.servings} people · {value.recipe.cost_band} cost estimate</Text>
      <Text style={ui.text}>{value.reasons.join(' · ')}</Text>
      <Text style={ui.text}>Diet tags: {value.recipe.diet_tags.join(', ') || 'None'}. Listed allergens: {value.recipe.allergen_tags.join(', ') || 'None'}.</Text>
      <Button label="Do not feel like eating this" onPress={() => router.push({ pathname: '/assistant', params: { rejected: value.recipe.id, date: day, slot } })} />
      <Text style={ui.label}>Ingredients</Text>
      {value.recipe.ingredients.map((item) => <Text key={item.name} style={ui.text}>{item.name} · {Math.round(item.quantity * value.servings / value.recipe.servings * 100) / 100} {item.unit}{item.optional ? ' (optional)' : ''}</Text>)}
      <Text style={ui.label}>Pantry matches</Text><Text style={ui.text}>{value.matches.join(', ') || 'No measured matches'}</Text>
      <Text style={ui.label}>Missing quantities</Text>
      {value.missing.map((item) => <Text key={item.name} style={ui.text}>{item.name} · {item.quantity} {item.unit}</Text>)}
      <Text style={ui.label}>Steps</Text>
      {value.recipe.instructions.map((step, index) => <Text key={index} style={ui.text}>{index + 1}. {step}</Text>)}
      <Text style={ui.label}>Reviewed substitutions</Text>
      {value.substitutions.length ? value.substitutions.map((sub) => <View key={`${sub.ingredient}:${sub.name}`} style={ui.card}><Text style={ui.text}>{sub.ingredient} → {sub.name} · {Math.round(sub.quantity * value.servings / value.recipe.servings * 100) / 100} {sub.unit}. {sub.notes}</Text></View>) : <Text style={ui.text}>No reviewed substitutions match your restrictions.</Text>}
      <Text style={ui.text}>Substitutions are optional; the shopping proposal uses the original recipe. Check package labels for allergens and cross-contact.</Text>
      {!review && <Button label="Review missing ingredients for shopping" disabled={!value.missing.length} onPress={() => setReview(true)} />}
      {review && <ShoppingProposal items={value.missing} onClose={() => setReview(false)} />}
    </>}
  </Screen>;
}
