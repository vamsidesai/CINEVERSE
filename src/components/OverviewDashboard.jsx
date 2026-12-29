import { useState } from 'react';
import { Clock, Film, IndianRupee, MapPin, Sparkles, Flame, Moon, Users } from 'lucide-react';
import { formatINR, formatDateShort, formatMinutes } from '../utils/analytics';
import AnimatedNumber from './AnimatedNumber';

const RING_COLORS = ['#ff4d6d', '#00e5c4', '#f5c451', '#a77bff'];

export default function OverviewDashboard({ stats, assumedAvgMins, setAssumedAvgMins, onOpenAdd, onSelectTheater }) {
  const [pulseMode, setPulseMode] = useState('visits'); // 'visits' | 'spend'
  const [selectedMonthIdx, setSelectedMonthIdx] = useState(null);
  const [hoveredPlatform, setHoveredPlatform] = useState(null);

  const maxSpend = Math.max(...stats.monthly.map(m => m.individualSpend), 0);
  const peakLabel = stats.peakMonths.length
    ? `${stats.peakMonths.map(m => m.full).join(', ')} (${stats.maxMonthlyVisits})`
    : 'None';

  const selectedMonthVisits = selectedMonthIdx !== null
    ? stats.visits.filter((v) => Number(v.show_date?.slice(5, 7)) === selectedMonthIdx + 1)
    : [];

  return (
    <div>
      {/* Primary KPI Cards */}
      <div className="kpi-grid">
        <div className="card gold-border">
          <div className="card-kicker">
            <span>Individual Ticket Spend</span>
            <IndianRupee size={15} color="#f5c451" />
          </div>
          <div className="card-value" style={{ color: '#ffe082' }}>
            <AnimatedNumber value={stats.spending.totalIndividualTicketSpend} format={formatINR} />
          </div>
          <div className="card-sub">
            Avg {formatINR(stats.spending.avgIndividualPrice)} / visit &middot; Booking vol {formatINR(stats.spending.totalBookingVolume)}
          </div>
        </div>

        <div className="card">
          <div className="card-kicker">
            <span>Total Out-of-Pocket</span>
            <Sparkles size={15} color="#00e5c4" />
          </div>
          <div className="card-value" style={{ color: '#00e5c4' }}>
            <AnimatedNumber value={stats.spending.totalAllOutOfPocket} format={formatINR} />
          </div>
          <div className="card-sub">
            Tickets {formatINR(stats.spending.totalIndividualTicketSpend)} &middot; F&amp;B {formatINR(stats.spending.totalFbSpend)} &middot; Travel {formatINR(stats.spending.totalTravelSpend)}
          </div>
        </div>

        <div className="card">
          <div className="card-kicker">
            <span>Visits &amp; Unique Films</span>
            <Film size={15} color="#ff4d6d" />
          </div>
          <div className="card-value">
            <AnimatedNumber value={stats.totalVisits} /> <span style={{ fontSize: 16, color: '#9da1b4', fontWeight: 600 }}>visits / <AnimatedNumber value={stats.uniqueMoviesCount} /> unique</span>
          </div>
          <div className="card-sub">
            H1: {stats.h1Visits} &middot; H2: {stats.h2Visits} &middot; Repeats: {stats.repeatWatchTitlesCount} titles ({stats.extraRepeatVisitsCount} extra)
          </div>
        </div>

        <div className="card">
          <div className="card-kicker">
            <span>Places &amp; Time in Theaters</span>
            <Clock size={15} color="#a77bff" />
          </div>
          <div className="card-value">
            <AnimatedNumber value={stats.theatersRanked.length} /> <span style={{ fontSize: 16, color: '#9da1b4', fontWeight: 600 }}>venues</span>
          </div>
          <div className="card-sub">
            {stats.timeSpent.loggedRuntimeCount > 0
              ? `Logged: ${formatMinutes(stats.timeSpent.loggedRuntimeMins)} (${stats.timeSpent.loggedRuntimeCount}/${stats.totalVisits} films)`
              : `No per-film runtimes logged yet`}
            {' '}&middot; Est. total: <strong style={{ color: '#fff' }}><AnimatedNumber value={stats.timeSpent.estimatedTotalMins} format={formatMinutes} /></strong>
          </div>
        </div>
      </div>

      {/* 12-Month Pulse + Time Spent Calculator */}
      <div className="two-col">
        <div className="card">
          <div className="section-header">
            <div>
              <h2 className="section-title">12-Month Cinema Pulse</h2>
              <div className="card-sub" style={{ marginTop: 2 }}>
                Peak: <strong style={{ color: '#00e5c4' }}>{peakLabel}</strong> &middot; H2 accounts for {stats.totalVisits ? ((stats.h2Visits / stats.totalVisits) * 100).toFixed(1) : '0.0'}% of visits
              </div>
            </div>
            <div className="nav-tabs" style={{ padding: 3 }}>
              <button
                type="button"
                className={`tab-btn ${pulseMode === 'visits' ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setPulseMode('visits')}
              >
                Visits
              </button>
              <button
                type="button"
                className={`tab-btn ${pulseMode === 'spend' ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setPulseMode('spend')}
              >
                Ticket Spend
              </button>
            </div>
          </div>

          <div className="month-bars">
            {stats.monthly.map((m) => {
              const val = pulseMode === 'visits' ? m.visits : m.individualSpend;
              const maxVal = pulseMode === 'visits' ? stats.maxMonthlyVisits : maxSpend;
              const pct = maxVal > 0 ? Math.max(val > 0 ? 8 : 2, (val / maxVal) * 100) : 2;
              const isPeak = val > 0 && val === maxVal;
              const isSel = selectedMonthIdx === m.monthIndex;
              return (
                <button
                  type="button"
                  className="month-col"
                  key={m.short}
                  onClick={() => setSelectedMonthIdx(isSel ? null : m.monthIndex)}
                  style={{ background: isSel ? 'rgba(245,196,81,0.1)' : 'transparent', border: isSel ? '1px solid rgba(245,196,81,0.38)' : '1px solid transparent', borderRadius: 10, padding: '4px 2px', cursor: 'pointer' }}
                  title={`Click to inspect ${m.full}`}
                >
                  <div className="month-val" style={{ color: val === 0 ? '#65697b' : isPeak ? '#00e5c4' : '#ffe082' }}>
                    {pulseMode === 'visits' ? m.visits : val > 0 ? `₹${Math.round(val)}` : '0'}
                  </div>
                  <div className="month-bar-track">
                    <div
                      className={`month-bar ${val === 0 ? 'empty' : ''} ${isPeak ? 'peak' : ''}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <div className="month-lbl" style={{ color: isSel ? '#ffe082' : isPeak ? '#00e5c4' : undefined }}>{m.short}</div>
                </button>
              );
            })}
          </div>
          {selectedMonthIdx !== null && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13, color: '#ffe082' }}>
                  {stats.monthly[selectedMonthIdx].full} ({selectedMonthVisits.length} visits &middot; {formatINR(stats.monthly[selectedMonthIdx].individualSpend)})
                </strong>
                <button type="button" className="btn" style={{ padding: '3px 8px', fontSize: 11 }} onClick={() => setSelectedMonthIdx(null)}>Clear</button>
              </div>
              {selectedMonthVisits.length === 0 ? (
                <div className="card-sub">No theater visits in {stats.monthly[selectedMonthIdx].full}.</div>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {selectedMonthVisits.map((v) => (
                    <span className="badge" key={v.id}>
                      {formatDateShort(v.show_date).slice(0, 6)} &middot; {v.movie_title} ({formatINR(Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1)))})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Time Spent + Cost Extremes */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div className="section-header" style={{ marginBottom: 10 }}>
              <h2 className="section-title">Theater Time Tracker</h2>
              <span className="badge gold">{stats.timeSpent.loggedRuntimeCount} / {stats.totalVisits} runtimes logged</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div className="card-kicker">Logged Exact Time</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{formatMinutes(stats.timeSpent.loggedRuntimeMins)}</div>
              </div>
              <div style={{ padding: 12, borderRadius: 12, background: 'rgba(0,229,196,0.07)', border: '1px solid rgba(0,229,196,0.22)' }}>
                <div className="card-kicker">Est. Total Time</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#00e5c4' }}>{formatMinutes(stats.timeSpent.estimatedTotalMins)}</div>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#9da1b4', marginBottom: 4 }}>
                <span>Assumed avg runtime for unlogged films</span>
                <strong style={{ color: '#fff' }}>{assumedAvgMins} mins</strong>
              </div>
              <input
                type="range"
                min="100"
                max="190"
                step="5"
                value={assumedAvgMins}
                onChange={(e) => setAssumedAvgMins(Number(e.target.value))}
                style={{ width: '100%', accentColor: '#f5c451' }}
              />
              <div className="card-sub">Edit any film in the Logbook to enter its exact runtime in minutes.</div>
            </div>
          </div>

          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 14 }}>
            <div className="card-kicker" style={{ marginBottom: 8 }}>Ticket Cost Extremes (Per Person)</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <div style={{ fontSize: 11, color: '#00e5c4', fontWeight: 700 }}>BEST VALUE</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  {stats.spending.lowestSpendVisit ? formatINR(stats.spending.lowestSpendVisit.perPerson) : '—'}
                </div>
                <div className="card-sub" style={{ marginTop: 2 }}>
                  {stats.spending.lowestSpendVisit?.visit.movie_title || '—'}
                </div>
              </div>
              <div>
                <div style={{ fontSize: 11, color: '#ff4d6d', fontWeight: 700 }}>PRICIEST TICKET</div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>
                  {stats.spending.highestSpendVisit ? formatINR(stats.spending.highestSpendVisit.perPerson) : '—'}
                </div>
                <div className="card-sub" style={{ marginTop: 2 }}>
                  {stats.spending.highestSpendVisit?.visit.movie_title || '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Platform Breakdown & Movie Habits */}
      <div className="equal-two-col">
        <div className="card">
          <div className="section-header">
            <h2 className="section-title">Costing by Booking Platform</h2>
            <span className="badge">{stats.spending.totalTicketsBooked} total tickets booked</span>
          </div>
          <div style={{ display: 'flex', gap: 22, alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Interactive SVG Donut Chart */}
            <svg width="136" height="136" viewBox="0 0 136 136" style={{ flexShrink: 0 }}>
              {(() => {
                const r = 52;
                const circ = 2 * Math.PI * r;
                let offset = 0;
                return stats.platforms.map((p, idx) => {
                  const share = stats.totalVisits ? p.visits / stats.totalVisits : 0;
                  const len = share * circ;
                  const dashOffset = -offset;
                  offset += len;
                  const active = hoveredPlatform === p.name;
                  return (
                    <circle
                      key={p.name}
                      cx="68"
                      cy="68"
                      r={r}
                      fill="none"
                      stroke={RING_COLORS[idx % RING_COLORS.length]}
                      strokeWidth={active ? 20 : 15}
                      strokeDasharray={`${len} ${circ}`}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 68 68)"
                      style={{ cursor: 'pointer', transition: 'stroke-width 0.18s ease, stroke-dasharray 0.55s ease' }}
                      onMouseEnter={() => setHoveredPlatform(p.name)}
                      onMouseLeave={() => setHoveredPlatform(null)}
                    />
                  );
                });
              })()}
              <text x="68" y="64" textAnchor="middle" fill="#fff" fontSize="18" fontWeight="800">
                {hoveredPlatform
                  ? stats.platforms.find((p) => p.name === hoveredPlatform)?.visits
                  : stats.totalVisits}
              </text>
              <text x="68" y="82" textAnchor="middle" fill="#9da1b4" fontSize="10" fontWeight="700">
                {hoveredPlatform ? hoveredPlatform.slice(0, 12) : 'VISITS'}
              </text>
            </svg>

            <div style={{ flex: 1, minWidth: 210 }}>
              {stats.platforms.map((p, idx) => {
                const pct = stats.totalVisits ? (p.visits / stats.totalVisits) * 100 : 0;
                const fillClass = idx === 1 ? 'teal' : idx >= 2 ? 'violet' : '';
                return (
                  <div
                    className="progress-row"
                    key={p.name}
                    onMouseEnter={() => setHoveredPlatform(p.name)}
                    onMouseLeave={() => setHoveredPlatform(null)}
                    style={{ opacity: hoveredPlatform && hoveredPlatform !== p.name ? 0.55 : 1, transition: 'opacity 0.18s ease', cursor: 'pointer' }}
                  >
                    <div className="progress-meta">
                      <strong>{p.name}</strong>
                      <span>
                        {p.visits} ({pct.toFixed(1)}%) &middot; <strong style={{ color: '#ffe082' }}>{formatINR(p.individualSpend)}</strong>
                      </span>
                    </div>
                    <div className="track">
                      <div className={`fill ${fillClass}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="section-header">
            <h2 className="section-title">Habits &amp; Format Flex</h2>
            <span className="badge gold">Top: {stats.mostVisitedTheater ? `${stats.mostVisitedTheater.visits} visits` : '—'}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.035)' }}>
              <div className="card-kicker"><Moon size={13} /> Late Night (&ge;10 PM)</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{stats.lateNightPct.toFixed(1)}%</div>
              <div className="card-sub">{stats.lateNightExactCount} exact{stats.untimestampedNightCount ? ` (+${stats.untimestampedNightCount} Night)` : ''}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.035)' }}>
              <div className="card-kicker"><Flame size={13} /> Longest Streak</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{stats.longestStreak.length} days</div>
              <div className="card-sub">
                {stats.longestStreak.length >= 2
                  ? `${formatDateShort(stats.longestStreak[0])} – ${formatDateShort(stats.longestStreak[stats.longestStreak.length - 1])}`
                  : 'Single days'}
              </div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.035)' }}>
              <div className="card-kicker"><Users size={13} /> Group vs Solo</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{stats.groupCount} / {stats.soloCount}</div>
              <div className="card-sub">{stats.groupPct.toFixed(1)}% Group &middot; {stats.soloPct.toFixed(1)}% Solo</div>
            </div>
            <div style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.035)' }}>
              <div className="card-kicker"><MapPin size={13} /> Premium Formats</div>
              <div style={{ fontSize: 15, fontWeight: 700, marginTop: 6, lineHeight: 1.45 }}>
                IMAX {stats.formats.imax} &middot; Dolby {stats.formats.dolbyCinema} &middot; 4DX {stats.formats.fourDx} &middot; Atmos {stats.formats.laserAtmos} &middot; S1 {stats.formats.screen1}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top 5 Places Preview */}
      <div className="card">
        <div className="section-header">
          <div>
            <h2 className="section-title">Top Places Visited</h2>
            <div className="card-sub">Click any venue to inspect its history in the Logbook, or switch to Places &amp; Formats for the full breakdown.</div>
          </div>
          <button type="button" className="btn gold" onClick={onOpenAdd}>+ Log New Visit</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          {stats.topFiveTheaters.map((t, idx) => (
            <button
              key={t.name}
              type="button"
              onClick={() => onSelectTheater(t.name)}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 14,
                padding: 14,
                color: '#fff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="badge gold">#{idx + 1} &middot; {t.city}</span>
                <strong style={{ fontSize: 20, color: '#ffe082' }}>{t.visits} visits</strong>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, marginTop: 8, lineHeight: 1.35 }}>{t.name}</div>
              <div className="card-sub" style={{ marginTop: 6 }}>
                Your spend: {formatINR(t.individualSpend)} &middot; Avg {formatINR(t.avgPerPerson)}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
