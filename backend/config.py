from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SQLITE_DB_PATH = DATA_DIR / "cinema.db"
SEED_PATH = BASE_DIR / "seed_2026.json"
POSTER_SOURCES_PATH = BASE_DIR / "poster_sources.json"


def _load_env_file(override: bool = False) -> None:
    for candidate in [BASE_DIR.parent / ".env", BASE_DIR / ".env"]:
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                val = v.strip().strip('"').strip("'")
                if override:
                    os.environ[k.strip()] = val
                else:
                    os.environ.setdefault(k.strip(), val)


_load_env_file()

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgresql://", "postgres://"))
OWNER_EMAIL = os.environ.get("OWNER_EMAIL", "vamsidesai04@gmail.com").strip().lower()
OWNER_USERNAME = os.environ.get("OWNER_USERNAME", "Vamsi Krishna").strip()
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "").strip()

GOOGLE_CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
GOOGLE_REDIRECT_URI = os.environ.get(
    "GOOGLE_REDIRECT_URI",
    "http://localhost:5175/api/sync/gmail/callback",
).strip()
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5175").strip()


def get_google_oauth_config() -> tuple[str, str, str]:
    """Read current Google OAuth credentials cleanly, picking up live .env edits."""
    _load_env_file(override=True)
    cid = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    csec = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    redir = os.environ.get(
        "GOOGLE_REDIRECT_URI",
        "http://localhost:5175/api/sync/gmail/callback",
    ).strip()
    return cid, csec, redir
TOKEN_ENCRYPTION_KEY = (
    os.environ.get("TOKEN_ENCRYPTION_KEY", "").strip()
    or os.environ.get("SESSION_SECRET", "").strip()
    or f"{DATABASE_URL or SQLITE_DB_PATH}::cineverse-token-key-v1"
)
TESSERACT_CMD = os.environ.get("TESSERACT_CMD", "").strip()

# Forwarding, Inbound Webhook, Queue & Worker Configuration
FORWARDING_BASE_EMAIL = os.environ.get("FORWARDING_BASE_EMAIL", "ticketscineverse@gmail.com").strip().lower()
INBOUND_PROVIDER = os.environ.get("INBOUND_PROVIDER", "signed_webhook").strip().lower()
INBOUND_WEBHOOK_SECRET = os.environ.get("INBOUND_WEBHOOK_SECRET", "").strip()
MAILGUN_WEBHOOK_SIGNING_KEY = os.environ.get("MAILGUN_WEBHOOK_SIGNING_KEY", "").strip()
POSTMARK_WEBHOOK_TOKEN = os.environ.get("POSTMARK_WEBHOOK_TOKEN", "").strip()

INBOUND_MAX_PAYLOAD_BYTES = int(os.environ.get("INBOUND_MAX_PAYLOAD_BYTES", str(10 * 1024 * 1024)))
INBOUND_MAX_ATTACHMENT_BYTES = int(os.environ.get("INBOUND_MAX_ATTACHMENT_BYTES", str(5 * 1024 * 1024)))
INBOUND_MAX_ATTACHMENTS = int(os.environ.get("INBOUND_MAX_ATTACHMENTS", "5"))
INBOUND_RATE_LIMIT_PER_MIN = int(os.environ.get("INBOUND_RATE_LIMIT_PER_MIN", "60"))

QUEUE_MAX_PENDING_JOBS = int(os.environ.get("QUEUE_MAX_PENDING_JOBS", "500"))
WORKER_CONCURRENCY = int(os.environ.get("WORKER_CONCURRENCY", "3"))
WORKER_POLL_SECONDS = float(os.environ.get("WORKER_POLL_SECONDS", "1.5"))
WORKER_LOCK_TIMEOUT_SECONDS = int(os.environ.get("WORKER_LOCK_TIMEOUT_SECONDS", "300"))
MAX_JOB_ATTEMPTS = int(os.environ.get("MAX_JOB_ATTEMPTS", "4"))
RETRY_BASE_DELAY_SECONDS = int(os.environ.get("RETRY_BASE_DELAY_SECONDS", "5"))
RAW_EMAIL_RETENTION_HOURS = int(os.environ.get("RAW_EMAIL_RETENTION_HOURS", "24"))
DB_POOL_SIZE = int(os.environ.get("DB_POOL_SIZE", "10"))

INBOUND_IMAP_HOST = os.environ.get("INBOUND_IMAP_HOST", "imap.gmail.com").strip()
INBOUND_IMAP_PORT = int(os.environ.get("INBOUND_IMAP_PORT", "993"))
INBOUND_IMAP_USER = os.environ.get("INBOUND_IMAP_USER", "").strip().lower()
INBOUND_IMAP_PASSWORD = os.environ.get("INBOUND_IMAP_PASSWORD", "").strip()
TMDB_API_KEY = os.environ.get("TMDB_API_KEY", "").strip()

if not USE_POSTGRES:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
