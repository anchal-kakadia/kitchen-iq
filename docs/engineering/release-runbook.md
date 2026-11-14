# V1 release runbook

No deployed release is verified yet. Work remains on a feature branch, and the repository requires owner approval of the exact commit scope before committing. Follow `git-workflow.md` for feature → release → main promotion.

## Configuration

Use separate Supabase, API, Sentry and PostHog projects for staging and production. Copy `.env.example` to ignored `.env.local` for local mobile configuration; copy `service/.env.example` to an ignored service `.env` for the API. Never place the Supabase service-role key or model-provider key in an `EXPO_PUBLIC_` variable. The model runs only in FastAPI. Public client values are bundled at build time.

Link the selected Expo project with `npx eas-cli@latest init`, then provide `EAS_PROJECT_ID` and the registered `IOS_BUNDLE_IDENTIFIER` through EAS environment variables. Set public Supabase/API/Sentry/PostHog variables for each EAS environment. `SENTRY_ORG` and `SENTRY_PROJECT` select the mobile error-monitoring destination; `SENTRY_AUTH_TOKEN` belongs in EAS secret storage for native symbols and source-map uploads. The dynamic Expo config fails preview/production builds if required public configuration is missing. Never invent project identifiers to pass this check.

`eas.json` provides development, physical-device preview, and production profiles. Development uses `expo-dev-client`; preview is internal distribution; production increments the remote build version. Signing credentials and registered test devices are managed through EAS. No local native directories are maintained.

## Ordered release gates

1. Run `npm ci`, `npm run check`, Python Ruff/pytest, and `npx expo export --platform ios`. Triage dependency audit findings before release. CI repeats mobile, SQL, and Python checks on the approved PR.
2. Apply versioned migrations to staging. Test two real accounts against Auth, PostgREST, and Storage; local PGlite tests simulate Supabase-owned service schemas.
3. Review and publish the recipe catalog using `recipe-review.md`.
4. Deploy the API container to the selected HTTPS host. Configure Supabase service credentials, model-provider credentials, model identifiers, and `SENTRY_DSN`/`ENVIRONMENT`. Schedule private image cleanup hourly and assistant retention daily using `supabase/operations/schedule-assistant-retention.sql`; verify cron history. Verify startup and health, authenticated API behavior, expired sessions, and cross-household denial.
5. Deploy and schedule reminders with `reminder-operations.md`, including Vault scheduler secrets, EAS push credentials and token revocation checks.
6. Run the private 30–50-photo evaluation. Record false positives, recall, quality decisions, edit rates and latency. Keep photos and reports outside the public repository.
7. Build with `npx eas-cli@latest build --platform ios --profile preview`. Install on a physical iPhone and exercise all 15 acceptance criteria. Verify deny/retry permission flows, restart/session restoration, failed uploads, confirmation, reminders, recipe/weekly editing, and assistant proposals. Record the build URL and device/iOS version.
8. Trigger controlled staging client/server failures and confirm redacted events and readable stack traces in Sentry. Confirm required event names in PostHog; inspect payloads for privacy. Native crash reporting and source maps require a signed build, not an Expo JS export.
9. Promote the approved release to `main`, build `production`, distribute through TestFlight, and record a demo plus verification evidence. Do not mark the sprint complete based on config files alone.

## Telemetry boundaries

Client analytics records only allowlisted event names and numeric counts/timing. Session replay, automatic screen/touch capture, lifecycle capture, feature-flag fetching and person profiles are disabled. No email, household name, allergens, pantry names, recipe names, photo paths, locations or chat text are sent. Anonymous analytics identity resets on sign-out. Client development builds do not send analytics/errors.

Sentry retains stack locations and operation tags while removing request data, user metadata, breadcrumbs, arbitrary context and raw exception values. Server monitoring also removes local variable captures and disables request-body collection. It captures unhandled FastAPI failures and explicitly handled scan and assistant failures. Error reporting must never cause the user operation itself to fail. Validate dashboard delivery and privacy using staging credentials before release.

## Recovery

Retain the previous signed build and known-good API revision. Roll the API back independently when contracts remain compatible. Database rollbacks require a reviewed forward migration; do not destructively reverse pantry data. Disable reminder scheduling during incident investigation if delivery state is uncertain, preserving the outbox. Retire affected recipes instead of silently weakening restrictions. EAS Update is not configured yet; never ship an OTA update that requires new native modules.
