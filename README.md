# KitchenIQ

KitchenIQ is an iOS-first mobile app for turning grocery shopping into an organized pantry, reducing food waste, and making meal decisions easier.

## Current Status

V1 implementation is in progress through the Sprint 5 roadmap. The app now implements email/password authentication, session restoration, a persisted household survey, and household-scoped pantry add/edit/consume/delete operations with expiry filters. These flows require a configured Supabase project and the migrations below. Camera/gallery intake, private scan drafts, FastAPI analysis, and explicit batch confirmation are implemented locally. Opt-in expiry reminders, device registration, a Supabase Edge delivery worker and receipt tracking are implemented locally. Meal planning, assistant, and release observability are still pending. Real scan accuracy, push delivery and deployed behavior remain unverified. See [reminder operations](docs/engineering/reminder-operations.md) for the scheduler and device-test gates. See [implementation status](planning/implementation-status.md) for the release gates and verification evidence.

## Local Setup

### Prerequisites

- Node.js 22.13.1, managed with `fnm`
- Expo Go installed on an iPhone

Activate the pinned Node version, then install dependencies:

```bash
fnm use
npm ci
./scripts/setup-git-hooks.sh
```

## Run on an iPhone

Start the Expo development server:

```bash
npm run start
```

With the iPhone and Mac on the same Wi-Fi network, open Expo Go and scan the QR code shown in the terminal. If the phone cannot connect over the local network, restart with `npx expo start --tunnel`.

## Quality Checks

```bash
npm run lint
npm run typecheck
npm run test
npm run check
```

`npm run check` runs linting, TypeScript checks, the Jest suite, and embedded PostgreSQL migration/security tests. CI also checks the Python service and exports the iOS bundle. See [AI service setup](service/README.md) for its commands and environment requirements. GitHub Actions runs it for pushed feature and release branches and for pull requests.

## Supabase foundation

The project has a versioned migration and an environment template for Supabase. Follow [the Supabase setup guide](docs/engineering/supabase-setup.md) when you are ready to create or link the cloud project. Do not commit `.env.local` or any database password, service-role key, or secret key.

## Contribution Workflow

Read [the Git workflow](docs/engineering/git-workflow.md) before making a commit. Direct local commits are permitted only on `feature/*` branches and require project-owner approval.

Meal planning now includes a deterministic recommendation endpoint, household restriction filters, recipe details, weekly drafts with replacement/reordering, and explicitly confirmed shopping additions. The AI-assisted seed catalog is unpublished pending [recipe review](docs/engineering/recipe-review.md). See the [release runbook](docs/engineering/release-runbook.md) for EAS environments, observability configuration, and the gates that remain before deployment can be called verified.

For first-time account setup and free/low-cost options, follow the [cloud setup guide](docs/engineering/cloud-setup-guide.md).
