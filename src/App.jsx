import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Database,
  Film,
  Plus,
} from 'lucide-react';
import { INITIAL_VISITS } from './data/initialVisits';
import { computeAnalytics, formatINR } from './utils/analytics';
import AmbientStage from './components/AmbientStage';
import FilmsDiaryView from './components/FilmsDiaryView';
import MetricsView from './components/MetricsView';
import WrappedActivityView from './components/WrappedActivityView';
import VisitModal from './components/VisitModal';

const STORAGE_KEY = 'cinema-ledger-visits-v1';
const RUNTIME_STORAGE_KEY = 'cinema-ledger-assumed-mins-v1';
const SIDEBAR_STORAGE_KEY = 'cinema-ledger-sidebar-collapsed-v1';

export default function App() {
  const [visits, setVisits] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Fallback to verified baseline
    }
    return INITIAL_VISITS;
  });

  const [assumedAvgMins, setAssumedAvgMins] = useState(() => {
    const saved = Number(localStorage.getItem(RUNTIME_STORAGE_KEY));
    return Number.isFinite(saved) && saved >= 90 ? saved : 145;
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  });

  const [dbStatus, setDbStatus] = useState('connecting'); // 'connected' | 'offline' | 'connecting'
  const [dbEngine, setDbEngine] = useState('FastAPI DB');
  const [activeTab, setActiveTab] = useState('films'); // 'films' | 'metrics' | 'wrapped'
  const [yearFilter, setYearFilter] = useState('2026');
  const [modalVisit, setModalVisit] = useState(null);
  const [theaterJumpFilter, setTheaterJumpFilter] = useState('');
  const [toasts, setToasts] = useState([]);

  function pushToast(message) {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
  }

  // Load persisted visits & settings from SQLite backend on mount
  useEffect(() => {
    let active = true;
    async function hydrateFromBackend() {
      try {
        const [vRes, sRes, hRes] = await Promise.all([
          fetch('/api/visits'),
          fetch('/api/settings'),
          fetch('/api/health'),
        ]);
        if (!vRes.ok) throw new Error('Backend error');
        const vJson = await vRes.json();
        if (active && Array.isArray(vJson.visits)) {
          setVisits(vJson.visits);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(vJson.visits));
        }
        if (sRes.ok) {
          const sJson = await sRes.json();
          const mins = Number(sJson?.settings?.assumed_avg_mins);
          if (active && Number.isFinite(mins) && mins >= 90) {
            setAssumedAvgMins(mins);
          }
        }
        if (hRes.ok) {
          const hJson = await hRes.json();
          if (active && hJson?.engine) setDbEngine(hJson.engine);
        }
        if (active) setDbStatus('connected');
      } catch {
        if (active) setDbStatus('offline');
      }
    }
    hydrateFromBackend();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(visits));
  }, [visits]);

  useEffect(() => {
    localStorage.setItem(RUNTIME_STORAGE_KEY, String(assumedAvgMins));
    if (dbStatus === 'connected') {
      fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assumed_avg_mins: assumedAvgMins }),
      }).catch(() => {});
    }
  }, [assumedAvgMins, dbStatus]);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const availableYears = useMemo(() => {
    const ys = new Set(visits.map((v) => v.show_date?.slice(0, 4)).filter(Boolean));
    ys.add('2026');
    return Array.from(ys).sort().reverse();
  }, [visits]);

  const yearVisits = useMemo(() => {
    if (yearFilter === 'ALL') return visits;
    return visits.filter((v) => v.show_date?.startsWith(yearFilter));
  }, [visits, yearFilter]);

  const stats = useMemo(
    () => computeAnalytics(yearVisits, assumedAvgMins),
    [yearVisits, assumedAvgMins]
  );

  const uniqueTheaterNames = useMemo(
    () => Array.from(new Set(visits.map((v) => v.theater_name).filter(Boolean))).sort(),
    [visits]
  );

  async function handleSaveVisit(savedVisit) {
    const isEdit = visits.some((v) => v.id === savedVisit.id);
    setVisits((prev) => (isEdit ? prev.map((v) => (v.id === savedVisit.id ? savedVisit : v)) : [...prev, savedVisit]));
    const yr = savedVisit.show_date?.slice(0, 4);
    if (yr && yearFilter !== 'ALL' && yr !== yearFilter) setYearFilter(yr);
    setModalVisit(null);

    try {
      const res = await fetch(isEdit ? `/api/visits/${savedVisit.id}` : '/api/visits', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(savedVisit),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.visit) {
          setVisits((prev) => prev.map((v) => (v.id === savedVisit.id ? json.visit : v)));
        }
        setDbStatus('connected');
        pushToast(isEdit ? `Updated "${savedVisit.movie_title}" in PostgreSQL` : `Logged "${savedVisit.movie_title}" to PostgreSQL`);
      }
    } catch {
      setDbStatus('offline');
      pushToast(`Saved "${savedVisit.movie_title}" locally`);
    }
  }

  async function handleDeleteVisit(id) {
    if (!window.confirm('Delete this theater visit from your database?')) return;
    setVisits((prev) => prev.filter((v) => v.id !== id));
    try {
      const res = await fetch(`/api/visits/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setDbStatus('connected');
        pushToast('Visit removed from database');
      }
    } catch {
      setDbStatus('offline');
    }
  }

  async function handleImportVisits(imported) {
    setVisits(imported);
    try {
      const res = await fetch('/api/visits/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visits: imported }),
      });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.visits)) setVisits(json.visits);
        setDbStatus('connected');
      }
    } catch {
      setDbStatus('offline');
    }
  }

  async function handleResetBaseline() {
    if (!window.confirm('Reset SQLite database back to the verified 41-visit 2026 baseline?')) return;
    setVisits(INITIAL_VISITS);
    setYearFilter('2026');
    try {
      const res = await fetch('/api/visits/reset', { method: 'POST' });
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.visits)) setVisits(json.visits);
        setDbStatus('connected');
      }
    } catch {
      setDbStatus('offline');
    }
  }

  function handleJumpToTheater(theaterName) {
    setTheaterJumpFilter(theaterName);
    setActiveTab('metrics');
    setTimeout(() => {
      document.getElementById('ledger-anchor')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  }

  const navItems = [
    {
      id: 'films',
      label: 'Films Watched',
      sub: `${stats.uniqueMoviesCount} unique · Letterboxd grid`,
      icon: Film,
    },
    {
      id: 'metrics',
      label: 'Metrics & Costing',
      sub: `${formatINR(stats.spending.totalIndividualTicketSpend)} · Places & Time`,
      icon: BarChart3,
    },
    {
      id: 'wrapped',
      label: 'BMS & District Wrapped',
      sub: `${stats.totalVisits} activity · 9:16 Studio`,
      icon: Clapperboard,
    },
  ];

  return (
    <div className={`layout-with-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <AmbientStage />
      <aside className="sidebar" aria-label="Main navigation sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <div className="brand-mark"><Film size={18} /></div>
            {!sidebarCollapsed && (
              <div className="sidebar-brand-text">
                <h1>CinemaBoxd</h1>
                <p>Theater Tracker</p>
              </div>
            )}
          </div>
          <button
            type="button"
            className="collapse-btn"
            onClick={() => setSidebarCollapsed((c) => !c)}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Three application pages">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`side-link ${active ? 'active' : ''}`}
                onClick={() => setActiveTab(item.id)}
                title={item.label}
              >
                <span className="side-icon"><Icon size={18} /></span>
                {!sidebarCollapsed && (
                  <span className="side-meta">
                    <span className="side-label">{item.label}</span>
                    <span className="side-sub">{item.sub}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {!sidebarCollapsed && (
            <div className="sidebar-summary">
              <div className="card-kicker">
                <span>Quick Season Stats</span>
                <Database size={12} color={dbStatus === 'connected' ? '#00e5c4' : '#ff4d6d'} />
              </div>
              <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.55 }}>
                <div><strong>{stats.totalVisits}</strong> Visits &middot; <strong>{stats.uniqueMoviesCount}</strong> Films</div>
                <div style={{ color: '#ffe082' }}><strong>{formatINR(stats.spending.totalIndividualTicketSpend)}</strong> Tickets</div>
                <div style={{ color: '#00e5c4' }}><strong>{stats.theatersRanked.length}</strong> Places Visited</div>
              </div>
            </div>
          )}

          <button
            type="button"
            className="btn gold"
            style={{ width: '100%', justifyContent: 'center', padding: sidebarCollapsed ? '10px 0' : '10px 14px' }}
            onClick={() => setModalVisit('new')}
            title="Log New Film Visit"
          >
            <Plus size={16} />
            {!sidebarCollapsed && <span>Log Film</span>}
          </button>
        </div>
      </aside>

      <div className="content-area">
        <header className="slim-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 16, color: '#ffe082' }}>
              {navItems.find((n) => n.id === activeTab)?.label}
            </strong>
            <span style={{ fontSize: 12.5, color: '#9da1b4' }}>
              {yearFilter === 'ALL' ? 'All-Time' : `${yearFilter} Season`} &middot; {stats.totalVisits} Theater Visits
            </span>
            <span className={`badge ${dbStatus === 'connected' ? 'teal' : 'coral'}`}>
              <span className={`live-dot ${dbStatus === 'connected' ? '' : 'offline'}`} />
              <Database size={11} />
              {dbStatus === 'connected' ? `${dbEngine} · Live` : dbStatus === 'connecting' ? 'Connecting API...' : 'Local Fallback'}
            </span>
          </div>

          <div className="nav-actions">
            <select className="select-pill" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)} aria-label="Filter year">
              {availableYears.map((y) => (
                <option key={y} value={y}>{y} Activity</option>
              ))}
              <option value="ALL">All Years</option>
            </select>
          </div>
        </header>

        <main className="main-content" style={{ position: 'relative', zIndex: 2 }}>
          <div key={`${activeTab}-${yearFilter}`} className="page-transition">
          {activeTab === 'films' && (
            <FilmsDiaryView
              visits={yearVisits}
              stats={stats}
              onOpenAdd={() => setModalVisit('new')}
              onEditVisit={(v) => setModalVisit(v)}
              onQuickSave={handleSaveVisit}
            />
          )}

          {activeTab === 'metrics' && (
            <MetricsView
              stats={stats}
              assumedAvgMins={assumedAvgMins}
              setAssumedAvgMins={setAssumedAvgMins}
              yearVisits={yearVisits}
              allVisits={visits}
              theaterJumpFilter={theaterJumpFilter}
              onClearTheaterFilter={() => setTheaterJumpFilter('')}
              onOpenAdd={() => setModalVisit('new')}
              onEditVisit={(v) => setModalVisit(v)}
              onDeleteVisit={handleDeleteVisit}
              onImport={handleImportVisits}
              onReset={handleResetBaseline}
              onSelectTheater={handleJumpToTheater}
            />
          )}

          {activeTab === 'wrapped' && (
            <WrappedActivityView
              stats={stats}
              yearLabel={yearFilter === 'ALL' ? 'ALL-TIME' : yearFilter}
            />
          )}
          </div>
        </main>
      </div>

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div className="toast-item" key={t.id}>
              <CheckCircle2 size={15} color="#00e5c4" />
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}

      {modalVisit && (
        <VisitModal
          visit={modalVisit === 'new' ? null : modalVisit}
          theaters={uniqueTheaterNames}
          onClose={() => setModalVisit(null)}
          onSave={handleSaveVisit}
        />
      )}
    </div>
  );
}
