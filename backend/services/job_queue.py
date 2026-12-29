from __future__ import annotations

import json
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from config import (
    RAW_EMAIL_RETENTION_HOURS,
    RETRY_BASE_DELAY_SECONDS,
    USE_POSTGRES,
    WORKER_LOCK_TIMEOUT_SECONDS,
)
from models import get_conn, ph, row_to_visit
from services.extractors import extract_booking_from_inbound

logger = logging.getLogger("cineverse.worker")


def claim_next_job(worker_id: str) -> dict[str, Any] | None:
    """Atomically claim one ready or stale-locked job without double processing."""
    with get_conn() as conn:
        if USE_POSTGRES:
            row = conn.execute(
                """
                WITH candidate AS (
                  SELECT id
                  FROM email_processing_jobs
                  WHERE (status IN ('queued', 'failed') AND next_run_at <= NOW())
                     OR (status = 'processing' AND locked_at < NOW() - make_interval(secs => %s))
                  ORDER BY created_at ASC
                  LIMIT 1
                  FOR UPDATE SKIP LOCKED
                )
                UPDATE email_processing_jobs AS j
                SET status = 'processing',
                    locked_by = %s,
                    locked_at = NOW(),
                    attempts = j.attempts + 1,
                    updated_at = NOW()
                FROM candidate
                WHERE j.id = candidate.id
                RETURNING j.*;
                """,
                (WORKER_LOCK_TIMEOUT_SECONDS, worker_id),
            ).fetchone()
            return dict(row) if row else None

        # SQLite atomic claim under IMMEDIATE write lock
        conn.execute("BEGIN IMMEDIATE")
        stale_cutoff = (datetime.now(timezone.utc) - timedelta(seconds=WORKER_LOCK_TIMEOUT_SECONDS)).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        row = conn.execute(
            """
            SELECT *
            FROM email_processing_jobs
            WHERE (status IN ('queued', 'failed') AND next_run_at <= ?)
               OR (status = 'processing' AND locked_at < ?)
            ORDER BY created_at ASC
            LIMIT 1
            """,
            (now_str, stale_cutoff),
        ).fetchone()
        if not row:
            return None
        res = conn.execute(
            """
            UPDATE email_processing_jobs
            SET status = 'processing',
                locked_by = ?,
                locked_at = ?,
                attempts = attempts + 1,
                updated_at = ?
            WHERE id = ? AND (status IN ('queued', 'failed') OR (status = 'processing' AND locked_at < ?))
            """,
            (worker_id, now_str, now_str, row["id"], stale_cutoff),
        )
        if res.rowcount == 0:
            return None
        updated = conn.execute("SELECT * FROM email_processing_jobs WHERE id = ?", (row["id"],)).fetchone()
        return dict(updated) if updated else None


def _purge_raw_for_email(conn: Any, inbound_email_id: str) -> None:
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    conn.execute(
        f"""
        UPDATE inbound_emails
        SET raw_text = '', raw_html = '', raw_purged_at = {now_sql}
        WHERE id = {ph()}
        """,
        (inbound_email_id,),
    )
    conn.execute(
        f"UPDATE inbound_attachments SET content_blob = NULL WHERE inbound_email_id = {ph()}",
        (inbound_email_id,),
    )


