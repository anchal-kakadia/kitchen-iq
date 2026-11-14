import { randomUUID } from 'expo-crypto';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, ui } from '@/components/ui';
import { confirmShopping } from './meal-service';
import type { ShoppingInput } from './meal-types';

// Mount a new proposal for each review; retain its id across retries after ambiguous failures.
export function ShoppingProposal({ items, onClose }: { items: ShoppingInput[]; onClose: () => void }) {
  const [id] = useState(randomUUID);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <View style={ui.card}><Text style={ui.label}>Review shopping additions</Text>
    {items.map((item, index) => <Text key={index} style={ui.text}>{item.name} · {item.quantity} {item.unit}</Text>)}
    <Text style={ui.text}>Check package labels and pantry quantities before buying. Ingredient matches require the same unit; no package-size guesses are made.</Text>
    <ErrorMessage message={error} />
    <Button label="Confirm shopping additions" disabled={!items.length} busy={busy} onPress={() => {
      setBusy(true); setError(null);
      void confirmShopping(id, items).then(onClose).catch(() => setError('Could not save. These additions are retained; retry safely.')).finally(() => setBusy(false));
    }} />
    <Button label="Cancel additions" disabled={busy} onPress={onClose} />
  </View>;
}
