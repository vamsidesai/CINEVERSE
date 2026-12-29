from __future__ import annotations

import html as html_lib
import re
from datetime import datetime
from typing import Any

import pymupdf

from services.ticket_parser import (
    _detect_formats,
    _extract_city,
    _parse_time,
    decode_qr_from_image_bytes,
    find_duplicate_visit,
    ocr_image_bytes,
    parse_eml_bytes,
)

_CANCEL_RE = re.compile(
    r"\b(booking\s+cancelled|ticket\s+cancelled|refund\s+initiated|payment\s+failed|transaction\s+failed|unsuccessful)\b",
    re.I,
)
_NON_MOVIE_RE = re.compile(
    r"\b(live\s+in\s+concert|music\s+festival|ipl\b|stand[\s-]?up\s+comedy|comedy\s+special|marathon)\b",
    re.I,
)
_MONEY_RE = re.compile(r"(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.\d{1,2})?)", re.I)


def _strip_html_lines(raw_html: str) -> str:
    if not raw_html:
        return ""
    cleaned = re.sub(r"(?is)<(script|style).*?>.*?</\1>", " ", raw_html)
    cleaned = re.sub(r"(?i)<(br|p|div|tr|li|h[1-6])[^>]*>", "\n", cleaned)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    cleaned = html_lib.unescape(cleaned)
    return "\n".join(re.sub(r"\s+", " ", ln).strip() for ln in cleaned.splitlines() if ln.strip())


def _parse_date_strict(text: str) -> str | None:
    patterns = [
        (r"\b(\d{4}-\d{2}-\d{2})\b", ["%Y-%m-%d"]),
        (r"\b(\d{1,2}\s+[A-Za-z]{3,9}\s*,?\s*\d{4})\b", ["%d %b %Y", "%d %B %Y", "%d %b, %Y", "%d %B, %Y"]),
        (r"\b([A-Za-z]{3,9}\s+\d{1,2}\s*,?\s*\d{4})\b", ["%b %d, %Y", "%B %d, %Y", "%b %d %Y", "%B %d %Y"]),
        (r"\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b", ["%d/%m/%Y", "%d-%m-%Y"]),
    ]
    for pat, fmts in patterns:
        for m in re.finditer(pat, text):
            candidate = re.sub(r"\s+", " ", m.group(1).strip())
            for fmt in fmts:
                try:
                    dt = datetime.strptime(candidate, fmt)
                    if 2020 <= dt.year <= 2035:
                        return dt.strftime("%Y-%m-%d")
                except ValueError:
                    continue
    return None


def _extract_money_breakdown(text: str) -> dict[str, float | None]:
    """Extract ticket, convenience fee, tax, F&B excluded, and net total without fabricating values."""
    ticket_amt: float | None = None
    conv_fee: float | None = None
    tax_amt: float | None = None
    total_paid: float | None = None
    fb_excluded = 0.0

    for line in text.splitlines():
        nums = [float(m.group(1).replace(",", "")) for m in _MONEY_RE.finditer(line)]
        if not nums:
            continue
        val = nums[-1]
        low = line.lower()

        if any(k in low for k in ("food", "beverage", "f&b", "popcorn", "combo", "nachos", "coke", "pepsi", "snacks")):
            fb_excluded += val
        elif any(k in low for k in ("convenience", "booking fee", "internet handling", "platform fee")):
            conv_fee = round((conv_fee or 0.0) + val, 2)
        elif any(k in low for k in ("gst", "cgst", "sgst", "igst", "tax")):
            tax_amt = round((tax_amt or 0.0) + val, 2)
        elif any(k in low for k in ("ticket amount", "ticket price", "tickets total", "seat price", "sub total", "subtotal", "base amount")):
            ticket_amt = round(val, 2)
        elif any(k in low for k in ("total amount paid", "total paid", "amount paid", "grand total", "order total", "net payable", "total amount")):
            total_paid = round(val, 2)

    if total_paid is not None and fb_excluded > 0:
        total_paid = round(max(0.0, total_paid - fb_excluded), 2)
    elif total_paid is None and ticket_amt is not None:
        total_paid = round(ticket_amt + (conv_fee or 0.0) + (tax_amt or 0.0), 2)

    return {
        "ticket_amount": ticket_amt,
        "convenience_fee": conv_fee,
        "tax_amount": tax_amt,
        "total_amount_paid": total_paid,
        "fb_amount_excluded": round(fb_excluded, 2),
    }


