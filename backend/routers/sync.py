from __future__ import annotations

import base64
import html as html_lib
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import HTMLResponse

from config import (
    FRONTEND_URL,
    USE_POSTGRES,
    get_google_oauth_config,
)
from models import get_conn, ph, row_to_visit, upsert_visit
from schemas import GmailConnectPayload, GmailScanPayload, SyncConfirmPayload
from security import decrypt_secret, encrypt_secret, get_current_user
from services.ticket_parser import (
    extract_ticket_upload,
    find_duplicate_visit,
    parse_booking_text,
)

router = APIRouter(prefix="/api/sync", tags=["Sync & Imports"])

GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "openid",
    "email",
]
ALLOWED_UPLOAD_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".pdf", ".eml"}
MAX_UPLOAD_BYTES = 12 * 1024 * 1024


def _is_google_oauth_configured() -> bool:
    cid, csec, _ = get_google_oauth_config()
    if not cid or not csec:
        return False
    if any(ch in cid for ch in ("<", ">")) or any(ch in csec for ch in ("<", ">")):
        return False
    if not cid.endswith(".apps.googleusercontent.com"):
        return False
    return True


def _load_user_defaults(conn: Any, user_id: str) -> tuple[str, str]:
    row = conn.execute(
        f"SELECT default_city, default_platform FROM user_preferences WHERE user_id = {ph()}",
        (user_id,),
    ).fetchone()
    if not row:
        return "Bengaluru", "BookMyShow"
    return row["default_city"] or "Bengaluru", row["default_platform"] or "BookMyShow"


def _load_user_visits(conn: Any, user_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        f"SELECT * FROM visits WHERE user_id = {ph()} ORDER BY show_date ASC, id ASC",
        (user_id,),
    ).fetchall()
    return [row_to_visit(r) for r in rows]


def _b64url_decode(data: str) -> str:
    if not data:
        return ""
    padded = data + "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8", errors="replace")


def _extract_gmail_body(payload: dict[str, Any]) -> str:
    plain_parts: list[str] = []
    html_parts: list[str] = []

    def walk(part: dict[str, Any]) -> None:
        mime = (part.get("mimeType") or "").lower()
        body_data = (part.get("body") or {}).get("data")
        if body_data:
            decoded = _b64url_decode(body_data)
            if mime == "text/plain":
                plain_parts.append(decoded)
            elif mime == "text/html":
                html_parts.append(decoded)
        for sub in part.get("parts") or []:
            walk(sub)

    walk(payload)
    if plain_parts:
        return "\n".join(plain_parts).strip()
    raw_html = "\n".join(html_parts)
    cleaned = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html)
    cleaned = re.sub(r"(?i)<(br|p|div|tr|li|h[1-6])[^>]*>", "\n", cleaned)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = html_lib.unescape(cleaned)
    return "\n".join(re.sub(r"\s+", " ", ln).strip() for ln in cleaned.splitlines() if ln.strip())


def _refresh_gmail_access_token(refresh_token: str) -> str:
    cid, csec, _ = get_google_oauth_config()
    with httpx.Client(timeout=15.0) as client:
        resp = client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": cid,
                "client_secret": csec,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail="Gmail access token expired or was revoked. Reconnect this Gmail account.",
        )
    token = resp.json().get("access_token")
    if not token:
        raise HTTPException(status_code=502, detail="Google did not return an access token")
    return token


