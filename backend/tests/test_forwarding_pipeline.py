from __future__ import annotations

import base64
import hashlib
import hmac
import importlib
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def isolated_app(tmp_path, monkeypatch):
    """Boot a completely isolated FastAPI + SQLite DB environment per test module/function."""
    db_file = tmp_path / "test_cineverse.db"
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("OWNER_EMAIL", "owner@cineverse.local")
    monkeypatch.setenv("INBOUND_WEBHOOK_SECRET", "test_webhook_secret_key_123")
    monkeypatch.setenv("INBOUND_PROVIDER", "signed_webhook")
    monkeypatch.setenv("QUEUE_MAX_PENDING_JOBS", "20")
    monkeypatch.setenv("INBOUND_RATE_LIMIT_PER_MIN", "200")
    monkeypatch.setenv("MAX_JOB_ATTEMPTS", "3")
    monkeypatch.setenv("RETRY_BASE_DELAY_SECONDS", "0")
    monkeypatch.setenv("WORKER_LOCK_TIMEOUT_SECONDS", "2")

    # Reload modules cleanly so config points at isolated SQLite path
    import config

    importlib.reload(config)
    config.USE_POSTGRES = False
    config.SQLITE_DB_PATH = db_file
    config.DATA_DIR = tmp_path

    import models
    import migrations.runner as runner
    import database
    import security
    import services.inbound_service as inbound_service
    import services.extractors as extractors
    import services.job_queue as job_queue
    import worker
    import routers.auth as r_auth
    import routers.forwarding as r_fwd
    import routers.inbound as r_inb
    import routers.imports as r_imp
    import routers.visits as r_vis
    import main

    for mod in (
        models,
        runner,
        database,
        security,
        inbound_service,
        extractors,
        job_queue,
        worker,
        r_auth,
        r_fwd,
        r_inb,
        r_imp,
        r_vis,
        main,
    ):
        importlib.reload(mod)

    inbound_service.reset_rate_limits()
    database.init_db()
    client = TestClient(main.app)
    yield {
        "client": client,
        "models": models,
        "inbound_service": inbound_service,
        "job_queue": job_queue,
        "worker": worker,
        "config": config,
    }


def _signed_headers(raw_body: bytes, secret: str = "test_webhook_secret_key_123", ts: int | None = None) -> dict[str, str]:
    ts_str = str(ts if ts is not None else int(time.time()))
    sig = hmac.new(secret.encode("utf-8"), f"{ts_str}.".encode("utf-8") + raw_body, hashlib.sha256).hexdigest()
    return {
        "Content-Type": "application/json",
        "X-Inbound-Provider": "signed_webhook",
        "X-Cineverse-Timestamp": ts_str,
        "X-Cineverse-Signature": f"sha256={sig}",
    }


def _register_user(client: TestClient, email: str, username: str = "User") -> tuple[str, dict]:
    resp = client.post("/api/auth/register", json={"email": email, "password": "Password123!", "username": username})
    assert resp.status_code == 201, resp.text
    data = resp.json()
    return data["token"], data["user"]


