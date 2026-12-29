from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from config import USE_POSTGRES
from models import get_conn, ph, seed_defaults_for_user
from schemas import PreferencesPayload
from security import get_current_user

router = APIRouter(prefix="/api", tags=["Settings & Preferences"])


@router.get("/settings")
def get_settings(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        rows = conn.execute(f"SELECT key, value FROM settings WHERE user_id = {ph()}", (uid,)).fetchall()
    return {"settings": {r["key"]: r["value"] for r in rows}}


@router.put("/settings")
def update_settings(payload: dict[str, Any], current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        for k, v in payload.items():
            if USE_POSTGRES:
                conn.execute(
                    """
                    INSERT INTO settings (user_id, key, value) VALUES (%s, %s, %s)
                    ON CONFLICT(user_id, key) DO UPDATE SET value=EXCLUDED.value
                    """,
                    (uid, str(k), str(v)),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?)
                    ON CONFLICT(user_id, key) DO UPDATE SET value=excluded.value
                    """,
                    (uid, str(k), str(v)),
                )
    return {"ok": True}


@router.get("/preferences")
def get_preferences(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        row = conn.execute(f"SELECT * FROM user_preferences WHERE user_id = {ph()}", (uid,)).fetchone()
        if not row:
            seed_defaults_for_user(conn, uid, 145)
            row = conn.execute(f"SELECT * FROM user_preferences WHERE user_id = {ph()}", (uid,)).fetchone()
    d = dict(row)
    d["user_id"] = str(d["user_id"])
    if d.get("updated_at") is not None:
        d["updated_at"] = str(d["updated_at"])
    return {"preferences": d}


@router.put("/preferences")
def update_preferences(payload: PreferencesPayload, current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        if USE_POSTGRES:
            conn.execute(
                """
                INSERT INTO user_preferences (user_id, theme, default_city, default_platform, assumed_avg_mins, updated_at)
                VALUES (%s, %s, %s, %s, %s, NOW())
                ON CONFLICT(user_id) DO UPDATE SET
                  theme=EXCLUDED.theme,
                  default_city=EXCLUDED.default_city,
                  default_platform=EXCLUDED.default_platform,
                  assumed_avg_mins=EXCLUDED.assumed_avg_mins,
                  updated_at=NOW()
                """,
                (uid, payload.theme, payload.default_city, payload.default_platform, payload.assumed_avg_mins),
            )
        else:
            conn.execute(
                """
                INSERT INTO user_preferences (user_id, theme, default_city, default_platform, assumed_avg_mins, updated_at)
                VALUES (?, ?, ?, ?, ?, datetime('now'))
                ON CONFLICT(user_id) DO UPDATE SET
                  theme=excluded.theme,
                  default_city=excluded.default_city,
                  default_platform=excluded.default_platform,
                  assumed_avg_mins=excluded.assumed_avg_mins,
                  updated_at=datetime('now')
                """,
                (uid, payload.theme, payload.default_city, payload.default_platform, payload.assumed_avg_mins),
            )
    return {"ok": True}
