import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'cinema.db');
const PORT = Number(process.env.PORT || 4000);

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);

// Initialize SQLite schema
db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY,
    booking_id TEXT,
    movie_title TEXT NOT NULL,
    theater_name TEXT NOT NULL,
    raw_theater_name TEXT,
    theater_location TEXT,
    city TEXT,
    booking_date TEXT,
    show_date TEXT NOT NULL,
    show_time TEXT,
    hour_24 INTEGER,
    platform TEXT,
    ticket_count INTEGER DEFAULT 1,
    total_ticket_amount REAL DEFAULT 0,
    base_ticket_amount REAL,
    per_person_ticket_amount REAL DEFAULT 0,
    fb_amount REAL DEFAULT 0,
    travel_amount REAL DEFAULT 0,
    runtime_mins INTEGER,
    rating INTEGER DEFAULT 0,
    custom_poster TEXT DEFAULT '',
    screen_format TEXT,
    format_tags TEXT DEFAULT '[]',
    booking_status TEXT DEFAULT 'Confirmed',
    source_account TEXT,
    verification_status TEXT DEFAULT 'Verified',
    group_type TEXT DEFAULT 'Group',
    re_release_year INTEGER,
    language TEXT,
    seats TEXT,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

// Seed from initialVisits.js if DB is empty
async function loadBaselineVisits() {
  const mod = await import('../src/data/initialVisits.js');
  return mod.INITIAL_VISITS;
}

function rowToVisit(row) {
  return {
    ...row,
    format_tags: (() => {
      try { return JSON.parse(row.format_tags || '[]'); } catch { return []; }
    })(),
  };
}

function insertVisitRow(v) {
  const tix = Math.max(1, Number(v.ticket_count || 1));
  const totalPaid = Number(v.total_ticket_amount || 0);
  const perPerson = Number((totalPaid / tix).toFixed(2));
  const stmt = db.prepare(`
    INSERT INTO visits (
      id, booking_id, movie_title, theater_name, raw_theater_name, theater_location, city,
      booking_date, show_date, show_time, hour_24, platform, ticket_count,
      total_ticket_amount, base_ticket_amount, per_person_ticket_amount,
      fb_amount, travel_amount, runtime_mins, rating, custom_poster,
      screen_format, format_tags, booking_status, source_account, verification_status,
      group_type, re_release_year, language, seats, notes
    ) VALUES (
      @id, @booking_id, @movie_title, @theater_name, @raw_theater_name, @theater_location, @city,
      @booking_date, @show_date, @show_time, @hour_24, @platform, @ticket_count,
      @total_ticket_amount, @base_ticket_amount, @per_person_ticket_amount,
      @fb_amount, @travel_amount, @runtime_mins, @rating, @custom_poster,
      @screen_format, @format_tags, @booking_status, @source_account, @verification_status,
      @group_type, @re_release_year, @language, @seats, @notes
    )
    ON CONFLICT(id) DO UPDATE SET
      booking_id=excluded.booking_id,
      movie_title=excluded.movie_title,
      theater_name=excluded.theater_name,
      theater_location=excluded.theater_location,
      city=excluded.city,
      show_date=excluded.show_date,
      show_time=excluded.show_time,
      hour_24=excluded.hour_24,
      platform=excluded.platform,
      ticket_count=excluded.ticket_count,
      total_ticket_amount=excluded.total_ticket_amount,
      per_person_ticket_amount=excluded.per_person_ticket_amount,
      fb_amount=excluded.fb_amount,
      travel_amount=excluded.travel_amount,
      runtime_mins=excluded.runtime_mins,
      rating=excluded.rating,
      custom_poster=excluded.custom_poster,
      screen_format=excluded.screen_format,
      format_tags=excluded.format_tags,
      group_type=excluded.group_type,
      re_release_year=excluded.re_release_year,
      notes=excluded.notes,
      updated_at=datetime('now')
  `);
  stmt.run({
    id: Number(v.id || Date.now()),
    booking_id: v.booking_id || '',
    movie_title: v.movie_title || '',
    theater_name: v.theater_name || '',
    raw_theater_name: v.raw_theater_name || v.theater_name || '',
    theater_location: v.theater_location || v.city || '',
    city: v.city || 'Bengaluru',
    booking_date: v.booking_date || v.show_date || '',
    show_date: v.show_date || '',
    show_time: v.show_time || '',
    hour_24: v.hour_24 === null || v.hour_24 === undefined ? null : Number(v.hour_24),
    platform: v.platform || 'BookMyShow',
    ticket_count: tix,
    total_ticket_amount: totalPaid,
    base_ticket_amount: v.base_ticket_amount === null || v.base_ticket_amount === undefined ? null : Number(v.base_ticket_amount),
    per_person_ticket_amount: perPerson,
    fb_amount: Number(v.fb_amount || 0),
    travel_amount: Number(v.travel_amount || 0),
    runtime_mins: v.runtime_mins ? Number(v.runtime_mins) : null,
    rating: Number(v.rating || 0),
    custom_poster: v.custom_poster || '',
    screen_format: v.screen_format || '2D',
    format_tags: JSON.stringify(Array.isArray(v.format_tags) ? v.format_tags : []),
    booking_status: v.booking_status || 'Confirmed',
    source_account: v.source_account || 'User Logged',
    verification_status: v.verification_status || 'User Logged',
    group_type: v.group_type || 'Group',
    re_release_year: v.re_release_year ? Number(v.re_release_year) : null,
    language: v.language || '',
    seats: v.seats || '',
    notes: v.notes || '',
  });
}

