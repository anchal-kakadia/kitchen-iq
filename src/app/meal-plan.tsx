import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { readPlan, readRecipes, recommendMeals, savePlan } from '@/features/meals/meal-service';
import { chooseWeeklyRecipe, MEAL_SLOTS, shoppingForPlan, weekDates, type MealPlan, type MealSlot, type PlanEntry, type Recipe, type ShoppingInput } from '@/features/meals/meal-types';
import { ShoppingProposal } from '@/features/meals/shopping-proposal';
import { useOnboarding } from '@/features/onboarding/onboarding-context';
import { usePantry } from '@/features/pantry/pantry-context';
import { getLocalDateString } from '@/features/pantry/pantry-types';

export default function PlanScreen() {
  const { householdId, items } = usePantry();
  const { profile } = useOnboarding();
  const [week, setWeek] = useState(getLocalDateString());
  const [loadedWeek, setLoadedWeek] = useState<string | null>(null);
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [days, setDays] = useState<string[]>([]);
  const [slots, setSlots] = useState<MealSlot[]>(['dinner']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [shopping, setShopping] = useState<ShoppingInput[] | null>(null);
  const [dirty, setDirty] = useState(false);
  async function run(action: () => Promise<void>) {
    setBusy(true); setError(null); setMessage(null); setShopping(null);
    try { await action(); } catch (error) { setError(error instanceof Error ? error.message : 'Could not complete the request. Your edits are retained.'); }
    finally { setBusy(false); }
  }
  function edit(next: PlanEntry[]) { setEntries(next); setDirty(true); setShopping(null); setMessage(null); }
  return <Screen title="Plan my week">
    <Button label="Back to meals" onPress={() => router.replace('/meals')} />
    <Field label="Week starts (YYYY-MM-DD)" value={week} editable={!busy} onChangeText={setWeek} />
    <Button label={dirty ? 'Discard edits and load week' : 'Load week'} busy={busy} disabled={!householdId} onPress={() => void run(async () => {
      const dates = weekDates(week);
      const [saved, catalog] = await Promise.all([readPlan(householdId!, week), readRecipes()]);
      setPlan(saved); setEntries(saved?.entries ?? []); setRecipes(catalog); setLoadedWeek(week); setDays(dates); setDirty(false);
    })} />
    <ErrorMessage message={error} />{message && <Text accessibilityRole="alert" style={ui.text}>{message}</Text>}
    {loadedWeek && <>
      <Text style={ui.label}>Editing week of {loadedWeek}</Text>
      <Text style={ui.text}>Choose days and meal slots for a new draft. Generating replaces the draft below; saving requires confirmation.</Text>
      {weekDates(loadedWeek).map((date) => <Button key={date} label={`${days.includes(date) ? '✓ ' : ''}${date}`} disabled={busy} onPress={() => setDays((days) => days.includes(date) ? days.filter((value) => value !== date) : [...days, date])} />)}
      {MEAL_SLOTS.map((slot) => <Button key={slot} label={`${slots.includes(slot) ? '✓ ' : ''}${slot}`} disabled={busy} onPress={() => setSlots((slots) => slots.includes(slot) ? slots.filter((value) => value !== slot) : [...slots, slot])} />)}
      <Button label="Generate weekly draft" busy={busy} disabled={!days.length || !slots.length} onPress={() => void run(async () => {
        const draft: PlanEntry[] = [];
        for (const date of [...days].sort()) for (const slot of slots) {
          const result = await recommendMeals(date, slot);
          if (result.clarification) throw new Error(result.clarification);
          const choice = chooseWeeklyRecipe(result.recommendations, draft);
          if (!choice) throw new Error(`No reviewed recipe matches ${date} ${slot}. Your existing draft is retained.`);
          draft.push({ date, meal_slot: slot, recipe_id: choice.recipe.id });
        }
        edit(draft);
      })} />
      {entries.map((entry, index) => <View key={`${entry.date}:${entry.meal_slot}`} style={ui.card}>
        <Text style={ui.label}>{entry.date} · {entry.meal_slot}</Text>
        <Text style={ui.text}>{recipes.find((recipe) => recipe.id === entry.recipe_id)?.title ?? 'Unavailable recipe — replace before saving'}</Text>
        <Button label="View planned recipe" disabled={busy} onPress={() => router.push({ pathname: '/recipe', params: { id: entry.recipe_id, slot: entry.meal_slot, date: entry.date } })} />
        <Button label="Do not feel like eating this" disabled={busy || dirty || !plan} onPress={() => router.push({ pathname: '/assistant', params: { rejected: entry.recipe_id, date: entry.date, slot: entry.meal_slot, plan: plan!.id } })} />
        <Button label="Replace this meal" disabled={busy} onPress={() => void run(async () => {
          const result = await recommendMeals(entry.date, entry.meal_slot, [entry.recipe_id]);
          const choice = chooseWeeklyRecipe(result.recommendations, entries);
          if (!choice) throw new Error(result.clarification ?? 'No alternative fits your restrictions for this meal.');
          edit(entries.map((value, i) => i === index ? { ...value, recipe_id: choice.recipe.id } : value));
        })} />
        <Button label="Swap with previous meal" disabled={busy || index === 0} onPress={() => {
          const previous = entries[index - 1];
          if (!recipes.find((recipe) => recipe.id === entry.recipe_id)?.meal_slots.includes(previous.meal_slot) || !recipes.find((recipe) => recipe.id === previous.recipe_id)?.meal_slots.includes(entry.meal_slot)) { setError('These recipes do not support each other’s meal slots.'); return; }
          edit(entries.map((value, i) => i === index ? { ...value, recipe_id: previous.recipe_id } : i === index - 1 ? { ...value, recipe_id: entry.recipe_id } : value));
        }} />
        <Button label="Remove from draft" disabled={busy} onPress={() => edit(entries.filter((_, i) => i !== index))} />
      </View>)}
      {!entries.length && <Text style={ui.text}>No meals in this draft.</Text>}
      <Button label="Confirm and save this plan" busy={busy} disabled={!dirty} onPress={() => void run(async () => {
        const saved = await savePlan(loadedWeek, entries, plan?.version ?? 0);
        setPlan(saved); setEntries(saved.entries); setDirty(false); setMessage('Your plan is saved.');
      })} />
      <Button label="Review weekly shopping additions" disabled={busy || !entries.length} onPress={() => {
        try { const proposal = shoppingForPlan(entries, recipes, profile.members.length, items); setShopping(proposal); setError(null); if (!proposal.length) setMessage('No missing measured ingredients for this plan.'); }
        catch (error) { setError(error instanceof Error ? error.message : 'Could not prepare a shopping list.'); }
      }} />
      {!!shopping?.length && <ShoppingProposal items={shopping} onClose={() => setShopping(null)} />}
    </>}
  </Screen>;
}