def _detect_platform(sender: str, subject: str, text: str) -> str:
    combined = f"{sender}\n{subject}\n{text}".lower()
    if "district" in combined or "zomato" in combined:
        return "District"
    if "bookmyshow" in combined or "bms" in combined:
        return "BookMyShow"
    if "inox" in combined:
        return "INOX"
    if "pvr" in combined:
        return "PVR"
    return "Other"


class BaseBookingParser:
    platform_name = "Other"

    def extract(self, subject: str, sender: str, text: str, default_city: str = "Bengaluru") -> dict[str, Any]:
        combined = "\n".join(p for p in (subject, text) if p).strip()
        warnings: list[str] = []

        if _CANCEL_RE.search(combined):
            warnings.append("Email looks like a cancelled or failed transaction")
        if _NON_MOVIE_RE.search(combined):
            warnings.append("Email may be a non-movie event")

        booking_id = self._extract_booking_id(combined)
        movie_title = self._extract_movie(subject, text)
        theater_name, theater_location = self._extract_theater(text, default_city)
        show_date = _parse_date_strict(combined)
        show_time, _ = _parse_time(combined)
        seat_numbers = self._extract_seats(combined)
        ticket_count = self._extract_ticket_count(combined, seat_numbers)
        screen_format, _ = _detect_formats(combined)
        money = _extract_money_breakdown(combined)

        if not movie_title:
            warnings.append("Movie title missing")
        if not show_date:
            warnings.append("Show date missing")
        if money["total_amount_paid"] is None:
            warnings.append("Ticket total missing")

        return {
            "platform": self.platform_name,
            "booking_id": booking_id,
            "movie_title": movie_title,
            "theater_name": theater_name,
            "theater_location": theater_location,
            "show_date": show_date,
            "show_time": show_time or None,
            "ticket_count": ticket_count,
            "seat_numbers": seat_numbers,
            "screen_format": screen_format if screen_format != "2D" or re.search(r"\b2d\b", combined, re.I) else None,
            "ticket_amount": money["ticket_amount"],
            "convenience_fee": money["convenience_fee"],
            "tax_amount": money["tax_amount"],
            "total_amount_paid": money["total_amount_paid"],
            "fb_amount_excluded": money["fb_amount_excluded"],
            "warnings": warnings,
        }

    def _extract_booking_id(self, combined: str) -> str | None:
        m = re.search(
            r"(?:booking\s*id|booking\s*ref(?:erence)?|order\s*id|confirmation\s*(?:id|no)|ticket\s*id)\s*[:#-]?\s*([A-Z0-9_-]{5,24})",
            combined,
            re.I,
        )
        return m.group(1).strip() if m else None

    def _extract_movie(self, subject: str, text: str) -> str | None:
        if subject:
            m_s = re.search(
                r"(?:tickets?\s+for|booking\s+confirmed\s*(?:for|:)|your\s+booking\s+for)\s*([^\(\[\n|]{2,75})",
                subject,
                re.I,
            )
            if m_s:
                return re.sub(r"\s+", " ", m_s.group(1)).strip(" :-|")
        m_t = re.search(r"(?:movie|film)\s*[:\-]\s*([^\n]{2,80})", text, re.I)
        if m_t:
            return re.sub(r"\s*\([^)]*\)$", "", m_t.group(1).strip()).strip()
        return None

    def _extract_theater(self, text: str, default_city: str) -> tuple[str | None, str | None]:
        m_th = re.search(r"(?:cinema|theater|theatre|venue|hall)\s*[:\-]\s*([^\n]{3,95})", text, re.I)
        theater_name = m_th.group(1).strip() if m_th else None
        if not theater_name:
            for ln in [l.strip() for l in text.splitlines() if l.strip()]:
                if re.search(r"(pvr|inox|cinepolis|imax|amb|prasads|vijayalakshmi|v\s*cinema|v\s*mega|asian|gopalan|luxe|miraj)", ln, re.I):
                    if not re.search(r"thank\s+you|bookmyshow|district", ln, re.I):
                        theater_name = ln[:95]
                        break
        loc = _extract_city(text, default_city) if any(c.lower() in text.lower() for c in ("bengaluru", "bangalore", "hyderabad", "anantapur", "chennai", "mumbai", "delhi", "pune", "kochi")) else None
        return theater_name, loc

    def _extract_seats(self, combined: str) -> str | None:
        m = re.search(
            r"(?:seats?|seat\s*no\.?)\s*[:\-]\s*([A-Z]{1,2}\d{1,3}(?:\s*[,\s-]+\s*[A-Z]{0,2}\d{1,3})*)",
            combined,
            re.I,
        )
        return re.sub(r"\s+", " ", m.group(1).strip()) if m else None

    def _extract_ticket_count(self, combined: str, seats: str | None) -> int | None:
        m = re.search(r"(?:tickets?|qty|quantity)\s*[:\-]?\s*(\d{1,2})\b|\b(\d{1,2})\s+tickets?\b", combined, re.I)
        if m:
            val = int(m.group(1) or m.group(2))
            if 1 <= val <= 50:
                return val
        if seats:
            tokens = [t for t in re.split(r"[,\s]+", seats) if re.match(r"^[A-Z]*\d+$", t, re.I)]
            if 1 <= len(tokens) <= 50:
                return len(tokens)
        return None


