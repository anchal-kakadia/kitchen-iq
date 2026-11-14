import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, Screen, ui } from '@/components/ui';
import { recommendMeals } from '@/features/meals/meal-service';
import { MEAL_SLOTS, type MealSlot, type Recommendations } from '@/features/meals/meal-types';
import { getLocalDateString } from '@/features/pantry/pantry-types';

export default function MealsScreen() {
  const [slot, setSlot] = useState<MealSlot>('dinner');
  const [result, setResult] = useState<Recommendations | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = getLocalDateString();
  return <Screen title="What sounds good?">
    <Button label="Pantry" onPress={() => router.replace('/pantry')} />
    <Button label="Plan my week" onPress={() => router.push('/meal-plan')} />
    <Button label="Shopping list" onPress={() => router.push('/shopping-list')} />
    {MEAL_SLOTS.map((value) => <Button key={value} label={`${slot === value ? '✓ ' : ''}${value}`} disabled={busy} onPress={() => { setSlot(value); setResult(null); }} />)}
    <Button label="What should I cook now?" busy={busy} onPress={() => {
      setBusy(true); setError(null); setResult(null);
      void recommendMeals(today, slot).then(setResult).catch(() => setError('Could not load recommendations. Check your connection and try again.')).finally(() => setBusy(false));
    }} />
    <ErrorMessage message={error ?? result?.clarification ?? null} />
    {result && !result.clarification && !result.recommendations.length && <Text style={ui.text}>No reviewed recipes match this meal and your household restrictions yet. Try another meal slot or check your preferences.</Text>}
    {result?.recommendations.map(({ recipe, reasons }) => <View key={recipe.id} style={ui.card}>
      <Text style={ui.label}>{recipe.title}</Text><Text style={ui.text}>{recipe.prep_minutes} min · {recipe.cuisine} · {recipe.cost_band} cost</Text>
      <Text style={ui.text}>{reasons.join(' · ')}</Text>
      <Button label={`View ${recipe.title}`} onPress={() => router.push({ pathname: '/recipe', params: { id: recipe.id, slot, date: today } })} />
    </View>)}
    <Text style={ui.text}>Suggestions use your confirmed household preferences. They are not medical nutrition advice. Check ingredient labels for allergens and cross-contact.</Text>
  </Screen>;
}