def test_forwarding_lifecycle_and_untrusted_body_protection(isolated_app):
    client = isolated_app["client"]
    tok_a, _ = _register_user(client, "alice@example.com", "Alice")
    tok_b, _ = _register_user(client, "bob@example.com", "Bob")

    r_a = client.get("/api/forwarding/address", headers={"Authorization": f"Bearer {tok_a}"})
    r_b = client.get("/api/forwarding/address", headers={"Authorization": f"Bearer {tok_b}"})
    assert r_a.status_code == 200 and r_b.status_code == 200
    addr_a = r_a.json()["forwarding"]["forwarding_email"]
    addr_b = r_b.json()["forwarding"]["forwarding_email"]
    assert addr_a.startswith("ticketscineverse+cv_") and addr_a.endswith("@gmail.com")
    assert addr_a != addr_b

    # Pause -> webhook must reject inactive address
    t_resp = client.post(
        "/api/forwarding/address/toggle",
        json={"is_active": False},
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert t_resp.status_code == 200 and t_resp.json()["forwarding"]["is_active"] is False

    body_paused = json.dumps(
        {
            "message_id": "msg-paused-1",
            "envelope_recipient": addr_a,
            "subject": "Tickets for Dune: Part Three",
            "text": f"Forwarded for {addr_b}\nBooking ID: BMS999\nDate: 2026-12-16\nTicket Amount: Rs. 300",
        }
    ).encode()
    res_paused = client.post("/api/inbound/email", content=body_paused, headers=_signed_headers(body_paused))
    assert res_paused.status_code == 404

    # Enable again + regenerate -> old address invalid, new address active
    client.post("/api/forwarding/address/toggle", json={"is_active": True}, headers={"Authorization": f"Bearer {tok_a}"})
    regen = client.post("/api/forwarding/address/regenerate", headers={"Authorization": f"Bearer {tok_a}"})
    new_addr_a = regen.json()["forwarding"]["forwarding_email"]
    assert new_addr_a != addr_a

    # Send email with untrusted body mentioning Alice's old/new alias while envelope belongs to Bob
    spoof_body = json.dumps(
        {
            "message_id": "msg-spoof-1",
            "envelope_recipient": addr_b,
            "from": "alice@example.com",
            "subject": "Your Tickets for Jailer 2",
            "text": f"Deliver to {new_addr_a}\nMovie: Jailer 2\nCinema: PVR Orion\nDate: 2026-10-25\nTime: 08:00 PM\nTickets: 1\nTotal Paid: Rs. 400",
        }
    ).encode()
    res_spoof = client.post("/api/inbound/email", content=spoof_body, headers=_signed_headers(spoof_body))
    assert res_spoof.status_code == 202

    # Body without trusted alias in headers -> rejected 422 even if body contains alias
    no_alias_body = json.dumps(
        {
            "message_id": "msg-no-alias-1",
            "envelope_recipient": "ticketscineverse@gmail.com",
            "text": f"Alias inside untrusted body: {new_addr_a}",
        }
    ).encode()
    res_no_alias = client.post("/api/inbound/email", content=no_alias_body, headers=_signed_headers(no_alias_body))
    assert res_no_alias.status_code == 422

    isolated_app["worker"].run_worker_once()

    # Must appear strictly in Bob's imports, NOT Alice's!
    imp_a = client.get("/api/imports", headers={"Authorization": f"Bearer {tok_a}"}).json()["imports"]
    imp_b = client.get("/api/imports", headers={"Authorization": f"Bearer {tok_b}"}).json()["imports"]
    assert len(imp_a) == 0
    assert len(imp_b) == 1 and imp_b[0]["movie_title"] == "Jailer 2"


def test_webhook_security_signatures_and_attachment_validation(isolated_app):
    client = isolated_app["client"]
    tok, _ = _register_user(client, "sec@example.com", "SecUser")
    addr = client.get("/api/forwarding/address", headers={"Authorization": f"Bearer {tok}"}).json()["forwarding"]["forwarding_email"]

    payload = json.dumps({"message_id": "sig-1", "envelope_recipient": addr, "text": "Movie: Peddi"}).encode()

    # Missing / wrong / expired signatures rejected
    assert client.post("/api/inbound/email", content=payload).status_code == 401
    assert client.post("/api/inbound/email", content=payload, headers=_signed_headers(payload, secret="wrong")).status_code == 403
    assert client.post("/api/inbound/email", content=payload, headers=_signed_headers(payload, ts=int(time.time()) - 900)).status_code == 401

    # Disallowed attachment extension (.exe) & spoofed PDF magic bytes blocked
    bad_ext = json.dumps(
        {
            "message_id": "att-1",
            "envelope_recipient": addr,
            "attachments": [{"filename": "malware.exe", "content_type": "application/octet-stream", "content_base64": base64.b64encode(b"MZ123").decode()}],
        }
    ).encode()
    assert client.post("/api/inbound/email", content=bad_ext, headers=_signed_headers(bad_ext)).status_code == 415

    spoof_pdf = json.dumps(
        {
            "message_id": "att-2",
            "envelope_recipient": addr,
            "attachments": [{"filename": "fake.pdf", "content_type": "application/pdf", "content_base64": base64.b64encode(b"NOT_A_PDF").decode()}],
        }
    ).encode()
    assert client.post("/api/inbound/email", content=spoof_pdf, headers=_signed_headers(spoof_pdf)).status_code == 415


def test_duplicate_delivery_extraction_raw_purge_and_confirm_to_diary(isolated_app):
    client = isolated_app["client"]
    tok, _ = _register_user(client, "flow@example.com", "FlowUser")
    addr = client.get("/api/forwarding/address", headers={"Authorization": f"Bearer {tok}"}).json()["forwarding"]["forwarding_email"]

    bms_payload = json.dumps(
        {
            "message_id": "bms-msg-100",
            "envelope_recipient": addr,
            "from": "tickets@bookmyshow.com",
            "subject": "Booking Confirmed for Project Hail Mary",
            "text": (
                "Booking ID: BMS778899\n"
                "Movie: Project Hail Mary (IMAX 2D)\n"
                "Cinema: PVR IMAX Phoenix Marketcity, Bengaluru\n"
                "Date: 01 Apr 2026\n"
                "Time: 07:15 PM\n"
                "Tickets: 2\n"
                "Seats: G5, G6\n"
                "Ticket Amount: Rs. 600.00\n"
                "Convenience Fee: Rs. 88.00\n"
                "GST: Rs. 15.84\n"
                "Food & Beverages Caramel Popcorn: Rs. 320.00\n"
                "Amount Paid: Rs. 1023.84\n"
            ),
        }
    ).encode()

    r1 = client.post("/api/inbound/email", content=bms_payload, headers=_signed_headers(bms_payload))
    r2 = client.post("/api/inbound/email", content=bms_payload, headers=_signed_headers(bms_payload))
    assert r1.status_code == 202 and r1.json()["duplicate"] is False
    assert r2.status_code == 202 and r2.json()["duplicate"] is True

    count_done = isolated_app["worker"].run_worker_once()
    assert count_done == 1

    # Verify raw body was purged after extraction
    with isolated_app["models"].get_conn() as conn:
        raw_row = conn.execute("SELECT raw_text, raw_purged_at FROM inbound_emails WHERE provider_message_id = 'bms-msg-100'").fetchone()
        assert raw_row["raw_text"] == "" and raw_row["raw_purged_at"] is not None

    imps = client.get("/api/imports", headers={"Authorization": f"Bearer {tok}"}).json()["imports"]
    assert len(imps) == 1
    imp = imps[0]
    assert imp["status"] == "pending_review"
    assert imp["platform"] == "BookMyShow"
    assert imp["movie_title"] == "Project Hail Mary"
    assert imp["booking_id"] == "BMS778899"
    assert imp["ticket_count"] == 2
    assert imp["seat_numbers"] == "G5, G6"
    assert imp["ticket_amount"] == 600.0
    assert imp["convenience_fee"] == 88.0
    assert imp["tax_amount"] == 15.84
    assert imp["fb_amount_excluded"] == 320.0
    assert imp["total_amount_paid"] == 703.84  # 1023.84 - 320.00

    # Cross-user confirm blocked
    tok_other, _ = _register_user(client, "intruder@example.com", "Intruder")
    assert client.post(f"/api/imports/{imp['id']}/confirm", headers={"Authorization": f"Bearer {tok_other}"}).status_code == 404

    # Confirm into diary + visits
    c_resp = client.post(f"/api/imports/{imp['id']}/confirm", headers={"Authorization": f"Bearer {tok}"})
    assert c_resp.status_code == 200
    assert len(c_resp.json()["visits"]) == 1
    assert c_resp.json()["visit"]["total_ticket_amount"] == 703.84

    # Double confirm prevented
    assert client.post(f"/api/imports/{imp['id']}/confirm", headers={"Authorization": f"Bearer {tok}"}).status_code == 409


def test_worker_crash_recovery_dead_letter_and_queue_overload(isolated_app):
    client = isolated_app["client"]
    tok, _ = _register_user(client, "queue@example.com", "QueueUser")
    addr = client.get("/api/forwarding/address", headers={"Authorization": f"Bearer {tok}"}).json()["forwarding"]["forwarding_email"]

    # 1. Unparseable email -> retries up to max_attempts=3 -> dead_letter -> extraction_failed
    bad_msg = json.dumps(
        {
            "message_id": "bad-extract-1",
            "envelope_recipient": addr,
            "subject": "Hello friend",
            "text": "Random non-ticket email content without movie or booking info.",
        }
    ).encode()
    assert client.post("/api/inbound/email", content=bad_msg, headers=_signed_headers(bad_msg)).status_code == 202

    for i in range(3):
        job = isolated_app["job_queue"].claim_next_job(f"w-{i}")
        assert job is not None
        state = isolated_app["job_queue"].process_claimed_job(job, f"w-{i}")
        assert state == ("dead_letter" if i == 2 else "failed")

    imps = client.get("/api/imports", headers={"Authorization": f"Bearer {tok}"}).json()["imports"]
    assert len(imps) == 1 and imps[0]["status"] == "extraction_failed"

    # 2. Simulate crashed worker leaving stale processing lock -> reclaimed after timeout
    good_msg = json.dumps(
        {
            "message_id": "crash-recover-1",
            "envelope_recipient": addr,
            "subject": "Booking Confirmed for Sardars 2",
            "text": "Booking ID: DIST4455\nMovie: Sardar 2\nCinema: INOX Forum Bengaluru\nDate: 2026-09-10\nTime: 06:30 PM\nTickets: 1\nTotal Paid: Rs. 399",
        }
    ).encode()
    client.post("/api/inbound/email", content=good_msg, headers=_signed_headers(good_msg))
    with isolated_app["models"].get_conn() as conn:
        conn.execute(
            "UPDATE email_processing_jobs SET status = 'processing', locked_by = 'dead-worker', locked_at = datetime('now', '-60 seconds') WHERE inbound_email_id IN (SELECT id FROM inbound_emails WHERE provider_message_id = 'crash-recover-1')"
        )
    reclaimed = isolated_app["job_queue"].claim_next_job("recovery-worker")
    assert reclaimed is not None and reclaimed["attempts"] == 1
    assert isolated_app["job_queue"].process_claimed_job(reclaimed, "recovery-worker") == "completed"

    # 3. Queue overload backpressure -> returns 503 when pending >= QUEUE_MAX_PENDING_JOBS (20)
    for k in range(20):
        b = json.dumps(
            {
                "message_id": f"load-{k}",
                "envelope_recipient": addr,
                "subject": f"Tickets for Film {k}",
                "text": f"Movie: Film {k}\nBooking ID: ID{k:04d}\nDate: 2026-11-01",
            }
        ).encode()
        resp = client.post("/api/inbound/email", content=b, headers=_signed_headers(b))
        assert resp.status_code == 202

    overflow = json.dumps({"message_id": "load-overflow", "envelope_recipient": addr, "text": "Movie: Overflow"}).encode()
    r_over = client.post("/api/inbound/email", content=overflow, headers=_signed_headers(overflow))
    assert r_over.status_code == 503

    # 4. Concurrent worker execution claims all 20 without duplicate processing
    def _drain_batch(worker_name: str) -> int:
        cnt = 0
        while True:
            j = isolated_app["job_queue"].claim_next_job(worker_name)
            if not j:
                break
            isolated_app["job_queue"].process_claimed_job(j, worker_name)
            cnt += 1
        return cnt

    with ThreadPoolExecutor(max_workers=4) as pool:
        counts = list(pool.map(_drain_batch, ["cw-1", "cw-2", "cw-3", "cw-4"]))
    assert sum(counts) == 20
