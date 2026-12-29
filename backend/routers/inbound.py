from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request

from config import INBOUND_PROVIDER
from services.inbound_service import (
    check_rate_limit,
    enqueue_inbound_payload,
    verify_webhook_request,
)

router = APIRouter(prefix="/api/inbound", tags=["Inbound Email"])


@router.post("/email", status_code=202)
async def receive_inbound_email(request: Request):
    client_ip = request.client.host if request.client else "unknown"
    check_rate_limit(f"ip:{client_ip}")

    raw_body = await request.body()
    provider = (request.headers.get("X-Inbound-Provider") or INBOUND_PROVIDER).strip().lower()
    verify_webhook_request(provider, dict(request.headers), raw_body)

    try:
        payload: dict[str, Any] = json.loads(raw_body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Inbound webhook payload must be valid JSON") from exc

    return enqueue_inbound_payload(payload, provider=provider)
