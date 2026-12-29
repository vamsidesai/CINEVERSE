from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import urllib.request
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import psycopg
from psycopg.rows import dict_row
from fastapi import FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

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

if not USE_POSTGRES:
    DATA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="CinemaBoxd & Theater Wrapped API",
    version="1.1.0",
    description="FastAPI backend supporting Podman PostgreSQL container or local SQLite persistence.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class VisitPayload(BaseModel):
    id: int | None = None
    booking_id: str = ""
    movie_title: str = Field(..., min_length=1)
    theater_name: str = Field(..., min_length=1)
    raw_theater_name: str = ""
    theater_location: str = ""
    city: str = "Bengaluru"
    booking_date: str = ""
    show_date: str = Field(..., min_length=1)
    show_time: str = ""
    hour_24: int | None = None
    platform: str = "BookMyShow"
    ticket_count: int = Field(default=1, ge=1)
    total_ticket_amount: float = Field(default=0.0, ge=0.0)
    base_ticket_amount: float | None = None
    per_person_ticket_amount: float | None = None
    fb_amount: float = Field(default=0.0, ge=0.0)
    travel_amount: float = Field(default=0.0, ge=0.0)
    runtime_mins: int | None = None
    rating: int = Field(default=0, ge=0, le=5)
    custom_poster: str = ""
    screen_format: str = "2D"
    format_tags: list[str] = Field(default_factory=list)
    booking_status: str = "Confirmed"
    source_account: str = "User Logged"
    verification_status: str = "User Logged"
    group_type: str = "Group"
    re_release_year: int | None = None
    language: str = ""
    seats: str = ""
    notes: str = ""


class ImportPayload(BaseModel):
    visits: list[dict[str, Any]]


class AuthRegisterPayload(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=4)
    name: str = ""


class AuthLoginPayload(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=1)


class AuthResetPayload(BaseModel):
    email: str = Field(..., min_length=3)
    new_password: str = Field(..., min_length=4)


