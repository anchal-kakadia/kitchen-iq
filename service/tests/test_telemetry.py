from kitchen_iq.telemetry import scrub_event


def test_sensitive_context_and_exception_locals_are_removed():
    event = {
        "request": {"headers": {"Authorization": "secret"}, "data": "private chat"},
        "user": {"email": "private"},
        "extra": {"allergens": ["Milk"]},
        "breadcrumbs": ["private"],
        "exception": {
            "values": [
                {
                    "value": "private provider response",
                    "stacktrace": {
                        "frames": [{"filename": "app.py", "lineno": 5, "vars": {"token": "secret"}}]
                    },
                }
            ]
        },
    }
    result = scrub_event(event, {})
    assert "secret" not in str(result)
    assert "private" not in str(result)
    assert result["exception"]["values"][0]["stacktrace"]["frames"][0]["filename"] == "app.py"