def _upsert_import_result(
    conn: Any,
    *,
    job: dict[str, Any],
    status: str,
    extracted: dict[str, Any] | None = None,
    error_message: str = "",
) -> None:
    user_id = str(job["user_id"])
    email_id = str(job["inbound_email_id"])
    job_id = str(job["id"])
    data = extracted or {}
    import_id = str(uuid.uuid4())
    warnings_json = json.dumps(data.get("warnings") or [])

    if USE_POSTGRES:
        conn.execute(
            """
            INSERT INTO booking_imports (
              id, user_id, inbound_email_id, job_id, status,
              movie_title, theater_name, theater_location, show_date, show_time,
              ticket_count, seat_numbers, booking_id, platform, screen_format,
              ticket_amount, convenience_fee, tax_amount, total_amount_paid, fb_amount_excluded,
              extraction_warnings, error_message, duplicate_visit_id, updated_at
            ) VALUES (
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
              %s, %s, %s, %s, %s,
              %s, %s, %s, NOW()
            )
            ON CONFLICT (inbound_email_id) DO UPDATE SET
              status = EXCLUDED.status,
              job_id = EXCLUDED.job_id,
              movie_title = COALESCE(EXCLUDED.movie_title, booking_imports.movie_title),
              theater_name = COALESCE(EXCLUDED.theater_name, booking_imports.theater_name),
              theater_location = COALESCE(EXCLUDED.theater_location, booking_imports.theater_location),
              show_date = COALESCE(EXCLUDED.show_date, booking_imports.show_date),
              show_time = COALESCE(EXCLUDED.show_time, booking_imports.show_time),
              ticket_count = COALESCE(EXCLUDED.ticket_count, booking_imports.ticket_count),
              seat_numbers = COALESCE(EXCLUDED.seat_numbers, booking_imports.seat_numbers),
              booking_id = COALESCE(EXCLUDED.booking_id, booking_imports.booking_id),
              platform = COALESCE(EXCLUDED.platform, booking_imports.platform),
              screen_format = COALESCE(EXCLUDED.screen_format, booking_imports.screen_format),
              ticket_amount = COALESCE(EXCLUDED.ticket_amount, booking_imports.ticket_amount),
              convenience_fee = COALESCE(EXCLUDED.convenience_fee, booking_imports.convenience_fee),
              tax_amount = COALESCE(EXCLUDED.tax_amount, booking_imports.tax_amount),
              total_amount_paid = COALESCE(EXCLUDED.total_amount_paid, booking_imports.total_amount_paid),
              fb_amount_excluded = EXCLUDED.fb_amount_excluded,
              extraction_warnings = EXCLUDED.extraction_warnings,
              error_message = EXCLUDED.error_message,
              duplicate_visit_id = EXCLUDED.duplicate_visit_id,
              updated_at = NOW()
            """,
            (
                import_id,
                user_id,
                email_id,
                job_id,
                status,
                data.get("movie_title"),
                data.get("theater_name"),
                data.get("theater_location"),
                data.get("show_date"),
                data.get("show_time"),
                data.get("ticket_count"),
                data.get("seat_numbers"),
                data.get("booking_id"),
                data.get("platform"),
                data.get("screen_format"),
                data.get("ticket_amount"),
                data.get("convenience_fee"),
                data.get("tax_amount"),
                data.get("total_amount_paid"),
                data.get("fb_amount_excluded", 0.0),
                warnings_json,
                error_message[:500],
                data.get("duplicate_visit_id"),
            ),
        )
    else:
        conn.execute(
            """
            INSERT INTO booking_imports (
              id, user_id, inbound_email_id, job_id, status,
              movie_title, theater_name, theater_location, show_date, show_time,
              ticket_count, seat_numbers, booking_id, platform, screen_format,
              ticket_amount, convenience_fee, tax_amount, total_amount_paid, fb_amount_excluded,
              extraction_warnings, error_message, duplicate_visit_id, updated_at
            ) VALUES (
              ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?,
              ?, ?, ?, ?, ?,
              ?, ?, ?, datetime('now')
            )
            ON CONFLICT (inbound_email_id) DO UPDATE SET
              status = excluded.status,
              job_id = excluded.job_id,
              movie_title = COALESCE(excluded.movie_title, booking_imports.movie_title),
              theater_name = COALESCE(excluded.theater_name, booking_imports.theater_name),
              theater_location = COALESCE(excluded.theater_location, booking_imports.theater_location),
              show_date = COALESCE(excluded.show_date, booking_imports.show_date),
              show_time = COALESCE(excluded.show_time, booking_imports.show_time),
              ticket_count = COALESCE(excluded.ticket_count, booking_imports.ticket_count),
              seat_numbers = COALESCE(excluded.seat_numbers, booking_imports.seat_numbers),
              booking_id = COALESCE(excluded.booking_id, booking_imports.booking_id),
              platform = COALESCE(excluded.platform, booking_imports.platform),
              screen_format = COALESCE(excluded.screen_format, booking_imports.screen_format),
              ticket_amount = COALESCE(excluded.ticket_amount, booking_imports.ticket_amount),
              convenience_fee = COALESCE(excluded.convenience_fee, booking_imports.convenience_fee),
              tax_amount = COALESCE(excluded.tax_amount, booking_imports.tax_amount),
              total_amount_paid = COALESCE(excluded.total_amount_paid, booking_imports.total_amount_paid),
              fb_amount_excluded = excluded.fb_amount_excluded,
              extraction_warnings = excluded.extraction_warnings,
              error_message = excluded.error_message,
              duplicate_visit_id = excluded.duplicate_visit_id,
              updated_at = datetime('now')
            """,
            (
                import_id,
                user_id,
                email_id,
                job_id,
                status,
                data.get("movie_title"),
                data.get("theater_name"),
                data.get("theater_location"),
                data.get("show_date"),
                data.get("show_time"),
                data.get("ticket_count"),
                data.get("seat_numbers"),
                data.get("booking_id"),
                data.get("platform"),
                data.get("screen_format"),
                data.get("ticket_amount"),
                data.get("convenience_fee"),
                data.get("tax_amount"),
                data.get("total_amount_paid"),
                data.get("fb_amount_excluded", 0.0),
                warnings_json,
                error_message[:500],
                data.get("duplicate_visit_id"),
            ),
        )