@contextmanager
def get_conn():
    if USE_POSTGRES:
        conn = psycopg.connect(DATABASE_URL, row_factory=dict_row)
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        conn = sqlite3.connect(SQLITE_DB_PATH)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def _normalize_visit_dict(v: dict[str, Any]) -> dict[str, Any]:
    tix = max(1, int(v.get("ticket_count") or 1))
    total_paid = float(v.get("total_ticket_amount") or 0.0)
    per_person = round(total_paid / tix, 2)
    vid = int(v["id"]) if v.get("id") is not None else int(time.time() * 1000)
    return {
        "id": vid,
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


def upsert_visit(conn: Any, raw_visit: dict[str, Any]) -> int:
    params = _normalize_visit_dict(raw_visit)
    if USE_POSTGRES:
        conn.execute(
            """
            INSERT INTO visits (
              id, booking_id, movie_title, theater_name, raw_theater_name, theater_location, city,
              booking_date, show_date, show_time, hour_24, platform, ticket_count,
              total_ticket_amount, base_ticket_amount, per_person_ticket_amount,
              fb_amount, travel_amount, runtime_mins, rating, custom_poster,
              screen_format, format_tags, booking_status, source_account, verification_status,
              group_type, re_release_year, language, seats, notes
            ) VALUES (
              %(id)s, %(booking_id)s, %(movie_title)s, %(theater_name)s, %(raw_theater_name)s, %(theater_location)s, %(city)s,
              %(booking_date)s, %(show_date)s, %(show_time)s, %(hour_24)s, %(platform)s, %(ticket_count)s,
              %(total_ticket_amount)s, %(base_ticket_amount)s, %(per_person_ticket_amount)s,
              %(fb_amount)s, %(travel_amount)s, %(runtime_mins)s, %(rating)s, %(custom_poster)s,
              %(screen_format)s, %(format_tags)s, %(booking_status)s, %(source_account)s, %(verification_status)s,
              %(group_type)s, %(re_release_year)s, %(language)s, %(seats)s, %(notes)s
            )
            ON CONFLICT(id) DO UPDATE SET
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
              id, booking_id, movie_title, theater_name, raw_theater_name, theater_location, city,
              booking_date, show_date, show_time, hour_24, platform, ticket_count,
              total_ticket_amount, base_ticket_amount, per_person_ticket_amount,
              fb_amount, travel_amount, runtime_mins, rating, custom_poster,
              screen_format, format_tags, booking_status, source_account, verification_status,
              group_type, re_release_year, language, seats, notes
            ) VALUES (
              :id, :booking_id, :movie_title, :theater_name, :raw_theater_name, :theater_location, :city,
              :booking_date, :show_date, :show_time, :hour_24, :platform, :ticket_count,
              :total_ticket_amount, :base_ticket_amount, :per_person_ticket_amount,
              :fb_amount, :travel_amount, :runtime_mins, :rating, :custom_poster,
              :screen_format, :format_tags, :booking_status, :source_account, :verification_status,
              :group_type, :re_release_year, :language, :seats, :notes
            )
            ON CONFLICT(id) DO UPDATE SET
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


def row_to_visit(row: Any) -> dict[str, Any]:
    d = dict(row)
    for ts_key in ("created_at", "updated_at"):
        if d.get(ts_key) is not None:
            d[ts_key] = str(d[ts_key])
    try:
        d["format_tags"] = json.loads(d.get("format_tags") or "[]")
    except Exception:
        d["format_tags"] = []
    return d


def init_db() -> None:
    with get_conn() as conn:
        if USE_POSTGRES:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS visits (
                  id BIGINT PRIMARY KEY,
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
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS settings (
                  key TEXT PRIMARY KEY,
                  value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS posters (
                  slug TEXT PRIMARY KEY,
                  movie_title TEXT NOT NULL,
                  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
                  image_blob BYTEA NOT NULL,
                  updated_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS users (
                  id BIGSERIAL PRIMARY KEY,
                  email TEXT UNIQUE NOT NULL,
                  name TEXT DEFAULT '',
                  password_hash TEXT NOT NULL,
                  salt TEXT NOT NULL,
                  created_at TIMESTAMPTZ DEFAULT NOW()
                );

                CREATE TABLE IF NOT EXISTS sessions (
                  token TEXT PRIMARY KEY,
                  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                  created_at TIMESTAMPTZ DEFAULT NOW()
                );
                """
            )
            cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
            if cnt == 0 and SEED_PATH.exists():
                for item in json.loads(SEED_PATH.read_text(encoding="utf-8")):
                    upsert_visit(conn, item)

            # Migrate poster BLOBs from local SQLite DB into Postgres if available & empty
            p_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM posters").fetchone()["cnt"]
            if p_cnt == 0 and SQLITE_DB_PATH.exists():
                sconn = sqlite3.connect(SQLITE_DB_PATH)
                sconn.row_factory = sqlite3.Row
                try:
                    has_posters = sconn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name='posters'"
                    ).fetchone()
                    if has_posters:
                        for pr in sconn.execute("SELECT slug, movie_title, mime_type, image_blob FROM posters"):
                            conn.execute(
                                """
                                INSERT INTO posters (slug, movie_title, mime_type, image_blob)
                                VALUES (%s, %s, %s, %s)
                                ON CONFLICT(slug) DO NOTHING
                                """,
                                (pr["slug"], pr["movie_title"], pr["mime_type"], bytes(pr["image_blob"])),
                            )
                finally:
                    sconn.close()

            conn.execute(
                "INSERT INTO settings (key, value) VALUES ('assumed_avg_mins', '145') ON CONFLICT(key) DO NOTHING"
            )
        else:
            conn.executescript(
                """
                PRAGMA journal_mode = WAL;

                CREATE TABLE IF NOT EXISTS visits (
                  id INTEGER PRIMARY KEY,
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
                  updated_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS settings (
                  key TEXT PRIMARY KEY,
                  value TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS posters (
                  slug TEXT PRIMARY KEY,
                  movie_title TEXT NOT NULL,
                  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
                  image_blob BLOB NOT NULL,
                  updated_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS users (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  email TEXT UNIQUE NOT NULL,
                  name TEXT DEFAULT '',
                  password_hash TEXT NOT NULL,
                  salt TEXT NOT NULL,
                  created_at TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS sessions (
                  token TEXT PRIMARY KEY,
                  user_id INTEGER NOT NULL,
                  created_at TEXT DEFAULT (datetime('now'))
                );
                """
            )
            count = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
            if count == 0 and SEED_PATH.exists():
                for item in json.loads(SEED_PATH.read_text(encoding="utf-8")):
                    upsert_visit(conn, item)

            has_avg = conn.execute("SELECT value FROM settings WHERE key = 'assumed_avg_mins'").fetchone()
            if not has_avg:
                conn.execute("INSERT INTO settings (key, value) VALUES ('assumed_avg_mins', '145')")


init_db()


def _ph() -> str:
    return "%s" if USE_POSTGRES else "?"


