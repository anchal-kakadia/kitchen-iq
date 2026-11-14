# KitchenIQ: low-cost cloud setup

Prepared October 26, 2026. Prices below are USD before tax and usage overages; confirm the linked pricing pages when signing up. This guide is tailored to the files already in this repository. Creating accounts and setting configuration does not mean the app is deployed or verified.

## Start here

**Recommended first setup:** Expo Free + Supabase Free + Render Free + Sentry Developer + PostHog Free. Add a small, monitored model-API budget. Use this for a private staging environment. Keep production separate when you are ready to launch.

Do not buy Vercel, a second database, a Redis service, or a recipe CMS for V1. There is no required Next.js admin deployment in the V1 specification. The mobile app talks to Supabase and the Python API directly.

| Service | Start with | Cost or limit to know | Why it is needed |
| --- | --- | --- | --- |
| Expo/EAS | Free | 15 iOS and 15 Android builds/month, low-priority queue; Starter is $19/month plus excess usage | Builds and distributes the Expo app. [Pricing](https://expo.dev/pricing) |
| Supabase | Free | Two active free projects; 500 MB database and 1 GB file storage per free project; inactivity can pause projects after a week | Auth, PostgreSQL/RLS, private photos, Edge Functions and reminders. [Pricing](https://supabase.com/pricing), [pausing](https://supabase.com/docs/guides/platform/free-project-pausing) |
| Render API hosting | Free web service | Sleeps after 15 minutes idle; cold start takes about a minute; 750 free instance-hours/workspace/month | Runs `service/` FastAPI. Suitable for staging, not a dependable production service. [Free service limits](https://render.com/docs/free) |
| Sentry | Developer | $0, one user; inspect the current included event quota in the dashboard, and do not confuse trial allowances with the permanent free plan | Mobile and server error monitoring. [Pricing](https://sentry.io/pricing/) |
| PostHog | Free | 1 million analytics events/month; no card required within free limits | Product analytics. Replay is disabled in this app. [Pricing](https://posthog.com/pricing) |
| Store search | Geoapify Free | 3,000 credits/day, up to 5 requests/second; attribution required | Optional nearby supermarkets. [Pricing](https://www.geoapify.com/pricing/) |
| Model API | Separate API project | Metered by model and input/output usage, including images; no free allowance assumed | Grocery recognition and assistant routing. [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) |
| Apple Developer Program | Enroll before signed distribution | $99/year, or local equivalent; some organizations qualify for a fee waiver | TestFlight/App Store distribution and the intended EAS iPhone signing workflow. [Membership](https://developer.apple.com/programs/) |
| Auth email | Resend Free with a verified sending domain | 3,000 emails/month, 100/day; domain registration is a separate possible cost | Signup verification and account emails for external testers. [Pricing](https://resend.com/pricing) |

**Budget scenarios (planning estimates, not quotes):**

- Private staging: $0 fixed monthly platform fees if within free quotas, plus model usage and any domain cost. A signed iPhone distribution path adds Apple membership. Free hosting delays may cause a scan retry.
- More reliable small pilot: an always-on Render service (check the current smallest paid instance, historically around $7/month), plus image-cleanup scheduling (Render has a $1/month minimum per cron service), model usage, and Apple membership. Supabase Free can still pause and lacks the production assurances of a paid plan.
- Production starting point: Supabase Pro starts at $25/month; add current API/cron pricing, model usage, and any paid monitoring/build allowance you actually need. This is not a promise of a fixed total. [Supabase pricing](https://supabase.com/pricing), [Render pricing](https://render.com/pricing), [cron billing](https://render.com/docs/cronjobs).

## 1. Create the staging accounts

Use accounts you own and enable their account security controls. Suggested names below are labels, not existing resources:

| Platform | Suggested resource |
| --- | --- |
| Supabase | `kitchen-iq-staging` |
| Expo | `kitchen-iq` in your personal account or organization |
| Render | `kitchen-iq-api-staging` |
| Sentry | `kitchen-iq-mobile` (React Native) and `kitchen-iq-api` (Python/FastAPI) |
| PostHog | `KitchenIQ staging` |
| OpenAI API | `KitchenIQ staging` |

Start with staging only. Later repeat the setup with distinct production data, keys, and destinations. A free plan's project/user limits may affect how you separate environments; avoid adding a paid organization accidentally.

## 2. Set up Supabase

1. Create a Free project near the intended users and API region. Save its database password in your password manager.
2. Record the project reference from its dashboard URL, the project URL, and its publishable key. These are different from the database password.
3. For the current Python gateway, retrieve the **legacy `service_role` JWT key** from the API-key settings. Keep it server-only. The gateway currently uses this key as both `apikey` and bearer token; do not substitute a new `sb_secret_...` key without adapting and testing that code path.
4. Keep the standard `public` schema available through the Data API. The migrations create the tables, private image bucket, policies, RPCs and draft recipe catalog.
5. After the code is reviewed and ready for staging, run from the repository root:

```bash
npx supabase login
npx supabase link --project-ref YOUR_STAGING_PROJECT_REF
npx supabase db push --dry-run
npx supabase db push
```

Confirm the linked project before applying changes. This repo already has `supabase/config.toml`; do not generate a second project layout. See [Supabase environment setup](https://supabase.com/docs/guides/deployment/managing-environments).

6. Enable email/password authentication. For a tiny internal test, Supabase's built-in email sender is limited to authorized team addresses and tight rate limits. **External testers need custom SMTP.** Do not disable email confirmation in production merely to bypass email delivery setup. [Supabase SMTP restrictions](https://supabase.com/docs/guides/auth/auth-smtp).
7. For a low-cost sender, verify a domain in Resend, then configure Supabase Auth SMTP: host `smtp.resend.com`, port `465`, username `resend`, password = the Resend API key, and a sender on your verified domain. Enter this key in Supabase, not the mobile environment. [Resend setup](https://resend.com/docs/send-with-supabase-smtp).
8. Test signup confirmation and subsequent password sign-in with two accounts. Configure a real, controlled confirmation landing URL; verify the current app's flow, rather than assuming a mobile deep link is implemented. OAuth and password-reset UI need separate verification if enabled later.

**Check:** both users get separate households; neither can read the other's pantry, preferences, photos, plans or assistant data. Recipe seeds intentionally stay drafts until [reviewed](recipe-review.md).

## 3. Set up the model API

Create an API project and a restricted server key in the provider dashboard. Configure billing explicitly and set usage alerts. Pick a small initial testing allocation you are comfortable spending; alerts are not necessarily hard spending caps.

The current integration uses OpenAI's Responses API and validated structured outputs. Choose an available vision-capable model for `VISION_MODEL` and a structured-output text model for `ASSISTANT_MODEL`. Verify both using small real requests, then run the private scan evaluation. Model availability and cost depend on the account; this guide does not invent a working model ID. [Structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), [pricing](https://developers.openai.com/api/docs/pricing).

The assistant endpoint and confirmation flow are implemented locally. `ASSISTANT_MODEL` is now a required server startup setting. Live model behavior and deployment remain unverified.

A different provider or local model is a possible future cost experiment, **not a drop-in supported replacement today**. It would need an adapter, schema compatibility tests, image evaluation and assistant policy tests. Manual pantry entry works without model inference, but removing inference would not meet the full V1 goal.

### Optional nearby-store search

Create a free [Geoapify project](https://myprojects.geoapify.com/) and save its API key as `GEOAPIFY_API_KEY` on the Python server only. Leave it unset to show an honest unavailable response. No mobile location permission is needed: the user enters a city/postal code and sees a disclosure before sending.

The adapter geocodes the entered location, asks for clarification on ambiguous matches, and lists up to five supermarkets within 5 km. It does not verify ingredient stock, prices or hours. Results display the retrieval time and required Geoapify/OpenStreetMap attribution links.

Each lookup makes at most two provider calls. The database limits this app to 1,200 lookup attempts/day and one start/second across API instances, with the existing per-user assistant limit also applied. Use a dedicated provider project and monitor its quota; other callers sharing the key are not covered by this database limit. Do not enable automatic paid upgrades for staging. Verify a real search, ambiguous location and provider failure after configuration; live requests have not been tested yet.

## 4. Create Sentry and PostHog projects

**Sentry:** choose the free Developer plan if its one-user/quota limits fit. Create the React Native project and copy its DSN. Create a Python project and copy its separate DSN. Record the organization slug and mobile project slug. Create a build integration/auth token with the permissions Sentry's Expo setup requires for release/source-map uploads. Save that token only in EAS secret storage. No wizard needs to rewrite this repo's integration; it already has Sentry configuration. [Expo/Sentry guide](https://docs.expo.dev/guides/using-sentry/).

**PostHog:** create a project in the desired region. Copy its **project API key**, not a personal administrative API key, and the ingest host shown by the project (`https://us.i.posthog.com` or the appropriate regional host). Keep session replay and automatic capture disabled. This app sends allowlisted product events with numeric counts and timings, without household names, food names, dietary notes or chat text. [React Native setup](https://posthog.com/docs/libraries/react-native).

**Check later:** a staging preview build must produce a redacted test error with readable stack traces in Sentry and an expected event in PostHog. Development builds deliberately do not send client telemetry. Merely entering a DSN is not evidence of monitoring delivery.

## 5. Deploy the Python API to Render

Create a Web Service connected to the private GitHub repository. Use the approved deployment branch according to [git-workflow.md](git-workflow.md); production deployment comes from `main`. The application is currently uncommitted, so the remote repository will not contain these changes until the project-owner commit/release workflow is completed.

Use these settings:

| Render field | Value |
| --- | --- |
| Language/runtime | Docker |
| Root directory | `service` |
| Dockerfile path | `./Dockerfile` relative to that root |
| Docker build context | `.` relative to that root |
| Instance | Free for first staging test; paid always-on for reliable operation |
| Health-check path | `/health` |
| Docker command | Leave default; the Dockerfile runs Uvicorn and honors `PORT` |
| Auto deploy | Disable initially; deploy reviewed revisions deliberately |

Set these **server environment variables** in Render:

| Variable | Value/source |
| --- | --- |
| `SUPABASE_URL` | Staging project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Staging publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Legacy service-role JWT, secret |
| `OPENAI_API_KEY` | Model-provider project key, secret |
| `VISION_MODEL` | Evaluated vision model ID |
| `ASSISTANT_MODEL` | Validated text model ID for assistant routing |
| `GEOAPIFY_API_KEY` | Optional Geoapify project key, server-only secret |
| `SENTRY_DSN` | Python project's DSN |
| `ENVIRONMENT` | `staging` |
| `ALLOWED_ORIGINS` | `[]` for native-only use; explicit web origins if a web client is later deployed |
| `EVALUATION_TOKEN` | Optional private evaluation-endpoint secret; leave unset to disable that endpoint |

No persistent disk or Render Postgres is required: photos and application records belong in Supabase. Record the generated HTTPS service URL as the mobile `EXPO_PUBLIC_API_URL`. The service must successfully start and return `{"status":"ok","schema_version":"1"}` from `/health`. Then test authenticated scan requests; health alone does not prove provider/storage access. [Render Docker setup](https://render.com/docs/docker).

**Photo cleanup:** the repo includes `python -m kitchen_iq.cleanup`. Schedule it hourly using a Render Cron Job built from the same `service` context and supplied the necessary server environment. This has a minimum charge. For a no-paid-cron staging test, run cleanup manually after each test session; unattended retention is then **not** verified. A free scheduled alternative would require implementation and validation; it is not already deployed. Never leave private test photos indefinitely because a free web service sleeps.

## 6. Link Expo and configure the mobile app

From the repository root:

```bash
npx eas-cli@latest login
npx eas-cli@latest init
```

Select/create the intended Expo project. This repository uses dynamic `app.config.ts`; if EAS cannot write the project ID automatically, put the returned ID in `EAS_PROJECT_ID`. Use a unique iOS bundle identifier you control, for example a reverse-domain identifier chosen for your app. Do not use the example as an already-registered ID.

For local work, copy `.env.example` to ignored `.env.local` and fill it in. For cloud builds, enter the following in the Expo project's **preview** environment (repeat for production with production values):

| Variable | Source | Visibility |
| --- | --- | --- |
| `EAS_PROJECT_ID` | Expo project UUID | Plain text; needed during local config resolution |
| `IOS_BUNDLE_IDENTIFIER` | Registered app identifier | Plain text |
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase URL | Public/plain text |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key | Public/plain text |
| `EXPO_PUBLIC_API_URL` | Render HTTPS URL | Public/plain text |
| `EXPO_PUBLIC_SENTRY_DSN` | Mobile Sentry DSN | Public/plain text |
| `EXPO_PUBLIC_POSTHOG_KEY` | PostHog project key | Public/plain text |
| `EXPO_PUBLIC_POSTHOG_HOST` | Regional ingest host | Public/plain text |
| `SENTRY_ORG` | Sentry organization slug | Plain text |
| `SENTRY_PROJECT` | Mobile Sentry project slug | Plain text |
| `SENTRY_AUTH_TOKEN` | Source-map upload integration token | Secret |

Anything prefixed `EXPO_PUBLIC_` ends up in the app binary. Never put database administrator credentials, model keys, SMTP credentials or scheduler secrets there. Public Supabase keys rely on RLS; they are not database administrator keys. [EAS environments](https://docs.expo.dev/eas/environment-variables/).

Preview and production profiles intentionally reject missing required configuration. Ensure `EAS_PROJECT_ID` and other non-secret config values are also available when EAS evaluates the dynamic config locally. Use EAS environment pull or the local ignored env file; do not copy server secrets into it.

After Apple enrollment and tests, register the test device through EAS and build:

```bash
npx eas-cli@latest device:create
npx eas-cli@latest build --platform ios --profile preview
```

Allow EAS to manage signing credentials when prompted. Install using the resulting build link on the registered iPhone. Later use the `production` profile and EAS Submit/TestFlight after the release checklist passes. Apple's free account can support limited local Xcode testing, but it is not a substitute for this project's TestFlight/distribution and push-validation release gate. [Apple membership](https://developer.apple.com/programs/).

## 7. Enable scheduled expiry reminders

Apply migrations first. Create a random private `REMINDER_JOB_SECRET` in Supabase Edge Function secrets. Set optional `EXPO_ACCESS_TOKEN` only if using Expo push access-token security. Do not override Supabase's built-in function environment variables.

Deploy from the repo root:

```bash
npx supabase functions deploy expiry-reminders --project-ref YOUR_STAGING_PROJECT_REF
```

In Supabase Vault, create `kitchen_iq_project_url` and `kitchen_iq_reminder_job_secret` (the latter must exactly match `REMINDER_JOB_SECRET`). Enable `pg_cron` and `pg_net`, then run `supabase/operations/schedule-reminders.sql` in the linked project's SQL editor. This schedules the job every 15 minutes. Also run `supabase/operations/schedule-assistant-retention.sql` to purge assistant records older than 30 days daily; see [assistant data retention](assistant-data.md).

Use an EAS development/preview build with APNs credentials, explicitly enable notifications in the app, and test delivery, receipts, duplicates, consumption cancellation and sign-out. Full steps are in [reminder-operations.md](reminder-operations.md). Do not claim push works because an Expo Go screen renders.

## Alternatives and when they make sense

| Alternative | Tradeoff for KitchenIQ |
| --- | --- |
| Railway instead of Render | Docker/FastAPI can fit. Free provides $1 monthly credit; Hobby costs $5/month including $5 usage, with additional usage billed. Compare measured usage, not just the subscription. Configure the same backend variables and a real hourly cleanup schedule. [Railway plans](https://docs.railway.com/pricing/plans) |
| Local Supabase and local API | Useful for development without monthly hosting bills; requires local tooling and a reachable HTTPS API for phone testing. Does not provide an online release. |
| PostHog error tracking instead of Sentry | PostHog lists a free exception allowance, but this would require changing the current monitoring implementation and the explicit Sentry requirement. Keeping both free tiers avoids that migration now. [PostHog pricing](https://posthog.com/pricing) |
| Self-hosting all services | More administration, backups, patching and uptime work. A VPS is not automatically cheaper once operational effort is included. No self-hosted deployment is configured here. |
| Another free AI provider/local model | Requires a tested integration and equivalent vision/structured-output quality. Free promotional credits are not a dependable production cost model. |

## What to send back after setup

Send **non-secret identifiers only**: Expo project name/ID, Supabase project reference, Render URL, Sentry organization/project names, PostHog region, and whether Apple enrollment and a test iPhone are ready. Say where secrets have been configured; do not paste them into chat.

Account setup can proceed while implementation continues. Before any release, assistant live evaluation, recipe review, dependency audit, real photo evaluation, cloud/RLS tests, monitoring delivery and iPhone tests still need to pass. Use [release-runbook.md](release-runbook.md) as the final verification checklist.
