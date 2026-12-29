from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from typing import Any

from cryptography.fernet import Fernet
from fastapi import Header, HTTPException

from config import TOKEN_ENCRYPTION_KEY, USE_POSTGRES
from models import get_conn, ph, row_to_user


def _fernet() -> Fernet:
    digest = hashlib.sha256(TOKEN_ENCRYPTION_KEY.encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def encrypt_secret(plaintext: str) -> str:
    return _fernet().encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str) -> str:
    return _fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
    return f"scrypt${salt.hex()}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or stored_hash == "PENDING_SETUP" or not stored_hash.startswith("scrypt$"):
        return False
    try:
        _, salt_hex, hash_hex = stored_hash.split("$", 2)
        salt = bytes.fromhex(salt_hex)
        dk = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1)
        return hmac.compare_digest(dk.hex(), hash_hex)
    except Exception:
        return False


def extract_bearer(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return authorization.strip()


def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    token = extract_bearer(authorization)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required")
    active_check = "TRUE" if USE_POSTGRES else "1"
    with get_conn() as conn:
        row = conn.execute(
            f"""
            SELECT u.id, u.username, u.email, u.is_active, u.is_owner, u.created_at, u.updated_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token = {ph()} AND u.is_active = {active_check}
            """,
            (token,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return row_to_user(row)