@app.get("/api/health")
def health():
    with get_conn() as conn:
        visit_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
        poster_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM posters").fetchone()["cnt"]
    return {
        "ok": True,
        "engine": "FastAPI + PostgreSQL (Podman)" if USE_POSTGRES else "FastAPI + SQLite",
        "visitCount": visit_cnt,
        "posterCount": poster_cnt,
    }


@app.get("/api/visits")
def list_visits():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM visits ORDER BY show_date ASC, id ASC").fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}


@app.post("/api/visits", status_code=201)
def create_visit(payload: VisitPayload):
    data = payload.model_dump()
    with get_conn() as conn:
        vid = upsert_visit(conn, data)
        row = conn.execute(f"SELECT * FROM visits WHERE id = {_ph()}", (vid,)).fetchone()
    return {"visit": row_to_visit(row)}


@app.put("/api/visits/{visit_id}")
def update_visit(visit_id: int, payload: VisitPayload):
    data = payload.model_dump()
    data["id"] = visit_id
    with get_conn() as conn:
        upsert_visit(conn, data)
        row = conn.execute(f"SELECT * FROM visits WHERE id = {_ph()}", (visit_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Visit not found")
    return {"visit": row_to_visit(row)}


@app.delete("/api/visits/{visit_id}")
def delete_visit(visit_id: int):
    with get_conn() as conn:
        conn.execute(f"DELETE FROM visits WHERE id = {_ph()}", (visit_id,))
    return {"ok": True, "deletedId": visit_id}


@app.post("/api/visits/import")
def import_visits(payload: ImportPayload):
    with get_conn() as conn:
        conn.execute("DELETE FROM visits")
        for item in payload.visits:
            upsert_visit(conn, item)
        rows = conn.execute("SELECT * FROM visits ORDER BY show_date ASC, id ASC").fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}


@app.post("/api/visits/reset")
def reset_visits():
    if not SEED_PATH.exists():
        raise HTTPException(status_code=500, detail="Seed file missing")
    seed_data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    with get_conn() as conn:
        conn.execute("DELETE FROM visits")
        for item in seed_data:
            upsert_visit(conn, item)
        rows = conn.execute("SELECT * FROM visits ORDER BY show_date ASC, id ASC").fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}


@app.get("/api/settings")
def get_settings():
    with get_conn() as conn:
        rows = conn.execute("SELECT key, value FROM settings").fetchall()
    return {"settings": {r["key"]: r["value"] for r in rows}}


@app.put("/api/settings")
def update_settings(payload: dict[str, Any]):
    with get_conn() as conn:
        for k, v in payload.items():
            if USE_POSTGRES:
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES (%s, %s) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",
                    (str(k), str(v)),
                )
            else:
                conn.execute(
                    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (str(k), str(v)),
                )
    return {"ok": True}


def _fetch_and_cache_poster(slug: str) -> tuple[bytes, str] | None:
    if not POSTER_SOURCES_PATH.exists():
        return None
    sources = json.loads(POSTER_SOURCES_PATH.read_text(encoding="utf-8"))
    meta = sources.get(slug)
    if not meta:
        return None
    hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    wiki_url = f"https://en.wikipedia.org/wiki/{meta['wiki_slug']}"
    html = urllib.request.urlopen(urllib.request.Request(wiki_url, headers=hdr), timeout=10).read().decode("utf-8", "ignore")
    m = re.search(r'<meta property="og:image" content="([^"]+)"', html)
    if not m:
        return None
    img_url = m.group(1).replace("&amp;", "&")
    resp = urllib.request.urlopen(urllib.request.Request(img_url, headers=hdr), timeout=10)
    blob = resp.read()
    mime = resp.headers.get("Content-Type", "image/jpeg").split(";")[0]
    with get_conn() as conn:
        if USE_POSTGRES:
            conn.execute(
                """
                INSERT INTO posters (slug, movie_title, mime_type, image_blob)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT(slug) DO UPDATE SET
                  movie_title=EXCLUDED.movie_title,
                  mime_type=EXCLUDED.mime_type,
                  image_blob=EXCLUDED.image_blob,
                  updated_at=NOW()
                """,
                (slug, meta["movie_title"], mime, blob),
            )
        else:
            conn.execute(
                """
                INSERT INTO posters (slug, movie_title, mime_type, image_blob)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(slug) DO UPDATE SET
                  movie_title=excluded.movie_title,
                  mime_type=excluded.mime_type,
                  image_blob=excluded.image_blob,
                  updated_at=datetime('now')
                """,
                (slug, meta["movie_title"], mime, blob),
            )
    return blob, mime


