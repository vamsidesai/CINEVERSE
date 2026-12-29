from __future__ import annotations

import json
import queue
import sqlite3
import threading
import time
from contextlib import contextmanager
from typing import Any

import psycopg
from psycopg.rows import dict_row

from config import DATABASE_URL, DB_POOL_SIZE, SQLITE_DB_PATH, USE_POSTGRES

_PG_POOL: queue.LifoQueue[psycopg.Connection[Any]] | None = None
_PG_POOL_LOCK = threading.Lock()


def _get_pg_pool() -> queue.LifoQueue[psycopg.Connection[Any]]:
    global _PG_POOL
    if _PG_POOL is None:
        with _PG_POOL_LOCK:
            if _PG_POOL is None:
                _PG_POOL = queue.LifoQueue(maxsize=max(2, DB_POOL_SIZE))
    return _PG_POOL


def _acquire_pg_conn() -> psycopg.Connection[Any]:
    pool = _get_pg_pool()
    while True:
        try:
            conn = pool.get_nowait()
        except queue.Empty:
            return psycopg.connect(DATABASE_URL, row_factory=dict_row)
        if getattr(conn, "closed", True) or getattr(conn, "broken", False):
            try:
                conn.close()
            except Exception:
                pass
            continue
        return conn


def _release_pg_conn(conn: psycopg.Connection[Any], discard: bool = False) -> None:
    if discard or getattr(conn, "closed", True) or getattr(conn, "broken", False):
        try:
            conn.close()
        except Exception:
            pass
        return
    try:
        _get_pg_pool().put_nowait(conn)
    except queue.Full:
        try:
            conn.close()
        except Exception:
            pass


def ph() -> str:
    """Return SQL parameter placeholder for active DB backend."""
    return "%s" if USE_POSTGRES else "?"


