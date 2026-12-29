import { useEffect, useRef, useState } from 'react';
import { formatINR, formatDateShort, formatMinutes } from '../utils/analytics';
import { POSTERS } from '../data/posters';

const SCENE_TITLES = [
  'Opening Intro',
  'Movie Year',
  'Total Visits',
  'Unique Movies',
  'H1 vs H2',
  'Platforms',
  'Repeat Watches',
  'Top 5 Theaters',
  'Format Flex',
  'Monthly Pulse',
  'Late-Night Shows',
  'Day Streak',
  'Double-Headers',
  'Solo vs Group',
  'Re-Release',
  'Ticket Spend',
  'Next Challenge',
  'Full Receipt',
];

const SCENE_DURATION_MS = 5200;

export default function ReelStudio({ stats, yearLabel }) {
  const [current, setCurrent] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [bgMode, setBgMode] = useState('gold');
  const [cleanRecord, setCleanRecord] = useState(false);
  const [scale, setScale] = useState(0.45);
  const [replayNonce, setReplayNonce] = useState(0);

  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const lastTickRef = useRef(performance.now());

  useEffect(() => {
    function fit() {
      if (!viewportRef.current) return;
      const rect = viewportRef.current.getBoundingClientRect();
      const pad = cleanRecord ? 8 : 16;
      const s = Math.min(Math.max(200, rect.width - pad) / 1080, Math.max(200, rect.height - pad) / 1920);
      setScale(s);
    }
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [cleanRecord]);

  useEffect(() => {
    function onKey(e) {
      const el = e.target || document.activeElement;
      const tag = el?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        setIsPlaying((p) => {
          if (!p) setAutoPlay(true);
          return !p;
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrent((c) => (c + 1) % 18);
        setElapsed(0);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrent((c) => (c + 17) % 18);
        setElapsed(0);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        setElapsed(0);
        setReplayNonce((n) => n + 1);
      } else if (e.key === 'f' || e.key === 'F' || e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        setCleanRecord((cr) => !cr);
      } else if (e.key === 'Escape' && cleanRecord) {
        setCleanRecord(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cleanRecord]);

  // 60fps canvas + playback loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const particles = Array.from({ length: 38 }, (_, i) => ({
      x: (i * 97) % 1080,
      y: (i * 173) % 1920,
      r: 1.5 + (i % 4) * 1.1,
      vx: (i % 2 === 0 ? 1 : -1) * (0.15 + (i % 5) * 0.06),
      vy: -0.22 - (i % 6) * 0.08,
      alpha: 0.14 + (i % 5) * 0.06,
      gold: i % 3 !== 0,
    }));

    lastTickRef.current = performance.now();
    let rafId = null;

    function tick(now) {
      const dt = Math.min(100, now - lastTickRef.current);
      lastTickRef.current = now;

      if (isPlaying && autoPlay) {
        setElapsed((prev) => {
          const next = prev + dt;
          if (next >= SCENE_DURATION_MS) {
            setCurrent((c) => {
              if (c < 17) return c + 1;
              setIsPlaying(false);
              return c;
            });
            return 0;
          }
          return next;
        });
      }

      if (!reduced && ctx) {
        ctx.clearRect(0, 0, 1080, 1920);
        for (const p of particles) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.y < -10) p.y = 1930;
          if (p.x < -10) p.x = 1090;
          if (p.x > 1090) p.x = -10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fillStyle = p.gold ? `rgba(245, 196, 81, ${p.alpha})` : `rgba(0, 229, 196, ${p.alpha * 0.8})`;
          ctx.fill();
        }
      }
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [isPlaying, autoPlay]);

  const firstVisit = stats.visits[0];
  const lastVisit = stats.visits[stats.visits.length - 1];
  const halfSplit = Math.ceil(stats.visits.length / 2);
  const leftReceipt = stats.visits.slice(0, halfSplit);
  const rightReceipt = stats.visits.slice(halfSplit);
  const h1Pct = stats.totalVisits ? (stats.h1Visits / stats.totalVisits) * 100 : 0;
  const h2Pct = stats.totalVisits ? (stats.h2Visits / stats.totalVisits) * 100 : 0;
  const peakText = stats.peakMonths.length ? `${stats.peakMonths.map((m) => m.full).join(', ')} (${stats.maxMonthlyVisits})` : 'None';
  const lowText = stats.lowestMonths.slice(0, 2).map((m) => `${m.short} (${m.visits})`).join(' · ');

  return (
    <div className={`reel-studio-wrap bg-${bgMode} ${cleanRecord ? 'clean-record' : ''}`}>
      {/* Top Creator Controls (Outside 9:16 frame) */}
      <div className="reel-chrome">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="badge gold">{String(current + 1).padStart(2, '0')} / 18 &middot; {SCENE_TITLES[current]}</span>
          <span style={{ fontSize: 12, color: '#9da1b4' }}>Live from {yearLabel} ({stats.totalVisits} visits)</span>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {[
            { id: 'gold', label: 'Gold' },
            { id: 'teal', label: 'Teal' },
            { id: 'green', label: 'Green Screen' },
            { id: 'black', label: 'Pure Black' },
          ].map((b) => (
            <button
              key={b.id}
              type="button"
              className={`btn ${bgMode === b.id ? 'active-chip' : ''}`}
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => setBgMode(b.id)}
            >
              {b.label}
            </button>
          ))}
          <button type="button" className="btn" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => setCleanRecord(true)}>
            Clean Record (F/G)
          </button>
          <button
            type="button"
            className="btn gold"
            style={{ padding: '6px 12px', fontSize: 12 }}
            onClick={() => {
              setCurrent(0);
              setElapsed(0);
              setAutoPlay(true);
              setIsPlaying(true);
            }}
          >
            Full Reel
          </button>
        </div>
      </div>

      {/* Centered 1080x1920 9:16 Stage */}
      <div className="reel-viewport" ref={viewportRef}>
        <div className="reel-stage" style={{ transform: `scale(${scale.toFixed(5)})` }} key={replayNonce}>
          <canvas ref={canvasRef} width={1080} height={1920} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 1 }} />

          <div className="reel-progress-bar">
            {SCENE_TITLES.map((_, idx) => {
              const w = idx < current ? 100 : idx > current ? 0 : Math.min(100, (elapsed / SCENE_DURATION_MS) * 100);
              return (
                <div className="r-seg" key={idx}>
                  <div className="r-seg-fill" style={{ width: `${w}%` }} />
                </div>
              );
            })}
          </div>

          <div className="reel-brand-chip">
            <span>VAMSI &middot; <span style={{ color: '#f5c451' }}>{yearLabel} THEATER WRAPPED</span></span>
            <span>{String(current + 1).padStart(2, '0')} / 18</span>
          </div>

          {current === 0 && (
            <section className="r-scene t-gold" key={`0-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">{yearLabel} CINEMA EDITION</div>
                <h1 className="r-display" style={{ fontSize: 108, marginTop: 22 }}>LIGHTS.<br />CAMERA.<br /><span style={{ color: '#ffe082' }}>WRAPPED.</span></h1>
                <p style={{ fontSize: 34, color: '#d7d8e2', marginTop: 22, lineHeight: 1.35 }}>
                  Every ticket, place visited, and theater hour &mdash; live from your Cinema Ledger.
                </p>
              </div>
              <div className="r-poster-row">
                <div className="r-poster"><img src={POSTERS.avatar} alt="Avatar" /></div>
                <div className="r-poster" style={{ width: 255, height: 375 }}><img src={POSTERS.odyssey} alt="The Odyssey" /></div>
                <div className="r-poster"><img src={POSTERS.doomsday} alt="Avengers Doomsday" /></div>
              </div>
              <div className="r-glass gold" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontSize: 36, fontWeight: 800 }}>
                  {stats.totalVisits} Visits &middot; {stats.uniqueMoviesCount} Movies &middot; {stats.theatersRanked.length} Venues
                </div>
                <span className="badge gold" style={{ fontSize: 20, padding: '10px 18px' }}>{yearLabel}</span>
              </div>
            </section>
          )}

          {current === 1 && (
            <section className="r-scene t-crimson" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">THE BIG PICTURE</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>YOUR <span style={{ color: '#ffe082' }}>{yearLabel}</span><br />MOVIE YEAR</h2>
                <p style={{ fontSize: 34, color: '#d7d8e2', marginTop: 18 }}>
                  {stats.cities.map((c) => c.name).join(' & ')} &middot; {formatMinutes(stats.timeSpent.estimatedTotalMins)} est. in theaters
                </p>
              </div>
              <div className="r-poster-row">
                <div className="r-poster"><img src={POSTERS.hail_mary} alt="Project Hail Mary" /></div>
                <div className="r-poster" style={{ width: 255, height: 375 }}><img src={POSTERS.spiderman} alt="Spider-Man" /></div>
                <div className="r-poster"><img src={POSTERS.dune} alt="Dune Part Three" /></div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 22 }}>
                <div className="r-glass">
                  <div style={{ fontSize: 20, color: '#9da1b4', fontWeight: 700 }}>FIRST SHOW</div>
                  <div style={{ fontSize: 34, fontWeight: 800, marginTop: 8 }}>{firstVisit ? firstVisit.movie_title : '—'}</div>
                  <div style={{ fontSize: 22, color: '#9da1b4', marginTop: 4 }}>{firstVisit ? `${formatDateShort(firstVisit.show_date)} · ${firstVisit.show_time}` : ''}</div>
                </div>
                <div className="r-glass">
                  <div style={{ fontSize: 20, color: '#9da1b4', fontWeight: 700 }}>LATEST SHOW</div>
                  <div style={{ fontSize: 34, fontWeight: 800, marginTop: 8 }}>{lastVisit ? lastVisit.movie_title : '—'}</div>
                  <div style={{ fontSize: 22, color: '#9da1b4', marginTop: 4 }}>{lastVisit ? `${formatDateShort(lastVisit.show_date)} · ${lastVisit.show_time}` : ''}</div>
                </div>
              </div>
            </section>
          )}

          {current === 2 && (
            <section className="r-scene t-gold" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">ATTENDANCE RECORD</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>TOTAL THEATER<br />VISITS</h2>
              </div>
              <div className="r-glass gold" style={{ textAlign: 'center', padding: '74px 40px' }}>
                <div style={{ fontSize: 26, color: '#9da1b4', fontWeight: 700 }}>CONFIRMED VISITS</div>
                <div className="r-xl">{stats.totalVisits}</div>
                <div style={{ fontSize: 32, marginTop: 12 }}>{stats.spending.totalTicketsBooked} total tickets booked</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 22 }}>
                <div className="r-glass" style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 22, color: '#9da1b4' }}>VENUES VISITED</div>
                  <div style={{ fontSize: 64, fontWeight: 900 }}>{stats.theatersRanked.length}</div>
                </div>
                <div className="r-glass" style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 22, color: '#9da1b4' }}>EST. TIME IN THEATERS</div>
                  <div style={{ fontSize: 64, fontWeight: 900, color: '#00e5c4' }}>{formatMinutes(stats.timeSpent.estimatedTotalMins)}</div>
                </div>
              </div>
            </section>
          )}

          {current === 3 && (
            <section className="r-scene t-teal" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">DIVERSITY ON SCREEN</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>UNIQUE<br /><span style={{ color: '#00e5c4' }}>MOVIES</span></h2>
              </div>
              <div className="r-glass" style={{ textAlign: 'center', padding: '70px 40px', borderColor: 'rgba(0,229,196,0.4)' }}>
                <div style={{ fontSize: 26, color: '#9da1b4', fontWeight: 700 }}>DISTINCT TITLES WATCHED</div>
                <div className="r-xl">{stats.uniqueMoviesCount}</div>
                <div style={{ fontSize: 30, marginTop: 12 }}>{stats.extraRepeatVisitsCount} repeat second viewings</div>
              </div>
              <div className="r-glass">
                <div style={{ fontSize: 24, fontWeight: 700 }}>
                  Top Cities: {stats.cities.map((c) => `${c.name} (${c.visits})`).join(' · ')}
                </div>
              </div>
            </section>
          )}

          {current === 4 && (
            <section className="r-scene t-violet" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">HALF-YEAR MOMENTUM</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>H1 VS <span style={{ color: '#ffe082' }}>H2</span></h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
                <div className="r-glass">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 32, fontWeight: 800 }}>H1 (Jan&ndash;Jun)</span>
                    <span style={{ fontSize: 70, fontWeight: 900 }}>{stats.h1Visits} <span style={{ fontSize: 28, color: '#9da1b4' }}>({h1Pct.toFixed(1)}%)</span></span>
                  </div>
                  <div className="track" style={{ height: 28, marginTop: 16 }}><div className="fill violet" style={{ width: `${h1Pct}%` }} /></div>
                </div>
                <div className="r-glass gold">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 32, fontWeight: 800 }}>H2 (Jul&ndash;Dec)</span>
                    <span style={{ fontSize: 70, fontWeight: 900, color: '#ffe082' }}>{stats.h2Visits} <span style={{ fontSize: 28, color: '#9da1b4' }}>({h2Pct.toFixed(1)}%)</span></span>
                  </div>
                  <div className="track" style={{ height: 28, marginTop: 16 }}><div className="fill" style={{ width: `${h2Pct}%` }} /></div>
                </div>
              </div>
              <div className="r-glass" style={{ textAlign: 'center', fontSize: 30, fontWeight: 700 }}>
                {stats.h2Visits >= stats.h1Visits ? `Second half led by ${stats.h2Visits - stats.h1Visits} visits` : `First half led by ${stats.h1Visits - stats.h2Visits} visits`}
              </div>
            </section>
          )}

          {current === 5 && (
            <section className="r-scene t-gold" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">BOOKING CHANNELS</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>PLATFORM<br />BREAKDOWN</h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                {stats.platforms.map((p, idx) => {
                  const pct = stats.totalVisits ? (p.visits / stats.totalVisits) * 100 : 0;
                  return (
                    <div className="r-glass" key={p.name}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 40, fontWeight: 800 }}>{p.name}</span>
                        <span style={{ fontSize: 54, fontWeight: 900, color: idx === 1 ? '#00e5c4' : '#ffe082' }}>{p.visits}</span>
                      </div>
                      <div style={{ fontSize: 24, color: '#9da1b4', marginTop: 6 }}>{pct.toFixed(1)}% &middot; {formatINR(p.individualSpend)} your spend</div>
                      <div className="track" style={{ height: 22, marginTop: 14 }}><div className={`fill ${idx === 1 ? 'teal' : ''}`} style={{ width: `${pct}%` }} /></div>
                    </div>
                  );
                })}
              </div>
              <div className="r-glass gold" style={{ textAlign: 'center', fontSize: 28 }}>Total Visits Reconciled: {stats.totalVisits}</div>
            </section>
          )}

          {current === 6 && (
            <section className="r-scene t-crimson" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">WORTH A SECOND TICKET</div>
                <h2 className="r-display" style={{ marginTop: 20, fontSize: 80 }}>REPEAT<br /><span style={{ color: '#ffe082' }}>WATCHES ({stats.repeatWatches.length})</span></h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {stats.repeatWatches.slice(0, 4).map((rw) => (
                  <div className="r-glass" key={rw.title}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 34, fontWeight: 800 }}>{rw.title}</span>
                      <span className="badge gold" style={{ fontSize: 20, padding: '8px 14px' }}>{rw.count}&times;</span>
                    </div>
                    <div style={{ fontSize: 22, color: '#d0d2df', marginTop: 8 }}>
                      {rw.visits.map((v) => `${formatDateShort(v.show_date)} (${v.screen_format})`).join(' → ')}
                    </div>
                  </div>
                ))}
              </div>
              <div className="r-glass" style={{ textAlign: 'center', fontSize: 28, fontWeight: 700 }}>
                {stats.repeatWatches.length} Repeat Titles &middot; {stats.extraRepeatVisitsCount} Extra Rewatches
              </div>
            </section>
          )}

          {current === 7 && (
            <section className="r-scene t-gold" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">YOUR HOME TURFS</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>TOP 5 <span style={{ color: '#ffe082' }}>THEATERS</span></h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {stats.topFiveTheaters.map((t, idx) => {
                  const topCount = stats.topFiveTheaters[0]?.visits || 1;
                  return (
                    <div className={`r-glass ${idx === 0 ? 'gold' : ''}`} style={{ padding: '24px 30px' }} key={t.name}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
                        <span style={{ fontSize: 29, fontWeight: 800 }}>#{idx + 1} {t.name}</span>
                        <span style={{ fontSize: 40, fontWeight: 900, color: idx === 0 ? '#ffe082' : '#00e5c4' }}>{t.visits}</span>
                      </div>
                      <div className="track" style={{ height: 18, marginTop: 12 }}><div className="fill" style={{ width: `${(t.visits / topCount) * 100}%` }} /></div>
                    </div>
                  );
                })}
              </div>
              <div className="r-glass" style={{ fontSize: 22, color: '#9da1b4' }}>Theater chains kept separate per your preference.</div>
            </section>
          )}

          {current === 8 && (
            <section className="r-scene t-teal" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">SCREEN SPECS</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>PREMIUM <span style={{ color: '#00e5c4' }}>FORMAT FLEX</span></h2>
              </div>
              <div className="r-glass gold">
                <div style={{ fontSize: 22, color: '#ffe082', fontWeight: 700 }}>MOST VISITED THEATER</div>
                <div style={{ fontSize: 38, fontWeight: 800, marginTop: 8 }}>{stats.mostVisitedTheater?.name || '—'}</div>
                <div style={{ fontSize: 28, marginTop: 6 }}>{stats.mostVisitedTheater?.visits || 0} of {stats.totalVisits} total visits</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>DOLBY CINEMA</div><div style={{ fontSize: 68, fontWeight: 900, color: '#ffe082' }}>{stats.formats.dolbyCinema}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>IMAX (2D &amp; 3D)</div><div style={{ fontSize: 68, fontWeight: 900, color: '#00e5c4' }}>{stats.formats.imax}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>EPIQ</div><div style={{ fontSize: 68, fontWeight: 900 }}>{stats.formats.epiq}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>SCREEN 1</div><div style={{ fontSize: 68, fontWeight: 900, color: '#ff4d6d' }}>{stats.formats.screen1}</div></div>
              </div>
              <div className="r-glass" style={{ fontSize: 26, fontWeight: 700 }}>
                4K RGB Laser Atmos ({stats.formats.laserAtmos}) &middot; 4DX-2D ({stats.formats.fourDx}) &middot; 3D ({stats.formats.nonImax3d})
              </div>
            </section>
          )}

          {current === 9 && (
            <section className="r-scene t-midnight" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">12-MONTH CADENCE</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>MONTHLY <span style={{ color: '#ffe082' }}>PULSE</span></h2>
              </div>
              <div className="r-glass" style={{ height: 600, display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 12, alignItems: 'end' }}>
                {stats.monthly.map((m) => {
                  const pct = stats.maxMonthlyVisits ? Math.max(m.visits ? 8 : 2, (m.visits / stats.maxMonthlyVisits) * 100) : 2;
                  const peak = m.visits > 0 && m.visits === stats.maxMonthlyVisits;
                  return (
                    <div key={m.short} style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
                      <div style={{ fontSize: 24, fontWeight: 800, color: peak ? '#00e5c4' : '#ffe082' }}>{m.visits}</div>
                      <div style={{ width: '100%', height: 420, display: 'flex', alignItems: 'flex-end' }}>
                        <div style={{ width: '100%', height: `${pct}%`, borderRadius: 12, background: m.visits === 0 ? 'rgba(255,255,255,0.12)' : peak ? '#00e5c4' : 'linear-gradient(180deg,#ffe082,#ff4d6d)' }} />
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 700, color: peak ? '#00e5c4' : '#9da1b4' }}>{m.short.toUpperCase()}</div>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>PEAK MONTH</div><div style={{ fontSize: 34, fontWeight: 800, color: '#00e5c4', marginTop: 6 }}>{peakText}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>LOWEST MONTHS</div><div style={{ fontSize: 34, fontWeight: 800, marginTop: 6 }}>{lowText}</div></div>
              </div>
            </section>
          )}

          {current === 10 && (
            <section className="r-scene t-midnight" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">NIGHT OWL CLUB</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>THE 10 PM <span style={{ color: '#ffe082' }}>RITUAL</span></h2>
              </div>
              <div className="r-glass gold" style={{ textAlign: 'center', padding: '68px 40px' }}>
                <div style={{ fontSize: 25, color: '#9da1b4', fontWeight: 700 }}>SHOWS STARTING AT OR AFTER 10:00 PM</div>
                <div className="r-xl" style={{ fontSize: 190 }}>{stats.lateNightPct.toFixed(1)}%</div>
                <div style={{ fontSize: 32, marginTop: 10 }}>{stats.lateNightExactCount} of {stats.totalVisits} confirmed shows &ge; 10:00 PM</div>
              </div>
              <div className="r-glass" style={{ fontSize: 28, textAlign: 'center' }}>
                {stats.untimestampedNightCount ? `Plus ${stats.untimestampedNightCount} un-timestamped Night Show` : 'All showtimes logged'}
              </div>
            </section>
          )}

          {current === 11 && (
            <section className="r-scene t-crimson" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">BACK-TO-BACK MARATHON</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>LONGEST <span style={{ color: '#ff4d6d' }}>STREAK</span></h2>
              </div>
              <div className="r-glass" style={{ textAlign: 'center', padding: '64px 36px', borderColor: 'rgba(255,77,109,0.45)' }}>
                <div style={{ fontSize: 25, color: '#9da1b4', fontWeight: 700 }}>CONSECUTIVE MOVIE DAYS</div>
                <div className="r-xl" style={{ fontSize: 200 }}>{stats.longestStreak.length} <span style={{ fontSize: 78 }}>DAYS</span></div>
                <div style={{ fontSize: 32, fontWeight: 800, color: '#ffe082', marginTop: 8 }}>
                  {stats.longestStreak.length >= 2 ? `${formatDateShort(stats.longestStreak[0])} → ${formatDateShort(stats.longestStreak[stats.longestStreak.length - 1])}` : 'Single days'}
                </div>
              </div>
              <div className="r-glass" style={{ fontSize: 26, textAlign: 'center' }}>
                {stats.multiDayStreaks.length} multi-day streaks recorded in {yearLabel}
              </div>
            </section>
          )}

          {current === 12 && (
            <section className="r-scene t-violet" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">TWO SHOWS. ONE DAY.</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>DOUBLE-<span style={{ color: '#ffe082' }}>HEADER DAYS</span></h2>
              </div>
              <div className="r-glass gold" style={{ textAlign: 'center', padding: '56px 36px' }}>
                <div style={{ fontSize: 24, color: '#9da1b4', fontWeight: 700 }}>DAYS WITH 2+ VISITS</div>
                <div className="r-xl" style={{ fontSize: 190 }}>{stats.doubleHeaders.length}</div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {stats.doubleHeaders.map((dh) => (
                  <div className="r-glass" key={dh.date}>
                    <div style={{ fontSize: 30, fontWeight: 800, color: '#ffe082' }}>{formatDateShort(dh.date)}</div>
                    <div style={{ fontSize: 24, marginTop: 8 }}>
                      {dh.visits.map((v) => `${v.show_time}: ${v.movie_title} @ ${v.theater_name}`).join('  |  ')}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {current === 13 && (
            <section className="r-scene t-teal" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">WHO WAS NEXT TO YOU</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>SOLO VS <span style={{ color: '#00e5c4' }}>GROUP</span></h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
                <div className="r-glass gold">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 38, fontWeight: 800 }}>Group ({stats.groupPct.toFixed(1)}%)</span>
                    <span style={{ fontSize: 92, fontWeight: 900, color: '#ffe082' }}>{stats.groupCount}</span>
                  </div>
                  <div className="track" style={{ height: 28, marginTop: 18 }}><div className="fill" style={{ width: `${stats.groupPct}%` }} /></div>
                </div>
                <div className="r-glass">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                    <span style={{ fontSize: 38, fontWeight: 800 }}>Solo ({stats.soloPct.toFixed(1)}%)</span>
                    <span style={{ fontSize: 92, fontWeight: 900, color: '#00e5c4' }}>{stats.soloCount}</span>
                  </div>
                  <div className="track" style={{ height: 28, marginTop: 18 }}><div className="fill teal" style={{ width: `${stats.soloPct}%` }} /></div>
                </div>
              </div>
              <div className="r-glass" style={{ textAlign: 'center', fontSize: 28 }}>Girlfriend &amp; Friends Outings vs Solo Shows</div>
            </section>
          )}

          {current === 14 && (
            <section className="r-scene t-gold" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">THROWBACK SPOTLIGHT</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>RE-RELEASE <span style={{ color: '#ffe082' }}>SPOTLIGHT</span></h2>
              </div>
              {stats.reReleases[0] ? (
                <div className="r-glass gold" style={{ display: 'flex', gap: 40, alignItems: 'center', padding: 40 }}>
                  <div className="r-poster" style={{ width: 320, height: 470, flexShrink: 0 }}>
                    <img src={POSTERS.panjaa} alt={stats.reReleases[0].movie_title} />
                  </div>
                  <div>
                    <span className="badge gold" style={{ fontSize: 22, padding: '10px 18px' }}>ORIGINAL RELEASE &middot; {stats.reReleases[0].re_release_year}</span>
                    <div style={{ fontSize: 60, fontWeight: 900, marginTop: 20 }}>{stats.reReleases[0].movie_title}</div>
                    <div style={{ fontSize: 26, color: '#d7d8e2', marginTop: 14 }}>
                      {formatDateShort(stats.reReleases[0].show_date)} &middot; {stats.reReleases[0].show_time}<br />
                      {stats.reReleases[0].theater_name}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="r-glass" style={{ fontSize: 32, textAlign: 'center' }}>No re-releases logged in {yearLabel} yet.</div>
              )}
              <div className="r-glass" style={{ fontSize: 24, textAlign: 'center', color: '#9da1b4' }}>
                {stats.reReleases.length} re-release{stats.reReleases.length === 1 ? '' : 's'} tracked in {yearLabel}
              </div>
            </section>
          )}

          {current === 15 && (
            <section className="r-scene t-gold" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">BOX OFFICE WALLET</div>
                <h2 className="r-display" style={{ marginTop: 20 }}>INDIVIDUAL <span style={{ color: '#ffe082' }}>SPEND</span></h2>
              </div>
              <div className="r-glass gold" style={{ textAlign: 'center', padding: '56px 36px' }}>
                <div style={{ fontSize: 24, color: '#9da1b4', fontWeight: 700 }}>YOUR TICKET SHARE (EXCL. F&amp;B)</div>
                <div className="r-xl" style={{ fontSize: 138, marginTop: 10 }}>{formatINR(stats.spending.totalIndividualTicketSpend)}</div>
                <div style={{ fontSize: 26, color: '#9da1b4', marginTop: 10 }}>
                  F&amp;B {formatINR(stats.spending.totalFbSpend)} &middot; Travel {formatINR(stats.spending.totalTravelSpend)}
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>AVERAGE</div><div style={{ fontSize: 44, fontWeight: 800, marginTop: 8 }}>{formatINR(stats.spending.avgIndividualPrice)}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#00e5c4' }}>LOWEST</div><div style={{ fontSize: 44, fontWeight: 800, color: '#00e5c4', marginTop: 8 }}>{stats.spending.lowestSpendVisit ? formatINR(stats.spending.lowestSpendVisit.perPerson) : '—'}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#ff4d6d' }}>HIGHEST</div><div style={{ fontSize: 44, fontWeight: 800, color: '#ff4d6d', marginTop: 8 }}>{stats.spending.highestSpendVisit ? formatINR(stats.spending.highestSpendVisit.perPerson) : '—'}</div></div>
              </div>
            </section>
          )}

          {current === 16 && (
            <section className="r-scene t-crimson" key={`${current}-${replayNonce}`}>
              <div>
                <div className="r-eyebrow">THE FINAL BENCHMARK</div>
                <h2 className="r-display" style={{ fontSize: 72, marginTop: 20 }}>
                  <span style={{ color: '#ffe082' }}>CAN YOU BEAT YOUR</span> 2026 RECORD IN 2027?
                </h2>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 22 }}>
                <div className="r-glass gold"><div style={{ fontSize: 20, color: '#9da1b4' }}>TOTAL VISITS</div><div style={{ fontSize: 70, fontWeight: 900, color: '#ffe082' }}>{stats.totalVisits}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>UNIQUE MOVIES</div><div style={{ fontSize: 70, fontWeight: 900 }}>{stats.uniqueMoviesCount}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>REPEAT WATCHES</div><div style={{ fontSize: 70, fontWeight: 900, color: '#00e5c4' }}>{stats.repeatWatches.length}</div></div>
                <div className="r-glass"><div style={{ fontSize: 20, color: '#9da1b4' }}>INDIVIDUAL SPEND</div><div style={{ fontSize: 54, fontWeight: 900 }}>{formatINR(stats.spending.totalIndividualTicketSpend)}</div></div>
                <div className="r-glass" style={{ gridColumn: 'span 2' }}>
                  <div style={{ fontSize: 20, color: '#9da1b4' }}>MOST VISITED THEATER</div>
                  <div style={{ fontSize: 32, fontWeight: 800, marginTop: 6 }}>{stats.mostVisitedTheater?.name || '—'} ({stats.mostVisitedTheater?.visits || 0} visits)</div>
                </div>
                <div className="r-glass" style={{ gridColumn: 'span 2' }}>
                  <div style={{ fontSize: 20, color: '#9da1b4' }}>PEAK MOVIE MONTH</div>
                  <div style={{ fontSize: 36, fontWeight: 800, color: '#00e5c4', marginTop: 6 }}>{peakText}</div>
                </div>
              </div>
              <div className="r-glass" style={{ textAlign: 'center', fontSize: 26, fontWeight: 700 }}>NEXT &rarr; COMPLETE TEXT RECEIPT</div>
            </section>
          )}

          {current === 17 && (
            <section className="r-scene t-paper" key={`${current}-${replayNonce}`}>
              <div className="r-receipt">
                <div style={{ borderBottom: '2px dashed #8b8578', paddingBottom: 14, marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                  <div>
                    <h2 style={{ fontSize: 36, fontWeight: 900, margin: 0 }}>{yearLabel} MOVIE RECEIPT</h2>
                    <div style={{ fontSize: 17, color: '#55524b', fontWeight: 700 }}>ALL {stats.totalVisits} CONFIRMED VISITS &middot; TEXT ONLY</div>
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 700, textAlign: 'right' }}>
                    UNIQUE: {stats.uniqueMoviesCount} &middot; REPEATS: {stats.repeatWatches.length}<br />
                    SPEND: {formatINR(stats.spending.totalIndividualTicketSpend)}
                  </div>
                </div>

                <div className="r-rcpt-cols">
                  {[leftReceipt, rightReceipt].map((col, ci) => (
                    <div key={ci}>
                      {col.map((v, idx) => {
                        const num = String(ci === 0 ? idx + 1 : halfSplit + idx + 1).padStart(2, '0');
                        return (
                          <div className="r-rcpt-item" key={v.id}>
                            <div style={{ fontSize: 17.5, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              <span style={{ color: '#9c6a0b', marginRight: 8 }}>{num}</span>{v.movie_title}
                            </div>
                            <div style={{ fontSize: 14, color: '#44423c', paddingLeft: 28, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {formatDateShort(v.show_date)} &middot; {v.show_time} &middot; {v.theater_name}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div style={{ borderTop: '2px dashed #8b8578', paddingTop: 12, display: 'flex', justifyContent: 'space-between', fontSize: 18, fontWeight: 800 }}>
                  <span>TOTAL VISITS: {stats.totalVisits}</span>
                  <span>EST. TIME: {formatMinutes(stats.timeSpent.estimatedTotalMins)}</span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Bottom Transport + Clickable 18 Scene Pills (Outside 9:16 frame) */}
      <div className="reel-chrome" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => { setCurrent((c) => (c + 17) % 18); setElapsed(0); }}>&larr; Prev</button>
            <button
              type="button"
              className={`btn gold`}
              onClick={() => setIsPlaying((p) => { if (!p) setAutoPlay(true); return !p; })}
            >
              {isPlaying ? 'Pause' : 'Play'}
            </button>
            <button type="button" className="btn" onClick={() => { setCurrent((c) => (c + 1) % 18); setElapsed(0); }}>Next &rarr;</button>
            <button type="button" className="btn" onClick={() => { setElapsed(0); setReplayNonce((n) => n + 1); }}>Replay</button>
            <button
              type="button"
              className={`btn ${autoPlay ? 'active-chip' : ''}`}
              onClick={() => {
                setAutoPlay((a) => {
                  const next = !a;
                  setIsPlaying(next);
                  return next;
                });
              }}
            >
              Auto-Play: {autoPlay ? 'On' : 'Off'}
            </button>
          </div>
          <div style={{ fontSize: 11, color: '#9da1b4' }}>
            Space: Play/Pause &middot; &larr;/&rarr;: Scene &middot; R: Replay &middot; F/G: Clean Record
          </div>
        </div>

        <div className="scene-pills-row">
          {SCENE_TITLES.map((title, idx) => (
            <button
              key={title}
              type="button"
              className={`r-pill ${current === idx ? 'active' : ''}`}
              onClick={() => { setCurrent(idx); setElapsed(0); }}
            >
              {String(idx + 1).padStart(2, '0')} {title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
