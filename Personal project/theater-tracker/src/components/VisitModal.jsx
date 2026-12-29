import { useState } from 'react';
import { X } from 'lucide-react';
import { formatINR, parseHour24 } from '../utils/analytics';

const EMPTY_FORM = {
  movie_title: '',
  show_date: new Date().toISOString().slice(0, 10),
  show_time: '09:45 PM',
  theater_name: 'V Cinema (Vijayalakshmi Theatre), Garudacharpalya',
  city: 'Bengaluru',
  screen_format: 'SCREEN 1 · 2D',
  platform: 'BookMyShow',
  ticket_count: 2,
  total_ticket_amount: 400,
  fb_amount: 0,
  travel_amount: 0,
  runtime_mins: '',
  rating: 0,
  custom_poster: '',
  group_type: 'Group',
  re_release_year: '',
  booking_id: '',
  notes: '',
};

export default function VisitModal({ visit, theaters, onClose, onSave }) {
  const [form, setForm] = useState(() =>
    visit
      ? {
          ...visit,
          city: visit.city || 'Bengaluru',
          fb_amount: visit.fb_amount ?? 0,
          travel_amount: visit.travel_amount ?? 0,
          runtime_mins: visit.runtime_mins ?? '',
          rating: visit.rating ?? 0,
          custom_poster: visit.custom_poster ?? '',
          re_release_year: visit.re_release_year ?? '',
          notes: visit.notes ?? '',
        }
      : { ...EMPTY_FORM }
  );

  const tickets = Math.max(1, Number(form.ticket_count || 1));
  const totalPaid = Math.max(0, Number(form.total_ticket_amount || 0));
  const perPerson = totalPaid / tickets;
  const totalOut = perPerson + Math.max(0, Number(form.fb_amount || 0)) + Math.max(0, Number(form.travel_amount || 0));

  function handleSubmit(e) {
    e.preventDefault();
    if (!form.movie_title.trim() || !form.theater_name.trim() || !form.show_date) return;

    const hour24 = parseHour24(form.show_time);
    onSave({
      ...(visit || {}),
      id: visit ? visit.id : Date.now(),
      movie_title: form.movie_title.trim(),
      show_date: form.show_date,
      show_time: form.show_time.trim(),
      hour_24: hour24,
      theater_name: form.theater_name.trim(),
      city: form.city.trim() || 'Bengaluru',
      theater_location: form.city.trim() || 'Bengaluru',
      screen_format: form.screen_format.trim() || '2D',
      platform: form.platform,
      ticket_count: tickets,
      total_ticket_amount: totalPaid,
      per_person_ticket_amount: Number(perPerson.toFixed(2)),
      fb_amount: Math.max(0, Number(form.fb_amount || 0)),
      travel_amount: Math.max(0, Number(form.travel_amount || 0)),
      runtime_mins: form.runtime_mins === '' ? null : Math.max(1, Number(form.runtime_mins)),
      rating: Number(form.rating || 0),
      custom_poster: form.custom_poster.trim(),
      group_type: form.group_type,
      re_release_year: form.re_release_year === '' ? null : Number(form.re_release_year),
      booking_id: form.booking_id.trim() || `MANUAL-${Date.now().toString().slice(-6)}`,
      notes: form.notes.trim(),
      booking_status: 'Confirmed',
      verification_status: visit?.verification_status || 'User Logged',
    });
  }

  return (
    <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card">
        <div className="section-header" style={{ marginBottom: 18 }}>
          <h2 className="section-title" style={{ fontSize: 18 }}>
            {visit ? `Edit Visit: ${visit.movie_title}` : 'Log New Theater Visit'}
          </h2>
          <button type="button" className="btn" onClick={onClose}><X size={15} /></button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="field full">
              <label>Movie Title *</label>
              <input className="input-ctrl" required value={form.movie_title} onChange={(e) => setForm({ ...form, movie_title: e.target.value })} placeholder="e.g., Interstellar (2014) or Dune: Part Three" />
            </div>

            <div className="field">
              <label>Show Date *</label>
              <input className="input-ctrl" type="date" required value={form.show_date} onChange={(e) => setForm({ ...form, show_date: e.target.value })} />
            </div>

            <div className="field">
              <label>Showtime</label>
              <input className="input-ctrl" value={form.show_time} onChange={(e) => setForm({ ...form, show_time: e.target.value })} placeholder="e.g., 10:15 PM or Night Show" />
            </div>

            <div className="field full">
              <label>Theater Venue *</label>
              <input
                className="input-ctrl"
                list="theater-suggestions"
                required
                value={form.theater_name}
                onChange={(e) => setForm({ ...form, theater_name: e.target.value })}
              />
              <datalist id="theater-suggestions">
                {theaters.map((t) => <option key={t} value={t} />)}
              </datalist>
            </div>

            <div className="field">
              <label>City / Area</label>
              <input className="input-ctrl" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Bengaluru / Anantapur" />
            </div>

            <div className="field">
              <label>Screen &amp; Format</label>
              <input className="input-ctrl" value={form.screen_format} onChange={(e) => setForm({ ...form, screen_format: e.target.value })} placeholder="IMAX 2D, Dolby Cinema, 4DX-2D, SCREEN 1" />
            </div>

            <div className="field">
              <label>Platform</label>
              <select className="select-pill" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                <option value="BookMyShow">BookMyShow</option>
                <option value="District">District</option>
                <option value="Box Office / Manual">Box Office / Manual</option>
                <option value="Friends / Box Office">Friends / Box Office</option>
                <option value="PVR / INOX App">PVR / INOX App</option>
              </select>
            </div>

            <div className="field">
              <label>Outing Type</label>
              <select className="select-pill" value={form.group_type} onChange={(e) => setForm({ ...form, group_type: e.target.value })}>
                <option value="Group">Group (Girlfriend / Friends)</option>
                <option value="Solo">Solo</option>
              </select>
            </div>

            <div className="field">
              <label>Ticket Count</label>
              <input className="input-ctrl" type="number" min="1" max="20" value={form.ticket_count} onChange={(e) => setForm({ ...form, ticket_count: e.target.value })} />
            </div>

            <div className="field">
              <label>Total Ticket Amount Paid (&#8377;)</label>
              <input className="input-ctrl" type="number" step="0.01" min="0" value={form.total_ticket_amount} onChange={(e) => setForm({ ...form, total_ticket_amount: e.target.value })} />
            </div>

            <div className="field">
              <label>F&amp;B / Snacks Cost (&#8377;)</label>
              <input className="input-ctrl" type="number" step="0.01" min="0" value={form.fb_amount} onChange={(e) => setForm({ ...form, fb_amount: e.target.value })} />
            </div>

            <div className="field">
              <label>Travel / Parking Cost (&#8377;)</label>
              <input className="input-ctrl" type="number" step="0.01" min="0" value={form.travel_amount} onChange={(e) => setForm({ ...form, travel_amount: e.target.value })} />
            </div>

            <div className="field">
              <label>Movie Runtime (minutes)</label>
              <input className="input-ctrl" type="number" min="30" max="360" value={form.runtime_mins} onChange={(e) => setForm({ ...form, runtime_mins: e.target.value })} placeholder="e.g., 165" />
            </div>

            <div className="field">
              <label>Your Star Rating (1&ndash;5)</label>
              <select className="select-pill" value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>
                <option value={0}>Unrated</option>
                <option value={5}>★★★★★ (5 / 5)</option>
                <option value={4}>★★★★ (4 / 5)</option>
                <option value={3}>★★★ (3 / 5)</option>
                <option value={2}>★★ (2 / 5)</option>
                <option value={1}>★ (1 / 5)</option>
              </select>
            </div>

            <div className="field">
              <label>Re-Release Original Year (if any)</label>
              <input className="input-ctrl" type="number" min="1920" max="2026" value={form.re_release_year} onChange={(e) => setForm({ ...form, re_release_year: e.target.value })} placeholder="Blank for new film" />
            </div>

            <div className="field">
              <label>Custom Poster URL (optional)</label>
              <input className="input-ctrl" value={form.custom_poster} onChange={(e) => setForm({ ...form, custom_poster: e.target.value })} placeholder="https://..." />
            </div>

            <div className="field full">
              <label>Notes / Review</label>
              <input className="input-ctrl" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Seats, companions, mini review..." />
            </div>
          </div>

          <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: 'rgba(245,196,81,0.08)', border: '1px solid rgba(245,196,81,0.3)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 13 }}>
              Per-Person Ticket: <strong style={{ color: '#ffe082' }}>{formatINR(perPerson)}</strong> &middot; Your Total Trip Cost: <strong style={{ color: '#00e5c4' }}>{formatINR(totalOut)}</strong>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn gold">{visit ? 'Save Changes' : 'Add Visit'}</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