async function ensureSeeded() {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM visits').get();
  if (countRow.cnt === 0) {
    const baseline = await loadBaselineVisits();
    db.exec('BEGIN');
    try {
      for (const v of baseline) insertVisitRow(v);
      db.exec('COMMIT');
      console.log(`Seeded SQLite DB (${DB_PATH}) with ${baseline.length} verified 2026 visits.`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  const avgRow = db.prepare("SELECT value FROM settings WHERE key = 'assumed_avg_mins'").get();
  if (!avgRow) {
    db.prepare("INSERT INTO settings (key, value) VALUES ('assumed_avg_mins', '145')").run();
  }
}

await ensureSeeded();

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    });
    return res.end();
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = url.pathname;

  try {
    if (req.method === 'GET' && pathname === '/api/health') {
      const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM visits').get().cnt;
      return sendJson(res, 200, { ok: true, dbPath: DB_PATH, visitCount: cnt });
    }

    if (req.method === 'GET' && pathname === '/api/visits') {
      const rows = db.prepare('SELECT * FROM visits ORDER BY show_date ASC, id ASC').all();
      return sendJson(res, 200, { visits: rows.map(rowToVisit) });
    }

    if (req.method === 'POST' && pathname === '/api/visits') {
      const body = await readJsonBody(req);
      const visit = { ...body, id: body.id ? Number(body.id) : Date.now() };
      insertVisitRow(visit);
      const saved = db.prepare('SELECT * FROM visits WHERE id = ?').get(visit.id);
      return sendJson(res, 201, { visit: rowToVisit(saved) });
    }

    if (req.method === 'PUT' && pathname.startsWith('/api/visits/')) {
      const id = Number(pathname.split('/').pop());
      const body = await readJsonBody(req);
      insertVisitRow({ ...body, id });
      const saved = db.prepare('SELECT * FROM visits WHERE id = ?').get(id);
      return sendJson(res, 200, { visit: rowToVisit(saved) });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/visits/')) {
      const id = Number(pathname.split('/').pop());
      db.prepare('DELETE FROM visits WHERE id = ?').run(id);
      return sendJson(res, 200, { ok: true, deletedId: id });
    }

    if (req.method === 'POST' && pathname === '/api/visits/import') {
      const body = await readJsonBody(req);
      const list = Array.isArray(body.visits) ? body.visits : [];
      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM visits');
        for (const v of list) insertVisitRow(v);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      const rows = db.prepare('SELECT * FROM visits ORDER BY show_date ASC, id ASC').all();
      return sendJson(res, 200, { visits: rows.map(rowToVisit) });
    }

    if (req.method === 'POST' && pathname === '/api/visits/reset') {
      const baseline = await loadBaselineVisits();
      db.exec('BEGIN');
      try {
        db.exec('DELETE FROM visits');
        for (const v of baseline) insertVisitRow(v);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      const rows = db.prepare('SELECT * FROM visits ORDER BY show_date ASC, id ASC').all();
      return sendJson(res, 200, { visits: rows.map(rowToVisit) });
    }

    if (req.method === 'GET' && pathname === '/api/settings') {
      const rows = db.prepare('SELECT key, value FROM settings').all();
      const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
      return sendJson(res, 200, { settings });
    }

    if (req.method === 'PUT' && pathname === '/api/settings') {
      const body = await readJsonBody(req);
      const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
      for (const [k, v] of Object.entries(body)) {
        upsert.run(k, String(v));
      }
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('API Error:', err);
    return sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
});

server.listen(PORT, () => {
  console.log(`CinemaBoxd SQLite backend listening on http://localhost:${PORT} (DB: ${DB_PATH})`);
});
