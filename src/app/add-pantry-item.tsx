import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { usePantry } from '@/features/pantry/pantry-context';
import { PANTRY_CATEGORIES, validatePantryInput, type PantryCategory, type PantryItem } from '@/features/pantry/pantry-types';

export default function PantryItemScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { items, loading, error, refresh, householdId } = usePantry();
  const item = items.find((entry) => entry.id === id);
  if (loading) return <Screen title="Your pantry"><ActivityIndicator accessibilityLabel="Loading item" /></Screen>;
  if (error || !householdId) return <Screen title="Your pantry"><ErrorMessage message={error || 'Your household is unavailable.'} /><Button label="Try again" onPress={() => void refresh()} /></Screen>;
  if (id && !item) return <Screen title="Item unavailable"><Text style={ui.text}>This item may have been removed.</Text><Button label="Back to pantry" onPress={() => router.replace('/pantry')} /></Screen>;
  return <PantryItemForm key={id ?? 'new'} item={item} />;
}

function PantryItemForm({ item }: { item?: PantryItem }) {
  const { addItem, updateItem } = usePantry();
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState<PantryCategory>(item?.category ?? 'Other');
  const [expiryDate, setExpiryDate] = useState(item?.expiryDate ?? '');
  const [quantity, setQuantity] = useState(item?.quantity?.toString() ?? '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);

  async function save() {
    if (pending.current) return;
    setError(null);
    const input = { name, category, expiryDate: expiryDate.trim() || null,
      expirySource: expiryDate.trim() === item?.expiryDate ? item.expirySource : 'user_entered' as const,
      expiryAssumption: expiryDate.trim() === item?.expiryDate ? item.expiryAssumption : null,
      quantity: quantity.trim() ? Number(quantity) : null, unit };
    try {
      validatePantryInput(input);
      pending.current = true; setBusy(true);
      if (item) await updateItem(item.id, input);
      else await addItem(input);
      router.replace('/pantry');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this item. Your entries are still here; please try again.');
    } finally { pending.current = false; setBusy(false); }
  }

  return <Screen title={item ? 'Edit pantry item' : 'Add to your pantry'}>
    <Field label="Item name" value={name} onChangeText={setName} maxLength={160} editable={!busy} />
    <Text style={ui.label}>Category</Text>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {PANTRY_CATEGORIES.map((option) => <Button key={option} label={`${category === option ? '✓ ' : ''}${option}`} disabled={busy} onPress={() => setCategory(option)} />)}
    </View>
    <Field label="Quantity (optional)" value={quantity} onChangeText={setQuantity} keyboardType="decimal-pad" editable={!busy} />
    <Field label="Unit (optional)" placeholder="bags, grams, pieces…" value={unit} onChangeText={setUnit} maxLength={32} editable={!busy} />
    <Field label="Expiry date (optional)" placeholder="YYYY-MM-DD" value={expiryDate} onChangeText={setExpiryDate} maxLength={10} autoCapitalize="none" editable={!busy} />
    <Text style={ui.text}>Dates you add or change are labeled “You entered this.”</Text>
    <ErrorMessage message={error} />
    <Button label={item ? 'Save changes' : 'Add to pantry'} busy={busy} onPress={() => void save()} />
    <Button label="Cancel" disabled={busy} onPress={() => router.back()} />
  </Screen>;
}
