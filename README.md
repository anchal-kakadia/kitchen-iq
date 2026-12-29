# KitchenIQ

[![Release CI](https://github.com/anchal-kakadia/kitchen-iq/actions/workflows/ci.yml/badge.svg?branch=release%2Fv0.1.0)](https://github.com/anchal-kakadia/kitchen-iq/actions/workflows/ci.yml?query=branch%3Arelease%2Fv0.1.0) [![184 checks passed](https://img.shields.io/badge/checks-184_passing-18794e)](#tests-and-coverage) [![Python service line coverage 82.0%](https://img.shields.io/badge/service_coverage-82.0%25-18794e)](#tests-and-coverage) [![Mobile line coverage 81.9%](https://img.shields.io/badge/mobile_coverage-81.9%25-18794e)](#tests-and-coverage) [![MIT license](https://img.shields.io/badge/license-MIT-525866)](https://github.com/anchal-kakadia/kitchen-iq/blob/main/LICENSE)

[![React Native](https://img.shields.io/badge/React_Native-17475e?logo=react&logoColor=white)](#architecture) [![Expo](https://img.shields.io/badge/Expo-222834?logo=expo&logoColor=white)](#architecture) [![TypeScript](https://img.shields.io/badge/TypeScript-2867a6?logo=typescript&logoColor=white)](#architecture) [![Python](https://img.shields.io/badge/Python-315e81?logo=python&logoColor=white)](#architecture) [![FastAPI](https://img.shields.io/badge/FastAPI-00796d?logo=fastapi&logoColor=white)](#architecture) [![Supabase](https://img.shields.io/badge/Supabase-176648?logo=supabase&logoColor=white)](#architecture) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-336791?logo=postgresql&logoColor=white)](#architecture)

KitchenIQ is an iOS pantry and meal-planning app. It uses computer vision and OCR to turn grocery photos into editable inventory records. Households can track expiry dates, plan meals around available ingredients and add missing items to a shopping list.

**[Browse the app and backend](https://github.com/anchal-kakadia/kitchen-iq/tree/release/v0.1.0)** · [Scan API](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/kitchen_iq/main.py#L110) · [Database tests](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/supabase/tests/database.mjs#L90) · [Local setup](#local-setup)

> **In development.** The implementation is on `release/v0.1.0`. Real-device scan accuracy, push delivery and production behavior still need verification.

## Architecture

| Layer | Implementation |
| --- | --- |
| [Mobile app](https://github.com/anchal-kakadia/kitchen-iq/tree/release/v0.1.0/src/features) | React Native, Expo and TypeScript handle camera input, scan review, pantry edits and weekly plans. |
| [Vision service](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/kitchen_iq/vision.py) | Python and FastAPI prepare images with Pillow and use OpenAI vision to identify products, quantities and legible dates. |
| [Data and storage](https://github.com/anchal-kakadia/kitchen-iq/tree/release/v0.1.0/supabase/migrations) | Supabase Auth, private image storage and PostgreSQL row-level security restrict access by household. |
| [Meal planning](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/kitchen_iq/meals.py) | A deterministic ranking function filters recipes by dietary restrictions, checks quantities and gives extra weight to ingredients expiring within three days. |

## From photo to inventory

~~~mermaid
flowchart TD
    A["Grocery photo in private storage"] --> B["FastAPI verifies access and prepares the image"]
    B --> C["Vision model extracts items and label text"]
    C --> D{"Image and confidence checks"}
    D -->|Retake suggested| A
    D -->|Draft| E["User edits and confirms items"]
    E --> F{"Lock scan row in PostgreSQL"}
    F -->|First confirmation| G["Save the entire batch"]
    F -->|Retry| H["Return the previous result"]
~~~

**Model output stays editable.** [Pydantic validation](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/kitchen_iq/schemas.py) distinguishes printed dates from estimates. An inferred date requires a storage assumption. The service flags items below 80% model confidence for review and recommends a retake when no item reaches 50% or the image quality is poor. These are review thresholds, not measured accuracy rates.

**A retry cannot duplicate a confirmed scan.** If a phone loses its connection after saving, a repeated request for the same scan returns the original result. The [confirmation function](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/supabase/migrations/20261024010000_grocery_scans.sql#L114) locks the scan row and writes the batch in one transaction. An invalid item rolls back the entire batch.

**AI suggestions require approval.** The [assistant](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/kitchen_iq/assistant.py) can propose pantry or meal-plan changes. Database checks reject expired proposals and stale pantry snapshots. [Expiry reminders](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/docs/engineering/reminder-operations.md) are opt-in.

## Tests and coverage

[Release CI](https://github.com/anchal-kakadia/kitchen-iq/actions/workflows/ci.yml?query=branch%3Arelease%2Fv0.1.0) updates automatically. The check counts and coverage badges are a local snapshot of the v0.1.0 test suite on December 28, 2026.

| Suite | Passed | Line coverage | Scope |
| --- | ---: | ---: | --- |
| [FastAPI service](https://github.com/anchal-kakadia/kitchen-iq/tree/release/v0.1.0/service/tests) | 65 | 82.0% | 668 of 815 executable lines in `service/kitchen_iq` |
| [Mobile app](https://github.com/anchal-kakadia/kitchen-iq/tree/release/v0.1.0/__tests__) | 96 | 81.9% | 721 of 880 lines across all 37 TypeScript files in `src` |
| [PostgreSQL](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/supabase/tests/database.mjs) | 23 | Unmeasured | Migration, access policy and transaction checks in embedded PostgreSQL |

Mobile tests exercise scan retries, household preferences, reminder settings, meal planning and shopping-list edits. They simulate device APIs and network responses.

<details>
<summary>Reproduce the coverage measurements</summary>

After the [local setup](#local-setup) and [service setup](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/README.md), run these commands from the repository root.

```sh
npm run test:coverage -- --collectCoverageFrom='src/**/*.{ts,tsx}' --coverageReporters=text-summary
npm run test:database
service/.venv/bin/python -m pip install coverage==7.18.0
service/.venv/bin/python -m coverage run --source=service/kitchen_iq -m pytest service/tests -q
service/.venv/bin/python -m coverage report --precision=1
```

</details>

## Local setup

Use Node.js 22.13.1 and Python 3.12. From a fresh checkout, run the mobile and database checks first.

~~~sh
git clone --branch release/v0.1.0 https://github.com/anchal-kakadia/kitchen-iq.git
cd kitchen-iq
fnm use
npm ci
./scripts/setup-git-hooks.sh
npm run check
~~~

The checks run lint, TypeScript, Jest and embedded PostgreSQL tests. The [database suite](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/supabase/tests/database.mjs) simulates Supabase Auth and Storage. Live integration still requires a configured project.

1. Follow the [Supabase setup guide](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/docs/engineering/supabase-setup.md) and apply the migrations.
2. Follow the [FastAPI guide](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/service/README.md) to configure the service, run pytest and start the API. Keep model and service-role keys on the server.
3. Set the public Supabase configuration and `EXPO_PUBLIC_API_URL` in `.env.local`. Use an API address reachable from the phone.
4. Run `npm run start` and open the app in a compatible iOS development build.

[CI checks](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/.github/workflows/ci.yml) · [Contribution workflow](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/docs/engineering/git-workflow.md) · [Recipe review](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/docs/engineering/recipe-review.md) · [Release checklist](https://github.com/anchal-kakadia/kitchen-iq/blob/release/v0.1.0/docs/engineering/release-runbook.md)
