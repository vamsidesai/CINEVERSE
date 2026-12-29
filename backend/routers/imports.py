from __future__ import annotations

import json
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from config import USE_POSTGRES
from models import get_conn, ph, row_to_visit, upsert_visit
from schemas import BookingImportUpdatePayload
from security import get_current_user
from services.inbound_imap import is_imap_configured, poll_central_imap_once
from services.job_queue import claim_next_job, process_claimed_job
from services.ticket_parser import _parse_time, find_duplicate_visit

router = APIRouter(prefix="/api/imports", tags=["Booking Imports"])


def _row_to_import(row: Any) -> dict[str, Any]:
    d = dict(row)
    d["id"] = str(d["id"])
    d["user_id"] = str(d["user_id"])
    if d.get("inbound_email_id") is not None:
        d["inbound_email_id"] = str(d["inbound_email_id"])
    if d.get("job_id") is not None:
        d["job_id"] = str(d["job_id"])
    for k in ("created_at", "updated_at", "received_at"):
        if d.get(k) is not None:
            d[k] = str(d[k])
    try:
        d["extraction_warnings"] = json.loads(d.get("extraction_warnings") or "[]")
    except Exception:
        d["extraction_warnings"] = []
    return d


@router.get("")
def list_booking_imports(
    status: str = Query(default="ALL"),
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT bi.*,
                   ie.sender AS email_sender,
                   ie.subject AS email_subject,
                   ie.received_at AS received_at,
                   ie.raw_purged_at IS NOT NULL AS raw_purged,
                   epj.status AS job_status,
                   epj.attempts AS job_attempts,
                   epj.max_attempts AS job_max_attempts,
                   epj.last_error AS job_last_error
            FROM booking_imports bi
            LEFT JOIN inbound_emails ie ON ie.id = bi.inbound_email_id
            LEFT JOIN email_processing_jobs epj ON epj.id = bi.job_id
            WHERE bi.user_id = {ph()}
            ORDER BY bi.created_at DESC
            """,
            (uid,),
        ).fetchall()

        queued_rows = conn.execute(
            f"""
            SELECT epj.id AS job_id,
                   epj.inbound_email_id,
                   epj.user_id,
                   epj.status AS job_status,
                   epj.attempts AS job_attempts,
                   epj.max_attempts AS job_max_attempts,
                   epj.last_error AS job_last_error,
                   epj.created_at,
                   epj.updated_at,
                   ie.sender AS email_sender,
                   ie.subject AS email_subject,
                   ie.received_at AS received_at
            FROM email_processing_jobs epj
            JOIN inbound_emails ie ON ie.id = epj.inbound_email_id
            LEFT JOIN booking_imports bi ON bi.inbound_email_id = epj.inbound_email_id
            WHERE epj.user_id = {ph()} AND bi.id IS NULL AND epj.status IN ('queued', 'processing', 'failed')
            ORDER BY epj.created_at DESC
            """,
            (uid,),
        ).fetchall()

    imports = [_row_to_import(r) for r in rows]
    in_flight = [
        {
            "id": f"job-{r['job_id']}",
            "user_id": str(r["user_id"]),
            "inbound_email_id": str(r["inbound_email_id"]),
            "job_id": str(r["job_id"]),
            "status": r["job_status"],
            "email_sender": r["email_sender"],
            "email_subject": r["email_subject"],
            "received_at": str(r["received_at"]) if r["received_at"] else None,
            "job_status": r["job_status"],
            "job_attempts": r["job_attempts"],
            "job_max_attempts": r["job_max_attempts"],
            "job_last_error": r["job_last_error"],
            "extraction_warnings": [],
            "created_at": str(r["created_at"]) if r["created_at"] else None,
        }
        for r in queued_rows
    ]

    all_items = in_flight + imports
    if status and status != "ALL":
        filtered = [i for i in all_items if i["status"] == status]
    else:
        filtered = all_items

    pending_count = sum(1 for i in all_items if i["status"] in ("pending_review", "queued", "processing"))
    failed_count = sum(1 for i in all_items if i["status"] in ("extraction_failed", "failed"))

    return {
        "imports": filtered,
        "pending_count": pending_count,
        "failed_count": failed_count,
    }


@router.patch("/{import_id}")
def update_booking_import(
    import_id: str,
    payload: BookingImportUpdatePayload,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields supplied to update")

    with get_conn() as conn:
        existing = conn.execute(
            f"SELECT * FROM booking_imports WHERE id = {ph()} AND user_id = {ph()}",
            (import_id, uid),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Imported booking not found")
        if existing["status"] == "confirmed":
            raise HTTPException(status_code=409, detail="Confirmed bookings must be edited in your Diary/Ledger")

        merged = dict(existing)
        merged.update(updates)
        visit_rows = conn.execute(f"SELECT * FROM visits WHERE user_id = {ph()}", (uid,)).fetchall()
        dup = find_duplicate_visit(
            {
                "booking_id": merged.get("booking_id") or "",
                "movie_title": merged.get("movie_title") or "",
                "show_date": merged.get("show_date") or "",
                "theater_name": merged.get("theater_name") or "",
            },
            [row_to_visit(r) for r in visit_rows],
        )
        updates["duplicate_visit_id"] = dup["id"] if dup else None

        now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
        set_clauses = [f"{col} = {ph()}" for col in updates]
        set_clauses.append(f"updated_at = {now_sql}")
        params = list(updates.values()) + [import_id, uid]
        conn.execute(
            f"UPDATE booking_imports SET {', '.join(set_clauses)} WHERE id = {ph()} AND user_id = {ph()}",
            params,
        )
        refreshed = conn.execute(
            f"SELECT * FROM booking_imports WHERE id = {ph()} AND user_id = {ph()}",
            (import_id, uid),
        ).fetchone()
    return {"import_item": _row_to_import(refreshed)}


@router.post("/{import_id}/confirm")
def confirm_booking_import(
    import_id: str,
    allow_duplicate: bool = Query(default=False),
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_conn() as conn:
        imp = conn.execute(
            f"SELECT * FROM booking_imports WHERE id = {ph()} AND user_id = {ph()}",
            (import_id, uid),
        ).fetchone()
        if not imp:
            raise HTTPException(status_code=404, detail="Imported booking not found")
        if imp["status"] == "confirmed":
            raise HTTPException(status_code=409, detail="Booking import has already been confirmed")

        movie_title = (imp["movie_title"] or "").strip()
        show_date = (imp["show_date"] or "").strip()
        theater_name = (imp["theater_name"] or "").strip() or "Cinema Theater"
        if not movie_title or not show_date:
            raise HTTPException(status_code=400, detail="Edit and fill both Movie Title and Show Date before confirming")

        visit_rows = conn.execute(f"SELECT * FROM visits WHERE user_id = {ph()}", (uid,)).fetchall()
        existing_visits = [row_to_visit(r) for r in visit_rows]
        dup = find_duplicate_visit(
            {
                "booking_id": imp["booking_id"] or "",
                "movie_title": movie_title,
                "show_date": show_date,
                "theater_name": theater_name,
            },
            existing_visits,
        )
        if dup and not allow_duplicate:
            raise HTTPException(
                status_code=409,
                detail=f"Duplicate visit detected ({dup['reason']}). Reject this import or confirm with allow_duplicate=true.",
            )

        tix = max(1, int(imp["ticket_count"] or 1))
        total_paid = float(imp["total_amount_paid"] if imp["total_amount_paid"] is not None else (imp["ticket_amount"] or 0.0))
        norm_time, hr24 = _parse_time(imp["show_time"] or "")
        visit_payload = {
            "id": int(time.time() * 1000),
            "booking_id": imp["booking_id"] or "",
            "movie_title": movie_title,
            "theater_name": theater_name,
            "raw_theater_name": theater_name,
            "theater_location": imp["theater_location"] or "",
            "city": imp["theater_location"] or "Bengaluru",
            "booking_date": show_date,
            "show_date": show_date,
            "show_time": norm_time or (imp["show_time"] or ""),
            "hour_24": hr24,
            "platform": imp["platform"] or "BookMyShow",
            "ticket_count": tix,
            "total_ticket_amount": total_paid,
            "base_ticket_amount": imp["ticket_amount"],
            "per_person_ticket_amount": round(total_paid / tix, 2),
            "fb_amount": 0.0,
            "travel_amount": 0.0,
            "screen_format": imp["screen_format"] or "2D",
            "format_tags": [imp["screen_format"]] if imp["screen_format"] else [],
            "booking_status": "Confirmed",
            "source_account": "Email Forwarding",
            "verification_status": "Forwarded Email Confirmed",
            "group_type": "Solo" if tix == 1 else "Group",
            "seats": imp["seat_numbers"] or "",
        }
        vid = upsert_visit(conn, visit_payload, uid)

        now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
        conn.execute(
            f"""
            UPDATE booking_imports
            SET status = 'confirmed',
                confirmed_visit_id = {ph()},
                updated_at = {now_sql}
            WHERE id = {ph()} AND user_id = {ph()}
            """,
            (vid, import_id, uid),
        )

        created_visit = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} AND id = {ph()}",
            (uid, vid),
        ).fetchone()
        all_visits = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} ORDER BY show_date ASC, id ASC",
            (uid,),
        ).fetchall()

    return {
        "ok": True,
        "visit": row_to_visit(created_visit),
        "visits": [row_to_visit(r) for r in all_visits],
    }


@router.post("/{import_id}/reject")
def reject_booking_import(
    import_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    with get_conn() as conn:
        res = conn.execute(
            f"""
            UPDATE booking_imports
            SET status = 'rejected', updated_at = {now_sql}
            WHERE id = {ph()} AND user_id = {ph()} AND status != 'confirmed'
            """,
            (import_id, uid),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Pending import not found or already confirmed")
    return {"ok": True, "rejectedId": import_id}


@router.post("/{import_id}/retry")
def retry_failed_import(
    import_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
):
    uid = current_user["id"]
    now_sql = "NOW()" if USE_POSTGRES else "datetime('now')"
    with get_conn() as conn:
        imp = conn.execute(
            f"SELECT id, job_id, inbound_email_id, status FROM booking_imports WHERE id = {ph()} AND user_id = {ph()}",
            (import_id, uid),
        ).fetchone()
        if not imp or not imp["job_id"]:
            raise HTTPException(status_code=404, detail="Import job not found")
        if imp["status"] == "confirmed":
            raise HTTPException(status_code=409, detail="Already confirmed")

        email_row = conn.execute(
            f"SELECT raw_purged_at FROM inbound_emails WHERE id = {ph()} AND user_id = {ph()}",
            (imp["inbound_email_id"], uid),
        ).fetchone()
        if not email_row or email_row["raw_purged_at"] is not None:
            raise HTTPException(
                status_code=409,
                detail="Raw email content was purged after retention; please upload the ticket screenshot/PDF manually.",
            )

        conn.execute(
            f"""
            UPDATE email_processing_jobs
            SET status = 'queued', attempts = 0, next_run_at = {now_sql}, locked_by = '', locked_at = NULL, last_error = '', updated_at = {now_sql}
            WHERE id = {ph()} AND user_id = {ph()}
            """,
            (imp["job_id"], uid),
        )
        conn.execute(
            f"DELETE FROM booking_imports WHERE id = {ph()} AND user_id = {ph()}",
            (import_id, uid),
        )
    return {"ok": True, "requeuedJobId": str(imp["job_id"])}


@router.post("/poll-mailbox")
def poll_mailbox_now(current_user: dict[str, Any] = Depends(get_current_user)):
    """Check central ticketscineverse@gmail.com mailbox via IMAP when configured and drain ready jobs."""
    if not is_imap_configured():
        return {"configured": False, "checked": 0, "enqueued": 0, "processed": 0}
    stats = poll_central_imap_once(limit=15, search_criteria="UNSEEN")
    processed = 0
    while processed < 15:
        job = claim_next_job("api-manual-poll")
        if not job:
            break
        process_claimed_job(job, "api-manual-poll")
        processed += 1
    return {
        "configured": True,
        "checked": stats["checked"],
        "enqueued": stats["enqueued"],
        "processed": processed,
    }
