import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { getSupabaseClient } from '@/lib/supabase';

export type ReminderPreferences = { enabled: boolean; reminder_days: number[]; timezone: string };
export type ReminderEvent = { id: string; delivery_status: string; scheduled_for: string; reminder_days: number; error_code: string | null };
export const defaultReminders = (): ReminderPreferences => ({ enabled: false, reminder_days: [3, 1], timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York' });

export async function loadReminders(userId: string) {
  const client = getSupabaseClient();
  const [preferences, history] = await Promise.all([
    client.from('reminder_preferences').select('enabled,reminder_days,timezone').eq('user_id', userId).maybeSingle(),
    client.from('notification_events').select('id,delivery_status,scheduled_for,reminder_days,error_code').eq('user_id', userId).order('scheduled_for', { ascending: false }).limit(20),
  ]);
  if (preferences.error || history.error) throw new Error('Could not load your reminders.');
  return { preferences: preferences.data as ReminderPreferences | null ?? defaultReminders(), history: (history.data ?? []) as ReminderEvent[] };
}

export async function registerThisDevice() {
  if (Platform.OS === 'web' || !Device.isDevice) throw new Error('Enable reminders on your physical phone.');
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('Push notifications are not configured for this build.');
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('expiry', { name: 'Expiry reminders', importance: Notifications.AndroidImportance.DEFAULT });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Notifications are disabled. Allow KitchenIQ notifications in your phone settings to enable reminders.');
  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  if (!data.session) throw new Error('Please sign in again.');
  localStorage.setItem(`push-token:${data.session.user.id}`, token.data);
  const { error } = await client.rpc('register_push_device', { p_token: token.data });
  if (error) throw new Error('Could not register this phone. Please try again.');
}

export async function saveReminders(preferences: ReminderPreferences) {
  if (preferences.enabled && (!preferences.reminder_days.length || preferences.reminder_days.some((day) => ![1, 3].includes(day)))) throw new Error('Choose at least one reminder window.');
  if (preferences.enabled) await registerThisDevice();
  const { error } = await getSupabaseClient().rpc('save_reminder_preferences', { p_enabled: preferences.enabled, p_days: preferences.reminder_days.length ? preferences.reminder_days : [3, 1], p_timezone: preferences.timezone });
  if (error) throw new Error('Could not save your reminder preferences. Please try again.');
}

export async function rotateDeviceToken(devicePushToken: Notifications.DevicePushToken) {
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  if (!data.session) return;
  const key = `push-token:${data.session.user.id}`;
  const previous = localStorage.getItem(key);
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!previous || !projectId) return;
  // Supply the native token from the listener to avoid recursively requesting it.
  const next = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken });
  if (previous === next.data) return;
  const { data: changed, error } = await client.rpc('rotate_push_device', { p_previous_token: previous, p_new_token: next.data });
  if (error) throw error;
  if (changed) localStorage.setItem(key, next.data);
}