class BookMyShowParser(BaseBookingParser):
    platform_name = "BookMyShow"


class DistrictParser(BaseBookingParser):
    platform_name = "District"


class PvrInoxParser(BaseBookingParser):
    def __init__(self, brand: str = "PVR"):
        self.platform_name = brand


_PARSERS: dict[str, BaseBookingParser] = {
    "BookMyShow": BookMyShowParser(),
    "District": DistrictParser(),
    "PVR": PvrInoxParser("PVR"),
    "INOX": PvrInoxParser("INOX"),
    "Other": BaseBookingParser(),
}


def extract_attachments_text(attachments: list[dict[str, Any]]) -> tuple[str, list[str]]:
    """Extract readable text and QR strings from stored attachment blobs."""
    texts: list[str] = []
    qrs: list[str] = []
    for att in attachments:
        blob = att.get("content_blob")
        if not blob:
            continue
        blob_bytes = bytes(blob)
        fname = (att.get("filename") or "").lower()
        if fname.endswith(".eml"):
            parsed = parse_eml_bytes(blob_bytes)
            if parsed.get("subject"):
                texts.append(parsed["subject"])
            if parsed.get("body"):
                texts.append(parsed["body"])
        elif fname.endswith(".pdf"):
            doc = pymupdf.open(stream=blob_bytes, filetype="pdf")
            for idx, page in enumerate(doc):
                t = page.get_text("text") or ""
                if t.strip():
                    texts.append(t)
                if idx == 0:
                    png = page.get_pixmap(dpi=180).tobytes("png")
                    qrs.extend(decode_qr_from_image_bytes(png))
                    if not t.strip():
                        ocr = ocr_image_bytes(png)
                        if ocr.strip():
                            texts.append(ocr)
            doc.close()
        elif fname.endswith((".png", ".jpg", ".jpeg", ".webp")):
            qrs.extend(decode_qr_from_image_bytes(blob_bytes))
            ocr = ocr_image_bytes(blob_bytes)
            if ocr.strip():
                texts.append(ocr)
    return "\n".join(texts), qrs


def extract_booking_from_inbound(
    *,
    subject: str,
    sender: str,
    raw_text: str,
    raw_html: str,
    attachments: list[dict[str, Any]],
    existing_visits: list[dict[str, Any]],
    default_city: str = "Bengaluru",
) -> dict[str, Any]:
    """Run platform-specific parser on email body + attachments without inventing missing fields."""
    body_parts = [p for p in (raw_text, _strip_html_lines(raw_html) if not raw_text else "") if p]
    att_text, qrs = extract_attachments_text(attachments)
    if att_text:
        body_parts.append(att_text)
    if qrs:
        body_parts.append(f"Booking ID: {qrs[0]}")

    combined_text = "\n".join(body_parts).strip()
    if not combined_text and not subject:
        raise ValueError("Email has no readable body text or valid attachment content")

    platform = _detect_platform(sender, subject, combined_text)
    parser = _PARSERS.get(platform, _PARSERS["Other"])
    extracted = parser.extract(subject, sender, combined_text, default_city=default_city)

    if not extracted.get("movie_title") and not extracted.get("booking_id"):
        raise ValueError("Could not extract a movie title or booking ID from email")

    dup = find_duplicate_visit(
        {
            "booking_id": extracted.get("booking_id") or "",
            "movie_title": extracted.get("movie_title") or "",
            "show_date": extracted.get("show_date") or "",
            "theater_name": extracted.get("theater_name") or "",
        },
        existing_visits,
    )
    extracted["duplicate_visit_id"] = dup["id"] if dup else None
    return extracted
