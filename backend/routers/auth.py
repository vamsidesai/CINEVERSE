from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException

from config import USE_POSTGRES
from models import get_conn, ph, row_to_user, seed_defaults_for_user
from schemas import (
    AuthForgotPayload,
    AuthLoginPayload,
    AuthProfileUpdatePayload,
    AuthRegisterPayload,
    AuthResetPayload,
)
from security import extract_bearer, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["Auth"])


@router.get("/status")
def auth_status():
    with get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        owner_flag = "TRUE" if USE_POSTGRES else "1"
        pending_owner = conn.execute(
            f"SELECT email FROM users WHERE is_owner = {owner_flag} AND password_hash = 'PENDING_SETUP' LIMIT 1"
        ).fetchone()
    return {
        "hasUsers": cnt > 0,
        "userCount": cnt,
        "pendingOwnerEmail": pending_owner["email"] if pending_owner else None,
    }


@router.post("/register", status_code=201)
def auth_register(payload: AuthRegisterPayload):
    email = payload.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Enter a valid email address")
    pw_hash = hash_password(payload.password)
    display_name = payload.username.strip() or email.split("@")[0]

    with get_conn() as conn:
        existing = conn.execute(
            f"SELECT id, password_hash FROM users WHERE email = {ph()}",
            (email,),
        ).fetchone()

        if existing:
            if existing["password_hash"] == "PENDING_SETUP":
                user_id = str(existing["id"])
                now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
                conn.execute(
                    f"UPDATE users SET username = {ph()}, password_hash = {ph()}, updated_at = {now_sql} WHERE id = {ph()}",
                    (display_name, pw_hash, user_id),
                )
            else:
                raise HTTPException(status_code=409, detail="An account with this email already exists")
        else:
            user_id = str(uuid.uuid4())
            flags_sql = "TRUE, FALSE" if USE_POSTGRES else "1, 0"
            conn.execute(
                f"INSERT INTO users (id, username, email, password_hash, is_active, is_owner) VALUES ({ph()}, {ph()}, {ph()}, {ph()}, {flags_sql})",
                (user_id, display_name, email, pw_hash),
            )
            seed_defaults_for_user(conn, user_id, 145)

        row = conn.execute(
            f"SELECT id, username, email, is_active, is_owner, created_at, updated_at FROM users WHERE id = {ph()}",
            (user_id,),
        ).fetchone()
        token = secrets.token_urlsafe(32)
        conn.execute(f"INSERT INTO sessions (token, user_id) VALUES ({ph()}, {ph()})", (token, user_id))

    return {"token": token, "user": row_to_user(row)}


@router.post("/login")
def auth_login(payload: AuthLoginPayload):
    email = payload.email.strip().lower()
    with get_conn() as conn:
        user = conn.execute(
            f"SELECT id, username, email, password_hash, is_active, is_owner, created_at, updated_at FROM users WHERE email = {ph()}",
            (email,),
        ).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Invalid email or password")
        if user["password_hash"] == "PENDING_SETUP":
            raise HTTPException(
                status_code=403,
                detail="Owner account password not set yet. Use 'Create account' or 'Forgot password?' to set your password.",
            )
        if not bool(user["is_active"]):
            raise HTTPException(status_code=403, detail="Account is disabled")
        if not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")

        token = secrets.token_urlsafe(32)
        conn.execute(f"INSERT INTO sessions (token, user_id) VALUES ({ph()}, {ph()})", (token, str(user["id"])))

    return {"token": token, "user": row_to_user(user)}


@router.post("/logout")
def auth_logout(authorization: str | None = Header(default=None)):
    token = extract_bearer(authorization)
    if token:
        with get_conn() as conn:
            conn.execute(f"DELETE FROM sessions WHERE token = {ph()}", (token,))
    return {"ok": True}


@router.get("/me")
def auth_me(current_user: dict[str, Any] = Depends(get_current_user)):
    return {"user": current_user}


@router.put("/me")
def auth_update_me(payload: AuthProfileUpdatePayload, current_user: dict[str, Any] = Depends(get_current_user)):
    username = payload.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="Display name cannot be empty")
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    with get_conn() as conn:
        conn.execute(
            f"UPDATE users SET username = {ph()}, updated_at = {now_sql} WHERE id = {ph()}",
            (username, current_user["id"]),
        )
        row = conn.execute(
            f"SELECT id, username, email, is_active, is_owner, created_at, updated_at FROM users WHERE id = {ph()}",
            (current_user["id"],),
        ).fetchone()
    return {"user": row_to_user(row)}


@router.post("/forgot-password")
def auth_forgot_password(payload: AuthForgotPayload):
    email = payload.email.strip().lower()
    with get_conn() as conn:
        user = conn.execute(f"SELECT id FROM users WHERE email = {ph()}", (email,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="No account found with that email")
        reset_token = secrets.token_urlsafe(18)
        expires = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        used_val = "FALSE" if USE_POSTGRES else "0"
        conn.execute(
            f"INSERT INTO password_resets (token, user_id, expires_at, used) VALUES ({ph()}, {ph()}, {ph()}, {used_val})",
            (reset_token, str(user["id"]), expires),
        )
    return {"ok": True, "reset_token": reset_token, "expires_in_minutes": 15}


@router.post("/reset-password")
def auth_reset_password(payload: AuthResetPayload):
    email = payload.email.strip().lower()
    pw_hash = hash_password(payload.new_password)
    with get_conn() as conn:
        user = conn.execute(f"SELECT id, password_hash FROM users WHERE email = {ph()}", (email,)).fetchone()
        if not user:
            raise HTTPException(status_code=404, detail="No account found with that email")
        user_id = str(user["id"])

        if user["password_hash"] != "PENDING_SETUP":
            if not payload.reset_token:
                raise HTTPException(status_code=400, detail="Reset token is required. Request one via Forgot password first.")
            rec = conn.execute(
                f"SELECT token, expires_at, used FROM password_resets WHERE token = {ph()} AND user_id = {ph()}",
                (payload.reset_token.strip(), user_id),
            ).fetchone()
            if not rec or bool(rec["used"]):
                raise HTTPException(status_code=400, detail="Invalid or already used reset token")
            exp_val = rec["expires_at"]
            exp_dt = exp_val if isinstance(exp_val, datetime) else datetime.fromisoformat(str(exp_val))
            if exp_dt.tzinfo is None:
                exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) > exp_dt:
                raise HTTPException(status_code=400, detail="Reset token expired. Please request a new one.")
            used_true = "TRUE" if USE_POSTGRES else "1"
            conn.execute(f"UPDATE password_resets SET used = {used_true} WHERE token = {ph()}", (rec["token"],))

        now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
        conn.execute(
            f"UPDATE users SET password_hash = {ph()}, updated_at = {now_sql} WHERE id = {ph()}",
            (pw_hash, user_id),
        )
        conn.execute(f"DELETE FROM sessions WHERE user_id = {ph()}", (user_id,))
    return {"ok": True}
