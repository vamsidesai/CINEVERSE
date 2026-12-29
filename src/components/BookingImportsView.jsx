import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Inbox,
  Mail,
  PauseCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  X,
  XCircle,
} from 'lucide-react';
import { formatINR } from '../utils/analytics';

const STATUS_FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'pending_review', label: 'Pending Review' },
  { id: 'queued', label: 'Queued / Processing' },
  { id: 'extraction_failed', label: 'Failed' },
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'rejected', label: 'Rejected' },
];

const STATUS_LABELS = {
  queued: 'Queued',
  processing: 'Processing',
  failed: 'Retrying',
  pending_review: 'Pending Review',
  extraction_failed: 'Extraction Failed',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
};

export default function BookingImportsView({
  authHeaders,
  onConfirmedVisits,
  onOpenSync,
  onPendingCountChange,
  pushToast,
}) {
  const [forwarding, setForwarding] = useState(null);
  const [fwdLoading, setFwdLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  const [imports, setImports] = useState([]);
  const [importsLoading, setImportsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState({});
  const [busyId, setBusyId] = useState(null);

  const loadForwarding = useCallback(async () => {
    setFwdLoading(true);
    try {
      const res = await fetch('/api/forwarding/address', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setForwarding(data.forwarding || null);
      }
    } finally {
      setFwdLoading(false);
    }
  }, [authHeaders]);

  const loadImports = useCallback(async (silent = false) => {
    if (!silent) setImportsLoading(true);
    try {
      const res = await fetch('/api/imports', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setImports(data.imports || []);
        onPendingCountChange?.((data.pending_count || 0) + (data.failed_count || 0));
      }
    } finally {
      if (!silent) setImportsLoading(false);
    }
  }, [authHeaders, onPendingCountChange]);

  useEffect(() => {
    loadForwarding();
    loadImports();
  }, [loadForwarding, loadImports]);

  async function handlePollAndRefresh() {
    setImportsLoading(true);
    try {
      const pRes = await fetch('/api/imports/poll-mailbox', { method: 'POST', headers: authHeaders() });
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData.enqueued > 0 || pData.processed > 0) {
          pushToast(`Synced ${pData.enqueued} new email(s) from ticketscineverse@gmail.com`);
        } else if (!pData.configured) {
          pushToast('IMAP collector not configured in .env — see webhook/IMAP setup');
        }
      }
      await loadImports(true);
    } finally {
      setImportsLoading(false);
    }
  }
  const hasInFlight = useMemo(
    () => imports.some((i) => i.status === 'queued' || i.status === 'processing' || i.status === 'failed'),
    [imports]
  );

  useEffect(() => {
    if (!hasInFlight) return undefined;
    const timer = setInterval(() => loadImports(true), 4000);
    return () => clearInterval(timer);
  }, [hasInFlight, loadImports]);

  async function handleCopy() {
    if (!forwarding?.forwarding_email) return;
    try {
      await navigator.clipboard.writeText(forwarding.forwarding_email);
      setCopied(true);
      pushToast('Forwarding address copied');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Copy manually from the box');
    }
  }

  async function handleToggleForwarding() {
    if (!forwarding) return;
    const res = await fetch('/api/forwarding/address/toggle', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ is_active: !forwarding.is_active }),
    });
    if (res.ok) {
      const data = await res.json();
      setForwarding(data.forwarding);
      pushToast(data.forwarding.is_active ? 'Email forwarding enabled' : 'Email forwarding paused');
    }
  }

  async function handleRegenerate() {
    if (!window.confirm('Generate a new forwarding address? Your previous forwarding address will stop accepting emails immediately.')) {
      return;
    }
    const res = await fetch('/api/forwarding/address/regenerate', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      setForwarding(data.forwarding);
      pushToast('Generated a new private forwarding address');
    }
  }

  function startEdit(item) {
    setEditingId(item.id);
    setEditDraft({
      movie_title: item.movie_title || '',
      theater_name: item.theater_name || '',
      theater_location: item.theater_location || '',
      show_date: item.show_date || '',
      show_time: item.show_time || '',
      ticket_count: item.ticket_count ?? 1,
      seat_numbers: item.seat_numbers || '',
      booking_id: item.booking_id || '',
      platform: item.platform || 'BookMyShow',
      screen_format: item.screen_format || '',
      ticket_amount: item.ticket_amount ?? '',
      convenience_fee: item.convenience_fee ?? '',
      tax_amount: item.tax_amount ?? '',
      total_amount_paid: item.total_amount_paid ?? '',
    });
  }

  async function handleSaveEdit(e, itemId) {
    e.preventDefault();
    setBusyId(itemId);
    try {
      const body = {
        movie_title: editDraft.movie_title || null,
        theater_name: editDraft.theater_name || null,
        theater_location: editDraft.theater_location || null,
        show_date: editDraft.show_date || null,
        show_time: editDraft.show_time || null,
        ticket_count: editDraft.ticket_count ? Number(editDraft.ticket_count) : null,
        seat_numbers: editDraft.seat_numbers || null,
        booking_id: editDraft.booking_id || null,
        platform: editDraft.platform || null,
        screen_format: editDraft.screen_format || null,
        ticket_amount: editDraft.ticket_amount === '' ? null : Number(editDraft.ticket_amount),
        convenience_fee: editDraft.convenience_fee === '' ? null : Number(editDraft.convenience_fee),
        tax_amount: editDraft.tax_amount === '' ? null : Number(editDraft.tax_amount),
        total_amount_paid: editDraft.total_amount_paid === '' ? null : Number(editDraft.total_amount_paid),
      };
      const res = await fetch(`/api/imports/${itemId}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setEditingId(null);
        await loadImports(true);
        pushToast('Updated extracted booking details');
      } else {
        const err = await res.json().catch(() => ({}));
        pushToast(err.detail || 'Could not update import');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirm(itemId, allowDuplicate = false) {
    setBusyId(itemId);
    try {
      const url = allowDuplicate ? `/api/imports/${itemId}/confirm?allow_duplicate=true` : `/api/imports/${itemId}/confirm`;
      const res = await fetch(url, { method: 'POST', headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && !allowDuplicate && data.detail?.includes('Duplicate')) {
        if (window.confirm(`${data.detail}\n\nConfirm anyway as an intentional separate watch?`)) {
          return handleConfirm(itemId, true);
        }
        return;
      }
      if (!res.ok) {
        pushToast(data.detail || 'Cannot confirm booking yet');
        return;
      }
      if (Array.isArray(data.visits)) {
        onConfirmedVisits(data.visits);
      }
      await loadImports(true);
      pushToast(`Added "${data.visit?.movie_title || 'booking'}" to Films Diary & Metrics`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject(itemId) {
    setBusyId(itemId);
    try {
      const res = await fetch(`/api/imports/${itemId}/reject`, { method: 'POST', headers: authHeaders() });
      if (res.ok) {
        await loadImports(true);
        pushToast('Import rejected');
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetry(itemId) {
    setBusyId(itemId);
    try {
      const res = await fetch(`/api/imports/${itemId}/retry`, { method: 'POST', headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast(data.detail || 'Retry unavailable; upload ticket manually');
        return;
      }
      await loadImports(true);
      pushToast('Re-queued email for extraction');
    } finally {
      setBusyId(null);
    }
  }

  const visibleImports = useMemo(() => {
    if (statusFilter === 'ALL') return imports;
    if (statusFilter === 'queued') {
      return imports.filter((i) => i.status === 'queued' || i.status === 'processing' || i.status === 'failed');
    }
    return imports.filter((i) => i.status === statusFilter);
  }, [imports, statusFilter]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Forwarding Setup Card */}
      <div className="card imports-hero-card">
        <div className="imports-hero-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 700 }}>Smart Booking Forwarding</h2>
              {forwarding && (
                <span className={`pill-badge ${forwarding.is_active ? 'ok' : 'warn'}`}>
                  {forwarding.is_active ? 'Active' : 'Paused'}
                </span>
              )}
            </div>
            <p className="card-sub" style={{ marginTop: 4 }}>
              Forward BookMyShow, District, PVR, or INOX confirmation emails to your personal CINEVERSE address below. Extracted bookings wait here for your confirmation before joining your Diary and Metrics.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={onOpenSync}>
              <QrCode size={14} /> Upload Ticket Manually
            </button>
            <button type="button" className="btn" onClick={handlePollAndRefresh}>
              <RefreshCw size={14} /> Check &amp; Refresh
            </button>
          </div>
        </div>

        <div className="forwarding-address-row">
          <div className="forwarding-address-box">
            <Mail size={16} color="var(--accent)" />
            <code className="forwarding-email-code">
              {fwdLoading ? 'Loading your private forwarding address...' : (forwarding?.forwarding_email || 'Unavailable')}
            </code>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn gold" onClick={handleCopy} disabled={!forwarding}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy Address'}
            </button>
            <button type="button" className="btn" onClick={handleToggleForwarding} disabled={!forwarding}>
              {forwarding?.is_active ? <PauseCircle size={14} /> : <PlayCircle size={14} />}
              {forwarding?.is_active ? 'Pause' : 'Enable'}
            </button>
            <button type="button" className="btn danger" onClick={handleRegenerate} disabled={!forwarding}>
              <RotateCcw size={14} /> Regenerate
            </button>
          </div>
        </div>

        <div className="forwarding-meta-note">
          <span>Base inbox: <strong>{forwarding?.base_mailbox || 'ticketscineverse@gmail.com'}</strong></span>
          <span>&middot;</span>
          <span>Last received: <strong>{forwarding?.last_received_at ? forwarding.last_received_at.slice(0, 19).replace('T', ' ') : 'No emails yet'}</strong></span>
          <span>&middot;</span>
          <span>Raw email bodies are purged automatically after extraction completes.</span>
        </div>
      </div>

      {/* Review Queue Section */}
      <div className="card">
        <div className="imports-queue-head">
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Imported Bookings Review ({imports.length})</h3>
            <p className="card-sub">Edit missing prices/theaters, reject spam, or confirm into Films Diary &amp; Metrics.</p>
          </div>
          <div className="quick-chips" style={{ marginBottom: 0 }}>
            {STATUS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip-btn ${statusFilter === f.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {importsLoading && imports.length === 0 ? (
          <div style={{ padding: '32px 0', textAlign: 'center', color: 'var(--muted)' }}>
            Loading booking imports...
          </div>
        ) : visibleImports.length === 0 ? (
          <div className="imports-empty-state">
            <Inbox size={26} color="var(--subtle)" />
            <div style={{ fontWeight: 600 }}>No bookings in this view yet</div>
            <div className="card-sub">
              Forward any BookMyShow, District, PVR, or INOX confirmation email to <strong>{forwarding?.forwarding_email}</strong> or upload a ticket screenshot manually.
            </div>
          </div>
        ) : (
          <div className="imports-list">
            {visibleImports.map((item) => {
              const isEditing = editingId === item.id;
              const canReview = item.status === 'pending_review' || item.status === 'extraction_failed';
              return (
                <div className="import-item-card" key={item.id}>
                  <div className="import-item-top">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 15 }}>
                          {item.movie_title || item.email_subject || 'Processing Forwarded Ticket'}
                        </strong>
                        <span className={`pill-badge status-${item.status}`}>
                          {STATUS_LABELS[item.status] || item.status}
                        </span>
                        {item.platform && <span className="pill-badge">{item.platform}</span>}
                        {item.duplicate_visit_id && item.status !== 'confirmed' && (
                          <span className="pill-badge warn">
                            <AlertTriangle size={11} /> Duplicate in Diary
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {item.email_sender ? `From: ${item.email_sender} · ` : ''}
                        {item.received_at ? `Received: ${item.received_at.slice(0, 16).replace('T', ' ')}` : ''}
                      </div>
                    </div>

                    {canReview && !isEditing && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {item.status === 'extraction_failed' && (
                          <button
                            type="button"
                            className="btn"
                            disabled={busyId === item.id}
                            onClick={() => handleRetry(item.id)}
                          >
                            <RefreshCw size={13} /> Retry
                          </button>
                        )}
                        <button type="button" className="btn" onClick={() => startEdit(item)}>
                          <Edit3 size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn danger"
                          disabled={busyId === item.id}
                          onClick={() => handleReject(item.id)}
                        >
                          <XCircle size={13} /> Reject
                        </button>
                        <button
                          type="button"
                          className="btn gold"
                          disabled={busyId === item.id}
                          onClick={() => handleConfirm(item.id)}
                        >
                          <CheckCircle2 size={13} /> Confirm to Diary
                        </button>
                      </div>
                    )}

                    {item.status === 'confirmed' && (
                      <span className="pill-badge ok">
                        <Check size={12} /> Added to Films Diary
                      </span>
                    )}
                  </div>

                  {item.error_message && (
                    <div className="sync-alert error" style={{ padding: '8px 10px' }}>
                      <AlertTriangle size={14} />
                      <span style={{ flex: 1 }}>{item.error_message}</span>
                      <button type="button" className="btn" onClick={onOpenSync}>
                        <QrCode size={13} /> Upload Manually
                      </button>
                    </div>
                  )}

                  {item.extraction_warnings?.length > 0 && item.status === 'pending_review' && !isEditing && (
                    <div style={{ fontSize: 12, color: 'var(--accent)' }}>
                      Review needed: {item.extraction_warnings.join(' · ')}
                    </div>
                  )}

                  {isEditing ? (
                    <form className="import-edit-form" onSubmit={(e) => handleSaveEdit(e, item.id)}>
                      <div className="form-grid">
                        <div className="field">
                          <label>Movie Title</label>
                          <input className="input-ctrl" value={editDraft.movie_title} onChange={(e) => setEditDraft({ ...editDraft, movie_title: e.target.value })} required />
                        </div>
                        <div className="field">
                          <label>Theater Name</label>
                          <input className="input-ctrl" value={editDraft.theater_name} onChange={(e) => setEditDraft({ ...editDraft, theater_name: e.target.value })} required />
                        </div>
                        <div className="field">
                          <label>City / Location</label>
                          <input className="input-ctrl" value={editDraft.theater_location} onChange={(e) => setEditDraft({ ...editDraft, theater_location: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Show Date</label>
                          <input type="date" className="input-ctrl" value={editDraft.show_date} onChange={(e) => setEditDraft({ ...editDraft, show_date: e.target.value })} required />
                        </div>
                        <div className="field">
                          <label>Show Time</label>
                          <input className="input-ctrl" value={editDraft.show_time} onChange={(e) => setEditDraft({ ...editDraft, show_time: e.target.value })} placeholder="07:30 PM" />
                        </div>
                        <div className="field">
                          <label>Platform</label>
                          <select className="select-pill" value={editDraft.platform} onChange={(e) => setEditDraft({ ...editDraft, platform: e.target.value })}>
                            <option value="BookMyShow">BookMyShow</option>
                            <option value="District">District</option>
                            <option value="PVR">PVR</option>
                            <option value="INOX">INOX</option>
                            <option value="Other">Other</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>Tickets</label>
                          <input type="number" min="1" className="input-ctrl" value={editDraft.ticket_count} onChange={(e) => setEditDraft({ ...editDraft, ticket_count: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Seats</label>
                          <input className="input-ctrl" value={editDraft.seat_numbers} onChange={(e) => setEditDraft({ ...editDraft, seat_numbers: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Booking ID</label>
                          <input className="input-ctrl" value={editDraft.booking_id} onChange={(e) => setEditDraft({ ...editDraft, booking_id: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Format</label>
                          <input className="input-ctrl" value={editDraft.screen_format} onChange={(e) => setEditDraft({ ...editDraft, screen_format: e.target.value })} placeholder="IMAX / Dolby Cinema / 2D" />
                        </div>
                        <div className="field">
                          <label>Ticket Amount (₹)</label>
                          <input type="number" step="0.01" min="0" className="input-ctrl" value={editDraft.ticket_amount} onChange={(e) => setEditDraft({ ...editDraft, ticket_amount: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Convenience Fee (₹)</label>
                          <input type="number" step="0.01" min="0" className="input-ctrl" value={editDraft.convenience_fee} onChange={(e) => setEditDraft({ ...editDraft, convenience_fee: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Taxes (₹)</label>
                          <input type="number" step="0.01" min="0" className="input-ctrl" value={editDraft.tax_amount} onChange={(e) => setEditDraft({ ...editDraft, tax_amount: e.target.value })} />
                        </div>
                        <div className="field">
                          <label>Total Paid (₹, excl. F&amp;B)</label>
                          <input type="number" step="0.01" min="0" className="input-ctrl" value={editDraft.total_amount_paid} onChange={(e) => setEditDraft({ ...editDraft, total_amount_paid: e.target.value })} />
                        </div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                        <button type="button" className="btn" onClick={() => setEditingId(null)}>
                          <X size={13} /> Cancel
                        </button>
                        <button type="submit" className="btn gold" disabled={busyId === item.id}>
                          <Save size={13} /> Save Changes
                        </button>
                      </div>
                    </form>
                  ) : (
                    item.status !== 'queued' && item.status !== 'processing' && item.status !== 'failed' && (
                      <div className="import-fields-grid">
                        <div><span>Theater</span><strong>{item.theater_name || '—'}{item.theater_location ? ` (${item.theater_location})` : ''}</strong></div>
                        <div><span>Show</span><strong>{item.show_date || '—'}{item.show_time ? ` · ${item.show_time}` : ''}</strong></div>
                        <div><span>Tickets / Seats</span><strong>{item.ticket_count ?? '—'}{item.seat_numbers ? ` · ${item.seat_numbers}` : ''}</strong></div>
                        <div><span>Booking ID</span><strong>{item.booking_id || '—'}</strong></div>
                        <div><span>Ticket / Fee / Tax</span><strong>{item.ticket_amount != null ? formatINR(item.ticket_amount) : '—'} / {item.convenience_fee != null ? formatINR(item.convenience_fee) : '—'} / {item.tax_amount != null ? formatINR(item.tax_amount) : '—'}</strong></div>
                        <div><span>Total Paid</span><strong style={{ color: 'var(--accent)' }}>{item.total_amount_paid != null ? formatINR(item.total_amount_paid) : 'Missing — Edit'}</strong></div>
                      </div>
                    )
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
