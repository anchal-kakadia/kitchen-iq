# KitchenIQ AI service

The FastAPI service verifies the Supabase bearer token, reads images through that user's Storage policy, prepares the image, and calls a vision model with a strict Pydantic output schema. It never writes pantry items during analysis. The mobile confirmation action invokes a transactional, idempotent database function.

## Development

Use Python 3.12. From the repository root:

```sh
python3.12 -m venv service/.venv
service/.venv/bin/pip install -c service/requirements.lock -e 'service[test]'
service/.venv/bin/ruff check service
service/.venv/bin/ruff format --check service
service/.venv/bin/pytest service/tests -q
```

Copy `service/.env.example` to `service/.env` and configure it locally. Run from `service/` so settings find that file:

```sh
.venv/bin/uvicorn kitchen_iq.main:app --reload
```

`VISION_MODEL` must be an available vision-capable model supporting the Responses structured-output API. No model is assumed to be validated for groceries until it passes the private evaluation. AI and service-role keys belong only in server environment configuration. The mobile build receives only `EXPO_PUBLIC_API_URL` plus the Supabase publishable configuration.

Apply every migration in `supabase/migrations/` before connecting the service. The service fails startup if required configuration is missing. Deploy `service/Dockerfile` with `service/` as the build context. The container runs as an unprivileged user and honors the hosting platform's `PORT`. Image analysis can take up to two minutes; configure the ingress timeout accordingly.

## Boundaries and recovery

- Authenticated endpoints: `POST /v1/scans`, `GET /v1/scans/{id}`, `DELETE /v1/scans/{id}/image`.
- `POST /v1/evals/scans` also requires `X-Evaluation-Token`, matching `EVALUATION_TOKEN`. It is disabled when no secret is configured. The caller still needs access to the image's household.
- Upload paths are immutable UUIDs within the household folder. The server constructs the Storage URL; it does not fetch caller-supplied URLs.
- A scan task has at most three photo attempts. Household intake is limited to 20 new scans per hour. Each photo allows at most three service analysis attempts; an exclusive, expiring lease prevents concurrent claims.
- The stored result includes schema and model versions; candidates retain confidence and original suggestions. The review UI can edit or exclude every candidate, add manual candidates, and retry failed operations without discarding its draft.
- Failed analysis leaves the image available for recovery. Confirmation is idempotent, including when the first success response is lost. Only a user confirmation inserts pantry rows, and invalid batches roll back atomically.

## Model spend guardrails

Every paid model call goes through `kitchen_iq/guardrails.py`. Model calls make no automatic retries.

- **Pause on failure.** With the default `MODEL_PAUSE_AFTER_FAILURES=1`, any failed model call pauses every later scan, assistant and evaluation call. Authentication, permission, exhausted quota, unknown model and rejected-request failures always pause, whatever the setting, because retrying cannot fix them. While paused, the API answers `503` without calling the model or using up a photo attempt. Set `MODEL_PAUSE_SECONDS` above 0 to let other failures lift on their own.
- **Daily cap.** `claim_model_call` in the database counts calls per UTC day across all API instances. Past `MODEL_DAILY_CALL_LIMIT` the API answers `429`. The command-line evaluation runner is bounded by its 30–50 photo manifest instead.
- **Call log.** Each call appends one JSON line to `MODEL_CALL_LOG_PATH` (gitignored `logs/` by default). Failed and blocked calls also print to the service console. Lines record the event (`ok`, `failed`, `blocked`, `reset`, `resumed`), operation, model, latency, token usage and OpenAI's `request_id`. Failures also record `failure_kind`, `likely_cause`, HTTP status, error code and the provider's message, with API keys redacted. Images, user messages and model answers are never logged.

| `likely_cause` | `failure_kind` values | Where to look |
| --- | --- | --- |
| `network_or_provider` | `timeout` | Your connection or OpenAI being slow; compare `latency_ms` with the 60 s (scan) / 30 s (assistant) timeout |
| `network` | `connection` | Your internet or DNS |
| `provider` | `provider_error`, `rate_limited` | OpenAI's status page; not our code |
| `account` | `authentication`, `permission`, `quota_exhausted` | API key, project access or credit balance |
| `configuration` | `model_not_found` | `VISION_MODEL` / `ASSISTANT_MODEL` spelling and access |
| `our_request` | `bad_request` | Our request or schema; read `provider_message` |
| `model_output` | `invalid_output`, `incomplete_output` | The model's answer did not fit the schema or hit `max_output_tokens` |

