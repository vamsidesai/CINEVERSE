from __future__ import annotations

import json
import re
import urllib.request
from typing import Any
from urllib.parse import quote_plus

import httpx
from fastapi import APIRouter, HTTPException, Query, Response

from config import POSTER_SOURCES_PATH, TMDB_API_KEY, USE_POSTGRES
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


@router.get("/search")
def search_movies_and_posters(q: str = Query(..., min_length=2, max_length=120)):
    """Search local cached posters, TMDB (if key configured), and public iTunes/Wikipedia movie metadata."""
    query = q.strip()
    results: list[dict[str, Any]] = []
    seen: set[str] = set()

    def _add(item: dict[str, Any]) -> None:
        key = f"{(item.get('title') or '').lower()}|{item.get('release_year') or ''}"
        if not item.get("title") or key in seen:
            return
        seen.add(key)
        results.append(item)

    # 1. Local cached posters first
    with get_conn() as conn:
        like_pat = f"%{query}%"
        sql_op = "ILIKE" if USE_POSTGRES else "LIKE"
        local_rows = conn.execute(
            f"SELECT slug, movie_title FROM posters WHERE movie_title {sql_op} {ph()} LIMIT 6",
            (like_pat,),
        ).fetchall()
    for r in local_rows:
        _add(
            {
                "title": r["movie_title"],
                "poster_url": f"/api/posters/{r['slug']}",
                "release_year": None,
                "runtime_mins": None,
                "source": "Local Cache",
            }
        )

    # 2. Optional TMDB search when TMDB_API_KEY is configured
    if TMDB_API_KEY:
        try:
            with httpx.Client(timeout=8.0) as client:
                t_resp = client.get(
                    "https://api.themoviedb.org/3/search/movie",
                    params={"api_key": TMDB_API_KEY, "query": query, "include_adult": "false"},
                )
                if t_resp.status_code == 200:
                    for m in (t_resp.json().get("results") or [])[:6]:
                        rel = (m.get("release_date") or "")[:4]
                        yr = int(rel) if rel.isdigit() else None
                        poster_path = m.get("poster_path")
                        _add(
                            {
                                "title": m.get("title"),
                                "poster_url": f"https://image.tmdb.org/t/p/w500{poster_path}" if poster_path else "",
                                "release_year": yr,
                                "runtime_mins": None,
                                "source": "TMDB",
                            }
                        )
        except Exception:
            pass

    # 3. Free zero-key IMDb public movie suggestion API (covers global & Indian cinema)
    if len(results) < 8:
        try:
            slug_q = re.sub(r"\s+", "_", query.lower().strip())
            first_ch = next((c for c in slug_q if c.isalnum()), "a")
            imdb_url = f"https://v3.sg.media-imdb.com/suggestion/{first_ch}/{quote_plus(slug_q)}.json"
            with httpx.Client(timeout=8.0, headers={"User-Agent": "Mozilla/5.0"}) as client:
                ir = client.get(imdb_url)
                if ir.status_code == 200:
                    for item in (ir.json().get("d") or []):
                        qid = (item.get("qid") or item.get("q") or "").lower()
                        if qid and qid not in ("movie", "feature", "tvmovie"):
                            continue
                        raw_img = (item.get("i") or {}).get("imageUrl") or ""
                        if not raw_img:
                            continue
                        thumb_img = re.sub(r"\._V1_\.jpg$", "._V1_UX500_.jpg", raw_img)
                        _add(
                            {
                                "title": item.get("l"),
                                "poster_url": thumb_img,
                                "release_year": item.get("y") if isinstance(item.get("y"), int) else None,
                                "runtime_mins": None,
                                "source": "IMDb Catalog",
                            }
                        )
                        if len(results) >= 8:
                            break
        except Exception:
            pass

    # 4. Wikipedia film poster fallback for Indian/regional releases not yet on iTunes
    if len(results) < 4:
        try:
            with httpx.Client(timeout=8.0, headers={"User-Agent": "CINEVERSE/1.0"}) as client:
                ws = client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": f"{query} film",
                        "srlimit": 4,
                        "format": "json",
                    },
                )
                if ws.status_code == 200:
                    for hit in (ws.json().get("query") or {}).get("search") or []:
                        title = hit.get("title") or ""
                        sum_resp = client.get(
                            f"https://en.wikipedia.org/api/rest_v1/page/summary/{quote_plus(title.replace(' ', '_'))}"
                        )
                        if sum_resp.status_code != 200:
                            continue
                        sj = sum_resp.json()
                        img = (sj.get("thumbnail") or {}).get("source") or ""
                        clean_title = re.sub(r"\s*\([^)]*film\)$", "", title, flags=re.I).strip()
                        if img:
                            _add(
                                {
                                    "title": clean_title,
                                    "poster_url": img,
                                    "release_year": None,
                                    "runtime_mins": None,
                                    "source": "Wikipedia",
                                }
                            )
        except Exception:
            pass

    return {"results": results[:8]}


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
