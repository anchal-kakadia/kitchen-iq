import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, Screen, ui } from '@/components/ui';
import { deleteShopping, readShopping, updateShopping } from '@/features/meals/meal-service';
import type { ShoppingItem } from '@/features/meals/meal-types';
import { usePantry } from '@/features/pantry/pantry-context';

export default function ShoppingScreen() {
  const { householdId } = usePantry();
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [deleting, setDeleting] = useState<string | null>(null);
  useEffect(() => {
    if (!householdId) return;
    let active = true;
    void readShopping(householdId).then((items) => { if (active) setItems(items); }).catch(() => { if (active) setError('Could not load shopping items.'); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [householdId, attempt]);
  async function change(item: ShoppingItem, remove = false) {
    if (!householdId) return;
    try {
      if (remove) { await deleteShopping(item.id, householdId); setItems((items) => items.filter((value) => value.id !== item.id)); setDeleting(null); }
      else { await updateShopping(item.id, householdId, !item.checked); setItems((items) => items.map((value) => value.id === item.id ? { ...value, checked: !item.checked } : value)); }
    } catch { setError('Could not save that change. Try again.'); }
    finally { setBusy(false); }
  }
  return <Screen title="Shopping list"><Button label="Back to meals" onPress={() => router.replace('/meals')} />
    <Button label="Refresh shopping list" busy={busy} onPress={() => { setBusy(true); setError(null); setAttempt((value) => value + 1); }} /><ErrorMessage message={error} />
    {!items.length && !busy && !error && <Text style={ui.text}>Your shopping list is empty. Review missing recipe ingredients to add them.</Text>}
    {items.map((item) => <View key={item.id} style={ui.card}><Text style={ui.label}>{item.checked ? '✓ ' : ''}{item.name} · {item.quantity} {item.unit}</Text>
      <Button label={item.checked ? `Uncheck ${item.name}` : `Check ${item.name}`} disabled={busy} onPress={() => void change(item)} />
      {deleting === item.id ? <><Button label={`Confirm removal of ${item.name}`} disabled={busy} onPress={() => void change(item, true)} /><Button label="Keep item" disabled={busy} onPress={() => setDeleting(null)} /></> : <Button label={`Remove ${item.name}`} disabled={busy} onPress={() => setDeleting(item.id)} />}
    </View>)}
  </Screen>;
}
