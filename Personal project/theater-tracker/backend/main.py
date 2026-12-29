from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "cinema.db"
SEED_PATH = BASE_DIR / "seed_2026.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="CinemaBoxd & Theater Wrapped API",
    version="1.0.0",
    description="FastAPI + SQLite backend for personal film diary, theater costing, places visited, and Wrapped analytics.",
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


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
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
            """
        )
        # Ensure rating & custom_poster columns exist if upgrading an older DB
        existing_cols = {row["name"] for row in conn.execute("PRAGMA table_info(visits)").fetchall()}
        if "rating" not in existing_cols:
            conn.execute("ALTER TABLE visits ADD COLUMN rating INTEGER DEFAULT 0")
        if "custom_poster" not in existing_cols:
            conn.execute("ALTER TABLE visits ADD COLUMN custom_poster TEXT DEFAULT ''")

        count = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
        if count == 0 and SEED_PATH.exists():
            seed_data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
            for item in seed_data:
                upsert_visit(conn, item)

        has_avg = conn.execute("SELECT value FROM settings WHERE key = 'assumed_avg_mins'").fetchone()
        if not has_avg:
            conn.execute("INSERT INTO settings (key, value) VALUES ('assumed_avg_mins', '145')")


def row_to_visit(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    try:
        d["format_tags"] = json.loads(d.get("format_tags") or "[]")
    except Exception:
        d["format_tags"] = []
    return d


def upsert_visit(conn: sqlite3.Connection, v: dict[str, Any]) -> int:
    tix = max(1, int(v.get("ticket_count") or 1))
    total_paid = float(v.get("total_ticket_amount") or 0.0)
    per_person = round(total_paid / tix, 2)
    vid = int(v["id"]) if v.get("id") is not None else int(__import__("time").time() * 1000)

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
        {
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
        },
    )
    return vid


init_db()


@app.get("/api/health")
def health():
    with get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) AS cnt FROM visits").fetchone()["cnt"]
    return {"ok": True, "engine": "FastAPI + SQLite", "dbPath": str(DB_PATH), "visitCount": cnt}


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
        row = conn.execute("SELECT * FROM visits WHERE id = ?", (vid,)).fetchone()
    return {"visit": row_to_visit(row)}


@app.put("/api/visits/{visit_id}")
def update_visit(visit_id: int, payload: VisitPayload):
    data = payload.model_dump()
    data["id"] = visit_id
    with get_conn() as conn:
        upsert_visit(conn, data)
        row = conn.execute("SELECT * FROM visits WHERE id = ?", (visit_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Visit not found")
    return {"visit": row_to_visit(row)}


@app.delete("/api/visits/{visit_id}")
def delete_visit(visit_id: int):
    with get_conn() as conn:
        conn.execute("DELETE FROM visits WHERE id = ?", (visit_id,))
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
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(k), str(v)),
            )
    return {"ok": True}
