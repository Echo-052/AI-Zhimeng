from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    dify_base_url: str = "http://localhost/v1"
    dify_api_key: str = ""
    # Comma-separated exact hostnames for Dify object storage/CDN, when used.
    dify_file_hosts: str = ""
    dify_timeout_seconds: float = 180
    database_url: str = f"sqlite:///{(ROOT / 'storage/database/ai_zhimeng.db').as_posix()}"
    storage_dir: str = str(ROOT / "storage/designs")
    frontend_origin: str = "http://localhost:5173"
    model_config = SettingsConfigDict(env_file=str(ROOT / "backend/.env"), env_file_encoding="utf-8", extra="ignore")


settings = Settings()
