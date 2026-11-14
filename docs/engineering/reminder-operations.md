# Expiry reminder operations

## Model

Reminders are opt-in, with three-day and one-day windows selected by default. The user enables a physical device explicitly; V1 delivers to the most recently enabled phone for the account. The database stores an IANA time zone and evaluates windows using that local calendar date, between 09:00 and 21:00. The reminder screen shows recent delivery records. Push text contains no ingredient names, dietary preferences, or other household details.

The notification outbox has a unique key for item, expiry date, reminder window and user. A job enqueues due active items, claims pending rows, then rechecks inventory, preferences and device registration immediately before each send. Concurrent jobs cannot claim the same row. Unsent abandoned claims are recoverable; a worker interrupted after beginning an HTTP send produces an `unknown` result, never an automatic duplicate send. Expo has no send idempotency key, so exact-once physical delivery cannot be guaranteed. A receipt means APNs/FCM accepted a notification, not that a person saw it.

Invalid-device responses revoke the matching token. Accepted tickets are queried after 15 minutes; missing receipts become unknown after 24 hours. Failed and unknown delivery rows require monitoring. The next distinct reminder window can still produce a reminder. Signing out unregisters this device's token; rotating a token cannot take over a newer device registration.

## Deployment

1. Apply all database migrations and link the Expo/EAS project. Configure push credentials and build a development or release app. A JavaScript export does not validate native push delivery.
2. Create a random private `REMINDER_JOB_SECRET` in the Supabase Edge Function environment. Do not put it in an Expo public environment variable. Optionally set `EXPO_ACCESS_TOKEN` if Expo push access-token security is enabled for this project.
3. Deploy `expiry-reminders` with the Supabase CLI. Its config disables the gateway JWT check because the function itself checks the dedicated scheduler secret and fails closed without it.
4. In Supabase Vault, create `kitchen_iq_project_url` and `kitchen_iq_reminder_job_secret`; the latter must match `REMINDER_JOB_SECRET`. Enable `pg_cron` and `pg_net`.
5. Run `supabase/operations/schedule-reminders.sql` to invoke the function every 15 minutes. This script contains no credentials and is separate from schema migrations so tests and unconfigured environments do not schedule external work.
6. Verify cron history, Edge Function logs and notification event records. Alert on job failures, stale queued/claimed rows, `failed` and `unknown` statuses. Keep the scheduler secret and database admin access restricted.

## Required staging/iPhone checks

- Denying notification permission must not enable reminders.
- Enable the one-day window, add an active item expiring tomorrow, invoke the job and check the ticket and receipt.
- Invoke the job again and confirm no second event/send for that window.
- Consume the item before dispatch and verify cancellation.
- Disable preferences and verify no subsequent deliveries.
- Sign out and switch accounts on the same phone; verify the old account no longer targets it.
- Tap the notification while signed in and signed out; household routes must remain protected.
- Verify a valid receipt, an invalid-device response, an ambiguous send, and recovery after a job interruption.

The worker and SQL are tested locally. No cloud schedule or actual APNs/FCM delivery has been verified yet.
