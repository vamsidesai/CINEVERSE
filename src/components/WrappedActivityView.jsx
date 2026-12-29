import { useMemo, useState } from 'react';
import { Clapperboard, Calendar, Film, Sparkles, Ticket } from 'lucide-react';
import { formatDateShort, formatINR, formatMinutes } from '../utils/analytics';
import { getPosterForVisit } from '../data/posters';
import ReelStudio from './ReelStudio';

export default function WrappedActivityView({ stats, yearLabel }) {
  const [subMode, setSubMode] = useState('activity'); // 'activity' | 'reel'
  const [platformTab, setPlatformTab] = useState('ALL');

  const bmsVisits = useMemo(() => stats.visits.filter((v) => v.platform === 'BookMyShow'), [stats.visits]);
  const distVisits = useMemo(() => stats.visits.filter((v) => v.platform === 'District'), [stats.visits]);
  const offlineVisits = useMemo(
    () => stats.visits.filter((v) => v.platform !== 'BookMyShow' && v.platform !== 'District'),
    [stats.visits]
  );

  const bmsSpend = useMemo(
    () => bmsVisits.reduce((s, v) => s + Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1)), 0),
    [bmsVisits]
  );
  const distSpend = useMemo(
    () => distVisits.reduce((s, v) => s + Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1)), 0),
    [distVisits]
  );
  const offSpend = useMemo(
    () => offlineVisits.reduce((s, v) => s + Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1)), 0),
    [offlineVisits]
  );

  const activityFeed = useMemo(() => {
    return [...stats.visits]
      .sort((a, b) => b.show_date.localeCompare(a.show_date))
      .filter((v) => {
        if (platformTab === 'ALL') return true;
        if (platformTab === 'BMS') return v.platform === 'BookMyShow';
        if (platformTab === 'DISTRICT') return v.platform === 'District';
        return v.platform !== 'BookMyShow' && v.platform !== 'District';
      });
  }, [stats.visits, platformTab]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Switcher: Year Activity Summary vs 9:16 Animated Reel Studio */}
      <div className="card gold-border" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>BookMyShow &amp; District {yearLabel} Wrapped</h2>
            <span className="badge gold">{stats.totalVisits} Total Activity</span>
          </div>
          <div className="card-sub">
            Switch between your full BookMyShow + District year activity ledger and the 18-scene 9:16 Animated Reel Studio.
          </div>
        </div>

        <div className="nav-tabs">
          <button type="button" className={`tab-btn ${subMode === 'activity' ? 'active' : ''}`} onClick={() => setSubMode('activity')}>
            <Sparkles size={14} /> Year Activity Breakdown
          </button>
          <button type="button" className={`tab-btn ${subMode === 'reel' ? 'active' : ''}`} onClick={() => setSubMode('reel')}>
            <Clapperboard size={14} /> 9:16 Wrapped Reel Studio
          </button>
        </div>
      </div>

      {subMode === 'reel' ? (
        <ReelStudio stats={stats} yearLabel={yearLabel} />
      ) : (
        <>
          {/* Platform Wrapped Cards: BookMyShow vs District vs Offline */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            <div className="card" style={{ borderColor: 'rgba(255, 77, 109, 0.35)' }}>
              <div className="card-kicker">
                <span style={{ color: '#ff8aa0' }}>BOOKMYSHOW WRAPPED</span>
                <Ticket size={15} color="#ff4d6d" />
              </div>
              <div className="card-value" style={{ color: '#ff8aa0' }}>{bmsVisits.length} <span style={{ fontSize: 15, color: '#9da1b4' }}>visits</span></div>
              <div className="card-sub">
                Your Share: <strong style={{ color: '#fff' }}>{formatINR(bmsSpend)}</strong> &middot; {stats.totalVisits ? ((bmsVisits.length / stats.totalVisits) * 100).toFixed(1) : '0'}% of year
              </div>
              <div className="card-sub" style={{ marginTop: 8 }}>
                Top Format Highlights: Dolby Cinema (Avengers: Doomsday), IMAX (Avatar 3, Street Fighter)
              </div>
            </div>

            <div className="card" style={{ borderColor: 'rgba(0, 229, 196, 0.35)' }}>
              <div className="card-kicker">
                <span style={{ color: '#00e5c4' }}>DISTRICT WRAPPED</span>
                <Ticket size={15} color="#00e5c4" />
              </div>
              <div className="card-value" style={{ color: '#00e5c4' }}>{distVisits.length} <span style={{ fontSize: 15, color: '#9da1b4' }}>visits</span></div>
              <div className="card-sub">
                Your Share: <strong style={{ color: '#fff' }}>{formatINR(distSpend)}</strong> &middot; {stats.totalVisits ? ((distVisits.length / stats.totalVisits) * 100).toFixed(1) : '0'}% of year
              </div>
              <div className="card-sub" style={{ marginTop: 8 }}>
                Highlights: 10× Vinayaka 4K Atmos, Dune 3 IMAX 2D, 4DX-2D, Panjaa (2011) Re-release
              </div>
            </div>

            <div className="card">
              <div className="card-kicker">
                <span>BOX OFFICE &amp; FRIENDS</span>
                <Calendar size={15} color="#f5c451" />
              </div>
              <div className="card-value">{offlineVisits.length} <span style={{ fontSize: 15, color: '#9da1b4' }}>visits</span></div>
              <div className="card-sub">
                Your Share: <strong style={{ color: '#ffe082' }}>{formatINR(offSpend)}</strong> &middot; Est. Total Year Time: <strong style={{ color: '#fff' }}>{formatMinutes(stats.timeSpent.estimatedTotalMins)}</strong>
              </div>
              <div className="card-sub" style={{ marginTop: 8 }}>
                Irumudi (with friends), The Odyssey #2 (Double-Header), ENE Repeat #2 (Anantapur)
              </div>
            </div>
          </div>

          {/* Complete Year Activity Timeline */}
          <div className="card">
            <div className="section-header">
              <div>
                <h2 className="section-title">{yearLabel} Year Activity Feed ({activityFeed.length})</h2>
                <div className="card-sub">Every BookMyShow, District, and Offline theater outing in chronological order (newest first).</div>
              </div>
              <div className="nav-tabs" style={{ padding: 3 }}>
                {[
                  { id: 'ALL', label: `All (${stats.totalVisits})` },
                  { id: 'BMS', label: `BookMyShow (${bmsVisits.length})` },
                  { id: 'DISTRICT', label: `District (${distVisits.length})` },
                  { id: 'OFFLINE', label: `Offline (${offlineVisits.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`tab-btn ${platformTab === t.id ? 'active' : ''}`}
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => setPlatformTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '58vh', overflowY: 'auto', paddingRight: 4 }}>
              {activityFeed.map((v) => {
                const pp = Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1));
                const isBms = v.platform === 'BookMyShow';
                const isDist = v.platform === 'District';
                const poster = getPosterForVisit(v);
                return (
                  <div
                    key={v.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 14,
                      padding: '10px 14px',
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.035)',
                      border: '1px solid rgba(255,255,255,0.08)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      {poster ? (
                        <img src={poster} alt="" style={{ width: 34, height: 50, objectFit: 'cover', borderRadius: 6, flexShrink: 0, border: '1px solid rgba(255,255,255,0.14)' }} />
                      ) : (
                        <div style={{ width: 34, height: 50, borderRadius: 6, background: '#161824', display: 'grid', placeItems: 'center', flexShrink: 0 }}><Film size={14} color="#f5c451" /></div>
                      )}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: 14.5 }}>{v.movie_title}</span>
                          <span className={`badge ${isBms ? 'coral' : isDist ? 'teal' : 'gold'}`}>{v.platform}</span>
                        </div>
                        <div className="card-sub" style={{ marginTop: 3 }}>
                          {formatDateShort(v.show_date)} &middot; {v.show_time} &middot; {v.theater_name} &middot; {v.screen_format}
                        </div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 800, color: '#ffe082', fontSize: 15 }}>{formatINR(pp)}</div>
                      <div className="card-sub">{v.ticket_count} tix &middot; {v.group_type || 'Group'}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
