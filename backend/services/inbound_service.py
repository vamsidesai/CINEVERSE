from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import re
import threading
import time
import uuid
from collections import defaultdict, deque
from email.utils import getaddresses
from typing import Any

from fastapi import HTTPException

from config import (
    INBOUND_MAX_ATTACHMENT_BYTES,
    INBOUND_MAX_ATTACHMENTS,
    INBOUND_MAX_PAYLOAD_BYTES,
    INBOUND_PROVIDER,
    INBOUND_RATE_LIMIT_PER_MIN,
    INBOUND_WEBHOOK_SECRET,
    MAILGUN_WEBHOOK_SIGNING_KEY,
    MAX_JOB_ATTEMPTS,
    POSTMARK_WEBHOOK_TOKEN,
    QUEUE_MAX_PENDING_JOBS,
    USE_POSTGRES,
)
from models import get_conn, ph

logger = logging.getLogger("cineverse.inbound")

ALLOWED_MIME_BY_EXT: dict[str, set[str]] = {
    ".pdf": {"application/pdf", "application/x-pdf", "application/octet-stream"},
    ".png": {"image/png"},
    ".jpg": {"image/jpeg", "image/jpg"},
    ".jpeg": {"image/jpeg", "image/jpg"},
    ".webp": {"image/webp"},
    ".eml": {"message/rfc822", "text/plain", "application/octet-stream"},
}

_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)
_RATE_LOCK = threading.Lock()


def check_rate_limit(bucket_key: str, limit: int = INBOUND_RATE_LIMIT_PER_MIN) -> None:
    """Enforce a 60-second sliding-window rate limit."""
    now = time.monotonic()
    cutoff = now - 60.0
    with _RATE_LOCK:
        dq = _RATE_BUCKETS[bucket_key]
        while dq and dq[0] < cutoff:
            dq.popleft()
        if len(dq) >= max(1, limit):
            raise HTTPException(
                status_code=429,
                detail="Inbound webhook rate limit exceeded",
                headers={"Retry-After": "60"},
            )
        dq.append(now)


def reset_rate_limits() -> None:
    """Clear in-memory rate-limit counters (used in unit tests)."""
    with _RATE_LOCK:
        _RATE_BUCKETS.clear()


