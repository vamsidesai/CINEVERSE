from __future__ import annotations

import logging
import os
import signal
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

# Ensure backend directory is importable when invoked as `python -m worker` or `python backend/worker.py`
_BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from config import WORKER_CONCURRENCY, WORKER_POLL_SECONDS
from database import init_db
from services.inbound_imap import is_imap_configured, poll_central_imap_once
from services.job_queue import claim_next_job, process_claimed_job, purge_expired_raw_emails

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("cineverse.worker.main")


def run_worker_once(worker_id: str = "worker-once", max_jobs: int = 20) -> int:
    """Drain up to max_jobs queued/retryable jobs synchronously (also useful for tests)."""
    processed = 0
    while processed < max_jobs:
        job = claim_next_job(worker_id)
        if not job:
            break
        process_claimed_job(job, worker_id)
        processed += 1
    return processed


def run_worker_loop() -> None:
    init_db()
    worker_id = f"worker-{os.getpid()}"
    concurrency = max(1, WORKER_CONCURRENCY)
    sem = threading.Semaphore(concurrency)
    stop_event = threading.Event()
    last_purge_at = time.monotonic()
    last_imap_at = 0.0

    def _handle_signal(_signum, _frame):
        logger.info("Shutdown signal received; waiting for active jobs...")
        stop_event.set()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    logger.info("Starting CINEVERSE worker_id=%s concurrency=%s", worker_id, concurrency)

    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        while not stop_event.is_set():
            if is_imap_configured() and time.monotonic() - last_imap_at >= 10:
                try:
                    imap_stats = poll_central_imap_once(limit=15)
                    if imap_stats.get("enqueued"):
                        logger.info("imap_polled enqueued=%s checked=%s", imap_stats["enqueued"], imap_stats["checked"])
                except Exception as exc:
                    logger.warning("imap_poll_error err=%s", type(exc).__name__)
                last_imap_at = time.monotonic()

            if not sem.acquire(timeout=0.5):
                continue

            job = claim_next_job(worker_id)
            if not job:
                sem.release()
                if time.monotonic() - last_purge_at > 300:
                    purge_expired_raw_emails()
                    last_purge_at = time.monotonic()
                stop_event.wait(WORKER_POLL_SECONDS)
                continue

            def _run(j=job):
                try:
                    process_claimed_job(j, worker_id)
                finally:
                    sem.release()

            pool.submit(_run)


if __name__ == "__main__":
    run_worker_loop()
