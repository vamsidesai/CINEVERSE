from __future__ import annotations

import json
import re
import urllib.request

from fastapi import APIRouter, HTTPException, Response

from config import POSTER_SOURCES_PATH, USE_POSTGRES
from models import get_conn, ph

router = APIRouter(prefix="/api/posters", tags=["Posters"])


def _fetch_and_cache_poster(slug: str) -> tuple[bytes, str] | None:
    if not POSTER_SOURCES_PATH.exists():
        return None
    sources = json.loads(POSTER_SOURCES_PATH.read_text(encoding="utf-8"))
    meta = sources.get(slug)
    if not meta:
        return None
    hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
    wiki_url = f"https://en.wikipedia.org/wiki/{meta['wiki_slug']}"
    html = urllib.request.urlopen(urllib.request.Request(wiki_url, headers=hdr), timeout=10).read().decode("utf-8", "ignore")
    m = re.search(r'<meta property="og:image" content="([^"]+)"', html)
    if not m:
        return None
    img_url = m.group(1).replace("&amp;", "&")
    resp = urllib.request.urlopen(urllib.request.Request(img_url, headers=hdr), timeout=10)
    blob = resp.read()
    mime = resp.headers.get("Content-Type", "image/jpeg").split(";")[0]
    with get_conn() as conn:
        if USE_POSTGRES:
            conn.execute(
                """
                INSERT INTO posters (slug, movie_title, mime_type, image_blob)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT(slug) DO UPDATE SET
                  movie_title=EXCLUDED.movie_title,
                  mime_type=EXCLUDED.mime_type,
                  image_blob=EXCLUDED.image_blob,
                  updated_at=NOW()
                """,
                (slug, meta["movie_title"], mime, blob),
            )
        else:
            conn.execute(
                """
                INSERT INTO posters (slug, movie_title, mime_type, image_blob)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(slug) DO UPDATE SET
                  movie_title=excluded.movie_title,
                  mime_type=excluded.mime_type,
                  image_blob=excluded.image_blob,
                  updated_at=datetime('now')
                """,
                (slug, meta["movie_title"], mime, blob),
            )
    return blob, mime


@router.get("")
def list_posters():
    with get_conn() as conn:
        rows = conn.execute("SELECT slug, movie_title, mime_type, LENGTH(image_blob) AS size_bytes FROM posters ORDER BY slug").fetchall()
    return {"posters": [dict(r) for r in rows]}


@router.get("/{slug}")
def get_poster(slug: str):
    with get_conn() as conn:
        row = conn.execute(f"SELECT mime_type, image_blob FROM posters WHERE slug = {ph()}", (slug,)).fetchone()
    if row:
        return Response(
            content=bytes(row["image_blob"]),
            media_type=row["mime_type"],
            headers={"Cache-Control": "public, max-age=86400"},
        )
    try:
        fetched = _fetch_and_cache_poster(slug)
        if fetched:
            blob, mime = fetched
            return Response(content=blob, media_type=mime, headers={"Cache-Control": "public, max-age=86400"})
    except Exception:
        pass
    raise HTTPException(status_code=404, detail="Poster not found")
