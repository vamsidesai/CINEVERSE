from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from config import USE_POSTGRES
from database import init_db
from models import get_conn
from routers import auth, forwarding, imports, inbound, posters, settings, sync, visits

init_db()

app = FastAPI(
    title="CINEVERSE Multi-User API",
    version="2.0.0",
    description="Modular FastAPI + Podman PostgreSQL / SQLite backend with UUID users and strict per-user isolation.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(visits.router)
app.include_router(settings.router)
app.include_router(posters.router)
app.include_router(sync.router)
app.include_router(forwarding.router)
app.include_router(inbound.router)
app.include_router(imports.router)


@app.get("/api/health", tags=["System"])
def health():
    with get_conn() as conn:
        user_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        poster_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM posters").fetchone()["cnt"]
    return {
        "ok": True,
        "engine": "FastAPI + PostgreSQL (Podman)" if USE_POSTGRES else "FastAPI + SQLite",
        "userCount": user_cnt,
        "posterCount": poster_cnt,
    }
