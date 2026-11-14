# Assistant data and retention

The API stores each authenticated request's question, limited request context, response and any proposed change. Storage belongs to the signed-in account's household and is protected by RLS. Proposal payloads may include a pantry snapshot or meal-plan entries so confirmation can detect stale data. These records are application data, not analytics events.

## User controls

The assistant screen has a separate confirmation for **Clear saved assistant data**. The authenticated RPC removes saved message content, response content, request context and associated proposals for that account. It leaves content-free request envelopes (ID, ownership, timestamps, failed status and a clear timestamp) so clearing cannot reset the hourly model-request limit. Confirmed pantry, shopping-list and meal-plan changes are not rolled back.

Pending model work cannot restore the cleared content: clearing marks processing requests failed, and completion requires processing status under a row lock. Clearing and proposal confirmation serialize through the household lock. Dismissal expires a pending proposal on the server; merely hiding a local card would not revoke it on another open screen. Confirmed proposals retain their retry behavior until cleared or purged.

These controls remove application records, not copies already visible in another device's memory or provider/platform backups. The model request uses `store=False`; any provider-side retention follows the configured provider's policies and account settings. Do not promise deletion from provider logs based on this database operation.

For nearby-store searches, the explicitly entered location is sent to Geoapify for geocoding and the resulting coordinates for a supermarket search. No GPS/IP-derived location is used. The entered location and returned listings are saved with the assistant request; clearing removes these application records, not provider logs. The API key stays on the server.

## Automatic retention job

After applying migrations and enabling pg_cron, run `supabase/operations/schedule-assistant-retention.sql` in the intended Supabase project. It schedules `purge_assistant_history()` daily at 03:17 UTC. The function deletes request records older than 30 days and cascades their proposal records, so expected scheduled retention is 30–31 days. It does not delete confirmed kitchen data. Only the service role/database administrator can invoke the purge; ordinary users cannot choose a cutoff or purge another account.

The schedule is an operations script, not automatically run by schema migration. **No cloud job is deployed or verified yet.** Inspect cron run history after deployment and alert on failures. Database backup retention is separate and must be documented from the selected hosting plan.

## Verification

Database tests cover cross-account content protection, explicit clear confirmation, preservation of rate-limit envelopes, server-side dismissal, refusal of late model completion after clearing, preservation of confirmed kitchen data and service-only age-bounded purge. UI tests verify the extra confirmation step. Staging must repeat clearing/retry/dismissal on real authenticated sessions and verify the actual scheduler.
