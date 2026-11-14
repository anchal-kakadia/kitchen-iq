import { randomUUID } from 'expo-crypto';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { askAssistant, clearAssistantHistory, confirmProposal, dismissProposal, type AssistantReply } from '@/features/assistant/assistant-service';
import { MEAL_SLOTS, type MealSlot } from '@/features/meals/meal-types';
import { usePantry } from '@/features/pantry/pantry-context';
import { getLocalDateString } from '@/features/pantry/pantry-types';

export default function AssistantScreen() {
  const params = useLocalSearchParams<{ rejected: string; date: string; slot: string; plan: string }>();
  return <Conversation key={`${params.rejected ?? ''}:${params.date ?? ''}:${params.slot ?? ''}:${params.plan ?? ''}`} params={params} />;
}
function Conversation({ params }: { params: { rejected?: string; date?: string; slot?: string; plan?: string } }) {
  const { refresh } = usePantry();
  const [message, setMessage] = useState(params.rejected ? 'I do not feel like eating this recipe. Suggest a replacement that fits my household preferences.' : '');
  const [location, setLocation] = useState('');
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<{ id: string; question: string; reply: AssistantReply; confirmed: boolean; dismissed: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slot: MealSlot = MEAL_SLOTS.includes(params.slot as MealSlot) ? params.slot as MealSlot : 'dinner';
  async function send() {
    if (!message.trim()) return;
    const question = message.trim();
    setBusy(true); setError(null); setNotice(null);
    try {
      const id = randomUUID();
      const reply = await askAssistant({ request_id: id, message: question, date: params.date ?? getLocalDateString(), meal_slot: slot,
        ...(params.rejected ? { rejected_recipe_id: params.rejected } : {}), ...(params.plan ? { plan_id: params.plan } : {}), ...(location.trim() ? { location: location.trim() } : {}) });
      setHistory((history) => [...history.slice(-19), { id, question, reply, confirmed: false, dismissed: false }]); setMessage('');
    } catch { setError('The assistant could not complete this request. No change was confirmed. Your question is retained; try again.'); }
    finally { setBusy(false); }
  }
  return <Screen title="KitchenIQ Assistant">
    <Button label="Back to pantry" onPress={() => router.replace('/pantry')} />
    <Text style={ui.text}>Ask about your pantry, reviewed recipes, meal plans or shopping. Each request uses your current household preferences. Changes require a separate confirmation and proposals expire after 15 minutes.</Text>
    {params.rejected && <Text style={ui.text}>Rejected recipe: {params.rejected}. {params.date ?? 'Today'} · {slot}. Your saved household restrictions still apply.</Text>}
    {!history.length && ['What can I cook tonight?', 'What rice is in my pantry?', 'Show my meal plan', 'Add 1 kg of rice to my shopping list'].map((example) => <Button key={example} label={example} disabled={busy} onPress={() => setMessage(example)} />)}
    {history.map((turn) => <View key={turn.id} style={ui.card}>
      <Text style={ui.label}>You: {turn.question}</Text><Text selectable style={ui.text}>{turn.reply.message}</Text>
      {turn.reply.stores?.map((store, index) => <View key={index} style={ui.card}><Text style={ui.label}>{store.name}</Text><Text selectable style={ui.text}>{store.address}</Text></View>)}
      {turn.reply.store_source && <View>
        <Text style={ui.text}>Retrieved {new Date(turn.reply.store_retrieved_at!).toLocaleString()}</Text>
        <Link href="https://www.geoapify.com/" style={ui.text}>Powered by Geoapify</Link>
        <Link href="https://www.openstreetmap.org/copyright" style={ui.text}>© OpenStreetMap contributors</Link>
      </View>}
      {turn.reply.recipes.map(({ recipe }) => <Button key={recipe.id} label={`View ${recipe.title}`} disabled={busy} onPress={() => router.push({ pathname: '/recipe', params: { id: recipe.id, slot, date: params.date ?? getLocalDateString() } })} />)}
      {turn.reply.proposal && !turn.dismissed && !turn.confirmed && <>
        <Text style={ui.text}>Review the exact change above. Confirming applies it to your saved kitchen data.</Text>
        <Button label="Confirm this change" disabled={busy} onPress={() => {
          setBusy(true); setError(null);
          void confirmProposal(turn.reply.proposal!.id).then(async () => {
            setHistory((history) => history.map((value) => value.id === turn.id ? { ...value, confirmed: true } : value));
            await refresh();
          }).catch((error) => setError(error instanceof Error ? error.message : 'Could not confirm.')).finally(() => setBusy(false));
        }} />
        <Button label="Dismiss this proposal" disabled={busy} onPress={() => {
          setBusy(true); setError(null);
          void dismissProposal(turn.reply.proposal!.id).then(() => setHistory((history) => history.map((value) => value.id === turn.id ? { ...value, dismissed: true } : value)))
            .catch(() => setError('Could not dismiss this proposal. Try again.')).finally(() => setBusy(false));
        }} />
      </>}
      {turn.confirmed && <Text accessibilityRole="alert" style={ui.text}>Change confirmed.</Text>}
      {turn.dismissed && <Text style={ui.text}>Proposal dismissed; no change made.</Text>}
    </View>)}
    {notice && <Text accessibilityRole="alert" style={ui.text}>{notice}</Text>}
    <ErrorMessage message={error} />
    <Field label="Your question" value={message} onChangeText={setMessage} editable={!busy} multiline maxLength={2000} />
    <Field label="City or postal code (only for a store request)" value={location} onChangeText={setLocation} editable={!busy} maxLength={120} />
    <Text style={ui.text}>For store searches, the location you enter is sent to Geoapify. It is saved with this request until cleared or expired. No GPS location is collected.</Text>
    <Button label="Send question" busy={busy} disabled={!message.trim()} onPress={() => void send()} />
    <Text style={ui.text}>Questions and results are saved to your account for retries. You can clear their content and pending proposals here. Changes you already confirmed remain in your kitchen.</Text>
    {clearing ? <View style={ui.card}><Text style={ui.text}>Clear all saved assistant content for this account and revoke pending proposals?</Text>
      <Button label="Confirm clearing assistant data" disabled={busy} onPress={() => {
        setBusy(true); setError(null); setNotice(null);
        void clearAssistantHistory().then(() => { setHistory([]); setMessage(''); setLocation(''); setClearing(false); setNotice('Saved assistant content and pending proposals cleared.'); })
          .catch(() => setError('Could not clear saved assistant data. Try again.')).finally(() => setBusy(false));
      }} /><Button label="Keep assistant data" disabled={busy} onPress={() => setClearing(false)} />
    </View> : <Button label="Clear saved assistant data" disabled={busy} onPress={() => setClearing(true)} />}
    <Text style={ui.text}>Use exact item names for changes. This assistant does not provide medical advice. Store listings do not confirm ingredient availability, prices or opening hours.</Text>
  </Screen>;
}
