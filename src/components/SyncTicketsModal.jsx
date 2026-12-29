import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Info,
  Mail,
  QrCode,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatINR } from '../utils/analytics';

export default function SyncTicketsModal({
  authHeaders,
  onImported,
  onClose,
  pushToast,
  isOwner = false,
  defaultEmail = '',
}) {
  const [activeTab, setActiveTab] = useState('upload'); // 'gmail' | 'upload'
  const [gmailStatus, setGmailStatus] = useState({ configured: false, accounts: [], redirect_uri: '' });
  const [statusLoading, setStatusLoading] = useState(true);
  const [gmailHint, setGmailHint] = useState(defaultEmail);
  const [dateFrom, setDateFrom] = useState('2026-01-01');
  const [dateTo, setDateTo] = useState('2026-12-31');
  const [scanning, setScanning] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [selectedKeys, setSelectedKeys] = useState({});
  const [scanSummary, setScanSummary] = useState('');
  const [syncError, setSyncError] = useState('');

  // Tab 2: QR / Ticket Upload state
  const [uploading, setUploading] = useState(false);
  const [uploadMeta, setUploadMeta] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const loadGmailStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/sync/gmail/status', { headers: authHeaders() });
      if (res.ok) {
        const data = await res.json();
        setGmailStatus(data);
        if (data.accounts?.length > 0 || data.configured) {
          setActiveTab((prev) => prev);
        }
      }
    } catch {
      // ignore transient error
    } finally {
      setStatusLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    loadGmailStatus();
  }, [loadGmailStatus]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    function onMessage(e) {
      if (e.data?.type === 'cineverse-gmail-connected') {
        pushToast(`Connected ${e.data.email}`);
        loadGmailStatus();
      } else if (e.data?.type === 'cineverse-gmail-error') {
        setSyncError(e.data.error || 'Gmail connection failed');
      }
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('message', onMessage);
    };
  }, [loadGmailStatus, onClose, pushToast]);

  async function handleConnectGmail(e) {
    if (e) e.preventDefault();
    setSyncError('');
    try {
      const res = await fetch('/api/sync/gmail/connect', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          frontend_origin: window.location.origin,
          login_hint: gmailHint.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || 'Unable to start Google Gmail connection');
        return;
      }
      if (data.auth_url) {
        window.open(data.auth_url, 'cineverse-gmail-oauth', 'width=540,height=680');
      }
    } catch {
      setSyncError('Network error starting Gmail OAuth');
    }
  }

  async function handleDisconnectGmail(id, email) {
    setSyncError('');
    try {
      const res = await fetch(`/api/sync/gmail/accounts/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.ok) {
        pushToast(`Disconnected ${email}`);
        loadGmailStatus();
      }
    } catch {
      setSyncError('Failed to disconnect Gmail account');
    }
  }

  async function handleScanGmails() {
    setSyncError('');
    setScanning(true);
    setScanSummary('');
    try {
      const res = await fetch('/api/sync/gmail/scan', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          connection_ids: gmailStatus.accounts.map((a) => a.id),
          date_from: dateFrom,
          date_to: dateTo,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || 'Failed to scan Gmail accounts');
        return;
      }
      const list = data.candidates || [];
      setCandidates(list);
      const nextSel = {};
      for (const c of list) {
        if (!c.duplicate_of) nextSel[c.temp_key] = true;
      }
      setSelectedKeys(nextSel);
      setScanSummary(
        `Scanned ${(data.scanned_accounts || []).length} mailbox(es): found ${list.length} movie booking(s), skipped ${data.skipped_count || 0} cancelled/non-movie emails.`
      );
    } catch {
      setSyncError('Network error scanning Gmail');
    } finally {
      setScanning(false);
    }
  }

  function updateCandidateField(tempKey, field, value) {
    setCandidates((prev) =>
      prev.map((item) => {
        if (item.temp_key !== tempKey) return item;
        const updated = { ...item, [field]: value };
        const tix = Math.max(1, Number(updated.ticket_count || 1));
        const tot = Number(updated.total_ticket_amount || 0);
        updated.per_person_ticket_amount = Number((tot / tix).toFixed(2));
        return updated;
      })
    );
  }

  async function handleImportCandidates() {
    const toImport = candidates.filter((c) => selectedKeys[c.temp_key]);
    if (!toImport.length) {
      setSyncError('Select at least one parsed booking to import');
      return;
    }
    setSaving(true);
    setSyncError('');
    try {
      const res = await fetch('/api/sync/confirm', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ visits: toImport }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || 'Failed to import bookings');
        return;
      }
      onImported(data.visits, `Synced ${data.saved_count} booking(s) into your diary`);
      onClose();
    } catch {
      setSyncError('Network error saving imported bookings');
    } finally {
      setSaving(false);
    }
  }

  async function handleFileSelect(file) {
    if (!file) return;
    setSyncError('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/sync/ticket-upload', {
        method: 'POST',
        headers: authHeaders(),
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || 'Failed to inspect uploaded ticket');
        return;
      }
      setUploadMeta({
        filename: file.name,
        qr_payloads: data.qr_payloads || [],
        source_kind: data.source_kind,
        extracted_text: data.extracted_text || '',
      });
      setDraft(data.candidate);
    } catch {
      setSyncError('Upload failed while reading QR/ticket details');
    } finally {
      setUploading(false);
    }
  }

  async function handleSaveUploadedDraft(e) {
    e.preventDefault();
    if (!draft) return;
    if (!draft.movie_title?.trim() || !draft.show_date?.trim()) {
      setSyncError('Enter both movie title and show date');
      return;
    }
    setSaving(true);
    setSyncError('');
    try {
      const tix = Math.max(1, Number(draft.ticket_count || 1));
      const tot = Math.max(0, Number(draft.total_ticket_amount || 0));
      const payload = {
        ...draft,
        ticket_count: tix,
        total_ticket_amount: tot,
        per_person_ticket_amount: Number((tot / tix).toFixed(2)),
      };
      const res = await fetch('/api/sync/confirm', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ visits: [payload] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.detail || 'Failed to save ticket');
        return;
      }
      onImported(data.visits, `Saved "${payload.movie_title}" from ticket upload`);
      onClose();
    } catch {
      setSyncError('Network error saving ticket');
    } finally {
      setSaving(false);
    }
  }

  const draftPerPerson = draft
    ? (Number(draft.total_ticket_amount || 0) / Math.max(1, Number(draft.ticket_count || 1))).toFixed(2)
    : '0.00';

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Sync Cinema Tickets">
      <div className="modal-card sync-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="sync-modal-head">
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Sync Cinema Tickets</h2>
            <p className="card-sub" style={{ marginTop: 4 }}>
              Pull BookMyShow &amp; District bookings from Gmail or upload QR screenshots, PDFs, or <code>.eml</code> receipts.
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close sync modal">
            <X size={15} />
          </button>
        </div>

        <div className="nav-tabs" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'upload' ? 'active' : ''}`}
            onClick={() => { setActiveTab('upload'); setSyncError(''); }}
          >
            <QrCode size={14} /> Upload QR / Ticket &amp; Price
          </button>
          <button
            type="button"
            className={`tab-btn ${activeTab === 'gmail' ? 'active' : ''}`}
            onClick={() => { setActiveTab('gmail'); setSyncError(''); }}
          >
            <Mail size={14} /> Gmail Auto-Sync ({gmailStatus.accounts?.length || 0})
          </button>
        </div>

        {syncError && (
          <div className="sync-alert error">
            <AlertCircle size={15} />
            <span>{syncError}</span>
          </div>
        )}

        {activeTab === 'gmail' ? (
          <div className="sync-panel">
            <div className="sync-permission-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
                <Info size={15} color="var(--accent)" />
                <span>Read-only Gmail permissions (<code>gmail.readonly</code>)</span>
              </div>
              <p className="card-sub" style={{ margin: '6px 0 0' }}>
                CINEVERSE only searches BookMyShow, District, and matching UPI debit alerts to parse your movie tickets.
                Link multiple Gmail addresses (for example, one for BMS and another for District) and disconnect anytime.
              </p>
            </div>

            {!statusLoading && !gmailStatus.configured && (
              <div className="sync-alert info">
                <Info size={15} />
                <div>
                  {isOwner ? (
                    <>
                      <strong>Server OAuth setup pending (admin only — end users never touch <code>.env</code>).</strong>
                      <div style={{ fontSize: 12, marginTop: 3, color: 'var(--muted)' }}>
                        Add your CINEVERSE Google Cloud OAuth Client keys once in server <code>.env</code> (
                        <code>GOOGLE_CLIENT_ID</code> &amp; <code>GOOGLE_CLIENT_SECRET</code>, redirect{' '}
                        <code>{gmailStatus.redirect_uri || 'http://localhost:5175/api/sync/gmail/callback'}</code>) so any user can sign in with their Gmail and grant read-only consent.
                      </div>
                    </>
                  ) : (
                    <>
                      <strong>Direct Gmail sync is not enabled on this server yet.</strong>
                      <div style={{ fontSize: 12, marginTop: 3, color: 'var(--muted)' }}>
                        Switch to <strong>Upload QR / Ticket &amp; Price</strong> to import <code>.eml</code> booking emails, PDF M-tickets, or QR screenshots right away.
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            <form className="sync-connect-bar" onSubmit={handleConnectGmail}>
              <div className="field">
                <label htmlFor="sync-gmail-input">Gmail Address to Authorize</label>
                <input
                  id="sync-gmail-input"
                  type="email"
                  className="input-ctrl"
                  value={gmailHint}
                  onChange={(e) => setGmailHint(e.target.value)}
                  placeholder="Enter your Gmail (e.g. name@gmail.com)"
                />
              </div>
              <button
                type="submit"
                className="btn gold"
                style={{ alignSelf: 'flex-end', height: 36 }}
                disabled={statusLoading || !gmailStatus.configured}
              >
                <Mail size={14} /> Grant Gmail Permission
              </button>
            </form>

            <div className="sync-accounts-header">
              <strong style={{ fontSize: 13 }}>Connected Gmail Accounts</strong>
            </div>

            {gmailStatus.accounts?.length > 0 ? (
              <div className="sync-account-list">
                {gmailStatus.accounts.map((acc) => (
                  <div className="sync-account-row" key={acc.id}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{acc.gmail_email}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        Last synced: {acc.last_synced_at ? acc.last_synced_at.slice(0, 19).replace('T', ' ') : 'Never'}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => handleDisconnectGmail(acc.id, acc.gmail_email)}
                    >
                      <Trash2 size={13} /> Disconnect
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="sync-empty-note">
                No Gmail accounts linked yet.
              </div>
            )}

            <div className="sync-scan-bar">
              <div className="field">
                <label htmlFor="sync-date-from">From Date</label>
                <input
                  id="sync-date-from"
                  type="date"
                  className="input-ctrl"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="sync-date-to">To Date</label>
                <input
                  id="sync-date-to"
                  type="date"
                  className="input-ctrl"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn gold"
                style={{ alignSelf: 'flex-end', height: 36 }}
                onClick={handleScanGmails}
                disabled={scanning || !gmailStatus.configured || !gmailStatus.accounts?.length}
              >
                <RefreshCw size={14} /> {scanning ? 'Scanning...' : 'Scan Mailboxes'}
              </button>
            </div>

            {scanSummary && <div className="sync-alert success"><CheckCircle2 size={15} /><span>{scanSummary}</span></div>}

            {candidates.length > 0 && (
              <div className="sync-candidates-wrap">
                <div className="sync-candidates-list">
                  {candidates.map((c) => {
                    const checked = Boolean(selectedKeys[c.temp_key]);
                    return (
                      <div className="sync-candidate-card" key={c.temp_key}>
                        <div className="sync-cand-top">
                          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600 }}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => setSelectedKeys((p) => ({ ...p, [c.temp_key]: e.target.checked }))}
                            />
                            <span>{c.movie_title || 'Untitled Movie'}</span>
                          </label>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className="pill-badge">{c.platform}</span>
                            {c.duplicate_of && (
                              <span className="pill-badge warn">Duplicate: {c.duplicate_of.reason}</span>
                            )}
                          </div>
                        </div>

                        <div className="sync-cand-grid">
                          <input
                            className="input-ctrl"
                            value={c.theater_name}
                            onChange={(e) => updateCandidateField(c.temp_key, 'theater_name', e.target.value)}
                            placeholder="Theater"
                          />
                          <input
                            type="date"
                            className="input-ctrl"
                            value={c.show_date}
                            onChange={(e) => updateCandidateField(c.temp_key, 'show_date', e.target.value)}
                          />
                          <input
                            type="number"
                            min="1"
                            className="input-ctrl"
                            value={c.ticket_count}
                            onChange={(e) => updateCandidateField(c.temp_key, 'ticket_count', Number(e.target.value) || 1)}
                            title="Tickets"
                          />
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            className="input-ctrl"
                            value={c.total_ticket_amount}
                            onChange={(e) => updateCandidateField(c.temp_key, 'total_ticket_amount', Number(e.target.value) || 0)}
                            placeholder="Total Ticket ₹"
                          />
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                          Per-person: <strong>{formatINR(c.per_person_ticket_amount)}</strong> &middot; Source: {c.source_account}
                          {c.fb_amount > 0 && ` · Excluded F&B: ${formatINR(c.fb_amount)}`}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                  <button type="button" className="btn gold" onClick={handleImportCandidates} disabled={saving}>
                    <Check size={14} /> {saving ? 'Importing...' : `Import Selected (${Object.values(selectedKeys).filter(Boolean).length})`}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="sync-panel">
            <label
              className="sync-dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer?.files?.[0];
                if (file) handleFileSelect(file);
              }}
            >
              <input
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.bmp,.pdf,.eml"
                style={{ display: 'none' }}
                onChange={(e) => handleFileSelect(e.target.files?.[0])}
              />
              <Upload size={22} color="var(--accent)" />
              <div style={{ fontWeight: 600, fontSize: 14 }}>
                {uploading ? 'Decoding QR & Reading Ticket...' : 'Drop QR Screenshot, PDF M-Ticket, or .eml Receipt'}
              </div>
              <div className="card-sub">
                Extracts QR booking ID, movie, theater, showtime &amp; price (excluding food/beverages)
              </div>
            </label>

            {uploadMeta && draft && (
              <form onSubmit={handleSaveUploadedDraft} className="sync-upload-review">
                <div className="sync-upload-badges">
                  <span className="pill-badge">
                    <FileText size={12} /> {uploadMeta.filename}
                  </span>
                  {uploadMeta.qr_payloads?.length > 0 ? (
                    <span className="pill-badge ok">
                      <QrCode size={12} /> QR Decoded: {draft.booking_id || uploadMeta.qr_payloads[0].slice(0, 28)}
                    </span>
                  ) : (
                    <span className="pill-badge">OCR / Text Parsed</span>
                  )}
                  {draft.fb_amount > 0 && (
                    <span className="pill-badge">F&amp;B Excluded: {formatINR(draft.fb_amount)}</span>
                  )}
                  {draft.duplicate_of && (
                    <span className="pill-badge warn">Possible Duplicate ({draft.duplicate_of.reason})</span>
                  )}
                </div>

                <div className="form-grid">
                  <div className="field full">
                    <label htmlFor="up-title">Movie Title</label>
                    <input
                      id="up-title"
                      className="input-ctrl"
                      value={draft.movie_title}
                      onChange={(e) => setDraft({ ...draft, movie_title: e.target.value })}
                      placeholder="Enter movie title"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-theater">Theater Name</label>
                    <input
                      id="up-theater"
                      className="input-ctrl"
                      value={draft.theater_name}
                      onChange={(e) => setDraft({ ...draft, theater_name: e.target.value })}
                      placeholder="e.g. PVR Phoenix Marketcity"
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-city">City</label>
                    <input
                      id="up-city"
                      className="input-ctrl"
                      value={draft.city}
                      onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-date">Show Date</label>
                    <input
                      id="up-date"
                      type="date"
                      className="input-ctrl"
                      value={draft.show_date}
                      onChange={(e) => setDraft({ ...draft, show_date: e.target.value })}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-time">Show Time</label>
                    <input
                      id="up-time"
                      className="input-ctrl"
                      value={draft.show_time}
                      onChange={(e) => setDraft({ ...draft, show_time: e.target.value })}
                      placeholder="07:30 PM"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-platform">Platform</label>
                    <select
                      id="up-platform"
                      className="select-pill"
                      value={draft.platform}
                      onChange={(e) => setDraft({ ...draft, platform: e.target.value })}
                    >
                      <option value="BookMyShow">BookMyShow</option>
                      <option value="District">District</option>
                      <option value="Box Office / Manual">Box Office / Manual</option>
                      <option value="Friends / Box Office">Friends / Box Office</option>
                    </select>
                  </div>

                  <div className="field">
                    <label htmlFor="up-format">Screen Format</label>
                    <input
                      id="up-format"
                      className="input-ctrl"
                      value={draft.screen_format}
                      onChange={(e) => setDraft({ ...draft, screen_format: e.target.value })}
                      placeholder="IMAX / Dolby Cinema / 2D"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-price">Total Ticket Paid (₹, excl. F&amp;B)</label>
                    <input
                      id="up-price"
                      type="number"
                      step="0.01"
                      min="0"
                      className="input-ctrl"
                      value={draft.total_ticket_amount}
                      onChange={(e) => setDraft({ ...draft, total_ticket_amount: e.target.value })}
                      required
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-count">Tickets ({`₹${draftPerPerson}/person`})</label>
                    <input
                      id="up-count"
                      type="number"
                      min="1"
                      className="input-ctrl"
                      value={draft.ticket_count}
                      onChange={(e) => {
                        const cnt = Math.max(1, Number(e.target.value) || 1);
                        setDraft({ ...draft, ticket_count: cnt, group_type: cnt === 1 ? 'Solo' : 'Group' });
                      }}
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-bid">Booking ID</label>
                    <input
                      id="up-bid"
                      className="input-ctrl"
                      value={draft.booking_id}
                      onChange={(e) => setDraft({ ...draft, booking_id: e.target.value })}
                      placeholder="Decoded or manual ID"
                    />
                  </div>

                  <div className="field">
                    <label htmlFor="up-group">Outing Type</label>
                    <select
                      id="up-group"
                      className="select-pill"
                      value={draft.group_type}
                      onChange={(e) => setDraft({ ...draft, group_type: e.target.value })}
                    >
                      <option value="Group">Group / Friends / Partner</option>
                      <option value="Solo">Solo</option>
                    </select>
                  </div>
                </div>

                <div className="profile-modal-foot">
                  <button type="button" className="btn" onClick={onClose}>Cancel</button>
                  <button type="submit" className="btn gold" disabled={saving}>
                    <Check size={14} /> {saving ? 'Saving...' : 'Save Ticket to Diary'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
