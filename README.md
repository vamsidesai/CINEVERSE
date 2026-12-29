# 🎬 CINEVERSE
### Every Ticket Tells a Story.

<p align="center">
  <strong>Your Personal Cinema Universe</strong>
  <br/>
  Track movies. Explore theaters. Analyze spending. Relive your cinema year.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black"/>
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white"/>
  <img src="https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white"/>
  <img src="https://img.shields.io/badge/Podman-892CA0?style=flat-square&logo=podman&logoColor=white"/>
  <img src="https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white"/>
</p>

---

## 🍿 What's Inside?

| Feature | Description |
|:---|:---|
| 🎞️ **Films Diary** | Movie posters, ratings, rewatches and watch history. |
| 📊 **Metrics & Costing** | Ticket expenses, F&B, travel, theater time and analytics. |
| 🎟️ **Booking Tracker** | BookMyShow, District and offline movie bookings. |
| 🎬 **Theater Wrapped** | Your complete yearly cinema statistics. |
| ✨ **Reel Studio** | Animated 9:16 Instagram Reel with 18 interactive scenes. |

## 📈 2026 — Wrapped

<p align="center">
  <img src="https://img.shields.io/badge/THEATER_VISITS-41-D4AF37?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/UNIQUE_MOVIES-37-FFFFFF?style=for-the-badge"/>
  <img src="https://img.shields.io/badge/REPEAT_WATCHES-4-009688?style=for-the-badge"/>
</p>

| Highlight | Result |
|:---|---:|
| BookMyShow Visits | 20 |
| District Visits | 18 |
| Box Office / Friends | 3 |
| Individual Ticket Spend | ₹10,964.17 |
| Average Ticket Price | ₹267.42 |
| Top Theater | V Cinema |
| Longest Streak | 3 Days |
| Peak Month | July |

## 🎥 Reel Studio

A Spotify Wrapped-inspired cinematic experience.

- 1080 × 1920 vertical format.
- Smooth 60 FPS animation target.
- 18 animated scenes.
- Interactive playback and scene navigation.
- Gold, Teal, Green Screen and Pure Black themes.
- Keyboard shortcuts and Clean Record Mode.

## ⚙️ Tech Stack

**Frontend:** React + Vite

**Backend:** Python + FastAPI

**Database:** PostgreSQL 16 / SQLite

**Containerization:** Podman Compose

**Reel Studio:** HTML5 + CSS3 + Vanilla JavaScript

## 🚀 Run Locally

```bash
copy .env.example .env
npm install
pip install -r backend/requirements.txt
```

Start PostgreSQL:

```bash
podman compose up -d db
```

Start backend:

```bash
npm run server
```

Start frontend in another terminal:

```bash
npm run dev
```

Start background email worker (processes forwarded booking emails):

```bash
npm run worker
```

Run automated forwarding & queue tests:

```bash
python -m pytest backend/tests/test_forwarding_pipeline.py -v
```

## 📬 Email Forwarding (`ticketscineverse@gmail.com`)

- Every user gets a private subaddressed forwarding address (`ticketscineverse+<token>@gmail.com`) managed on the **Booking Imports** page (copy, pause/enable, or regenerate).
- Inbound webhooks (`POST /api/inbound/email`) verify HMAC/provider signatures, check trusted envelope/recipient headers (`Delivered-To`, `X-Original-To`, `To`) without trusting email bodies, validate attachment types/magic bytes/size, enforce rate limits & queue caps, and enqueue jobs into PostgreSQL.
- The separate worker ([worker.py](file:///c:/Users/Asm50079/Documents/GitHub/CINEVERSE/backend/worker.py)) claims jobs atomically (`FOR UPDATE SKIP LOCKED`), runs platform parsers (`BookMyShow`, `District`, `PVR`, `INOX`, generic fallback), strips Food & Beverage items, purges raw email bodies and attachment blobs once extraction succeeds, and writes extracted candidates to `booking_imports` for user confirmation.
- For `ticketscineverse@gmail.com`, install [gmail_apps_script.js](file:///c:/Users/Asm50079/Documents/GitHub/CINEVERSE/backend/bridges/gmail_apps_script.js) on a 5-minute time-driven trigger (subject to standard Google Apps Script quotas) or point a custom domain webhook provider (`INBOUND_PROVIDER`) at `/api/inbound/email`.

## 🎮 Reel Controls

| Shortcut | Action |
|:---|:---|
| `Space` | Play / Pause |
| `→` / `←` | Next / Previous |
| `R` | Replay |
| `F` / `G` | Clean Record Mode |
| `ESC` | Exit recording mode |

---

<p align="center">
  <strong>🎬 CINEVERSE</strong>
  <br/>
  <i>Watch. Track. Analyze. Relive.</i>
  <br/><br/>
  Made with ❤️ and a love for cinema.
</p>
