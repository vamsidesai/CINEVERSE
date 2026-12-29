import { useState } from 'react';
import { MapPin, Repeat, Sparkles, Monitor } from 'lucide-react';
import { formatINR, formatDateShort } from '../utils/analytics';
import { POSTERS } from '../data/posters';

export default function PlacesView({ stats, onFilterByTheater }) {
  const [cityFilter, setCityFilter] = useState('ALL');

  const filteredTheaters = stats.theatersRanked.filter(
    (t) => cityFilter === 'ALL' || t.city === cityFilter
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Cities + Format Matrix */}
      <div className="equal-two-col" style={{ marginBottom: 0 }}>
        <div className="card">
          <div className="section-header">
            <h2 className="section-title">Cities Visited</h2>
            <span className="badge teal">{stats.cities.length} cities</span>
          </div>
          {stats.cities.map((c) => {
            const pct = stats.totalVisits ? (c.visits / stats.totalVisits) * 100 : 0;
            return (
              <div className="progress-row" key={c.name}>
                <div className="progress-meta">
                  <strong><MapPin size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />{c.name}</strong>
                  <span>{c.visits} visits ({pct.toFixed(1)}%) &middot; {formatINR(c.individualSpend)}</span>
                </div>
                <div className="track">
                  <div className="fill teal" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="card">
          <div className="section-header">
            <h2 className="section-title">Screen &amp; Format Breakdown</h2>
            <Monitor size={16} color="#f5c451" />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
            {[
              { label: 'Screen 1', val: stats.formats.screen1 },
              { label: '4K Laser Atmos', val: stats.formats.laserAtmos },
              { label: 'IMAX (2D/3D)', val: stats.formats.imax },
              { label: 'Dolby Cinema', val: stats.formats.dolbyCinema },
              { label: '4DX-2D', val: stats.formats.fourDx },
              { label: 'EPIQ / 3D', val: `${stats.formats.epiq} / ${stats.formats.nonImax3d}` },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  padding: 12,
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.035)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div className="card-kicker">{item.label}</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{item.val}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Full Theater Leaderboard */}
      <div className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">All Theater Places Visited ({filteredTheaters.length})</h2>
            <div className="card-sub">Physical venues grouped cleanly without merging theater chains.</div>
          </div>
          <div className="nav-tabs" style={{ padding: 3 }}>
            {['ALL', ...stats.cities.map(c => c.name)].map((city) => (
              <button
                key={city}
                type="button"
                className={`tab-btn ${cityFilter === city ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setCityFilter(city)}
              >
                {city === 'ALL' ? 'All Cities' : city}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          <table className="ledger">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Theater Venue</th>
                <th>City</th>
                <th>Visits</th>
                <th>Your Ticket Spend</th>
                <th>Avg / Visit</th>
                <th>Formats Experienced</th>
                <th>Last Visit</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {filteredTheaters.map((t, idx) => (
                <tr key={t.name}>
                  <td><span className="badge gold">#{idx + 1}</span></td>
                  <td><strong>{t.name}</strong></td>
                  <td>{t.city}</td>
                  <td><strong>{t.visits}</strong></td>
                  <td style={{ color: '#ffe082', fontWeight: 700 }}>{formatINR(t.individualSpend)}</td>
                  <td>{formatINR(t.avgPerPerson)}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {t.formats.map(f => <span className="badge" key={f}>{f}</span>)}
                    </div>
                  </td>
                  <td>{formatDateShort(t.lastDate)}</td>
                  <td>
                    <button type="button" className="btn" style={{ padding: '5px 9px', fontSize: 11 }} onClick={() => onFilterByTheater(t.name)}>
                      View Shows
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Repeat Watches & Re-Releases */}
      <div className="equal-two-col" style={{ marginBottom: 0 }}>
        <div className="card">
          <div className="section-header">
            <h2 className="section-title"><Repeat size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Repeat Watches ({stats.repeatWatches.length})</h2>
            <span className="badge teal">{stats.extraRepeatVisitsCount} extra visits</span>
          </div>
          {stats.repeatWatches.length === 0 ? (
            <div className="card-sub">No repeat watches in the selected filter.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {stats.repeatWatches.map((rw) => (
                <div key={rw.title} style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.08)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{rw.title}</strong>
                    <span className="badge gold">{rw.count}&times;</span>
                  </div>
                  <div className="card-sub" style={{ marginTop: 6 }}>
                    {rw.visits.map(v => `${formatDateShort(v.show_date)} (${v.show_time}) @ ${v.theater_name} [${v.screen_format}]`).join('  →  ')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <div className="section-header">
            <h2 className="section-title"><Sparkles size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Re-Release Spotlight ({stats.reReleases.length})</h2>
          </div>
          {stats.reReleases.length === 0 ? (
            <div className="card-sub">No re-releases in the selected filter.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {stats.reReleases.map((rr) => (
                <div key={rr.id} style={{ display: 'flex', gap: 14, alignItems: 'center', padding: 12, borderRadius: 12, background: 'rgba(245,196,81,0.07)', border: '1px solid rgba(245,196,81,0.28)' }}>
                  {rr.movie_title.toLowerCase().includes('panjaa') && (
                    <img src={POSTERS.panjaa} alt={rr.movie_title} style={{ width: 64, height: 94, objectFit: 'cover', borderRadius: 8 }} />
                  )}
                  <div>
                    <span className="badge gold">Original Year: {rr.re_release_year}</span>
                    <div style={{ fontSize: 16, fontWeight: 800, marginTop: 6 }}>{rr.movie_title}</div>
                    <div className="card-sub">{formatDateShort(rr.show_date)} &middot; {rr.show_time} &middot; {rr.theater_name}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