def sign_webhook_payload(raw_body: bytes, timestamp: str, secret: str) -> str:
    msg = f"{timestamp}.".encode("utf-8") + raw_body
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def verify_webhook_request(provider: str, headers: dict[str, str], raw_body: bytes) -> None:
    """Validate inbound webhook authentication/signature without trusting payload body claims."""
    if len(raw_body) > INBOUND_MAX_PAYLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Inbound email payload exceeds allowed limit")

    norm_headers = {k.lower(): v for k, v in headers.items()}
    prov = (provider or INBOUND_PROVIDER).strip().lower()

    if prov == "signed_webhook":
        if not INBOUND_WEBHOOK_SECRET:
            raise HTTPException(status_code=503, detail="Inbound webhook secret is not configured")
        ts = (norm_headers.get("x-cineverse-timestamp") or "").strip()
        sig = (norm_headers.get("x-cineverse-signature") or "").strip()
        if not ts or not sig:
            raise HTTPException(status_code=401, detail="Missing webhook signature headers")
        try:
            ts_int = int(ts)
        except ValueError as exc:
            raise HTTPException(status_code=401, detail="Invalid webhook timestamp") from exc
        if abs(int(time.time()) - ts_int) > 300:
            raise HTTPException(status_code=401, detail="Expired webhook signature timestamp")
        sig_hex = sig.split("=", 1)[1] if sig.startswith("sha256=") else sig
        expected = sign_webhook_payload(raw_body, ts, INBOUND_WEBHOOK_SECRET)
        if not hmac.compare_digest(sig_hex.lower(), expected.lower()):
            raise HTTPException(status_code=403, detail="Invalid webhook signature")
        return

    if prov == "postmark":
        if not POSTMARK_WEBHOOK_TOKEN:
            raise HTTPException(status_code=503, detail="Postmark webhook token not configured")
        tok = (norm_headers.get("x-postmark-token") or "").strip()
        if not tok or not hmac.compare_digest(tok, POSTMARK_WEBHOOK_TOKEN):
            raise HTTPException(status_code=403, detail="Invalid Postmark token")
        return

    if prov == "mailgun":
        if not MAILGUN_WEBHOOK_SIGNING_KEY:
            raise HTTPException(status_code=503, detail="Mailgun signing key not configured")
        try:
            data = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(status_code=400, detail="Invalid Mailgun webhook JSON") from exc
        sig_obj = data.get("signature") or {}
        ts = str(sig_obj.get("timestamp") or "")
        tok = str(sig_obj.get("token") or "")
        sig = str(sig_obj.get("signature") or "")
        if not ts or not tok or not sig:
            raise HTTPException(status_code=401, detail="Missing Mailgun signature fields")
        expected = hmac.new(
            MAILGUN_WEBHOOK_SIGNING_KEY.encode("utf-8"),
            f"{ts}{tok}".encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(sig.lower(), expected.lower()):
            raise HTTPException(status_code=403, detail="Invalid Mailgun signature")
        return

    raise HTTPException(status_code=400, detail=f"Unsupported inbound provider: {prov}")


def _extract_alias_tokens(recipient_candidates: list[str]) -> list[str]:
    """Extract subaddress tokens strictly from trusted recipient header values."""
    tokens: list[str] = []
    parsed_addrs = getaddresses([c for c in recipient_candidates if c])
    for _, addr in parsed_addrs:
        if "@" not in addr:
            continue
        local = addr.split("@", 1)[0].strip().lower()
        if "+" not in local:
            continue
        alias = local.split("+", 1)[1].strip()
        if re.fullmatch(r"cv_[a-f0-9]{8,32}", alias) and alias not in tokens:
            tokens.append(alias)
    return tokens


def _matches_magic_bytes(ext: str, content: bytes) -> bool:
    if ext == ".pdf":
        return content.lstrip()[:5] == b"%PDF-"
    if ext == ".png":
        return content.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return content.startswith(b"\xff\xd8\xff")
    if ext == ".webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if ext == ".eml":
        head = content[:1024].decode("utf-8", errors="ignore")
        return bool(re.search(r"^(from|subject|to|received|date):", head, re.I | re.M))
    return False


def validate_attachments(raw_attachments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Validate extension, MIME, byte size, and file magic headers for email attachments."""
    if len(raw_attachments) > INBOUND_MAX_ATTACHMENTS:
        raise HTTPException(
            status_code=400,
            detail=f"Too many attachments (max {INBOUND_MAX_ATTACHMENTS})",
        )
    validated: list[dict[str, Any]] = []
    for item in raw_attachments:
        filename = (item.get("filename") or "").strip()
        if not filename or "/" in filename or "\\" in filename or "\x00" in filename:
            raise HTTPException(status_code=400, detail="Invalid attachment filename")
        ext = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in ALLOWED_MIME_BY_EXT:
            raise HTTPException(status_code=415, detail=f"Disallowed attachment type: {ext or 'unknown'}")

        ctype = (item.get("content_type") or "application/octet-stream").split(";", 1)[0].strip().lower()
        if ctype not in ALLOWED_MIME_BY_EXT[ext]:
            raise HTTPException(status_code=415, detail=f"Mismatched attachment MIME type: {ctype}")

        b64_data = item.get("content_base64") or ""
        try:
            blob = base64.b64decode(b64_data, validate=True)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 encoding for {filename}") from exc

        if not blob:
            raise HTTPException(status_code=400, detail=f"Empty attachment: {filename}")
        if len(blob) > INBOUND_MAX_ATTACHMENT_BYTES:
            raise HTTPException(status_code=413, detail=f"Attachment {filename} exceeds size limit")
        if not _matches_magic_bytes(ext, blob):
            raise HTTPException(status_code=415, detail=f"Attachment {filename} failed content signature check")

        validated.append(
            {
                "id": str(uuid.uuid4()),
                "filename": filename[:180],
                "content_type": ctype,
                "size_bytes": len(blob),
                "sha256": hashlib.sha256(blob).hexdigest(),
                "content_blob": blob,
            }
        )
    return validated


def enqueue_inbound_payload(payload: dict[str, Any], provider: str = "") -> dict[str, Any]:
    """Validate recipient alias, apply backpressure & idempotency, and enqueue processing job."""
    prov = (provider or INBOUND_PROVIDER).strip().lower()
    header_map = payload.get("headers") or {}
    recipient_candidates = [
        str(payload.get("envelope_recipient") or ""),
        str(payload.get("delivered_to") or ""),
        str(payload.get("to") or ""),
        str(header_map.get("Delivered-To") or header_map.get("delivered-to") or ""),
        str(header_map.get("X-Original-To") or header_map.get("x-original-to") or ""),
        str(header_map.get("To") or header_map.get("to") or ""),
    ]
    aliases = _extract_alias_tokens(recipient_candidates)
    if not aliases:
        raise HTTPException(
            status_code=422,
            detail="Missing verified forwarding alias in envelope/recipient headers",
        )

    attachments = validate_attachments(payload.get("attachments") or [])
    raw_text = str(payload.get("text") or payload.get("raw_text") or "")[:200_000]
    raw_html = str(payload.get("html") or payload.get("raw_html") or "")[:300_000]
    subject = str(payload.get("subject") or "")[:500]
    sender = str(payload.get("from") or payload.get("sender") or "")[:320]
    provider_msg_id = str(payload.get("message_id") or payload.get("Message-Id") or "").strip()[:255]

    payload_digest = hashlib.sha256(
        json.dumps(
            {
                "aliases": aliases,
                "subject": subject,
                "raw_text": raw_text,
                "raw_html": raw_html,
                "att": [a["sha256"] for a in attachments],
            },
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()
    if not provider_msg_id:
        provider_msg_id = f"sha256:{payload_digest}"

    token_hashes = [hashlib.sha256(a.encode("utf-8")).hexdigest() for a in aliases]
    active_check = "TRUE" if USE_POSTGRES else "1"
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"

    with get_conn() as conn:
        matched_fwd = None
        for th in token_hashes:
            row = conn.execute(
                f"""
                SELECT id, user_id, forwarding_email
                FROM forwarding_addresses
                WHERE token_hash = {ph()} AND is_active = {active_check} AND revoked_at IS NULL
                LIMIT 1
                """,
                (th,),
            ).fetchone()
            if row:
                matched_fwd = row
                break

        if not matched_fwd:
            raise HTTPException(status_code=404, detail="Unknown or inactive forwarding address")

        user_id = str(matched_fwd["user_id"])
        fwd_id = str(matched_fwd["id"])
        recipient_header = matched_fwd["forwarding_email"]

        # Idempotency check BEFORE checking queue cap so duplicate webhooks succeed cleanly
        dup_email = conn.execute(
            f"""
            SELECT id FROM inbound_emails
            WHERE (provider = {ph()} AND provider_message_id = {ph()})
               OR (user_id = {ph()} AND payload_sha256 = {ph()})
            LIMIT 1
            """,
            (prov, provider_msg_id, user_id, payload_digest),
        ).fetchone()
        if dup_email:
            logger.info("inbound_duplicate provider=%s email_id=%s user_id=%s", prov, dup_email["id"], user_id)
            return {
                "ok": True,
                "duplicate": True,
                "inbound_email_id": str(dup_email["id"]),
            }

        pending_cnt = conn.execute(
            "SELECT COUNT(*) AS cnt FROM email_processing_jobs WHERE status IN ('queued', 'processing')"
        ).fetchone()["cnt"]
        if pending_cnt >= QUEUE_MAX_PENDING_JOBS:
            raise HTTPException(
                status_code=503,
                detail="Email processing queue at capacity; retry later",
                headers={"Retry-After": "30"},
            )

        email_id = str(uuid.uuid4())
        job_id = str(uuid.uuid4())

        conn.execute(
            f"""
            INSERT INTO inbound_emails (
              id, user_id, forwarding_address_id, provider, provider_message_id,
              recipient_header, sender, subject, raw_text, raw_html, payload_sha256
            ) VALUES ({ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()})
            """,
            (
                email_id,
                user_id,
                fwd_id,
                prov,
                provider_msg_id,
                recipient_header,
                sender,
                subject,
                raw_text,
                raw_html,
                payload_digest,
            ),
        )

        for att in attachments:
            conn.execute(
                f"""
                INSERT INTO inbound_attachments (
                  id, inbound_email_id, user_id, filename, content_type, size_bytes, sha256, content_blob
                ) VALUES ({ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()}, {ph()})
                """,
                (
                    att["id"],
                    email_id,
                    user_id,
                    att["filename"],
                    att["content_type"],
                    att["size_bytes"],
                    att["sha256"],
                    att["content_blob"],
                ),
            )

        conn.execute(
            f"""
            INSERT INTO email_processing_jobs (
              id, inbound_email_id, user_id, status, attempts, max_attempts
            ) VALUES ({ph()}, {ph()}, {ph()}, 'queued', 0, {ph()})
            """,
            (job_id, email_id, user_id, MAX_JOB_ATTEMPTS),
        )

        conn.execute(
            f"UPDATE forwarding_addresses SET last_received_at = {now_sql}, updated_at = {now_sql} WHERE id = {ph()}",
            (fwd_id,),
        )

    logger.info("inbound_enqueued provider=%s email_id=%s job_id=%s user_id=%s att_count=%s", prov, email_id, job_id, user_id, len(attachments))
    return {
        "ok": True,
        "duplicate": False,
        "inbound_email_id": email_id,
        "job_id": job_id,
    }
