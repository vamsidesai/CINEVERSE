from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
SQLITE_DB_PATH = DATA_DIR / "cinema.db"
SEED_PATH = BASE_DIR / "seed_2026.json"
POSTER_SOURCES_PATH = BASE_DIR / "poster_sources.json"


def _load_env_file() -> None:
    for candidate in [BASE_DIR.parent / ".env", BASE_DIR / ".env"]:
        if candidate.exists():
            for line in candidate.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


_load_env_file()

DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
USE_POSTGRES = DATABASE_URL.startswith(("postgresql://", "postgres://"))
OWNER_EMAIL = os.environ.get("OWNER_EMAIL", "vamsidesai04@gmail.com").strip().lower()
OWNER_USERNAME = os.environ.get("OWNER_USERNAME", "Vamsi Krishna").strip()
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "").strip()

if not USE_POSTGRES:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
