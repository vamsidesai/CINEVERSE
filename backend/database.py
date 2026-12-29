from __future__ import annotations

import json
import uuid

from config import OWNER_EMAIL, OWNER_PASSWORD, OWNER_USERNAME, SEED_PATH, USE_POSTGRES
from migrations.runner import run_migrations
from models import get_conn, seed_defaults_for_user, upsert_visit
from security import hash_password


def init_db() -> None:
    """Create tables and idempotently migrate legacy personal rows to the owner UUID."""
    with get_conn() as conn:
        if USE_POSTGRES:
            col_info = conn.execute(
                """
                SELECT data_type FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id'
                """
            ).fetchone()
            if col_info and col_info["data_type"] != "uuid":
                conn.execute("DROP TABLE IF EXISTS sessions CASCADE;")
                conn.execute("DROP TABLE IF EXISTS users CASCADE;")

            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS users (
                  id UUID PRIMARY KEY,
                  username VARCHAR(120) NOT NULL,
                  email VARCHAR(255) UNIQUE NOT NULL,
                  password_hash VARCHAR(255) NOT NULL,
                  is_active BOOLEAN NOT NULL DEFAULT TRUE,
                  is_owner BOOLEAN NOT NULL DEFAULT FALSE,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS sessions (
                  token TEXT PRIMARY KEY,
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '30 days')
                );

                CREATE TABLE IF NOT EXISTS password_resets (
                  token TEXT PRIMARY KEY,
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  expires_at TIMESTAMPTZ NOT NULL,
                  used BOOLEAN NOT NULL DEFAULT FALSE,
                  created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS user_preferences (
                  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                  theme VARCHAR(64) DEFAULT 'editorial-gold',
                  default_city VARCHAR(120) DEFAULT 'Bengaluru',
                  default_platform VARCHAR(64) DEFAULT 'BookMyShow',
                  assumed_avg_mins INTEGER DEFAULT 145,
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS posters (
                  slug TEXT PRIMARY KEY,
                  movie_title TEXT NOT NULL,
                  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
                  image_blob BYTEA NOT NULL,
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS gmail_connections (
                  id UUID PRIMARY KEY,
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  gmail_email VARCHAR(255) NOT NULL,
                  encrypted_refresh_token TEXT NOT NULL,
                  scopes TEXT NOT NULL DEFAULT '',
                  last_synced_at TIMESTAMPTZ,
                  created_at TIMESTAMPTZ DEFAULT NOW(),
                  updated_at TIMESTAMPTZ DEFAULT NOW(),
                  UNIQUE (user_id, gmail_email)
                );

                CREATE TABLE IF NOT EXISTS oauth_states (
                  state TEXT PRIMARY KEY,
                  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  frontend_origin TEXT DEFAULT '',
                  expires_at TIMESTAMPTZ NOT NULL,
                  created_at TIMESTAMPTZ DEFAULT NOW()
                );
                """
            )

            owner_row = conn.execute("SELECT id FROM users WHERE is_owner = TRUE LIMIT 1").fetchone()
            if not owner_row:
                owner_row = conn.execute("SELECT id FROM users WHERE email = %s", (OWNER_EMAIL,)).fetchone()
            if owner_row:
                owner_id = str(owner_row["id"])
                conn.execute("UPDATE users SET is_owner = TRUE WHERE id = %s", (owner_id,))
            else:
                owner_id = str(uuid.uuid4())
                initial_hash = hash_password(OWNER_PASSWORD) if OWNER_PASSWORD else "PENDING_SETUP"
                conn.execute(
                    "INSERT INTO users (id, username, email, password_hash, is_active, is_owner) VALUES (%s, %s, %s, %s, TRUE, TRUE)",
                    (owner_id, OWNER_USERNAME, OWNER_EMAIL, initial_hash),
                )

            visits_exists = conn.execute("SELECT to_regclass('public.visits') IS NOT NULL AS exists").fetchone()["exists"]
            if not visits_exists:
                conn.execute(
                    """
                    CREATE TABLE visits (
                      id BIGINT NOT NULL,
                      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                      booking_id TEXT DEFAULT '',
                      movie_title TEXT NOT NULL,
                      theater_name TEXT NOT NULL,
                      raw_theater_name TEXT DEFAULT '',
                      theater_location TEXT DEFAULT '',
                      city TEXT DEFAULT 'Bengaluru',
                      booking_date TEXT DEFAULT '',
                      show_date TEXT NOT NULL,
                      show_time TEXT DEFAULT '',
                      hour_24 INTEGER,
                      platform TEXT DEFAULT 'BookMyShow',
                      ticket_count INTEGER DEFAULT 1,
                      total_ticket_amount DOUBLE PRECISION DEFAULT 0,
                      base_ticket_amount DOUBLE PRECISION,
                      per_person_ticket_amount DOUBLE PRECISION DEFAULT 0,
                      fb_amount DOUBLE PRECISION DEFAULT 0,
                      travel_amount DOUBLE PRECISION DEFAULT 0,
                      runtime_mins INTEGER,
                      rating INTEGER DEFAULT 0,
                      custom_poster TEXT DEFAULT '',
                      screen_format TEXT DEFAULT '2D',
                      format_tags TEXT DEFAULT '[]',
                      booking_status TEXT DEFAULT 'Confirmed',
                      source_account TEXT DEFAULT '',
                      verification_status TEXT DEFAULT 'Verified',
                      group_type TEXT DEFAULT 'Group',
                      re_release_year INTEGER,
                      language TEXT DEFAULT '',
                      seats TEXT DEFAULT '',
                      notes TEXT DEFAULT '',
                      created_at TIMESTAMPTZ DEFAULT NOW(),
                      updated_at TIMESTAMPTZ DEFAULT NOW(),
                      PRIMARY KEY (user_id, id)
                    );
                    """
                )
            else:
                has_visit_uid = conn.execute(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'visits' AND column_name = 'user_id'"
                ).fetchone()
                if not has_visit_uid:
                    conn.execute("ALTER TABLE visits ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;")
                    conn.execute("UPDATE visits SET user_id = %s WHERE user_id IS NULL;", (owner_id,))
                    conn.execute("ALTER TABLE visits ALTER COLUMN user_id SET NOT NULL;")
                    conn.execute("ALTER TABLE visits DROP CONSTRAINT IF EXISTS visits_pkey;")
                    conn.execute("ALTER TABLE visits ADD PRIMARY KEY (user_id, id);")

            conn.execute("CREATE INDEX IF NOT EXISTS idx_visits_user_date ON visits (user_id, show_date);")

            owner_visit_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits WHERE user_id = %s", (owner_id,)).fetchone()["cnt"]
            total_visit_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
            if owner_visit_cnt == 0 and total_visit_cnt == 0 and SEED_PATH.exists():
                for item in json.loads(SEED_PATH.read_text(encoding="utf-8")):
                    upsert_visit(conn, item, owner_id)

            settings_exists = conn.execute("SELECT to_regclass('public.settings') IS NOT NULL AS exists").fetchone()["exists"]
            if not settings_exists:
                conn.execute(
                    """
                    CREATE TABLE settings (
                      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                      key TEXT NOT NULL,
                      value TEXT NOT NULL,
                      PRIMARY KEY (user_id, key)
                    );
                    """
                )
            else:
                has_set_uid = conn.execute(
                    "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'user_id'"
                ).fetchone()
                if not has_set_uid:
                    conn.execute("ALTER TABLE settings ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;")
                    conn.execute("UPDATE settings SET user_id = %s WHERE user_id IS NULL;", (owner_id,))
                    conn.execute("ALTER TABLE settings ALTER COLUMN user_id SET NOT NULL;")
                    conn.execute("ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;")
                    conn.execute("ALTER TABLE settings ADD PRIMARY KEY (user_id, key);")

            seed_defaults_for_user(conn, owner_id, 145)
            run_migrations(conn)
        else:
            conn.executescript(
                """
                PRAGMA journal_mode = WAL;

                CREATE TABLE IF NOT EXISTS users (
                  id TEXT PRIMARY KEY,
                  username TEXT NOT NULL,
                  email TEXT UNIQUE NOT NULL,
                  password_hash TEXT NOT NULL,
                  is_active INTEGER NOT NULL DEFAULT 1,
                  is_owner INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT DEFAULT (datetime('now')),
                  updated_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS sessions (
                  token TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  created_at TEXT DEFAULT (datetime('now')),
                  expires_at TEXT
                );

                CREATE TABLE IF NOT EXISTS password_resets (
                  token TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  expires_at TEXT NOT NULL,
                  used INTEGER NOT NULL DEFAULT 0,
                  created_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS user_preferences (
                  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                  theme TEXT DEFAULT 'editorial-gold',
                  default_city TEXT DEFAULT 'Bengaluru',
                  default_platform TEXT DEFAULT 'BookMyShow',
                  assumed_avg_mins INTEGER DEFAULT 145,
                  updated_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS posters (
                  slug TEXT PRIMARY KEY,
                  movie_title TEXT NOT NULL,
                  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
                  image_blob BLOB NOT NULL,
                  updated_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS visits (
                  id INTEGER NOT NULL,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  booking_id TEXT,
                  movie_title TEXT NOT NULL,
                  theater_name TEXT NOT NULL,
                  raw_theater_name TEXT,
                  theater_location TEXT,
                  city TEXT,
                  booking_date TEXT,
                  show_date TEXT NOT NULL,
                  show_time TEXT,
                  hour_24 INTEGER,
                  platform TEXT,
                  ticket_count INTEGER DEFAULT 1,
                  total_ticket_amount REAL DEFAULT 0,
                  base_ticket_amount REAL,
                  per_person_ticket_amount REAL DEFAULT 0,
                  fb_amount REAL DEFAULT 0,
                  travel_amount REAL DEFAULT 0,
                  runtime_mins INTEGER,
                  rating INTEGER DEFAULT 0,
                  custom_poster TEXT DEFAULT '',
                  screen_format TEXT,
                  format_tags TEXT DEFAULT '[]',
                  booking_status TEXT DEFAULT 'Confirmed',
                  source_account TEXT,
                  verification_status TEXT DEFAULT 'Verified',
                  group_type TEXT DEFAULT 'Group',
                  re_release_year INTEGER,
                  language TEXT,
                  seats TEXT,
                  notes TEXT DEFAULT '',
                  created_at TEXT DEFAULT (datetime('now')),
                  updated_at TEXT DEFAULT (datetime('now')),
                  PRIMARY KEY (user_id, id)
                );

                CREATE TABLE IF NOT EXISTS settings (
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  key TEXT NOT NULL,
                  value TEXT NOT NULL,
                  PRIMARY KEY (user_id, key)
                );

                CREATE TABLE IF NOT EXISTS gmail_connections (
                  id TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  gmail_email TEXT NOT NULL,
                  encrypted_refresh_token TEXT NOT NULL,
                  scopes TEXT NOT NULL DEFAULT '',
                  last_synced_at TEXT,
                  created_at TEXT DEFAULT (datetime('now')),
                  updated_at TEXT DEFAULT (datetime('now')),
                  UNIQUE (user_id, gmail_email)
                );

                CREATE TABLE IF NOT EXISTS oauth_states (
                  state TEXT PRIMARY KEY,
                  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  frontend_origin TEXT DEFAULT '',
                  expires_at TEXT NOT NULL,
                  created_at TEXT DEFAULT (datetime('now'))
                );
                """
            )
            owner_row = conn.execute("SELECT id FROM users WHERE is_owner = 1 LIMIT 1").fetchone()
            if owner_row:
                owner_id = owner_row["id"]
            else:
                owner_id = str(uuid.uuid4())
                initial_hash = hash_password(OWNER_PASSWORD) if OWNER_PASSWORD else "PENDING_SETUP"
                conn.execute(
                    "INSERT INTO users (id, username, email, password_hash, is_active, is_owner) VALUES (?, ?, ?, ?, 1, 1)",
                    (owner_id, OWNER_USERNAME, OWNER_EMAIL, initial_hash),
                )
            cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
            if cnt == 0 and SEED_PATH.exists():
                for item in json.loads(SEED_PATH.read_text(encoding="utf-8")):
                    upsert_visit(conn, item, owner_id)
            seed_defaults_for_user(conn, owner_id, 145)
            run_migrations(conn)
