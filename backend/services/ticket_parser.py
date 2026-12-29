from __future__ import annotations

import email
import html
import io
import json
import os
import re
from datetime import datetime
from email.header import decode_header
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import cv2
import pymupdf
import numpy as np
import pytesseract
from PIL import Image

from config import TESSERACT_CMD

_DEFAULT_WIN_TESSERACT = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
if TESSERACT_CMD:
    pytesseract.pytesseract.tesseract_cmd = TESSERACT_CMD
elif _DEFAULT_WIN_TESSERACT.exists():
    pytesseract.pytesseract.tesseract_cmd = str(_DEFAULT_WIN_TESSERACT)

_CANCEL_RE = re.compile(
    r"\b(booking\s+cancelled|ticket\s+cancelled|refund\s+initiated|payment\s+failed|transaction\s+failed|unsuccessful)\b",
    re.I,
)
_NON_MOVIE_RE = re.compile(
    r"\b(concert|live\s+in\s+concert|ipl\b|cricket|football|stand[\s-]?up\s+comedy|music\s+festival|sunburn|marathon|comedy\s+special)\b",
    re.I,
)
_FORMAT_PATTERNS = [
    ("Dolby Cinema", re.compile(r"\bdolby\s*cinema\b", re.I)),
    ("Dolby Atmos", re.compile(r"\bdolby\s*atmos\b", re.I)),
    ("IMAX", re.compile(r"\bimax\b", re.I)),
    ("4DX", re.compile(r"\b4dx\b", re.I)),
    ("EPIQ", re.compile(r"\bepiq\b", re.I)),
    ("Screen 1", re.compile(r"\bscreen\s*1\b", re.I)),
    ("INSIGNIA", re.compile(r"\binsignia\b", re.I)),
    ("GOLD", re.compile(r"\bgold\s*class\b", re.I)),
    ("3D", re.compile(r"\b3d\b", re.I)),
    ("2D", re.compile(r"\b2d\b", re.I)),
]
_THEATER_HINT_RE = re.compile(
    r"(pvr|inox|cinepolis|imax|amb|prasads|vijayalakshmi|v\s*cinema|v\s*mega|asian|gopalan|luxe|sathyam|miraj|mukta|vaishnavi|urvashi|orion|phoenix|mantri|nexus|vega)",
    re.I,
)
_CITY_HINTS = [
    "Bengaluru",
    "Bangalore",
    "Hyderabad",
    "Anantapur",
    "Chennai",
    "Mumbai",
    "Delhi",
    "Pune",
    "Kochi",
    "Visakhapatnam",
    "Vijayawada",
]


def _decode_mime_header(raw: str | None) -> str:
    if not raw:
        return ""
    parts: list[str] = []
    for chunk, enc in decode_header(raw):
        if isinstance(chunk, bytes):
            parts.append(chunk.decode(enc or "utf-8", errors="replace"))
        else:
            parts.append(str(chunk))
    return "".join(parts).strip()


