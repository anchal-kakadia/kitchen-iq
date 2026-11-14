from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    supabase_url: str = ""
    supabase_publishable_key: str = ""
    supabase_service_role_key: str = ""
    openai_api_key: str = ""
    vision_model: str = ""
    assistant_model: str = ""
    geoapify_api_key: str = ""
    evaluation_token: str = ""
    sentry_dsn: str = ""
    environment: str = "development"
    allowed_origins: list[str] = []
    max_image_bytes: int = 6 * 1024 * 1024
    # Model spend guardrails. Defaults are strict for development testing.
    model_pause_after_failures: int = 1
    model_pause_seconds: int = 0  # 0 = stay paused until a manual reset
    model_daily_call_limit: int = 200
    model_call_log_path: str = "logs/model-calls.jsonl"
    admin_token: str = ""  # enables /internal/model-guard; never put it in the mobile app

    def require_services(self):
        if not all(
            (
                self.supabase_url,
                self.supabase_publishable_key,
                self.supabase_service_role_key,
                self.openai_api_key,
                self.vision_model,
                self.assistant_model,
            )
        ):
            raise RuntimeError("Required service configuration is missing")


@lru_cache
def get_settings() -> Settings:
    return Settings()
