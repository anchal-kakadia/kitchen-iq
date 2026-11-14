import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration

from .config import Settings


def scrub_event(event, hint):
    for key in ("user", "request", "extra", "breadcrumbs", "contexts", "logentry", "message"):
        event.pop(key, None)
    for exception in event.get("exception", {}).get("values", []):
        exception["value"] = "Service error (details redacted)"
        for frame in exception.get("stacktrace", {}).get("frames", []):
            frame.pop("vars", None)
    return event


def initialize_telemetry(settings: Settings):
    if not settings.sentry_dsn:
        return
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.environment,
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        traces_sample_rate=0,
        default_integrations=False,
        integrations=[StarletteIntegration(), FastApiIntegration()],
        before_send=scrub_event,
    )


def report_failure(operation: str, error: Exception):
    # No raw provider output, household details, images, or access tokens.
    with sentry_sdk.isolation_scope() as scope:
        scope.set_tag("operation", operation)
        sentry_sdk.capture_exception(error)