def _hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return dk.hex(), salt.hex()


def _verify_password(password: str, expected_hash: str, salt_hex: str) -> bool:
    computed, _ = _hash_password(password, salt_hex)
    return hmac.compare_digest(computed, expected_hash)


def _extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return authorization.strip()


@app.get("/api/auth/status")
def auth_status():
    with get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
    return {"hasUsers": cnt > 0, "userCount": cnt}


@app.post("/api/auth/register", status_code=201)
def auth_register(payload: AuthRegisterPayload):
    email = payload.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    pw_hash, salt = _hash_password(payload.password)
    display_name = payload.name.strip() or email.split("@")[0]

    with get_conn() as conn:
        existing = conn.execute(f"SELECT id FROM users WHERE email = {_ph()}", (email,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        if USE_POSTGRES:
            row = conn.execute(
                "INSERT INTO users (email, name, password_hash, salt) VALUES (%s, %s, %s, %s) RETURNING id, email, name",
                (email, display_name, pw_hash, salt),
            ).fetchone()
        else:
            cur = conn.execute(
                "INSERT INTO users (email, name, password_hash, salt) VALUES (?, ?, ?, ?)",
                (email, display_name, pw_hash, salt),
            )
            row = conn.execute("SELECT id, email, name FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()

        token = secrets.token_urlsafe(32)
        conn.execute(f"INSERT INTO sessions (token, user_id) VALUES ({_ph()}, {_ph()})", (token, row["id"]))
    return {"token": token, "user": dict(row)}


@app.post("/api/auth/login")
def auth_login(payload: AuthLoginPayload):
    email = payload.email.strip().lower()
    with get_conn() as conn:
        user = conn.execute(
            f"SELECT id, email, name, password_hash, salt FROM users WHERE email = {_ph()}",
            (email,),
        ).fetchone()
        if not user or not _verify_password(payload.password, user["password_hash"], user["salt"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        token = secrets.token_urlsafe(32)
        conn.execute(f"INSERT INTO sessions (token, user_id) VALUES ({_ph()}, {_ph()})", (token, user["id"]))
    return {"token": token, "user": {"id": user["id"], "email": user["email"], "name": user["name"]}}


@app.post("/api/auth/reset-password")
def auth_reset_password(payload: AuthResetPayload):
    email = payload.email.strip().lower()
    pw_hash, salt = _hash_password(payload.new_password)
    with get_conn() as conn:
        user = conn.execute(f"SELECT id FROM users WHERE email = {_ph()}", (email,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="No account found with that email")
        conn.execute(
            f"UPDATE users SET password_hash = {_ph()}, salt = {_ph()} WHERE id = {_ph()}",
            (pw_hash, salt, user["id"]),
        )
    return {"ok": True}


@app.get("/api/auth/me")
def auth_me(authorization: str | None = Header(default=None)):
    token = _extract_bearer(authorization)
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    with get_conn() as conn:
        row = conn.execute(
            f"""
            SELECT u.id, u.email, u.name
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = {_ph()}
            """,
            (token,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Session expired or invalid")
    return {"user": dict(row)}


@app.post("/api/auth/logout")
def auth_logout(authorization: str | None = Header(default=None)):
    token = _extract_bearer(authorization)
    if token:
        with get_conn() as conn:
            conn.execute(f"DELETE FROM sessions WHERE token = {_ph()}", (token,))
    return {"ok": True}


@app.get("/api/posters")
def list_posters():
    with get_conn() as conn:
        rows = conn.execute("SELECT slug, movie_title, mime_type, LENGTH(image_blob) AS size_bytes FROM posters ORDER BY slug").fetchall()
    return {"posters": [dict(r) for r in rows]}


@app.get("/api/posters/{slug}")
def get_poster(slug: str):
    with get_conn() as conn:
        row = conn.execute(f"SELECT mime_type, image_blob FROM posters WHERE slug = {_ph()}", (slug,)).fetchone()
    if row:
        return Response(
            content=bytes(row["image_blob"]),
            media_type=row["mime_type"],
            headers={"Cache-Control": "public, max-age=86400"},
        )
    try:
        fetched = _fetch_and_cache_poster(slug)
        if fetched:
            blob, mime = fetched
            return Response(content=blob, media_type=mime, headers={"Cache-Control": "public, max-age=86400"})
    except Exception:
        pass
    raise HTTPException(status_code=404, detail="Poster not found")