@contextmanager
def get_conn():
    if USE_POSTGRES:
        conn = _acquire_pg_conn()
        discard = False
        try:
            yield conn
            conn.commit()
        except Exception:
            discard = True
            try:
                conn.rollback()
            except Exception:
                pass
            raise
        finally:
            _release_pg_conn(conn, discard=discard)
    else:
        conn = sqlite3.connect(SQLITE_DB_PATH, timeout=30.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def normalize_visit_dict(v: dict[str, Any], user_id: str) -> dict[str, Any]:
    tix = max(1, int(v.get("ticket_count") or 1))
    total_paid = float(v.get("total_ticket_amount") or 0.0)
    per_person = round(total_paid / tix, 2)
    vid = int(v["id"]) if v.get("id") is not None else int(time.time() * 1000)
    return {
        "id": vid,
        "user_id": str(user_id),
        "booking_id": v.get("booking_id") or "",
        "movie_title": v.get("movie_title") or "",
        "theater_name": v.get("theater_name") or "",
        "raw_theater_name": v.get("raw_theater_name") or v.get("theater_name") or "",
        "theater_location": v.get("theater_location") or v.get("city") or "",
        "city": v.get("city") or "Bengaluru",
        "booking_date": v.get("booking_date") or v.get("show_date") or "",
        "show_date": v.get("show_date") or "",
        "show_time": v.get("show_time") or "",
        "hour_24": int(v["hour_24"]) if v.get("hour_24") is not None else None,
        "platform": v.get("platform") or "BookMyShow",
        "ticket_count": tix,
        "total_ticket_amount": total_paid,
        "base_ticket_amount": float(v["base_ticket_amount"]) if v.get("base_ticket_amount") is not None else None,
        "per_person_ticket_amount": per_person,
        "fb_amount": float(v.get("fb_amount") or 0.0),
        "travel_amount": float(v.get("travel_amount") or 0.0),
        "runtime_mins": int(v["runtime_mins"]) if v.get("runtime_mins") else None,
        "rating": int(v.get("rating") or 0),
        "custom_poster": v.get("custom_poster") or "",
        "screen_format": v.get("screen_format") or "2D",
        "format_tags": json.dumps(v.get("format_tags") or []),
        "booking_status": v.get("booking_status") or "Confirmed",
        "source_account": v.get("source_account") or "User Logged",
        "verification_status": v.get("verification_status") or "User Logged",
        "group_type": v.get("group_type") or "Group",
        "re_release_year": int(v["re_release_year"]) if v.get("re_release_year") else None,
        "language": v.get("language") or "",
        "seats": v.get("seats") or "",
        "notes": v.get("notes") or "",
    }


def row_to_visit(row: Any) -> dict[str, Any]:
    d = dict(row)
    if d.get("user_id") is not None:
        d["user_id"] = str(d["user_id"])
    for ts_key in ("created_at", "updated_at"):
        if d.get(ts_key) is not None:
            d[ts_key] = str(d[ts_key])
    try:
        d["format_tags"] = json.loads(d.get("format_tags") or "[]")
    except Exception:
        d["format_tags"] = []
    return d


def row_to_user(row: Any) -> dict[str, Any]:
    d = dict(row)
    return {
        "id": str(d["id"]),
        "username": d["username"],
        "email": d["email"],
        "is_active": bool(d["is_active"]),
        "is_owner": bool(d.get("is_owner", False)),
        "created_at": str(d["created_at"]) if d.get("created_at") is not None else None,
        "updated_at": str(d["updated_at"]) if d.get("updated_at") is not None else None,
    }


def upsert_visit(conn: Any, raw_visit: dict[str, Any], user_id: str) -> int:
    params = normalize_visit_dict(raw_visit, user_id)
    if USE_POSTGRES:
        conn.execute(
            """
            INSERT INTO visits (
              id, user_id, booking_id, movie_title, theater_name, raw_theater_name, theater_location, city,
              booking_date, show_date, show_time, hour_24, platform, ticket_count,
              total_ticket_amount, base_ticket_amount, per_person_ticket_amount,
              fb_amount, travel_amount, runtime_mins, rating, custom_poster,
              screen_format, format_tags, booking_status, source_account, verification_status,
              group_type, re_release_year, language, seats, notes
            ) VALUES (
              %(id)s, %(user_id)s, %(booking_id)s, %(movie_title)s, %(theater_name)s, %(raw_theater_name)s, %(theater_location)s, %(city)s,
              %(booking_date)s, %(show_date)s, %(show_time)s, %(hour_24)s, %(platform)s, %(ticket_count)s,
              %(total_ticket_amount)s, %(base_ticket_amount)s, %(per_person_ticket_amount)s,
              %(fb_amount)s, %(travel_amount)s, %(runtime_mins)s, %(rating)s, %(custom_poster)s,
              %(screen_format)s, %(format_tags)s, %(booking_status)s, %(source_account)s, %(verification_status)s,
              %(group_type)s, %(re_release_year)s, %(language)s, %(seats)s, %(notes)s
            )
            ON CONFLICT(user_id, id) DO UPDATE SET
              booking_id=EXCLUDED.booking_id,
              movie_title=EXCLUDED.movie_title,
              theater_name=EXCLUDED.theater_name,
              theater_location=EXCLUDED.theater_location,
              city=EXCLUDED.city,
              show_date=EXCLUDED.show_date,
              show_time=EXCLUDED.show_time,
              hour_24=EXCLUDED.hour_24,
              platform=EXCLUDED.platform,
              ticket_count=EXCLUDED.ticket_count,
              total_ticket_amount=EXCLUDED.total_ticket_amount,
              per_person_ticket_amount=EXCLUDED.per_person_ticket_amount,
              fb_amount=EXCLUDED.fb_amount,
              travel_amount=EXCLUDED.travel_amount,
              runtime_mins=EXCLUDED.runtime_mins,
              rating=EXCLUDED.rating,
              custom_poster=EXCLUDED.custom_poster,
              screen_format=EXCLUDED.screen_format,
              format_tags=EXCLUDED.format_tags,
              group_type=EXCLUDED.group_type,
              re_release_year=EXCLUDED.re_release_year,
              notes=EXCLUDED.notes,
              updated_at=NOW()
            """,
            params,
        )
    else:
        conn.execute(
            """
            INSERT INTO visits (
              id, user_id, booking_id, movie_title, theater_name, raw_theater_name, theater_location, city,
              booking_date, show_date, show_time, hour_24, platform, ticket_count,
              total_ticket_amount, base_ticket_amount, per_person_ticket_amount,
              fb_amount, travel_amount, runtime_mins, rating, custom_poster,
              screen_format, format_tags, booking_status, source_account, verification_status,
              group_type, re_release_year, language, seats, notes
            ) VALUES (
              :id, :user_id, :booking_id, :movie_title, :theater_name, :raw_theater_name, :theater_location, :city,
              :booking_date, :show_date, :show_time, :hour_24, :platform, :ticket_count,
              :total_ticket_amount, :base_ticket_amount, :per_person_ticket_amount,
              :fb_amount, :travel_amount, :runtime_mins, :rating, :custom_poster,
              :screen_format, :format_tags, :booking_status, :source_account, :verification_status,
              :group_type, :re_release_year, :language, :seats, :notes
            )
            ON CONFLICT(user_id, id) DO UPDATE SET
              booking_id=excluded.booking_id,
              movie_title=excluded.movie_title,
              theater_name=excluded.theater_name,
              theater_location=excluded.theater_location,
              city=excluded.city,
              show_date=excluded.show_date,
              show_time=excluded.show_time,
              hour_24=excluded.hour_24,
              platform=excluded.platform,
              ticket_count=excluded.ticket_count,
              total_ticket_amount=excluded.total_ticket_amount,
              per_person_ticket_amount=excluded.per_person_ticket_amount,
              fb_amount=excluded.fb_amount,
              travel_amount=excluded.travel_amount,
              runtime_mins=excluded.runtime_mins,
              rating=excluded.rating,
              custom_poster=excluded.custom_poster,
              screen_format=excluded.screen_format,
              format_tags=excluded.format_tags,
              group_type=excluded.group_type,
              re_release_year=excluded.re_release_year,
              notes=excluded.notes,
              updated_at=datetime('now')
            """,
            params,
        )
    return params["id"]


def seed_defaults_for_user(conn: Any, user_id: str, assumed_mins: int = 145) -> None:
    if USE_POSTGRES:
        conn.execute(
            "INSERT INTO settings (user_id, key, value) VALUES (%s, 'assumed_avg_mins', %s) ON CONFLICT(user_id, key) DO NOTHING",
            (user_id, str(assumed_mins)),
        )
        conn.execute(
            """
            INSERT INTO user_preferences (user_id, theme, default_city, default_platform, assumed_avg_mins)
            VALUES (%s, 'editorial-gold', 'Bengaluru', 'BookMyShow', %s)
            ON CONFLICT(user_id) DO NOTHING
            """,
            (user_id, assumed_mins),
        )
    else:
        conn.execute(
            "INSERT OR IGNORE INTO settings (user_id, key, value) VALUES (?, 'assumed_avg_mins', ?)",
            (user_id, str(assumed_mins)),
        )
        conn.execute(
            """
            INSERT OR IGNORE INTO user_preferences (user_id, theme, default_city, default_platform, assumed_avg_mins)
            VALUES (?, 'editorial-gold', 'Bengaluru', 'BookMyShow', ?)
            """,
            (user_id, assumed_mins),
        )
