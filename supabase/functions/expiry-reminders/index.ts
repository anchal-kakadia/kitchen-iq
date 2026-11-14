import { runReminders } from '../_shared/reminder-worker.ts';

// These declarations keep repository TypeScript checks independent of the Deno
// runtime. Deployment uses Supabase Edge Functions' native Deno globals.
declare const Deno: { env: { get: (name: string) => string | undefined }; serve: (handler: (request: Request) => Promise<Response>) => void };

async function matchesSecret(value: string, expected: string) {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([value, expected].map((text) => crypto.subtle.digest('SHA-256', encoder.encode(text))));
  const a = new Uint8Array(left); const b = new Uint8Array(right);
  let difference = 0;
  for (let index = 0; index < a.length; index++) difference |= a[index] ^ b[index];
  return difference === 0;
}

Deno.serve(async (request) => {
  const secret = Deno.env.get('REMINDER_JOB_SECRET');
  const authorization = request.headers.get('Authorization') ?? '';
  if (request.method !== 'POST' || !secret || authorization.length > 512 || !await matchesSecret(authorization, `Bearer ${secret}`)) {
    return new Response('Unauthorized', { status: 401 });
  }
  const base = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const pushAccessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
  if (!base || !key) return new Response('Configuration unavailable', { status: 503 });
  try {
    const result = await runReminders({
      async rpc<T>(name: string, body = {}): Promise<T> {
        const response = await fetch(`${base}/rest/v1/rpc/${name}`, { method: 'POST',
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Database request failed');
        const text = await response.text();
        return text ? JSON.parse(text) as T : undefined as T;
      },
      async post(path, body) {
        const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, { method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(pushAccessToken ? { Authorization: `Bearer ${pushAccessToken}` } : {}) },
          body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Expo push request failed');
        return response.json();
      },
    });
    return Response.json(result);
  } catch {
    console.error('expiry_reminder_job_failed');
    return new Response('Reminder job failed', { status: 502 });
  }
});
