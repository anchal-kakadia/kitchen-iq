import * as Sentry from '@sentry/react-native';
import PostHog from 'posthog-react-native';

export const EVENTS = ['onboarding_completed', 'scan_started', 'scan_result', 'scan_confirmed', 'manual_fallback', 'pantry_saved', 'recipe_viewed', 'meal_plan_saved', 'assistant_tool_proposed', 'assistant_proposal_confirmed'] as const;
type Event = typeof EVENTS[number];
type Counts = { item_count?: number; attempt?: number; latency_ms?: number; edited_count?: number };
let analytics: PostHog | null = null;
let initialized = false;

export function initializeTelemetry() {
  if (initialized) return;
  initialized = true;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
  if (dsn) Sentry.init({
    dsn, enabled: !__DEV__, sendDefaultPii: false, tracesSampleRate: 0,
    enableAutoSessionTracking: false, attachScreenshot: false, attachViewHierarchy: false,
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      // Household data, network bodies, raw exception text and screen parameters are private.
      delete event.user; delete event.request; delete event.extra; delete event.breadcrumbs;
      delete event.message; delete event.contexts;
      if (event.exception?.values) for (const exception of event.exception.values) exception.value = 'Application error (details redacted)';
      return event;
    },
  });
  const key = process.env.EXPO_PUBLIC_POSTHOG_KEY;
  const host = process.env.EXPO_PUBLIC_POSTHOG_HOST;
  if (key && host?.startsWith('https://') && !__DEV__) analytics = new PostHog(key, {
    host, captureAppLifecycleEvents: false, enableSessionReplay: false,
    disableRemoteFeatureFlags: true, personProfiles: 'never',
  });
}

export function track(event: Event, counts: Counts = {}) {
  try {
    const safe: Record<string, number> = {};
    for (const key of ['item_count', 'attempt', 'latency_ms', 'edited_count'] as const) {
      const value = counts[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) safe[key] = value;
    }
    analytics?.capture(event, safe);
  } catch { /* Telemetry must never interrupt a user operation. */ }
}
export function reportFailure(operation: 'scan' | 'assistant' | 'pantry' | 'meal_plan', error: unknown) {
  try {
    // Preserve a stack for diagnosis, without raw provider/database/user text.
    const safe = new Error(`${operation}_failed`);
    if (error instanceof Error && error.stack) safe.stack = error.stack.replace(error.message, `${operation}_failed`);
    Sentry.captureException(safe, { tags: { operation } });
  } catch { /* Failure reporting must not mask the original failure. */ }
}
export function resetAnalytics() {
  try { analytics?.reset(); } catch { /* Sign-out must remain usable. */ }
}
export const withErrorBoundary = Sentry.wrap;
