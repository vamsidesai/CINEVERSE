import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Inbox,
  LogOut,
  User,
} from 'lucide-react';
import { computeAnalytics, formatINR } from './utils/analytics';
import LoginPage from './components/LoginPage';
import FilmsDiaryView from './components/FilmsDiaryView';
import MetricsView from './components/MetricsView';
import WrappedActivityView from './components/WrappedActivityView';
import VisitModal from './components/VisitModal';
import ProfileModal from './components/ProfileModal';
import SyncTicketsModal from './components/SyncTicketsModal';
import BookingImportsView from './components/BookingImportsView';
import cineverseLogo from '../cineverse-seat-c.svg';

const SIDEBAR_STORAGE_KEY = 'cinema-ledger-sidebar-collapsed-v1';
const AUTH_TOKEN_KEY = 'cineverse-auth-token-v1';

export default function App() {
  const [authToken, setAuthToken] = useState(() => localStorage.getItem(AUTH_TOKEN_KEY) || '');
  const [currentUser, setCurrentUser] = useState(null);
  const [authChecking, setAuthChecking] = useState(() => Boolean(localStorage.getItem(AUTH_TOKEN_KEY)));

  // Per-user records: always initialized empty and hydrated strictly from /api/visits for currentUser
  const [visits, setVisits] = useState([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [assumedAvgMins, setAssumedAvgMins] = useState(145);
  const [preferences, setPreferences] = useState(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [pendingImportsCount, setPendingImportsCount] = useState(0);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  });

  const [activeTab, setActiveTab] = useState('films'); // 'films' | 'metrics' | 'wrapped'
  const [yearFilter, setYearFilter] = useState(String(new Date().getFullYear()));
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

  function authHeaders(extra = {}) {
    return {
      ...extra,
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    };
  }

  function clearSession() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    setAuthToken('');
    setCurrentUser(null);
    setVisits([]);
    setAssumedAvgMins(145);
  }

  // Verify persisted session token on mount
  useEffect(() => {
    let active = true;
    if (!authToken) {
      setAuthChecking(false);
      setCurrentUser(null);
      setVisits([]);
      return;
    }
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${authToken}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.user) {
          setCurrentUser(data.user);
        } else {
          clearSession();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAuthChecking(false);
      });
    return () => { active = false; };
  }, [authToken]);

  function handleLoginSuccess(token, user) {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    setVisits([]);
    setAuthToken(token);
    setCurrentUser(user);
    pushToast(`Welcome back, ${user?.username || user?.email}`);
  }

  async function handleLogout() {
    if (authToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: authHeaders(),
      }).catch(() => {});
    }
    clearSession();
  }

  // Load ONLY the authenticated user's visits & settings from backend
  useEffect(() => {
    if (!authToken || !currentUser) return;
    let active = true;
    setDataLoading(true);
    const cacheKey = `cineverse-visits-v2-${currentUser.id}`;

    async function hydrateUserRecords() {
      try {
        const [vRes, sRes, pRes, iRes] = await Promise.all([
          fetch('/api/visits', { headers: authHeaders() }),
          fetch('/api/settings', { headers: authHeaders() }),
          fetch('/api/preferences', { headers: authHeaders() }),
          fetch('/api/imports', { headers: authHeaders() }),
        ]);
        if (vRes.status === 401 || sRes.status === 401 || pRes.status === 401) {
          if (active) clearSession();
          return;
        }
        if (!vRes.ok) throw new Error('Failed to load user records');
        const vJson = await vRes.json();
        if (active && Array.isArray(vJson.visits)) {
          setVisits(vJson.visits);
          localStorage.setItem(cacheKey, JSON.stringify(vJson.visits));
        }
        if (sRes.ok) {
          const sJson = await sRes.json();
          const mins = Number(sJson?.settings?.assumed_avg_mins);
          if (active && Number.isFinite(mins) && mins >= 60) {
            setAssumedAvgMins(mins);
          }
        }
        if (pRes.ok) {
          const pJson = await pRes.json();
          if (active && pJson?.preferences) {
            setPreferences(pJson.preferences);
          }
        }
        if (iRes.ok) {
          const iJson = await iRes.json();
          if (active) {
            setPendingImportsCount((iJson.pending_count || 0) + (iJson.failed_count || 0));
          }
        }
      } catch {
        const cached = localStorage.getItem(cacheKey);
        if (active && cached) {
          try {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed)) setVisits(parsed);
          } catch {
            setVisits([]);
          }
        }
      } finally {
        if (active) setDataLoading(false);
      }
    }
    hydrateUserRecords();
    return () => { active = false; };
  }, [authToken, currentUser?.id]);

  useEffect(() => {
    if (currentUser?.id) {
      localStorage.setItem(`cineverse-visits-v2-${currentUser.id}`, JSON.stringify(visits));
    }
  }, [visits, currentUser?.id]);

  function handleAssumedMinsChange(nextMins) {
    setAssumedAvgMins(nextMins);
    if (!authToken) return;
    fetch('/api/settings', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ assumed_avg_mins: nextMins }),
    }).catch(() => {});
  }

  async function handleSaveProfile({ username, preferences: nextPrefs }) {
    if (!authToken) return;
    try {
      const requests = [
        fetch('/api/preferences', {
          method: 'PUT',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(nextPrefs),
        }),
      ];
      const nameChanged = username && username !== currentUser?.username;
      if (nameChanged) {
        requests.push(
          fetch('/api/auth/me', {
            method: 'PUT',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ username }),
          })
        );
      }

      const responses = await Promise.all(requests);
      if (responses.some((r) => r.status === 401)) {
        clearSession();
        return;
      }

      const [prefRes, meRes] = responses;
      if (prefRes?.ok) {
        const prefJson = await prefRes.json();
        if (prefJson?.preferences) setPreferences(prefJson.preferences);
        if (Number.isFinite(Number(nextPrefs.assumed_avg_mins))) {
          setAssumedAvgMins(Number(nextPrefs.assumed_avg_mins));
        }
      }
      if (meRes?.ok) {
        const meJson = await meRes.json();
        if (meJson?.user) setCurrentUser(meJson.user);
      }
      pushToast('Profile saved');
    } catch {
      pushToast('Failed to update profile');
    }
  }

  useEffect(() => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
  }, [sidebarCollapsed]);

  const availableYears = useMemo(() => {
    const ys = new Set(visits.map((v) => v.show_date?.slice(0, 4)).filter(Boolean));
    ys.add(String(new Date().getFullYear()));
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
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(savedVisit),
      });
      if (res.status === 401) {
        clearSession();
        return;
      }
      if (res.ok) {
        const json = await res.json();
        if (json.visit) {
          setVisits((prev) => prev.map((v) => (v.id === savedVisit.id ? json.visit : v)));
        }
        pushToast(isEdit ? `Updated "${savedVisit.movie_title}"` : `Logged "${savedVisit.movie_title}"`);
      }
    } catch {
      pushToast(`Saved "${savedVisit.movie_title}" offline`);
    }
  }

  async function handleDeleteVisit(id) {
    if (!window.confirm('Delete this theater visit from your personal logbook?')) return;
    setVisits((prev) => prev.filter((v) => v.id !== id));
    try {
      const res = await fetch(`/api/visits/${id}`, { method: 'DELETE', headers: authHeaders() });
      if (res.status === 401) {
        clearSession();
        return;
      }
      if (res.ok) pushToast('Visit deleted');
    } catch {
      // keep optimistic delete
    }
  }

  async function handleImportVisits(imported) {
    setVisits(imported);
    try {
      const res = await fetch('/api/visits/import', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ visits: imported }),
      });
      if (res.status === 401) {
        clearSession();
        return;
      }
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.visits)) setVisits(json.visits);
        pushToast(`Imported ${imported.length} visits`);
      }
    } catch {
      // ignore
    }
  }

  async function handleResetBaseline() {
    const msg = currentUser?.is_owner
      ? 'Reset your logbook back to your verified 41-visit 2026 baseline?'
      : 'Clear all visits from your personal logbook?';
    if (!window.confirm(msg)) return;
    try {
      const res = await fetch('/api/visits/reset', { method: 'POST', headers: authHeaders() });
      if (res.status === 401) {
        clearSession();
        return;
      }
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json.visits)) setVisits(json.visits);
        pushToast(currentUser?.is_owner ? 'Restored 2026 baseline' : 'Cleared personal logbook');
      }
    } catch {
      setVisits([]);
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
    {
      id: 'imports',
      label: 'Booking Imports',
      sub: pendingImportsCount > 0 ? `${pendingImportsCount} awaiting review` : 'Email Forwarding · Inbox',
      icon: Inbox,
    },
  ];

  if (authChecking) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#010205', color: '#9fd0ff', fontFamily: 'var(--sans)' }}>
        Unlocking CINEVERSE...
      </div>
    );
  }

  if (!authToken) {
    return <LoginPage onSuccess={handleLoginSuccess} />;
  }

  return (
    <div className={`layout-with-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
      <aside className="sidebar" aria-label="Main navigation sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <img src={cineverseLogo} alt="CINEVERSE logo" className="brand-logo-img" />
            {!sidebarCollapsed && (
              <div className="sidebar-brand-text">
                <h1>CINEVERSE</h1>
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
          {sidebarCollapsed ? (
            <div className="sidebar-footer-collapsed">
              <button
                type="button"
                className="sidebar-icon-btn"
                onClick={() => setProfileOpen(true)}
                title={`View Profile · ${currentUser?.username || currentUser?.email || 'Account'}`}
                aria-label="View Profile"
              >
                <User size={16} />
              </button>
              <button
                type="button"
                className="sidebar-icon-btn danger"
                onClick={handleLogout}
                title="Log out"
                aria-label="Log out"
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <div className="sidebar-account-box">
              <button
                type="button"
                className="sidebar-user-card"
                onClick={() => setProfileOpen(true)}
                title="Open account profile"
              >
                <span className="user-avatar">
                  {((currentUser?.username || currentUser?.email || 'U').trim().slice(0, 2)).toUpperCase()}
                </span>
                <span className="sidebar-user-meta">
                  <span className="sidebar-user-name">{currentUser?.username || 'Cinema Member'}</span>
                  <span className="sidebar-user-email">{currentUser?.email || ''}</span>
                </span>
              </button>

              <div className="sidebar-user-actions">
                <button
                  type="button"
                  className="btn sidebar-action-btn"
                  onClick={() => setProfileOpen(true)}
                >
                  <User size={13} /> View Profile
                </button>
                <button
                  type="button"
                  className="btn danger sidebar-action-btn"
                  onClick={handleLogout}
                >
                  <LogOut size={13} /> Log out
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>

      <div className="content-area">
        <header className="slim-topbar">
          <div>
            <strong style={{ fontSize: 14, fontWeight: 600 }}>
              {navItems.find((n) => n.id === activeTab)?.label}
            </strong>
          </div>

          <div className="topbar-filter">
            <select
              className="select-pill year-filter-select"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              aria-label="Filter activity year"
            >
              {availableYears.map((y) => (
                <option key={y} value={y}>{y} Activity</option>
              ))}
              <option value="ALL">All Years</option>
            </select>
          </div>
        </header>

        <main className="main-content" style={{ position: 'relative', zIndex: 2 }}>
          {dataLoading && visits.length === 0 ? (
            <div style={{ padding: '48px 0', textAlign: 'center', color: 'var(--muted)' }}>
              Loading your personal cinema records...
            </div>
          ) : (
            <div key={`${activeTab}-${yearFilter}`} className="page-transition">
              {activeTab === 'films' && (
                <FilmsDiaryView
                  visits={yearVisits}
                  stats={stats}
                  onOpenAdd={() => setModalVisit('new')}
                  onOpenSync={() => setSyncOpen(true)}
                  onEditVisit={(v) => setModalVisit(v)}
                  onQuickSave={handleSaveVisit}
                />
              )}

              {activeTab === 'metrics' && (
                <MetricsView
                  stats={stats}
                  assumedAvgMins={assumedAvgMins}
                  setAssumedAvgMins={handleAssumedMinsChange}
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
                  isOwner={Boolean(currentUser?.is_owner)}
                />
              )}

              {activeTab === 'wrapped' && (
                <WrappedActivityView
                  stats={stats}
                  yearLabel={yearFilter === 'ALL' ? 'ALL-TIME' : yearFilter}
                />
              )}

              {activeTab === 'imports' && (
                <BookingImportsView
                  authHeaders={authHeaders}
                  onConfirmedVisits={(updatedVisits) => setVisits(updatedVisits)}
                  onOpenSync={() => setSyncOpen(true)}
                  onPendingCountChange={setPendingImportsCount}
                  pushToast={pushToast}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div className="toast-item" key={t.id}>
              <CheckCircle2 size={15} color="#4fb38c" />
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

      {profileOpen && (
        <ProfileModal
          user={currentUser}
          preferences={preferences}
          onSaveProfile={handleSaveProfile}
          onLogout={() => {
            setProfileOpen(false);
            handleLogout();
          }}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {syncOpen && (
        <SyncTicketsModal
          authHeaders={authHeaders}
          pushToast={pushToast}
          isOwner={Boolean(currentUser?.is_owner)}
          defaultEmail={currentUser?.email || ''}
          onImported={(updatedVisits, msg) => {
            if (Array.isArray(updatedVisits)) setVisits(updatedVisits);
            pushToast(msg || 'Tickets synced');
          }}
          onClose={() => setSyncOpen(false)}
        />
      )}
    </div>
  );
}
