"""Spend guardrails for paid model calls.

Every call is written to a local JSON-lines log, with no images, user text or keys, so a
failure can be traced to its cause. A failure pauses all model calls: account and request
failures always do, and other failures do once the configured threshold is reached. While
paused, no money is spent until someone resets the guard.
"""

import json
import logging
import re
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import TypeVar

import openai

from .config import Settings

logger = logging.getLogger("kitchen_iq.model_calls")
T = TypeVar("T")

# These fail the same way on every retry, so they always pause until a manual reset.
ALWAYS_PAUSE = {"quota_exhausted", "authentication", "permission", "model_not_found", "bad_request"}
_SECRET = re.compile(r"(sk-[A-Za-z0-9_\-*]{4})[A-Za-z0-9_\-*]+")


class ModelCallsPaused(Exception):
    def __init__(self, failure_kind: str):
        super().__init__(f"Model calls are paused after a {failure_kind} failure")
        self.failure_kind = failure_kind


def classify(exc: Exception) -> tuple[str, str]:
    """Return (failure_kind, likely_cause). likely_cause says where to look first."""
    # APITimeoutError subclasses APIConnectionError, so it must be checked first.
    if isinstance(exc, openai.APITimeoutError):
        return "timeout", "network_or_provider"
    if isinstance(exc, openai.APIConnectionError):
        return "connection", "network"
    if isinstance(exc, openai.APIStatusError):
        status = exc.status_code
        if status == 429 and exc.code == "insufficient_quota":
            return "quota_exhausted", "account"
        if status == 401:
            return "authentication", "account"
        if status == 403:
            return "permission", "account"
        if status == 404:
            return "model_not_found", "configuration"
        if status in (400, 422):
            return "bad_request", "our_request"
        if status == 429:
            return "rate_limited", "provider"
        if status >= 500:
            return "provider_error", "provider"
        return f"http_{status}", "unknown"
    if isinstance(exc, (openai.LengthFinishReasonError, openai.ContentFilterFinishReasonError)):
        return "incomplete_output", "model_output"
    return "invalid_output", "model_output"


class ModelGuard:
    def __init__(
        self,
        pause_after_failures: int = 1,
        pause_seconds: int = 0,
        log_path: str = "",
        clock: Callable[[], float] = time.monotonic,
    ):
        self.pause_after_failures = max(1, pause_after_failures)
        self.pause_seconds = max(0, pause_seconds)
        self.log_path = Path(log_path) if log_path else None
        self.clock = clock
        self.consecutive_failures = 0
        self.pause: dict | None = None
        self._resume_at: float | None = None

    @classmethod
    def from_settings(cls, settings: Settings) -> "ModelGuard":
        return cls(
            settings.model_pause_after_failures, settings.model_pause_seconds, settings.model_call_log_path
        )

    def status(self) -> dict:
        self._expire_pause()
        if self.pause is None:
            return {"state": "ok", "consecutive_failures": self.consecutive_failures}
        remaining = None if self._resume_at is None else max(0, round(self._resume_at - self.clock()))
        return {"state": "paused", **self.pause, "resumes_in_seconds": remaining}

    def check(self):
        self._expire_pause()
        if self.pause is not None:
            raise ModelCallsPaused(self.pause["failure_kind"])

    def reset(self) -> dict:
        previous = self.pause
        self.pause, self._resume_at, self.consecutive_failures = None, None, 0
        self._write({"event": "reset", "previous_pause": previous})
        return self.status()

    async def call(self, operation: str, model: str, request: Callable[[], Awaitable[T]]) -> T:
        try:
            self.check()
        except ModelCallsPaused as exc:
            self._write(
                {"event": "blocked", "operation": operation, "model": model, "paused_by": exc.failure_kind}
            )
            raise
        start = self.clock()
        try:
            response = await request()
        except Exception as exc:
            self._record_failure(operation, model, exc, start)
            raise
        self.consecutive_failures = 0
        usage = getattr(response, "usage", None)
        details = getattr(usage, "output_tokens_details", None)
        self._write(
            {
                "event": "ok",
                "operation": operation,
                "model": model,
                "latency_ms": self._elapsed(start),
                "request_id": getattr(response, "_request_id", None),
                "input_tokens": getattr(usage, "input_tokens", None),
                "output_tokens": getattr(usage, "output_tokens", None),
                "reasoning_tokens": getattr(details, "reasoning_tokens", None),
            }
        )
        return response

    def _record_failure(self, operation: str, model: str, exc: Exception, start: float):
        kind, cause = classify(exc)
        self.consecutive_failures += 1
        paused = kind in ALWAYS_PAUSE or self.consecutive_failures >= self.pause_after_failures
        record = {
            "event": "failed",
            "operation": operation,
            "model": model,
            "latency_ms": self._elapsed(start),
            "failure_kind": kind,
            "likely_cause": cause,
            "error_type": type(exc).__name__,
            "http_status": getattr(exc, "status_code", None),
            "error_code": getattr(exc, "code", None),
            "request_id": getattr(exc, "request_id", None),
            "consecutive_failures": self.consecutive_failures,
            "paused": paused,
        }
        if isinstance(exc, openai.APIStatusError):
            # Provider messages explain bad requests; they never contain our images or user text.
            record["provider_message"] = _SECRET.sub(r"\1…", str(exc.message))[:500]
        if paused:
            timed = kind not in ALWAYS_PAUSE and self.pause_seconds > 0
            self._resume_at = self.clock() + self.pause_seconds if timed else None
            self.pause = {
                "failure_kind": kind,
                "likely_cause": cause,
                "operation": operation,
                "request_id": record["request_id"],
                "paused_at": datetime.now(UTC).isoformat(),
                "resume": "automatic" if timed else "manual_reset",
            }
        self._write(record)

    def _expire_pause(self):
        if self.pause is not None and self._resume_at is not None and self.clock() >= self._resume_at:
            self.pause, self._resume_at, self.consecutive_failures = None, None, 0
            self._write({"event": "resumed"})

    def _elapsed(self, start: float) -> int:
        return round((self.clock() - start) * 1000)

    def _write(self, record: dict):
        line = json.dumps({"ts": datetime.now(UTC).isoformat(), **record})
        level = logging.WARNING if record["event"] in ("failed", "blocked") else logging.INFO
        logger.log(level, line)
        if self.log_path is None:
            return
        try:
            self.log_path.parent.mkdir(parents=True, exist_ok=True)
            with self.log_path.open("a") as handle:
                handle.write(line + "\n")
        except OSError:
            logger.warning("model_call_log_write_failed")