def process_claimed_job(job: dict[str, Any], worker_id: str) -> str:
    """Process one claimed job, handling success, exponential backoff retry, and dead-letter."""
    job_id = str(job["id"])
    email_id = str(job["inbound_email_id"])
    user_id = str(job["user_id"])

    try:
        with get_conn() as conn:
            email_row = conn.execute(
                f"SELECT * FROM inbound_emails WHERE id = {ph()} AND user_id = {ph()}",
                (email_id, user_id),
            ).fetchone()
            if not email_row:
                raise ValueError("Inbound email record not found")

            att_rows = conn.execute(
                f"SELECT filename, content_type, content_blob FROM inbound_attachments WHERE inbound_email_id = {ph()} AND user_id = {ph()}",
                (email_id, user_id),
            ).fetchall()
            pref_row = conn.execute(
                f"SELECT default_city FROM user_preferences WHERE user_id = {ph()}",
                (user_id,),
            ).fetchone()
            visit_rows = conn.execute(
                f"SELECT * FROM visits WHERE user_id = {ph()}",
                (user_id,),
            ).fetchall()

        default_city = pref_row["default_city"] if pref_row else "Bengaluru"
        existing_visits = [row_to_visit(r) for r in visit_rows]

        extracted = extract_booking_from_inbound(
            subject=email_row["subject"] or "",
            sender=email_row["sender"] or "",
            raw_text=email_row["raw_text"] or "",
            raw_html=email_row["raw_html"] or "",
            attachments=[dict(a) for a in att_rows],
            existing_visits=existing_visits,
            default_city=default_city,
        )

        with get_conn() as conn:
            _upsert_import_result(conn, job=job, status="pending_review", extracted=extracted)
            now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
            conn.execute(
                f"""
                UPDATE email_processing_jobs
                SET status = 'completed', locked_by = '', locked_at = NULL, last_error = '', updated_at = {now_sql}
                WHERE id = {ph()}
                """,
                (job_id,),
            )
            _purge_raw_for_email(conn, email_id)

        logger.info("job_completed job_id=%s user_id=%s worker=%s", job_id, user_id, worker_id)
        return "completed"

    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {str(exc)[:300]}"
        attempts = int(job.get("attempts") or 1)
        max_attempts = int(job.get("max_attempts") or 4)
        is_dead = attempts >= max_attempts
        next_status = "dead_letter" if is_dead else "failed"
        delay_secs = RETRY_BASE_DELAY_SECONDS * (2 ** max(0, attempts - 1))

        with get_conn() as conn:
            if USE_POSTGRES:
                conn.execute(
                    """
                    UPDATE email_processing_jobs
                    SET status = %s,
                        next_run_at = NOW() + make_interval(secs => %s),
                        locked_by = '',
                        locked_at = NULL,
                        last_error = %s,
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (next_status, delay_secs, err_msg, job_id),
                )
            else:
                next_run_str = (datetime.now(timezone.utc) + timedelta(seconds=delay_secs)).strftime("%Y-%m-%d %H:%M:%S")
                now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
                conn.execute(
                    """
                    UPDATE email_processing_jobs
                    SET status = ?,
                        next_run_at = ?,
                        locked_by = '',
                        locked_at = NULL,
                        last_error = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (next_status, next_run_str, err_msg, now_str, job_id),
                )

            if is_dead:
                _upsert_import_result(conn, job=job, status="extraction_failed", error_message=err_msg)

        logger.warning("job_%s job_id=%s attempts=%s/%s err=%s", next_status, job_id, attempts, max_attempts, type(exc).__name__)
        return next_status


def purge_expired_raw_emails(retention_hours: int = RAW_EMAIL_RETENTION_HOURS) -> int:
    """Purge raw email text and attachment blobs older than retention_hours."""
    with get_conn() as conn:
        if USE_POSTGRES:
            res = conn.execute(
                """
                UPDATE inbound_emails
                SET raw_text = '', raw_html = '', raw_purged_at = NOW()
                WHERE raw_purged_at IS NULL
                  AND received_at < NOW() - make_interval(hours => %s)
                  AND id IN (SELECT inbound_email_id FROM email_processing_jobs WHERE status IN ('completed', 'dead_letter'))
                """,
                (retention_hours,),
            )
            conn.execute(
                """
                UPDATE inbound_attachments
                SET content_blob = NULL
                WHERE content_blob IS NOT NULL
                  AND inbound_email_id IN (SELECT id FROM inbound_emails WHERE raw_purged_at IS NOT NULL)
                """
            )
            return int(res.rowcount or 0)

        cutoff = (datetime.now(timezone.utc) - timedelta(hours=retention_hours)).strftime("%Y-%m-%d %H:%M:%S")
        res = conn.execute(
            """
            UPDATE inbound_emails
            SET raw_text = '', raw_html = '', raw_purged_at = datetime('now')
            WHERE raw_purged_at IS NULL
              AND received_at < ?
              AND id IN (SELECT inbound_email_id FROM email_processing_jobs WHERE status IN ('completed', 'dead_letter'))
            """,
            (cutoff,),
        )
        conn.execute(
            """
            UPDATE inbound_attachments
            SET content_blob = NULL
            WHERE content_blob IS NOT NULL
              AND inbound_email_id IN (SELECT id FROM inbound_emails WHERE raw_purged_at IS NOT NULL)
            """
        )
        return int(res.rowcount or 0)