Read the latest entries from `service/`:

```sh
tail -n 20 logs/model-calls.jsonl
```

**Rerun after a pause.** Fix the cause, then reset. Restarting the service also resets the pause, and `--reload` restarts on code changes. With `ADMIN_TOKEN` set:

```sh
curl -s -H "X-Admin-Token: $ADMIN_TOKEN" http://localhost:8000/internal/model-guard
curl -s -X POST -H "X-Admin-Token: $ADMIN_TOKEN" http://localhost:8000/internal/model-guard/reset
```

Then retry in the app: a failed scan keeps its photo and can be analyzed again, and the assistant sends a retry as a new request. An evaluation run stops at its first failure. Rerun it with `--resume` to skip cases already in the report.

The pause state lives in each API process. With several instances, each one pauses on its own failures; the daily cap is shared.

## Image retention

Schedule `python -m kitchen_iq.cleanup` **hourly** using the hosting platform's scheduled job service, with the Supabase URL and service-role key. This is required before release. It deletes failed/orphan remote photos older than one hour and unconfirmed review photos older than 24 hours through the Storage API. Successfully confirmed photos are normally deleted immediately by the app; the job catches interrupted cleanup. The mobile recovery copy remains until the draft is discarded or confirmed.

## Private evaluation

Prepare 30–50 consented grocery photos outside version control. The manifest is a JSON array with `id`, relative `file`, `quality` (`acceptable`, `blurry`, `poor_lighting`, `obstructed`, or `ambiguous`), and `items` (canonical item names). Include mixed groceries, obscure labels, blur, occlusion and poor lighting. Do not substitute generated images or mocked model responses for this release gate.

From `service/`, run:

```sh
.venv/bin/python -m kitchen_iq.evaluation /private/path/manifest.json /private/path/report.json
```

Add `--resume` to continue a run that stopped on a failure without paying again for finished cases.

The report records model version, quality correctness, latency, candidate count, exact normalized name precision/recall and false positives/negatives. It saves incremental results. Review synonym disagreements and user correction rates separately; exact name matching is not a complete recognition-quality measure. No private images or labels are bundled with this repository.

## Verification status

Service tests mock remote Supabase and model calls. `npm run test:database` runs the actual SQL migrations and RLS/confirmation tests in embedded PostgreSQL with stand-ins for Supabase-owned schemas. Neither test suite proves the external Auth/Storage deployment, real recognition accuracy, image retention schedule, or iPhone behavior. Those remain release gates.

## Assistant

`POST /v1/assistant/messages` requires a user bearer token and accepts a unique `request_id`, `message`, calendar `date`, and `meal_slot`; rejected recipe/plan identifiers support the meal-replacement handoff. `ASSISTANT_MODEL` is required at startup. The model only selects an allowlisted structured intent. Household data is read with the caller's JWT; no model-chosen household or URL is accepted. User messages are sent to the model with `store=False`; the model does not receive member names or free-form household profiles.

Read results and explanations come from application data. Proposed consumption, shopping additions and recipe replacements are saved with a 15-minute expiry. The API never invokes confirmation. Mobile confirmation calls a separate authenticated RPC, which rejects stale item snapshots, stale plan revisions, changed restrictions and unavailable recipes. Confirmed retries are idempotent. Requests are limited to 30 per household per hour, and completed request IDs cache their immutable result.

Current limits: unsupported pantry edits require clarification; conversation requests are independent rather than model conversation-history sessions; live store lookup is not configured. Live prompt-injection/refusal evaluations, live response-contract validation and store integration remain release work. Chat clearing/dismissal and age-bounded retention are implemented; the retention job still needs deployment. See `docs/engineering/assistant-data.md`. The current deterministic tests do not establish model routing quality.
