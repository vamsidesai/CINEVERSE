from __future__ import annotations

import base64
import email
import imaplib
import logging
from email.header import decode_header
from typing import Any

from fastapi import HTTPException

from config import (
    INBOUND_IMAP_HOST,
    INBOUND_IMAP_PASSWORD,
    INBOUND_IMAP_PORT,
    INBOUND_IMAP_USER,
    INBOUND_MAX_ATTACHMENT_BYTES,
    INBOUND_MAX_ATTACHMENTS,
)
from services.inbound_service import ALLOWED_MIME_BY_EXT, enqueue_inbound_payload

logger = logging.getLogger("cineverse.imap")


def is_imap_configured() -> bool:
    return bool(INBOUND_IMAP_USER and INBOUND_IMAP_PASSWORD and "<" not in INBOUND_IMAP_PASSWORD)


def _decode_hdr(raw: str | None) -> str:
    if not raw:
        return ""
    out: list[str] = []
    for chunk, enc in decode_header(raw):
        if isinstance(chunk, bytes):
            out.append(chunk.decode(enc or "utf-8", errors="replace"))
        else:
            out.append(str(chunk))
    return "".join(out).strip()


def _parse_rfc822_to_inbound_payload(raw_bytes: bytes) -> dict[str, Any]:
    msg = email.message_from_bytes(raw_bytes)
    delivered_to = _decode_hdr(msg.get("Delivered-To"))
    x_orig = _decode_hdr(msg.get("X-Original-To"))
    to_hdr = _decode_hdr(msg.get("To"))
    subject = _decode_hdr(msg.get("Subject"))
    sender = _decode_hdr(msg.get("From"))
    message_id = _decode_hdr(msg.get("Message-ID"))

    plain_parts: list[str] = []
    html_parts: list[str] = []
    attachments: list[dict[str, Any]] = []

    for part in msg.walk():
        if part.is_multipart():
            continue
        ctype = (part.get_content_type() or "").lower()
        filename = _decode_hdr(part.get_filename())
        payload = part.get_payload(decode=True)
        if not payload:
            continue

        ext = "." + filename.rsplit(".", 1)[-1].lower() if filename and "." in filename else ""
        if filename and ext in ALLOWED_MIME_BY_EXT and len(attachments) < INBOUND_MAX_ATTACHMENTS:
            if len(payload) <= INBOUND_MAX_ATTACHMENT_BYTES:
                norm_ctype = ctype if ctype in ALLOWED_MIME_BY_EXT[ext] else next(iter(ALLOWED_MIME_BY_EXT[ext]))
                attachments.append(
                    {
                        "filename": filename.replace("/", "_").replace("\\", "_"),
                        "content_type": norm_ctype,
                        "content_base64": base64.b64encode(payload).decode("ascii"),
                    }
                )
            continue

        if not filename:
            decoded = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
            if ctype == "text/plain":
                plain_parts.append(decoded)
            elif ctype == "text/html":
                html_parts.append(decoded)

    return {
        "message_id": message_id,
        "envelope_recipient": delivered_to or x_orig or to_hdr,
        "delivered_to": delivered_to,
        "to": to_hdr,
        "headers": {
            "Delivered-To": delivered_to,
            "X-Original-To": x_orig,
            "To": to_hdr,
        },
        "from": sender,
        "subject": subject,
        "text": "\n".join(plain_parts),
        "html": "\n".join(html_parts),
        "attachments": attachments,
    }


def poll_central_imap_once(limit: int = 15, search_criteria: str = "UNSEEN") -> dict[str, int]:
    """Poll the central ticketscineverse@gmail.com mailbox via IMAP and enqueue ready emails."""
    if not is_imap_configured():
        return {"configured": 0, "checked": 0, "enqueued": 0, "skipped": 0}

    checked = 0
    enqueued = 0
    skipped = 0

    imap = imaplib.IMAP4_SSL(INBOUND_IMAP_HOST, INBOUND_IMAP_PORT, timeout=15)
    try:
        imap.login(INBOUND_IMAP_USER, INBOUND_IMAP_PASSWORD)
        imap.select("INBOX")
        typ, data = imap.search(None, search_criteria)
        if typ != "OK" or not data or not data[0]:
            return {"configured": 1, "checked": 0, "enqueued": 0, "skipped": 0}

        msg_nums = data[0].split()[-limit:]
        for num in msg_nums:
            checked += 1
            ftyp, msg_data = imap.fetch(num, "(RFC822)")
            if ftyp != "OK" or not msg_data or not msg_data[0]:
                continue
            raw_bytes = msg_data[0][1]
            if not isinstance(raw_bytes, (bytes, bytearray)):
                continue
            payload = _parse_rfc822_to_inbound_payload(bytes(raw_bytes))
            try:
                res = enqueue_inbound_payload(payload, provider="gmail_imap")
                if not res.get("duplicate"):
                    enqueued += 1
                imap.store(num, "+FLAGS", "\\Seen")
            except HTTPException as exc:
                if exc.status_code in (400, 404, 415, 422):
                    skipped += 1
                    logger.warning("imap_skipped status=%s reason=%s", exc.status_code, exc.detail)
                elif exc.status_code in (429, 503):
                    # Backpressure / rate limit: leave unseen for next poll
                    break
                else:
                    skipped += 1
    finally:
        try:
            imap.logout()
        except Exception:
            pass

    return {"configured": 1, "checked": checked, "enqueued": enqueued, "skipped": skipped}
