import { getSupabaseClient } from './supabase';

export async function apiRequest<T>(path: string, options: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown } = {}): Promise<T> {
  const base = process.env.EXPO_PUBLIC_API_URL;
  if (!base || (!base.startsWith('https://') && !(__DEV__ && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)))) {
    throw new Error('The KitchenIQ service is not configured for this build.');
  }
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error || !data.session) throw new Error('Please sign in again.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 150000);
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method: options.method ?? 'GET', headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status === 401) throw new Error('Your session expired. Please sign in again.');
      if (response.status === 409) throw new Error('This scan is processing or has reached its retry limit. Wait a moment and retry, or enter items manually.');
      if (response.status === 503) throw new Error('AI features are paused while a failure is reviewed. Nothing was charged or changed; enter items manually or try later.');
      if (response.status === 429) throw new Error("Today's AI usage limit has been reached. Enter items manually or try again tomorrow.");
      throw new Error('The service could not complete this request. Your edits are retained; please try again.');
    }
    return response.status === 204 ? undefined as T : await response.json() as T;
  } finally { clearTimeout(timer); }
}
