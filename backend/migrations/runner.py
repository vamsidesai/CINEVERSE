from __future__ import annotations

from typing import Any

from config import USE_POSTGRES

MIGRATIONS: list[tuple[str, str, str]] = [
    (
        "001_email_forwarding_and_queue",
        # PostgreSQL DDL
        """
        CREATE TABLE IF NOT EXISTS forwarding_addresses (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          alias_token TEXT UNIQUE NOT NULL,
          token_hash TEXT UNIQUE NOT NULL,
          forwarding_email TEXT NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          last_received_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_forwarding_user_active ON forwarding_addresses (user_id, is_active);

        CREATE TABLE IF NOT EXISTS inbound_emails (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          forwarding_address_id TEXT REFERENCES forwarding_addresses(id) ON DELETE SET NULL,
          provider TEXT NOT NULL,
          provider_message_id TEXT NOT NULL,
          recipient_header TEXT NOT NULL,
          sender TEXT DEFAULT '',
          subject TEXT DEFAULT '',
          raw_text TEXT DEFAULT '',
          raw_html TEXT DEFAULT '',
          payload_sha256 TEXT NOT NULL,
          raw_purged_at TIMESTAMPTZ,
          received_at TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE (provider, provider_message_id),
          UNIQUE (user_id, payload_sha256)
        );
        CREATE INDEX IF NOT EXISTS idx_inbound_emails_user ON inbound_emails (user_id, received_at DESC);

        CREATE TABLE IF NOT EXISTS inbound_attachments (
          id TEXT PRIMARY KEY,
          inbound_email_id TEXT NOT NULL REFERENCES inbound_emails(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          content_blob BYTEA,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_inbound_att_email ON inbound_attachments (inbound_email_id);

        CREATE TABLE IF NOT EXISTS email_processing_jobs (
          id TEXT PRIMARY KEY,
          inbound_email_id TEXT UNIQUE NOT NULL REFERENCES inbound_emails(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'queued',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 4,
          next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          locked_by TEXT DEFAULT '',
          locked_at TIMESTAMPTZ,
          last_error TEXT DEFAULT '',
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_jobs_poll ON email_processing_jobs (status, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_user ON email_processing_jobs (user_id, status);

        CREATE TABLE IF NOT EXISTS booking_imports (
          id TEXT PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          inbound_email_id TEXT UNIQUE REFERENCES inbound_emails(id) ON DELETE SET NULL,
          job_id TEXT REFERENCES email_processing_jobs(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'pending_review',
          movie_title TEXT,
          theater_name TEXT,
          theater_location TEXT,
          show_date TEXT,
          show_time TEXT,
          ticket_count INTEGER,
          seat_numbers TEXT,
          booking_id TEXT,
          platform TEXT,
          screen_format TEXT,
          ticket_amount DOUBLE PRECISION,
          convenience_fee DOUBLE PRECISION,
          tax_amount DOUBLE PRECISION,
          total_amount_paid DOUBLE PRECISION,
          fb_amount_excluded DOUBLE PRECISION DEFAULT 0,
          extraction_warnings TEXT DEFAULT '[]',
          error_message TEXT DEFAULT '',
          duplicate_visit_id BIGINT,
          confirmed_visit_id BIGINT,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_imports_user_status ON booking_imports (user_id, status, created_at DESC);
        """,
        # SQLite DDL
        """
        CREATE TABLE IF NOT EXISTS forwarding_addresses (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          alias_token TEXT UNIQUE NOT NULL,
          token_hash TEXT UNIQUE NOT NULL,
          forwarding_email TEXT NOT NULL,
          is_active INTEGER NOT NULL DEFAULT 1,
          last_received_at TEXT,
          revoked_at TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_forwarding_user_active ON forwarding_addresses (user_id, is_active);

        CREATE TABLE IF NOT EXISTS inbound_emails (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          forwarding_address_id TEXT REFERENCES forwarding_addresses(id) ON DELETE SET NULL,
          provider TEXT NOT NULL,
          provider_message_id TEXT NOT NULL,
          recipient_header TEXT NOT NULL,
          sender TEXT DEFAULT '',
          subject TEXT DEFAULT '',
          raw_text TEXT DEFAULT '',
          raw_html TEXT DEFAULT '',
          payload_sha256 TEXT NOT NULL,
          raw_purged_at TEXT,
          received_at TEXT DEFAULT (datetime('now')),
          UNIQUE (provider, provider_message_id),
          UNIQUE (user_id, payload_sha256)
        );
        CREATE INDEX IF NOT EXISTS idx_inbound_emails_user ON inbound_emails (user_id, received_at DESC);

        CREATE TABLE IF NOT EXISTS inbound_attachments (
          id TEXT PRIMARY KEY,
          inbound_email_id TEXT NOT NULL REFERENCES inbound_emails(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          sha256 TEXT NOT NULL,
          content_blob BLOB,
          created_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_inbound_att_email ON inbound_attachments (inbound_email_id);

        CREATE TABLE IF NOT EXISTS email_processing_jobs (
          id TEXT PRIMARY KEY,
          inbound_email_id TEXT UNIQUE NOT NULL REFERENCES inbound_emails(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'queued',
          attempts INTEGER NOT NULL DEFAULT 0,
          max_attempts INTEGER NOT NULL DEFAULT 4,
          next_run_at TEXT NOT NULL DEFAULT (datetime('now')),
          locked_by TEXT DEFAULT '',
          locked_at TEXT,
          last_error TEXT DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_jobs_poll ON email_processing_jobs (status, next_run_at);
        CREATE INDEX IF NOT EXISTS idx_jobs_user ON email_processing_jobs (user_id, status);

        CREATE TABLE IF NOT EXISTS booking_imports (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          inbound_email_id TEXT UNIQUE REFERENCES inbound_emails(id) ON DELETE SET NULL,
          job_id TEXT REFERENCES email_processing_jobs(id) ON DELETE SET NULL,
          status TEXT NOT NULL DEFAULT 'pending_review',
          movie_title TEXT,
          theater_name TEXT,
          theater_location TEXT,
          show_date TEXT,
          show_time TEXT,
          ticket_count INTEGER,
          seat_numbers TEXT,
          booking_id TEXT,
          platform TEXT,
          screen_format TEXT,
          ticket_amount REAL,
          convenience_fee REAL,
          tax_amount REAL,
          total_amount_paid REAL,
          fb_amount_excluded REAL DEFAULT 0,
          extraction_warnings TEXT DEFAULT '[]',
          error_message TEXT DEFAULT '',
          duplicate_visit_id INTEGER,
          confirmed_visit_id INTEGER,
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_imports_user_status ON booking_imports (user_id, status, created_at DESC);
        """,
    ),
]


def run_migrations(conn: Any) -> list[str]:
    """Apply pending versioned SQL migrations idempotently."""
    if USE_POSTGRES:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
              version TEXT PRIMARY KEY,
              applied_at TIMESTAMPTZ DEFAULT NOW()
            );
            """
        )
    else:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
              version TEXT PRIMARY KEY,
              applied_at TEXT DEFAULT (datetime('now'))
            );
            """
        )

    applied = {r["version"] for r in conn.execute("SELECT version FROM schema_migrations").fetchall()}
    newly_applied: list[str] = []

    for version, pg_sql, sqlite_sql in MIGRATIONS:
        if version in applied:
            continue
        if USE_POSTGRES:
            conn.execute(pg_sql)
            conn.execute("INSERT INTO schema_migrations (version) VALUES (%s) ON CONFLICT DO NOTHING", (version,))
        else:
            conn.executescript(sqlite_sql)
            conn.execute("INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)", (version,))
        newly_applied.append(version)
    return newly_applied
