import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';

import { Button, ErrorMessage, Screen, ui } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { defaultReminders, loadReminders, saveReminders, type ReminderEvent } from '@/features/reminders/reminder-service';

const STATUS_LABELS: Record<string, string> = { queued: 'Scheduled', claimed: 'Preparing', sending: 'Sending', accepted: 'Accepted by Expo', delivered: 'Accepted by phone notification service', failed: 'Delivery failed', unknown: 'Delivery could not be confirmed', cancelled: 'Cancelled' };
export default function ReminderScreen() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const [preferences, setPreferences] = useState(defaultReminders);
  const [history, setHistory] = useState<ReminderEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    void loadReminders(userId).then((result) => { if (active) { setPreferences(result.preferences); setHistory(result.history); setError(null); } })
      .catch(() => { if (active) setError('Could not load reminders. Please try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, attempt]);
  async function save(enabled: boolean) {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError(null); setNotice(null);
    try {
      const next = { ...preferences, enabled, timezone: defaultReminders().timezone };
      await saveReminders(next); setPreferences(next);
      setNotice(enabled ? 'Reminders enabled on this phone.' : 'Reminders disabled.');
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not update reminders.'); }
    finally { pending.current = false; setBusy(false); }
  }
  return <Screen title="Expiry reminders">
    <Text style={ui.text}>Choose a reminder three days or one day before an active item’s expiry date. Reminders arrive between 9 am and 9 pm in your saved time zone.</Text>
    {loading ? <ActivityIndicator accessibilityLabel="Loading reminders" /> : <>
      <Text style={ui.label}>{preferences.enabled ? 'Reminders are enabled' : 'Reminders are disabled'}</Text>
      <Text style={ui.text}>Time zone: {preferences.timezone}. Saving uses this phone’s current time zone. Reminders go to the most recently enabled phone for your account.</Text>
      {[3, 1].map((days) => <Button key={days} label={`${preferences.reminder_days.includes(days) ? '✓ ' : ''}${days} ${days === 1 ? 'day' : 'days'} before expiry`} disabled={busy} onPress={() => {
        setNotice(null); setPreferences({ ...preferences, reminder_days: preferences.reminder_days.includes(days) ? preferences.reminder_days.filter((day) => day !== days) : [...preferences.reminder_days, days] });
      }} />)}
      <Button label="Enable and save on this phone" busy={busy} onPress={() => void save(true)} />
      <Button label="Disable reminders" disabled={busy} onPress={() => void save(false)} />
      {notice && <Text accessibilityRole="alert" style={ui.text}>{notice}</Text>}
    </>}
    <ErrorMessage message={error} />
    {error && <Button label="Reload reminders" disabled={busy} onPress={() => { setLoading(true); setAttempt((value) => value + 1); }} />}
    <Text style={ui.label}>Recent delivery activity</Text>
    {history.map((event) => <View key={event.id} style={ui.card}><Text style={ui.text}>{event.reminder_days}-day reminder · {STATUS_LABELS[event.delivery_status] ?? event.delivery_status}</Text><Text style={ui.text}>{new Date(event.scheduled_for).toLocaleString()}</Text></View>)}
    {!history.length && !loading && <Text style={ui.text}>No reminder activity yet.</Text>}
    <Button label="Back to pantry" disabled={busy} onPress={() => router.back()} />
  </Screen>;
}
