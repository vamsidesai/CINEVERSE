from __future__ import annotations

import hashlib
import secrets
import uuid
from typing import Any

from fastapi import APIRouter, Depends

from config import FORWARDING_BASE_EMAIL, USE_POSTGRES
from models import get_conn, ph
from schemas import ForwardingTogglePayload
from security import get_current_user

router = APIRouter(prefix="/api/forwarding", tags=["Forwarding"])


def _build_address(alias_token: str) -> str:
    local, domain = FORWARDING_BASE_EMAIL.split("@", 1)
    return f"{local}+{alias_token}@{domain}"


def _hash_token(alias_token: str) -> str:
    return hashlib.sha256(alias_token.strip().lower().encode("utf-8")).hexdigest()


def _create_forwarding_row(conn: Any, user_id: str) -> dict[str, Any]:
    alias_token = f"cv_{secrets.token_hex(6)}"
    token_hash = _hash_token(alias_token)
    fwd_email = _build_address(alias_token)
    row_id = str(uuid.uuid4())
    active_val = "TRUE" if USE_POSTGRES else "1"
    conn.execute(
        f"""
        INSERT INTO forwarding_addresses (id, user_id, alias_token, token_hash, forwarding_email, is_active)
        VALUES ({ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {active_val})
        """,
        (row_id, user_id, alias_token, token_hash, fwd_email),
    )
    return {
        "id": row_id,
        "user_id": user_id,
        "alias_token": alias_token,
        "forwarding_email": fwd_email,
        "is_active": True,
        "last_received_at": None,
        "created_at": None,
    }


def _row_to_forwarding(row: Any) -> dict[str, Any]:
    d = dict(row)
    return {
        "id": str(d["id"]),
        "forwarding_email": d["forwarding_email"],
        "alias_token": d["alias_token"],
        "base_mailbox": FORWARDING_BASE_EMAIL,
        "is_active": bool(d["is_active"]),
        "last_received_at": str(d["last_received_at"]) if d.get("last_received_at") else None,
        "created_at": str(d["created_at"]) if d.get("created_at") else None,
    }


@router.get("/address")
def get_forwarding_address(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        row = conn.execute(
            f"""
            SELECT id, user_id, alias_token, forwarding_email, is_active, last_received_at, created_at
            FROM forwarding_addresses
            WHERE user_id = {ph()} AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (uid,),
        ).fetchone()
        if not row:
            _create_forwarding_row(conn, uid)
            row = conn.execute(
                f"""
                SELECT id, user_id, alias_token, forwarding_email, is_active, last_received_at, created_at
                FROM forwarding_addresses
                WHERE user_id = {ph()} AND revoked_at IS NULL
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (uid,),
            ).fetchone()
    return {"forwarding": _row_to_forwarding(row)}


@router.post("/address/toggle")
def toggle_forwarding_address(
    payload: ForwardingTogglePayload,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    val = bool(payload.is_active) if USE_POSTGRES else (1 if payload.is_active else 0)
    with get_conn() as conn:
        row = conn.execute(
            f"SELECT id FROM forwarding_addresses WHERE user_id = {ph()} AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1",
            (uid,),
        ).fetchone()
        if not row:
            _create_forwarding_row(conn, uid)
        conn.execute(
            f"UPDATE forwarding_addresses SET is_active = {ph()}, updated_at = {now_sql} WHERE user_id = {ph()} AND revoked_at IS NULL",
            (val, uid),
        )
        updated = conn.execute(
            f"""
            SELECT id, user_id, alias_token, forwarding_email, is_active, last_received_at, created_at
            FROM forwarding_addresses
            WHERE user_id = {ph()} AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (uid,),
        ).fetchone()
    return {"forwarding": _row_to_forwarding(updated)}


@router.post("/address/regenerate")
def regenerate_forwarding_address(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    inactive_val = "FALSE" if USE_POSTGRES else "0"
    with get_conn() as conn:
        conn.execute(
            f"""
            UPDATE forwarding_addresses
            SET is_active = {inactive_val}, revoked_at = {now_sql}, updated_at = {now_sql}
            WHERE user_id = {ph()} AND revoked_at IS NULL
            """,
            (uid,),
        )
        _create_forwarding_row(conn, uid)
        created = conn.execute(
            f"""
            SELECT id, user_id, alias_token, forwarding_email, is_active, last_received_at, created_at
            FROM forwarding_addresses
            WHERE user_id = {ph()} AND revoked_at IS NULL
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (uid,),
        ).fetchone()
    return {"forwarding": _row_to_forwarding(created)}