@router.get("/gmail/status")
def gmail_sync_status(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT id, gmail_email, scopes, last_synced_at, created_at
            FROM gmail_connections
            WHERE user_id = {ph()}
            ORDER BY created_at ASC
            """,
            (uid,),
        ).fetchall()
    accounts = [
        {
            "id": str(r["id"]),
            "gmail_email": r["gmail_email"],
            "scopes": r["scopes"],
            "last_synced_at": str(r["last_synced_at"]) if r["last_synced_at"] else None,
            "created_at": str(r["created_at"]) if r["created_at"] else None,
        }
        for r in rows
    ]
    _, _, redir = get_google_oauth_config()
    return {
        "configured": _is_google_oauth_configured(),
        "redirect_uri": redir,
        "scopes": GMAIL_SCOPES,
        "accounts": accounts,
    }


@router.post("/gmail/connect")
def gmail_connect_url(
    payload: GmailConnectPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    if not _is_google_oauth_configured():
        raise HTTPException(
            status_code=503,
            detail=(
                "Google OAuth credentials are not configured yet. Set GOOGLE_CLIENT_ID and "
                "GOOGLE_CLIENT_SECRET in .env (with gmail.readonly scope), or import .eml / QR screenshots directly."
            ),
        )
    state = secrets.token_urlsafe(24)
    expires = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
    origin = (payload.frontend_origin or FRONTEND_URL).strip()
    with get_conn() as conn:
        conn.execute(
            f"INSERT INTO oauth_states (state, user_id, frontend_origin, expires_at) VALUES ({ph()}, {ph()}, {ph()}, {ph()})",
            (state, current_user["id"], origin, expires),
        )
    cid, _, redir = get_google_oauth_config()
    oauth_params: dict[str, str] = {
        "client_id": cid,
        "redirect_uri": redir,
        "response_type": "code",
        "scope": " ".join(GMAIL_SCOPES),
        "access_type": "offline",
        "prompt": "consent",
        "include_granted_scopes": "true",
        "state": state,
    }
    if payload.login_hint.strip():
        oauth_params["login_hint"] = payload.login_hint.strip().lower()
    params = urlencode(oauth_params)
    return {
        "auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
        "state": state,
    }


@router.get("/gmail/callback", response_class=HTMLResponse)
def gmail_oauth_callback(
    code: str = Query(default=""),
    state: str = Query(default=""),
    error: str = Query(default=""),
):
    if error:
        safe_err = html_lib.escape(error)
        return HTMLResponse(
            f"<html><body style='background:#111215;color:#f2f2f3;font-family:sans-serif;padding:32px'>"
            f"<h3>Gmail connection cancelled</h3><p>{safe_err}</p>"
            f"<script>if(window.opener){{window.opener.postMessage({{type:'cineverse-gmail-error',error:{safe_err!r}}},'*');setTimeout(()=>window.close(),1200);}}</script>"
            f"</body></html>",
            status_code=400,
        )
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing OAuth code or state")

    with get_conn() as conn:
        st_row = conn.execute(
            f"SELECT state, user_id, frontend_origin, expires_at FROM oauth_states WHERE state = {ph()}",
            (state,),
        ).fetchone()
        if not st_row:
            raise HTTPException(status_code=400, detail="Invalid or expired OAuth state")
        conn.execute(f"DELETE FROM oauth_states WHERE state = {ph()}", (state,))
        expires_raw = str(st_row["expires_at"])
        exp_dt = datetime.fromisoformat(expires_raw.replace("Z", "+00:00"))
        if exp_dt.tzinfo is None:
            exp_dt = exp_dt.replace(tzinfo=timezone.utc)
        if exp_dt < datetime.now(timezone.utc):
            raise HTTPException(status_code=400, detail="OAuth session expired; please retry connecting Gmail")
        user_id = str(st_row["user_id"])
        origin = st_row["frontend_origin"] or FRONTEND_URL

    cid, csec, redir = get_google_oauth_config()
    with httpx.Client(timeout=15.0) as client:
        tok_resp = client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": cid,
                "client_secret": csec,
                "redirect_uri": redir,
                "grant_type": "authorization_code",
            },
        )
        if tok_resp.status_code != 200:
            raise HTTPException(status_code=502, detail="Failed to exchange Google OAuth authorization code")
        tok_json = tok_resp.json()
        access_token = tok_json.get("access_token")
        refresh_token = tok_json.get("refresh_token")
        scope_str = tok_json.get("scope") or " ".join(GMAIL_SCOPES)
        if not access_token:
            raise HTTPException(status_code=502, detail="Google did not return an access token")

        prof_resp = client.get(
            "https://gmail.googleapis.com/gmail/v1/users/me/profile",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if prof_resp.status_code != 200:
            raise HTTPException(status_code=502, detail="Failed to read Gmail profile email address")
        gmail_email = (prof_resp.json().get("emailAddress") or "").strip().lower()
        if not gmail_email:
            raise HTTPException(status_code=502, detail="Unable to determine connected Gmail email")

    if not refresh_token:
        raise HTTPException(
            status_code=400,
            detail="Google did not return a refresh token. Remove CINEVERSE access in Google Account permissions and reconnect.",
        )

    encrypted_rt = encrypt_secret(refresh_token)
    conn_id = str(uuid.uuid4())
    with get_conn() as conn:
        if USE_POSTGRES:
            conn.execute(
                """
                INSERT INTO gmail_connections (id, user_id, gmail_email, encrypted_refresh_token, scopes, updated_at)
                VALUES (%s, %s, %s, %s, %s, NOW())
                ON CONFLICT(user_id, gmail_email) DO UPDATE SET
                  encrypted_refresh_token=EXCLUDED.encrypted_refresh_token,
                  scopes=EXCLUDED.scopes,
                  updated_at=NOW()
                """,
                (conn_id, user_id, gmail_email, encrypted_rt, scope_str),
            )
        else:
            conn.execute(
                """
                INSERT INTO gmail_connections (id, user_id, gmail_email, encrypted_refresh_token, scopes, updated_at)
                VALUES (?, ?, ?, ?, ?, datetime('now'))
                ON CONFLICT(user_id, gmail_email) DO UPDATE SET
                  encrypted_refresh_token=excluded.encrypted_refresh_token,
                  scopes=excluded.scopes,
                  updated_at=datetime('now')
                """,
                (conn_id, user_id, gmail_email, encrypted_rt, scope_str),
            )

    escaped_email = html_lib.escape(gmail_email)
    escaped_origin = html_lib.escape(origin)
    return HTMLResponse(
        f"""<!doctype html>
<html>
  <body style="background:#111215;color:#f2f2f3;font-family:Manrope,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0">
    <div style="background:#16181d;border:1px solid rgba(226,176,74,0.4);border-radius:10px;padding:24px 28px;text-align:center;max-width:420px">
      <h3 style="margin:0 0 8px;color:#e2b04a">Gmail Connected</h3>
      <p style="margin:0 0 12px;font-size:14px">{escaped_email} is now linked to your CINEVERSE account.</p>
      <p style="margin:0;font-size:12px;color:#8f939e">Returning to CINEVERSE...</p>
    </div>
    <script>
      if (window.opener) {{
        window.opener.postMessage({{ type: 'cineverse-gmail-connected', email: {escaped_email!r} }}, '*');
        setTimeout(() => window.close(), 700);
      }} else {{
        setTimeout(() => {{ window.location.href = {escaped_origin!r}; }}, 900);
      }}
    </script>
  </body>
</html>"""
    )


@router.delete("/gmail/accounts/{connection_id}")
def disconnect_gmail_account(
    connection_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_conn() as conn:
        res = conn.execute(
            f"DELETE FROM gmail_connections WHERE id = {ph()} AND user_id = {ph()}",
            (connection_id, uid),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Connected Gmail account not found")
    return {"ok": True, "deletedId": connection_id}


@router.post("/gmail/scan")
def scan_connected_gmails(
    payload: GmailScanPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    if not _is_google_oauth_configured():
        raise HTTPException(status_code=503, detail="Google OAuth is not configured on the server")

    uid = current_user["id"]
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT id, gmail_email, encrypted_refresh_token FROM gmail_connections WHERE user_id = {ph()}",
            (uid,),
        ).fetchall()
        default_city, default_platform = _load_user_defaults(conn, uid)
        existing_visits = _load_user_visits(conn, uid)

    if payload.connection_ids:
        selected = [r for r in rows if str(r["id"]) in set(payload.connection_ids)]
    else:
        selected = list(rows)

    if not selected:
        raise HTTPException(status_code=400, detail="No connected Gmail accounts selected")

    after_q = payload.date_from.replace("-", "/")
    before_dt = datetime.strptime(payload.date_to, "%Y-%m-%d") + timedelta(days=1)
    before_q = before_dt.strftime("%Y/%m/%d")
    gmail_query = (
        f'(from:(bookmyshow OR district OR zomato) OR subject:("Booking Confirmed" OR "Ticket Confirmed" OR "Your Tickets" OR "M-Ticket")) '
        f"after:{after_q} before:{before_q}"
    )

    candidates: list[dict[str, Any]] = []
    seen_keys: set[str] = set()
    skipped_count = 0
    scanned_accounts: list[str] = []

    with httpx.Client(timeout=20.0) as client:
        for acc in selected:
            gmail_email = acc["gmail_email"]
            scanned_accounts.append(gmail_email)
            refresh_token = decrypt_secret(acc["encrypted_refresh_token"])
            access_token = _refresh_gmail_access_token(refresh_token)
            headers = {"Authorization": f"Bearer {access_token}"}

            list_resp = client.get(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages",
                headers=headers,
                params={"q": gmail_query, "maxResults": 100},
            )
            if list_resp.status_code != 200:
                raise HTTPException(status_code=502, detail=f"Failed to search Gmail messages for {gmail_email}")

            for msg_ref in list_resp.json().get("messages") or []:
                msg_id = msg_ref["id"]
                msg_resp = client.get(
                    f"https://gmail.googleapis.com/gmail/v1/users/me/messages/{msg_id}",
                    headers=headers,
                    params={"format": "full"},
                )
                if msg_resp.status_code != 200:
                    continue
                msg_json = msg_resp.json()
                hdrs = {
                    (h.get("name") or "").lower(): h.get("value") or ""
                    for h in (msg_json.get("payload") or {}).get("headers") or []
                }
                body_text = _extract_gmail_body(msg_json.get("payload") or {})
                parsed = parse_booking_text(
                    body_text,
                    subject=hdrs.get("subject", ""),
                    sender=hdrs.get("from", ""),
                    source_account=gmail_email,
                    default_city=default_city,
                    default_platform=default_platform,
                )
                if parsed.get("skip_reason") or not parsed.get("movie_title"):
                    skipped_count += 1
                    continue

                dedupe_key = (
                    parsed.get("booking_id")
                    or f"{parsed['movie_title'].lower()}|{parsed['show_date']}|{parsed.get('show_time', '')}|{parsed.get('theater_name', '').lower()}"
                )
                if dedupe_key in seen_keys:
                    continue
                seen_keys.add(dedupe_key)

                parsed["duplicate_of"] = find_duplicate_visit(parsed, existing_visits)
                parsed["temp_key"] = f"{acc['id']}:{msg_id}"
                candidates.append(parsed)

            with get_conn() as conn:
                now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
                conn.execute(
                    f"UPDATE gmail_connections SET last_synced_at = {now_sql}, updated_at = {now_sql} WHERE id = {ph()} AND user_id = {ph()}",
                    (str(acc["id"]), uid),
                )

    return {
        "candidates": candidates,
        "scanned_accounts": scanned_accounts,
        "skipped_count": skipped_count,
    }


@router.post("/ticket-upload")
async def upload_ticket_for_sync(
    file: UploadFile = File(...),
    current_user: dict[str, Any] = Depends(get_current_user),
):
    filename = (file.filename or "ticket.png").strip()
    ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Upload a PNG/JPG/WEBP QR screenshot, PDF ticket, or .eml email.",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large (max 12 MB)")

    uid = current_user["id"]
    with get_conn() as conn:
        default_city, default_platform = _load_user_defaults(conn, uid)
        existing_visits = _load_user_visits(conn, uid)

    result = extract_ticket_upload(
        filename,
        raw_bytes,
        default_city=default_city,
        default_platform=default_platform,
    )
    candidate = result["candidate"]
    candidate["duplicate_of"] = find_duplicate_visit(candidate, existing_visits)
    candidate["temp_key"] = f"upload-{int(time.time() * 1000)}"
    return {
        "candidate": candidate,
        "qr_payloads": result["qr_payloads"],
        "extracted_text": result["extracted_text"],
        "source_kind": result["source_kind"],
    }


@router.post("/confirm")
def confirm_synced_visits(
    payload: SyncConfirmPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    if not payload.visits:
        raise HTTPException(status_code=400, detail="Select at least one ticket to import")

    uid = current_user["id"]
    base_ts = int(time.time() * 1000)
    saved_ids: list[int] = []
    with get_conn() as conn:
        for idx, item in enumerate(payload.visits):
            clean_item = dict(item)
            if not clean_item.get("movie_title") or not clean_item.get("show_date"):
                raise HTTPException(status_code=400, detail="Each synced booking needs a movie title and show date")
            if not clean_item.get("theater_name"):
                clean_item["theater_name"] = "Cinema Theater"
            if clean_item.get("id") is None:
                clean_item["id"] = base_ts + idx
            vid = upsert_visit(conn, clean_item, uid)
            saved_ids.append(vid)
        visits = _load_user_visits(conn, uid)

    return {"ok": True, "saved_count": len(saved_ids), "saved_ids": saved_ids, "visits": visits}