def _strip_html(raw_html: str) -> str:
    text = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html)
    text = re.sub(r"(?i)<(br|p|div|tr|li|h[1-6])[^>]*>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    lines = [re.sub(r"\s+", " ", line).strip() for line in text.splitlines()]
    return "\n".join(line for line in lines if line)


def parse_eml_bytes(raw_bytes: bytes) -> dict[str, str]:
    """Extract subject, sender, date, and clean body text from an .eml file."""
    msg = email.message_from_bytes(raw_bytes)
    subject = _decode_mime_header(msg.get("Subject"))
    sender = _decode_mime_header(msg.get("From"))
    date_hdr = _decode_mime_header(msg.get("Date"))

    plain_parts: list[str] = []
    html_parts: list[str] = []
    if msg.is_multipart():
        for part in msg.walk():
            ctype = (part.get_content_type() or "").lower()
            disp = (part.get("Content-Disposition") or "").lower()
            if "attachment" in disp:
                continue
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            decoded = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
            if ctype == "text/plain":
                plain_parts.append(decoded)
            elif ctype == "text/html":
                html_parts.append(decoded)
    else:
        payload = msg.get_payload(decode=True) or b""
        decoded = payload.decode(msg.get_content_charset() or "utf-8", errors="replace")
        if (msg.get_content_type() or "").lower() == "text/html":
            html_parts.append(decoded)
        else:
            plain_parts.append(decoded)

    body_text = "\n".join(plain_parts).strip() if plain_parts else _strip_html("\n".join(html_parts))
    return {
        "subject": subject,
        "sender": sender,
        "date_header": date_hdr,
        "body": body_text,
    }


def decode_qr_from_image_bytes(image_bytes: bytes) -> list[str]:
    """Decode one or more QR codes from an uploaded ticket/screenshot image."""
    arr = np.frombuffer(image_bytes, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        return []

    detector = cv2.QRCodeDetector()
    found: list[str] = []

    def _collect(mat: np.ndarray) -> None:
        try:
            ok, decoded_info, _, _ = detector.detectAndDecodeMulti(mat)
            if ok and decoded_info:
                for val in decoded_info:
                    if val and val.strip() and val.strip() not in found:
                        found.append(val.strip())
        except Exception:
            pass
        if not found:
            try:
                val, _, _ = detector.detectAndDecode(mat)
                if val and val.strip() and val.strip() not in found:
                    found.append(val.strip())
            except Exception:
                pass

    _collect(img)
    if not found:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        _collect(gray)
    if not found:
        h, w = img.shape[:2]
        if max(h, w) < 1600:
            up = cv2.resize(img, (w * 2, h * 2), interpolation=cv2.INTER_CUBIC)
            _collect(up)
    return found


def ocr_image_bytes(image_bytes: bytes) -> str:
    """Run Tesseract OCR on image bytes; returns empty string if OCR fails."""
    try:
        pil_img = Image.open(io.BytesIO(image_bytes))
        if pil_img.mode not in ("RGB", "L"):
            pil_img = pil_img.convert("RGB")
        return pytesseract.image_to_string(pil_img) or ""
    except Exception:
        return ""


def _parse_qr_metadata(qr_strings: list[str]) -> dict[str, Any]:
    meta: dict[str, Any] = {"booking_id": "", "qr_raw": qr_strings[0] if qr_strings else ""}
    for raw in qr_strings:
        stripped = raw.strip()
        if stripped.startswith("{"):
            try:
                obj = json.loads(stripped)
                for key in ("booking_id", "bookingId", "orderId", "order_id", "bCode", "id"):
                    if obj.get(key):
                        meta["booking_id"] = str(obj[key]).strip()
                        break
                for key in ("movie", "movieTitle", "title", "eventName"):
                    if obj.get(key):
                        meta["movie_title"] = str(obj[key]).strip()
                        break
                for key in ("venue", "theater", "cinema", "cinemaName"):
                    if obj.get(key):
                        meta["theater_name"] = str(obj[key]).strip()
                        break
                continue
            except Exception:
                pass
        if stripped.startswith(("http://", "https://")):
            parsed = urlparse(stripped)
            qs = parse_qs(parsed.query)
            for key in ("bookingId", "booking_id", "id", "bcode", "orderId"):
                if qs.get(key):
                    meta["booking_id"] = qs[key][0].strip()
                    break
            if "bookmyshow" in stripped.lower():
                meta["platform"] = "BookMyShow"
            elif "district" in stripped.lower() or "zomato" in stripped.lower():
                meta["platform"] = "District"
            continue
        if re.fullmatch(r"[A-Za-z0-9_-]{5,24}", stripped):
            meta["booking_id"] = stripped
        else:
            m = re.search(r"\b([A-Z]{2,6}\d{4,14}|BMS[A-Z0-9]{4,14}|DIST[A-Z0-9]{4,14})\b", stripped, re.I)
            if m:
                meta["booking_id"] = m.group(1)
    return meta


def _parse_date(text: str, fallback_date: str = "") -> str:
    patterns = [
        (r"\b(\d{4}-\d{2}-\d{2})\b", ["%Y-%m-%d"]),
        (r"\b(\d{1,2}\s+[A-Za-z]{3,9}\s*,?\s*\d{4})\b", ["%d %b %Y", "%d %B %Y", "%d %b, %Y", "%d %B, %Y"]),
        (r"\b([A-Za-z]{3,9}\s+\d{1,2}\s*,?\s*\d{4})\b", ["%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y"]),
        (r"\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b", ["%d/%m/%Y", "%d-%m-%Y"]),
    ]
    for pat, fmts in patterns:
        for match in re.finditer(pat, text):
            candidate = re.sub(r"\s+", " ", match.group(1).strip())
            for fmt in fmts:
                try:
                    dt = datetime.strptime(candidate, fmt)
                    if 2020 <= dt.year <= 2035:
                        return dt.strftime("%Y-%m-%d")
                except ValueError:
                    continue
    if fallback_date:
        return fallback_date
    return datetime.now().strftime("%Y-%m-%d")


def _parse_time(text: str) -> tuple[str, int | None]:
    m = re.search(r"\b(1[0-2]|0?\d):([0-5]\d)\s*(AM|PM)\b", text, re.I)
    if m:
        hr = int(m.group(1))
        mins = int(m.group(2))
        ampm = m.group(3).upper()
        hr24 = 0 if (ampm == "AM" and hr == 12) else (hr + 12 if (ampm == "PM" and hr != 12) else hr)
        return f"{hr:02d}:{mins:02d} {ampm}", hr24
    m24 = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", text)
    if m24:
        hr24 = int(m24.group(1))
        mins = int(m24.group(2))
        ampm = "PM" if hr24 >= 12 else "AM"
        hr12 = 12 if hr24 % 12 == 0 else hr24 % 12
        return f"{hr12:02d}:{mins:02d} {ampm}", hr24
    return "", None


def _extract_amounts(text: str) -> dict[str, float]:
    """Extract ticket total excluding Food & Beverage lines."""
    lines = text.splitlines()
    fb_amt = 0.0
    ticket_line_vals: list[float] = []
    grand_vals: list[float] = []
    generic_vals: list[float] = []

    money_re = re.compile(r"(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.\d{1,2})?)", re.I)

    for line in lines:
        nums = [float(m.group(1).replace(",", "")) for m in money_re.finditer(line)]
        if not nums:
            continue
        low = line.lower()
        if any(k in low for k in ("food", "beverage", "f&b", "popcorn", "combo", "snack", "pepsi", "coke", "nachos")):
            fb_amt += nums[-1]
        elif any(k in low for k in ("total paid", "amount paid", "grand total", "order total", "total amount", "net payable")):
            grand_vals.append(nums[-1])
        elif any(k in low for k in ("ticket", "seat", "sub total", "subtotal", "convenience", "booking fee")):
            ticket_line_vals.append(nums[-1])
        else:
            generic_vals.extend(nums)

    total_ticket = 0.0
    if grand_vals:
        total_ticket = max(0.0, grand_vals[-1] - fb_amt)
    elif ticket_line_vals:
        total_ticket = sum(ticket_line_vals) if len(ticket_line_vals) <= 2 else max(ticket_line_vals)
    elif generic_vals:
        total_ticket = max(0.0, max(generic_vals) - fb_amt)

    return {
        "total_ticket_amount": round(total_ticket, 2),
        "fb_amount": round(fb_amt, 2),
    }


def _detect_formats(text: str) -> tuple[str, list[str]]:
    tags: list[str] = []
    for label, pattern in _FORMAT_PATTERNS:
        if pattern.search(text) and label not in tags:
            tags.append(label)
    primary = tags[0] if tags else "2D"
    return primary, tags


def _extract_city(text: str, default_city: str) -> str:
    low = text.lower()
    for city in _CITY_HINTS:
        if city.lower() in low:
            return "Bengaluru" if city.lower() == "bangalore" else city
    return default_city or "Bengaluru"


def parse_booking_text(
    text: str,
    *,
    subject: str = "",
    sender: str = "",
    qr_strings: list[str] | None = None,
    source_account: str = "Ticket Upload",
    default_city: str = "Bengaluru",
    default_platform: str = "BookMyShow",
) -> dict[str, Any]:
    """Parse movie booking details from email text, OCR text, and QR payloads."""
    combined = "\n".join(p for p in (subject, sender, text) if p).strip()
    qr_meta = _parse_qr_metadata(qr_strings or [])

    skip_reason = ""
    if _CANCEL_RE.search(combined):
        skip_reason = "Cancelled or failed booking"
    elif _NON_MOVIE_RE.search(combined):
        skip_reason = "Non-movie live event/sports"

    low = combined.lower()
    platform = qr_meta.get("platform") or default_platform
    if "district" in low or "zomato" in low:
        platform = "District"
    elif "bookmyshow" in low or "bms" in low:
        platform = "BookMyShow"

    booking_id = qr_meta.get("booking_id", "")
    if not booking_id:
        m_id = re.search(
            r"(?:booking\s*id|booking\s*ref|order\s*id|confirmation\s*(?:code|id)|ticket\s*id)\s*[:#-]?\s*([A-Z0-9_-]{5,24})",
            combined,
            re.I,
        )
        if m_id:
            booking_id = m_id.group(1).strip()

    movie_title = qr_meta.get("movie_title", "")
    if not movie_title and subject:
        m_subj = re.search(
            r"(?:tickets?\s+for|booking\s+confirmed\s+for|confirmed[:\-\s]+)\s*([^\(\[\n|]{2,70})",
            subject,
            re.I,
        )
        if m_subj:
            movie_title = re.sub(r"\s+", " ", m_subj.group(1)).strip(" :-|")
    if not movie_title:
        m_mov = re.search(r"(?:movie|film)\s*[:\-]\s*([^\n]{2,70})", combined, re.I)
        if m_mov:
            movie_title = m_mov.group(1).strip()
    if not movie_title:
        for line in [ln.strip() for ln in text.splitlines() if ln.strip()]:
            if len(line) < 3 or len(line) > 75:
                continue
            if re.search(r"bookmyshow|district|booking\s*id|m-?ticket|screen|audi|seat|date|time|total|₹|rs\.?", line, re.I):
                continue
            if _THEATER_HINT_RE.search(line):
                continue
            movie_title = re.sub(r"\s*\((U|UA|U/A|A|2D|3D|IMAX|Telugu|Hindi|English|Kannada|Tamil)[^)]*\)", "", line, flags=re.I).strip()
            if movie_title:
                break

    theater_name = qr_meta.get("theater_name", "")
    if not theater_name:
        m_th = re.search(r"(?:cinema|theater|theatre|venue|hall)\s*[:\-]\s*([^\n]{3,90})", combined, re.I)
        if m_th:
            theater_name = m_th.group(1).strip()
    if not theater_name:
        for line in [ln.strip() for ln in text.splitlines() if ln.strip()]:
            if _THEATER_HINT_RE.search(line) and not re.search(r"thank\s+you|bookmyshow|district\s+by", line, re.I):
                theater_name = line[:90]
                break

    show_date = _parse_date(combined)
    show_time, hour_24 = _parse_time(combined)

    seats = ""
    m_seats = re.search(r"(?:seats?|seat\s*no\.?)\s*[:\-]?\s*([A-Z]{1,2}\d{1,3}(?:\s*[,\s-]+\s*[A-Z]{0,2}\d{1,3})*)", combined, re.I)
    if m_seats:
        seats = re.sub(r"\s+", " ", m_seats.group(1).strip())

    ticket_count = 1
    m_cnt = re.search(r"(?:tickets?|qty|quantity|seats?)\s*[:\-]?\s*(\d{1,2})\b|\b(\d{1,2})\s+tickets?\b", combined, re.I)
    if m_cnt:
        cnt_val = int(m_cnt.group(1) or m_cnt.group(2) or 1)
        if 1 <= cnt_val <= 20:
            ticket_count = cnt_val
    elif seats:
        seat_tokens = [s for s in re.split(r"[,\s]+", seats) if re.match(r"^[A-Z]*\d+$", s, re.I)]
        if 1 <= len(seat_tokens) <= 20:
            ticket_count = len(seat_tokens)

    amounts = _extract_amounts(combined)
    total_ticket = amounts["total_ticket_amount"]
    per_person = round(total_ticket / max(1, ticket_count), 2)
    screen_format, format_tags = _detect_formats(combined)
    city = _extract_city(combined, default_city)

    return {
        "booking_id": booking_id,
        "movie_title": movie_title or "",
        "theater_name": theater_name or "",
        "raw_theater_name": theater_name or "",
        "theater_location": city,
        "city": city,
        "booking_date": show_date,
        "show_date": show_date,
        "show_time": show_time,
        "hour_24": hour_24,
        "platform": platform,
        "ticket_count": ticket_count,
        "total_ticket_amount": total_ticket,
        "base_ticket_amount": total_ticket if total_ticket > 0 else None,
        "per_person_ticket_amount": per_person,
        "fb_amount": amounts["fb_amount"],
        "travel_amount": 0.0,
        "screen_format": screen_format,
        "format_tags": format_tags,
        "booking_status": "Confirmed",
        "source_account": source_account,
        "verification_status": "QR / Ticket Upload" if qr_strings else ("Gmail Parsed" if "@" in source_account else "Manual Review"),
        "group_type": "Solo" if ticket_count == 1 else "Group",
        "seats": seats,
        "qr_raw": qr_meta.get("qr_raw", ""),
        "needs_price_confirmation": total_ticket <= 0,
        "skip_reason": skip_reason,
    }


def extract_ticket_upload(
    filename: str,
    raw_bytes: bytes,
    *,
    default_city: str = "Bengaluru",
    default_platform: str = "BookMyShow",
) -> dict[str, Any]:
    """Decode QR code and OCR/text from .eml, .pdf, or image ticket uploads."""
    ext = os.path.splitext(filename or "")[1].lower()
    qr_strings: list[str] = []
    subject = ""
    sender = ""
    extracted_text = ""
    source_kind = "image"

    if ext == ".eml":
        source_kind = "eml"
        parsed_eml = parse_eml_bytes(raw_bytes)
        subject = parsed_eml["subject"]
        sender = parsed_eml["sender"]
        extracted_text = parsed_eml["body"]
    elif ext == ".pdf":
        source_kind = "pdf"
        doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
        page_texts: list[str] = []
        for idx, page in enumerate(doc):
            page_texts.append(page.get_text("text") or "")
            if idx == 0:
                pix = page.get_pixmap(dpi=200)
                png_bytes = pix.tobytes("png")
                qr_strings = decode_qr_from_image_bytes(png_bytes)
                if not "".join(page_texts).strip():
                    extracted_text = ocr_image_bytes(png_bytes)
        if not extracted_text:
            extracted_text = "\n".join(page_texts).strip()
        doc.close()
    else:
        qr_strings = decode_qr_from_image_bytes(raw_bytes)
        extracted_text = ocr_image_bytes(raw_bytes)

    candidate = parse_booking_text(
        extracted_text,
        subject=subject,
        sender=sender,
        qr_strings=qr_strings,
        source_account=f"Upload ({filename})" if filename else "Ticket Upload",
        default_city=default_city,
        default_platform=default_platform,
    )
    return {
        "candidate": candidate,
        "qr_payloads": qr_strings,
        "extracted_text": extracted_text[:4000],
        "source_kind": source_kind,
    }


def find_duplicate_visit(candidate: dict[str, Any], existing_visits: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Detect whether a candidate already matches one of the user's logged visits."""
    cand_bid = (candidate.get("booking_id") or "").strip().lower()
    cand_title = re.sub(r"\W+", "", (candidate.get("movie_title") or "").lower())
    cand_date = (candidate.get("show_date") or "").strip()
    cand_th = re.sub(r"\W+", "", (candidate.get("theater_name") or "").lower())

    for v in existing_visits:
        v_bid = (v.get("booking_id") or "").strip().lower()
        if cand_bid and v_bid and cand_bid == v_bid:
            return {"id": v["id"], "reason": "Matching Booking ID"}
        v_title = re.sub(r"\W+", "", (v.get("movie_title") or "").lower())
        v_date = (v.get("show_date") or "").strip()
        v_th = re.sub(r"\W+", "", (v.get("theater_name") or "").lower())
        if cand_title and cand_date and v_title == cand_title and v_date == cand_date:
            if not cand_th or not v_th or cand_th[:8] in v_th or v_th[:8] in cand_th:
                return {"id": v["id"], "reason": "Same movie, date & theater"}
    return None
