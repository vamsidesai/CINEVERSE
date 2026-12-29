import { useMemo, useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Upload, Pencil, Trash2 } from 'lucide-react';
import { formatINR, formatDateShort } from '../utils/analytics';

export default function LogbookView({
  visits,
  allVisits,
  initialTheaterFilter,
  onClearTheaterFilter,
  onAdd,
  onEdit,
  onDelete,
  onImport,
  onReset,
  isOwner,
}) {
  const [search, setSearch] = useState(initialTheaterFilter || '');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const fileRef = useRef(null);

  const platforms = useMemo(
    () => Array.from(new Set(allVisits.map((v) => v.platform || 'Other'))).sort(),
    [allVisits]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...visits]
      .sort((a, b) => b.show_date.localeCompare(a.show_date))
      .filter((v) => {
        if (platformFilter !== 'ALL' && v.platform !== platformFilter) return false;
        if (groupFilter !== 'ALL' && (v.group_type || 'Group') !== groupFilter) return false;
        if (!q) return true;
        return (
          v.movie_title.toLowerCase().includes(q) ||
          v.theater_name.toLowerCase().includes(q) ||
          (v.city || '').toLowerCase().includes(q) ||
          (v.screen_format || '').toLowerCase().includes(q) ||
          (v.booking_id || '').toLowerCase().includes(q) ||
          (v.notes || '').toLowerCase().includes(q)
        );
      });
  }, [visits, search, platformFilter, groupFilter]);

  function exportJson() {
    const blob = new Blob([JSON.stringify(allVisits, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cinema-ledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCsv() {
    const headers = [
      'id', 'show_date', 'show_time', 'movie_title', 'theater_name', 'city', 'screen_format',
      'platform', 'ticket_count', 'total_ticket_amount', 'per_person_ticket_amount',
      'fb_amount', 'travel_amount', 'runtime_mins', 'group_type', 're_release_year', 'booking_id', 'notes'
    ];
    const esc = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = [
      headers.join(','),
      ...allVisits.map((v) =>
        headers.map((h) => esc(h === 'per_person_ticket_amount' ? (v.total_ticket_amount / Math.max(1, v.ticket_count)).toFixed(2) : v[h])).join(',')
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cinema-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImportFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed)) onImport(parsed);
      } catch {
        alert('Invalid JSON file. Please choose a valid exported Cinema Ledger JSON backup.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="card">
      <div className="section-header">
        <div>
          <h2 className="section-title">Movie Logbook ({filtered.length} shown)</h2>
          <div className="card-sub">Saved automatically in your browser. Add 2027 shows, F&amp;B snacks, parking, or movie runtimes anytime.</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn gold" onClick={onAdd}><Plus size={14} /> Log Visit</button>
          <button type="button" className="btn" onClick={exportCsv}><Download size={14} /> CSV</button>
          <button type="button" className="btn" onClick={exportJson}><Download size={14} /> JSON</button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</button>
          <button type="button" className="btn danger" onClick={onReset} title={isOwner ? 'Restore original 41 verified 2026 visits' : 'Clear all personal visits'}><RotateCcw size={14} /> {isOwner ? 'Reset 2026' : 'Clear All'}</button>
          <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={handleImportFile} />
        </div>
      </div>

      <div className="filter-bar">
        <input
          type="text"
          className="input-ctrl"
          style={{ flex: '1 1 260px' }}
          placeholder="Search movie, theater, city, format, booking ID..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            if (initialTheaterFilter) onClearTheaterFilter();
          }}
        />
        <select className="select-pill" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)}>
          <option value="ALL">All Platforms</option>
          {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select className="select-pill" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)}>
          <option value="ALL">Solo &amp; Group</option>
          <option value="Group">Group Only</option>
          <option value="Solo">Solo Only</option>
        </select>
      </div>

      <div className="table-wrap" style={{ maxHeight: '62vh' }}>
        <table className="ledger">
          <thead>
            <tr>
              <th>Date &amp; Time</th>
              <th>Movie</th>
              <th>Theater &amp; City</th>
              <th>Format</th>
              <th>Platform</th>
              <th>Tix</th>
              <th>Your Ticket</th>
              <th>F&amp;B + Travel</th>
              <th>Runtime</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((v) => {
              const tix = Math.max(1, Number(v.ticket_count || 1));
              const pp = Number(v.total_ticket_amount || 0) / tix;
              const extra = Number(v.fb_amount || 0) + Number(v.travel_amount || 0);
              return (
                <tr key={v.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <strong>{formatDateShort(v.show_date)}</strong>
                    <div className="card-sub" style={{ marginTop: 2 }}>{v.show_time}</div>
                  </td>
                  <td>
                    <strong>{v.movie_title}</strong>
                    <div className="card-sub" style={{ marginTop: 2 }}>
                      <span className="badge" style={{ fontSize: 10, padding: '2px 6px' }}>{v.group_type || 'Group'}</span>
                      {v.re_release_year ? <span className="badge gold" style={{ fontSize: 10, padding: '2px 6px', marginLeft: 4 }}>Re-release {v.re_release_year}</span> : null}
                    </div>
                  </td>
                  <td>
                    <div>{v.theater_name}</div>
                    <div className="card-sub" style={{ marginTop: 2 }}>{v.city || v.theater_location}</div>
                  </td>
                  <td><span className="badge">{v.screen_format}</span></td>
                  <td>{v.platform}</td>
                  <td>{tix}</td>
                  <td>
                    <strong style={{ color: '#ffe082' }}>{formatINR(pp)}</strong>
                    {tix > 1 && <div className="card-sub" style={{ marginTop: 2 }}>Total {formatINR(v.total_ticket_amount)}</div>}
                  </td>
                  <td>{extra > 0 ? formatINR(extra) : <span style={{ color: '#65697b' }}>—</span>}</td>
                  <td>{v.runtime_mins ? `${v.runtime_mins}m` : <span style={{ color: '#65697b' }}>—</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="btn" style={{ padding: '5px 8px', marginRight: 6 }} onClick={() => onEdit(v)} title="Edit visit">
                      <Pencil size={13} />
                    </button>
                    <button type="button" className="btn danger" style={{ padding: '5px 8px' }} onClick={() => onDelete(v.id)} title="Delete visit">
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: 30, color: '#9da1b4' }}>
                  No movie visits match your current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
