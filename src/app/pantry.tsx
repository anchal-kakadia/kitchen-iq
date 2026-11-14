import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, FlatList, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorMessage, ui } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { usePantry } from '@/features/pantry/pantry-context';
import { EXPIRY_LABELS, getExpiryState, type PantryItem } from '@/features/pantry/pantry-types';

type Filter = 'Active' | 'Use soon' | 'Expired' | 'History';
const FILTERS: Filter[] = ['Active', 'Use soon', 'Expired', 'History'];

export default function PantryScreen() {
  const { items, loading, error, refresh, setStatus, removeItem, householdId } = usePantry();
  const { signOut } = useAuth();
  const [filter, setFilter] = useState<Filter>('Active');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const pending = useRef(false);
  const visible = items.filter((item) => filter === 'History' ? item.status !== 'active'
    : item.status === 'active' && (filter === 'Active'
      || getExpiryState(item.expiryDate) === (filter === 'Expired' ? 'expired' : 'use-soon')));

  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setActionError(null);
    try { await action(); }
    catch { setActionError('That change could not be saved. Please check your connection and try again.'); }
    finally { pending.current = false; setBusy(false); }
  }

  function confirmRemove(item: PantryItem) {
    Alert.alert('Remove item?', `Remove ${item.name} from your pantry permanently?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void run(() => removeItem(item.id)) },
    ]);
  }

  return <SafeAreaView style={ui.screen}>
    <FlatList data={visible} keyExtractor={(item) => item.id} contentContainerStyle={ui.content}
      refreshing={loading} onRefresh={() => { if (!busy) void refresh(); }}
      ListHeaderComponent={<View style={{ gap: 14 }}>
        <Text style={ui.brand}>KITCHENIQ</Text><Text style={ui.title}>Your pantry</Text>
        <Text style={ui.text}>{items.filter((item) => item.status === 'active').length} active items</Text>
        <Button label="KitchenIQ Assistant" onPress={() => router.push('/assistant')} />
        <Button label="Cook now or plan my week" onPress={() => router.push('/meals')} />
        <Button label="Scan groceries" disabled={busy || loading || !householdId} onPress={() => router.push('/scan')} />
        <Button label="Add an item" disabled={busy || loading || !householdId} onPress={() => router.push('/add-pantry-item')} />
        <Button label="Expiry reminders" disabled={busy} onPress={() => router.push('/reminders')} />
        <Button label="Kitchen preferences" disabled={busy} onPress={() => router.push('/onboarding')} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {FILTERS.map((option) => <Button key={option} label={`${filter === option ? '✓ ' : ''}${option}`} onPress={() => setFilter(option)} />)}
        </View>
        <ErrorMessage message={error || actionError} />
        {error && <Button label="Try again" disabled={busy} onPress={() => void refresh()} />}
      </View>}
      ListEmptyComponent={!loading && !error ? <Text style={ui.text}>{filter === 'Active' ? 'Start with one thing. Add an item you already have.' : 'No items in this view.'}</Text> : null}
      renderItem={({ item }) => <View style={ui.card}>
        <Text style={ui.brand}>{item.category.toUpperCase()}</Text><Text style={ui.label}>{item.name}</Text>
        {item.quantity != null && <Text style={ui.text}>{item.quantity} {item.unit}</Text>}
        <Text style={ui.text}>Added {item.addedOn}</Text>
        <Text style={ui.text}>{item.expiryDate ? `Expires ${item.expiryDate} · ${item.expirySource ? EXPIRY_LABELS[item.expirySource] : 'Source unavailable'}` : 'No expiry date yet'}</Text>
        {item.expiryAssumption && <Text style={ui.text}>Storage assumption: {item.expiryAssumption}</Text>}
        {item.expiryDate && item.status === 'active' && <Text style={ui.label}>{getExpiryState(item.expiryDate) === 'expired' ? 'Past expiry date' : getExpiryState(item.expiryDate) === 'use-soon' ? 'Use soon' : 'Upcoming expiry'}</Text>}
        {item.status !== 'active' && <Text style={ui.text}>{item.status === 'consumed' ? 'Consumed' : 'Discarded'}</Text>}
        <Button label={`Edit ${item.name}`} disabled={busy || loading} onPress={() => router.push({ pathname: '/add-pantry-item', params: { id: item.id } })} />
        <Button label={item.status === 'active' ? 'Mark consumed' : 'Restore to pantry'} disabled={busy || loading} onPress={() => void run(() => setStatus(item.id, item.status === 'active' ? 'consumed' : 'active'))} />
        <Button label={`Remove ${item.name}`} disabled={busy || loading} onPress={() => confirmRemove(item)} />
      </View>}
      ListFooterComponent={<Button label="Sign out" disabled={busy} onPress={() => void run(signOut)} />}
    />
  </SafeAreaView>;
}
