import { track } from '@/lib/telemetry';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { Button, ErrorMessage, Field, Screen, ui } from '@/components/ui';
import { usePantry } from '@/features/pantry/pantry-context';
import { EXPIRY_LABELS, PANTRY_CATEGORIES } from '@/features/pantry/pantry-types';
import { analyzePhoto, capturePhoto, confirmScan, removeScanPhoto, uploadPhoto } from '@/features/scans/scan-service';
import { canRetake, type ScanCandidate, type ScanDraft } from '@/features/scans/scan-types';

export default function ScanScreen() {
  const { householdId, refresh } = usePantry();
  if (!householdId) return <Screen title="Scan groceries"><Text style={ui.text}>Load your pantry before scanning.</Text><Button label="Back to pantry" onPress={() => router.replace('/pantry')} /></Screen>;
  return <ScanFlow key={householdId} householdId={householdId} refresh={refresh} />;
}

function ScanFlow({ householdId, refresh }: { householdId: string; refresh: () => Promise<void> }) {
  const storageKey = `scan-draft-v1:${householdId}`;
  const [draft, setDraft] = useState<ScanDraft | null>(() => {
    try { const saved = localStorage.getItem(storageKey); return saved ? JSON.parse(saved) as ScanDraft : null; }
    catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);

  function persist(next: ScanDraft | null) {
    if (next) localStorage.setItem(storageKey, JSON.stringify(next));
    else localStorage.removeItem(storageKey);
    setDraft(next);
  }
  async function run(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null);
    try { await action(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'This step failed. Your photo and edits are retained.'); }
    finally { pending.current = false; setBusy(false); setStage(''); }
  }
  async function analyze(next: ScanDraft) {
    if (!next.uploaded) { setStage('Uploading your photo…'); await uploadPhoto(next, householdId); next = { ...next, uploaded: true }; persist(next); }
    setStage('Reviewing groceries…');
    const result = await analyzePhoto(next, householdId);
    persist({ ...next, result });
  }
  async function capture(source: 'camera' | 'gallery') {
    if (draft && !canRetake(draft.attempt)) return;
    const photo = await capturePhoto(source, householdId);
    if (!photo) return;
    // Keep the previous draft until a replacement is actually available.
    const next: ScanDraft = { taskId: draft?.taskId ?? Crypto.randomUUID(), scanId: photo.scanId, photoUri: photo.uri,
      attempt: (draft?.attempt ?? 0) + 1, uploaded: false, result: null };
    persist(next); await analyze(next);
    if (draft) await removeScanPhoto(draft, householdId);
  }
  function edit(key: string, changes: Partial<ScanCandidate>) {
    if (!draft?.result) return;
    try { persist({ ...draft, result: { ...draft.result, candidates: draft.result.candidates.map((item) => item.key === key ? { ...item, ...changes } : item) } }); }
    catch { setError('Could not save your edits on this device. Please free some storage and try again.'); }
  }
  async function confirm() {
    if (!draft) return;
    await confirmScan(draft);
    setSaved(true);
    await refresh();
    // Retain draft if deletion fails; the idempotent confirmation can be retried safely.
    await removeScanPhoto(draft, householdId);
    persist(null); router.replace('/pantry');
  }
  return <Screen title="Scan groceries">
    <Text style={ui.text}>Photos are stored privately for analysis. Review every item before saving. Delete your photo below, or it is removed after confirmation. Failed photos are deleted by scheduled cleanup after one hour; review photos after 24 hours. A recovery copy stays on this device until you discard or confirm it.</Text>
    {draft && <><Image source={{ uri: draft.photoUri }} style={{ height: 200, borderRadius: 16 }} contentFit="contain" accessibilityLabel="Grocery photo to review" />
      <Text style={ui.label}>Photo attempt {draft.attempt} of 3</Text></>}
    {stage ? <Text accessibilityLiveRegion="polite" style={ui.text}>{stage}</Text> : null}
    <ErrorMessage message={error} />
    {saved && <Text style={ui.text}>Your items were saved. Photo cleanup needs to finish; confirming again will not add duplicates.</Text>}
    {(!draft || (draft.result && canRetake(draft.attempt))) && !saved && <>
      <Button label={draft ? 'Retake photo' : 'Take a photo'} disabled={busy} onPress={() => void run(() => capture('camera'))} />
      <Button label="Choose grocery photo" disabled={busy} onPress={() => void run(() => capture('gallery'))} />
    </>}
    {draft && !draft.result && <Button label="Retry this photo" busy={busy} onPress={() => void run(() => analyze(draft))} />}
    {draft?.result?.retakeRecommended && <Text style={ui.text}>{draft.result.retakeReason || 'Try a clearer photo.'} {!canRetake(draft.attempt) ? 'You have used all three attempts. Enter unresolved items manually.' : ''}</Text>}
    {draft?.result?.candidates.map((item) => <View key={item.key} style={ui.card}>
      <Button label={item.selected ? `✓ Include ${item.name}` : `Include ${item.name}`} disabled={busy || saved} onPress={() => edit(item.key, { selected: !item.selected })} />
      <Text style={ui.text}>{Math.round(item.confidence * 100)}% confidence{item.needsReview ? ' · Needs careful review' : ''}</Text>
      <Field label="Item name" value={item.name} onChangeText={(name) => edit(item.key, { name })} editable={!busy && !saved} maxLength={160} />
      <Text style={ui.label}>Category</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {PANTRY_CATEGORIES.map((category) => <Button key={category} label={`${item.category === category ? '✓ ' : ''}${category}`} disabled={busy || saved} onPress={() => edit(item.key, { category })} />)}
      </View>
      <Field label="Quantity" value={item.quantityText ?? item.quantity?.toString() ?? ''} keyboardType="decimal-pad" editable={!busy && !saved} onChangeText={(value) => edit(item.key, { quantityText: value })} />
      <Field label="Unit" value={item.unit ?? ''} editable={!busy && !saved} onChangeText={(unit) => edit(item.key, { unit })} maxLength={32} />
      <Field label="Expiry date" value={item.expiryDate ?? ''} placeholder="YYYY-MM-DD" editable={!busy && !saved} onChangeText={(value) => edit(item.key, { expiryDate: value || null, expirySource: value ? 'user_entered' : null, expiryAssumption: null })} />
      <Text style={ui.text}>{item.expirySource ? EXPIRY_LABELS[item.expirySource] : 'No expiry estimate'}{item.expiryAssumption ? ` · Assumes ${item.expiryAssumption}` : ''}</Text>
    </View>)}
    {draft?.result && <>
      <Button label="Add another item to review" disabled={busy || saved || draft.result.candidates.length >= 50} onPress={() => {
        try { persist({ ...draft, result: { ...draft.result!, candidates: [...draft.result!.candidates, { key: Crypto.randomUUID(), name: '', category: 'Other', expiryDate: null, expirySource: null, expiryAssumption: null, quantity: null, unit: null, selected: true, confidence: 1, needsReview: true }] } }); }
        catch { setError('Could not save this draft on the device.'); }
      }} />
      <Button label={saved ? 'Finish photo cleanup' : 'Confirm selected items and save'} busy={busy} disabled={!saved && !draft.result.candidates.some((item) => item.selected)} onPress={() => void run(confirm)} />
    </>}
    <Button label="Enter an item manually" disabled={busy} onPress={() => { track('manual_fallback'); router.push('/add-pantry-item'); }} />
    {draft && <Button label="Delete photo and discard draft" disabled={busy} onPress={() => void run(async () => { await removeScanPhoto(draft, householdId); persist(null); setSaved(false); })} />}
    <Button label="Back to pantry" disabled={busy} onPress={() => router.back()} />
  </Screen>;
}
