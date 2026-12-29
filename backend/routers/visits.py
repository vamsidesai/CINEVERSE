from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from config import SEED_PATH
from models import get_conn, ph, row_to_visit, upsert_visit
from schemas import ImportPayload, VisitPayload
from security import get_current_user

router = APIRouter(prefix="/api/visits", tags=["Visits"])


@router.get("")
def list_visits(current_user: dict[str, Any] = Depends(get_current_user)):
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} ORDER BY show_date ASC, id ASC",
            (current_user["id"],),
        ).fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}


@router.post("", status_code=201)
def create_visit(payload: VisitPayload, current_user: dict[str, Any] = Depends(get_current_user)):
    data = payload.model_dump()
    uid = current_user["id"]
    with get_conn() as conn:
        vid = upsert_visit(conn, data, uid)
        row = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} AND id = {ph()}",
            (uid, vid),
        ).fetchone()
    return {"visit": row_to_visit(row)}


@router.put("/{visit_id}")
def update_visit(visit_id: int, payload: VisitPayload, current_user: dict[str, Any] = Depends(get_current_user)):
    data = payload.model_dump()
    data["id"] = visit_id
    uid = current_user["id"]
    with get_conn() as conn:
        existing = conn.execute(
            f"SELECT id FROM visits WHERE user_id = {ph()} AND id = {ph()}",
            (uid, visit_id),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Visit not found for your account")
        upsert_visit(conn, data, uid)
        row = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} AND id = {ph()}",
            (uid, visit_id),
        ).fetchone()
    return {"visit": row_to_visit(row)}


@router.delete("/{visit_id}")
def delete_visit(visit_id: int, current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        res = conn.execute(
            f"DELETE FROM visits WHERE user_id = {ph()} AND id = {ph()}",
            (uid, visit_id),
        )
        if res.rowcount == 0:
            raise HTTPException(status_code=404, detail="Visit not found for your account")
    return {"ok": True, "deletedId": visit_id}


@router.post("/import")
def import_visits(payload: ImportPayload, current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        conn.execute(f"DELETE FROM visits WHERE user_id = {ph()}", (uid,))
        for item in payload.visits:
            upsert_visit(conn, item, uid)
        rows = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} ORDER BY show_date ASC, id ASC",
            (uid,),
        ).fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}


@router.post("/reset")
def reset_visits(current_user: dict[str, Any] = Depends(get_current_user)):
    uid = current_user["id"]
    with get_conn() as conn:
        conn.execute(f"DELETE FROM visits WHERE user_id = {ph()}", (uid,))
        if current_user.get("is_owner") and SEED_PATH.exists():
            seed_data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
            for item in seed_data:
                upsert_visit(conn, item, uid)
        rows = conn.execute(
            f"SELECT * FROM visits WHERE user_id = {ph()} ORDER BY show_date ASC, id ASC",
            (uid,),
        ).fetchall()
    return {"visits": [row_to_visit(r) for r in rows]}
