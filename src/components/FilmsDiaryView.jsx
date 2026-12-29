import { useMemo, useState } from 'react';
import { Calendar, Clock, Film, Grid, List, MapPin, Moon, Plus, Repeat, Sparkles, Star, Ticket, User } from 'lucide-react';
import { formatDateShort, formatINR, formatMinutes, parseHour24 } from '../utils/analytics';
import { getPosterForVisit } from '../data/posters';

const PALETTES = [
  'linear-gradient(155deg, #2a1810 0%, #100c14 62%, #3a1a22 100%)',
  'linear-gradient(155deg, #0d2629 0%, #090d14 62%, #1e1836 100%)',
  'linear-gradient(155deg, #261f0b 0%, #0c0d12 62%, #1a2420 100%)',
];

function hashPalette(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export default function FilmsDiaryView({ visits, stats, onOpenAdd, onEditVisit, onQuickSave }) {
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'diary'
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'cost_desc' | 'cost_asc' | 'rewatches' | 'rating'
  const [quickTag, setQuickTag] = useState('ALL'); // 'ALL' | 'REWATCH' | 'PREMIUM' | 'LATE' | 'SOLO' | 'RERELEASE'
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [selectedTitle, setSelectedTitle] = useState(null);

  function matchesQuickTag(v) {
    if (quickTag === 'ALL') return true;
    if (quickTag === 'PREMIUM') return /IMAX|DOLBY CINEMA|4DX/i.test(v.screen_format || '');
    if (quickTag === 'LATE') {
      const hr = v.hour_24 ?? parseHour24(v.show_time);
      return hr !== null && hr >= 22;
    }
    if (quickTag === 'SOLO') return (v.group_type || 'Group') === 'Solo';
    if (quickTag === 'RERELEASE') return Boolean(v.re_release_year);
    return true;
  }

  // Group visits by unique film title for the Letterboxd-style film wall
  const groupedFilms = useMemo(() => {
    const map = new Map();
    const q = search.trim().toLowerCase();

    for (const v of visits) {
      if (platformFilter !== 'ALL' && v.platform !== platformFilter) continue;
      if (quickTag !== 'REWATCH' && !matchesQuickTag(v)) continue;
      if (
        q &&
        !v.movie_title.toLowerCase().includes(q) &&
        !v.theater_name.toLowerCase().includes(q) &&
        !(v.screen_format || '').toLowerCase().includes(q) &&
        !(v.city || '').toLowerCase().includes(q)
      ) {
        continue;
      }

      if (!map.has(v.movie_title)) {
        map.set(v.movie_title, {
          title: v.movie_title,
          visits: [],
          totalIndividualSpend: 0,
          latestDate: v.show_date,
          poster: null,
          rating: 0,
          reReleaseYear: v.re_release_year || null,
          language: v.language || '',
        });
      }
      const entry = map.get(v.movie_title);
      entry.visits.push(v);
      entry.totalIndividualSpend += Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1));
      if (v.show_date > entry.latestDate) entry.latestDate = v.show_date;
      if (!entry.poster) entry.poster = getPosterForVisit(v);
      if (v.rating && v.rating > entry.rating) entry.rating = v.rating;
      if (v.re_release_year) entry.reReleaseYear = v.re_release_year;
    }

    let list = Array.from(map.values());
    if (quickTag === 'REWATCH') list = list.filter((f) => f.visits.length >= 2);

    if (sortBy === 'recent') list.sort((a, b) => b.latestDate.localeCompare(a.latestDate));
    else if (sortBy === 'cost_desc') list.sort((a, b) => b.totalIndividualSpend - a.totalIndividualSpend);
    else if (sortBy === 'cost_asc') list.sort((a, b) => a.totalIndividualSpend - b.totalIndividualSpend);
    else if (sortBy === 'rewatches') list.sort((a, b) => b.visits.length - a.visits.length || b.latestDate.localeCompare(a.latestDate));
    else if (sortBy === 'rating') list.sort((a, b) => b.rating - a.rating || b.latestDate.localeCompare(a.latestDate));
    return list;
  }, [visits, search, platformFilter, sortBy, quickTag]);

  const diaryRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const repeatTitles = new Set(stats.repeatWatches.map((r) => r.title));
    return [...visits]
      .sort((a, b) => b.show_date.localeCompare(a.show_date))
      .filter((v) => {
        if (platformFilter !== 'ALL' && v.platform !== platformFilter) return false;
        if (quickTag === 'REWATCH' && !repeatTitles.has(v.movie_title)) return false;
        if (quickTag !== 'REWATCH' && !matchesQuickTag(v)) return false;
        if (!q) return true;
        return (
          v.movie_title.toLowerCase().includes(q) ||
          v.theater_name.toLowerCase().includes(q) ||
          (v.screen_format || '').toLowerCase().includes(q)
        );
      });
  }, [visits, search, platformFilter, quickTag, stats.repeatWatches]);

  const selectedFilm = useMemo(() => {
    if (!selectedTitle) return null;
    const matching = visits.filter((v) => v.movie_title === selectedTitle).sort((a, b) => a.show_date.localeCompare(b.show_date));
    if (!matching.length) return null;
    const totalIndividualSpend = matching.reduce(
      (sum, v) => sum + Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1)),
      0
    );
    return {
      title: selectedTitle,
      visits: matching,
      totalIndividualSpend,
      poster: getPosterForVisit(matching[0]),
      reReleaseYear: matching.find((m) => m.re_release_year)?.re_release_year || null,
      rating: Math.max(...matching.map((m) => Number(m.rating || 0))),
    };
  }, [selectedTitle, visits]);

  function handleRateVisit(visit, stars) {
    if (!onQuickSave) return;
    const nextRating = Number(visit.rating || 0) === stars ? 0 : stars;
    onQuickSave({ ...visit, rating: nextRating });
  }

  return (
    <div>
      {/* Letterboxd-style Hero Banner */}
      <div className="card gold-border" style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 24, fontWeight: 900, letterSpacing: '-0.02em' }}>Watched Filmography</h2>
              <span className="badge gold">{stats.uniqueMoviesCount} Unique Films</span>
              <span className="badge teal">{stats.totalVisits} Theater Visits</span>
            </div>
            <div className="card-sub" style={{ marginTop: 6, fontSize: 13.5 }}>
              Ticket Cost: <strong style={{ color: '#ffe082' }}>{formatINR(stats.spending.totalIndividualTicketSpend)}</strong> &middot;
              Places Visited: <strong style={{ color: '#fff' }}>{stats.theatersRanked.length} theaters</strong> &middot;
              Est. Time: <strong style={{ color: '#00e5c4' }}>{formatMinutes(stats.timeSpent.estimatedTotalMins)}</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="nav-tabs" style={{ padding: 3 }}>
              <button type="button" className={`tab-btn ${viewMode === 'grid' ? 'active' : ''}`} style={{ padding: '6px 12px' }} onClick={() => setViewMode('grid')}>
                <Grid size={14} /> Poster Wall
              </button>
              <button type="button" className={`tab-btn ${viewMode === 'diary' ? 'active' : ''}`} style={{ padding: '6px 12px' }} onClick={() => setViewMode('diary')}>
                <List size={14} /> Diary Timeline
              </button>
            </div>
            <button type="button" className="btn gold" onClick={onOpenAdd}><Plus size={14} /> Log Film</button>
          </div>
        </div>

        {/* Mini-stats strip */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 16, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
          <div><div className="card-kicker">Top Venue</div><div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 3 }}>{stats.mostVisitedTheater?.name.split(',')[0] || '—'} ({stats.mostVisitedTheater?.visits || 0}&times;)</div></div>
          <div><div className="card-kicker">Peak Month</div><div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 3, color: '#00e5c4' }}>{stats.peakMonths.map((m) => m.full).join(', ') || '—'} ({stats.maxMonthlyVisits})</div></div>
          <div><div className="card-kicker">Avg Ticket</div><div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 3, color: '#ffe082' }}>{formatINR(stats.spending.avgIndividualPrice)}</div></div>
          <div><div className="card-kicker">Late Night (&ge;10PM)</div><div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 3 }}>{stats.lateNightExactCount} shows ({stats.lateNightPct.toFixed(0)}%)</div></div>
        </div>
      </div>

      {/* Quick Filter Chips */}
      <div className="quick-chips">
        {[
          { id: 'ALL', label: `All (${stats.uniqueMoviesCount})`, icon: Film },
          { id: 'REWATCH', label: `Rewatches (${stats.repeatWatches.length})`, icon: Repeat },
          { id: 'PREMIUM', label: 'IMAX / Dolby / 4DX', icon: Sparkles },
          { id: 'LATE', label: 'Late Night (10PM+)', icon: Moon },
          { id: 'SOLO', label: `Solo (${stats.soloCount})`, icon: User },
          { id: 'RERELEASE', label: `Re-Releases (${stats.reReleases.length})`, icon: Ticket },
        ].map((chip) => {
          const Icon = chip.icon;
          return (
            <button
              key={chip.id}
              type="button"
              className={`chip-btn ${quickTag === chip.id ? 'active' : ''}`}
              onClick={() => setQuickTag(chip.id)}
            >
              <Icon size={13} /> {chip.label}
            </button>
          );
        })}
      </div>

      {/* Search & Dropdowns */}
      <div className="filter-bar">
        <input
          type="text"
          className="input-ctrl"
          style={{ flex: '1 1 240px' }}
          placeholder="Search films, theaters, cities, formats..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select-pill" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)}>
          <option value="ALL">All Platforms</option>
          <option value="BookMyShow">BookMyShow</option>
          <option value="District">District</option>
          <option value="Box Office / Manual">Box Office / Manual</option>
          <option value="Friends / Box Office">Friends / Box Office</option>
        </select>
        {viewMode === 'grid' && (
          <select className="select-pill" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="recent">Sort: Most Recent</option>
            <option value="cost_desc">Sort: Highest Cost</option>
            <option value="cost_asc">Sort: Lowest Cost</option>
            <option value="rewatches">Sort: Rewatches First</option>
            <option value="rating">Sort: Highest Rated</option>
          </select>
        )}
      </div>

      {/* Poster Wall Mode */}
      {viewMode === 'grid' ? (
        <div className="lb-grid">
          {groupedFilms.map((film, idx) => {
            const latest = film.visits[film.visits.length - 1];
            const hasPremium = /IMAX|DOLBY CINEMA|4DX/i.test(film.visits.map((x) => x.screen_format).join(' '));
            return (
              <div
                key={film.title}
                className="lb-card"
                style={{ animationDelay: `${Math.min(idx, 18) * 28}ms` }}
                onClick={() => setSelectedTitle(film.title)}
                onMouseMove={(e) => {
                  const wrap = e.currentTarget.querySelector('.lb-poster-wrap');
                  if (!wrap) return;
                  const rect = wrap.getBoundingClientRect();
                  const px = (e.clientX - rect.left) / rect.width;
                  const py = (e.clientY - rect.top) / rect.height;
                  const rx = (0.5 - py) * 10;
                  const ry = (px - 0.5) * 12;
                  wrap.style.transform = `translateY(-5px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
                  wrap.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
                  wrap.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
                }}
                onMouseLeave={(e) => {
                  const wrap = e.currentTarget.querySelector('.lb-poster-wrap');
                  if (wrap) wrap.style.transform = '';
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedTitle(film.title); } }}
              >
                <div className="lb-poster-wrap" style={{ background: film.poster ? '#12131d' : hashPalette(film.title) }}>
                  <div className="lb-glare" />
                  {film.poster ? (
                    <img src={film.poster} alt={`${film.title} poster`} className="lb-poster-img" loading="lazy" />
                  ) : (
                    <div className="lb-typographic-poster">
                      <span className="lb-tp-badge">{film.reReleaseYear || latest.show_date.slice(0, 4)} &middot; {film.language || 'THEATRICAL'}</span>
                      <div className="lb-tp-title">{film.title}</div>
                      <div className="lb-tp-footer">
                        <span>{latest.screen_format}</span>
                        <span>{formatDateShort(film.latestDate).slice(0, 6)}</span>
                      </div>
                    </div>
                  )}

                  <div className="lb-overlay-top" style={{ zIndex: 3 }}>
                    {film.visits.length > 1 && (
                      <span className="badge gold" style={{ fontSize: 10, padding: '3px 7px' }}>
                        <Repeat size={10} /> {film.visits.length}&times;
                      </span>
                    )}
                    {film.reReleaseYear && (
                      <span className="badge coral" style={{ fontSize: 10, padding: '3px 7px' }}>
                        {film.reReleaseYear}
                      </span>
                    )}
                    {hasPremium && (
                      <span className="badge teal" style={{ fontSize: 10, padding: '3px 7px' }}>
                        {film.visits.some((x) => /DOLBY CINEMA/i.test(x.screen_format))
                          ? 'Dolby'
                          : film.visits.some((x) => /4DX/i.test(x.screen_format))
                          ? '4DX'
                          : 'IMAX'}
                      </span>
                    )}
                  </div>

                  <div className="lb-bottom-strip">
                    <span>{formatDateShort(film.latestDate).slice(0, 6)}</span>
                    <span style={{ color: '#ffe082' }}>{formatINR(film.totalIndividualSpend)}</span>
                  </div>

                  <div className="lb-hover-meta">
                    <div style={{ fontWeight: 800, fontSize: 13.5 }}>{film.title}</div>
                    <div style={{ fontSize: 11, color: '#d0d3e2', marginTop: 4 }}>{latest.theater_name}</div>
                    <div style={{ fontSize: 11, color: '#00e5c4', marginTop: 4 }}>{latest.screen_format}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 11.5, fontWeight: 700, color: '#ffe082' }}>
                      <span>{formatDateShort(film.latestDate)}</span>
                      <span>Click for details</span>
                    </div>
                  </div>
                </div>

                <div className="lb-caption">
                  <div className="lb-caption-title" title={film.title}>{film.title}</div>
                  <div className="lb-caption-sub">
                    <span>{formatINR(film.totalIndividualSpend)}</span>
                    <span>
                      {film.rating > 0 ? (
                        <span style={{ color: '#f5c451' }}>{'★'.repeat(film.rating)}</span>
                      ) : (
                        latest.platform === 'BookMyShow' ? 'BMS' : latest.platform === 'District' ? 'District' : 'Offline'
                      )}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrap" style={{ border: 'none' }}>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Watched</th>
                  <th>Film</th>
                  <th>Theater &amp; Format</th>
                  <th>Platform</th>
                  <th>Your Cost</th>
                  <th>Rating / Notes</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {diaryRows.map((v) => {
                  const poster = getPosterForVisit(v);
                  const pp = Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1));
                  return (
                    <tr key={v.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <strong>{formatDateShort(v.show_date)}</strong>
                        <div className="card-sub">{v.show_time}</div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {poster ? (
                            <img src={poster} alt="" style={{ width: 32, height: 48, objectFit: 'cover', borderRadius: 5, flexShrink: 0 }} />
                          ) : (
                            <div style={{ width: 32, height: 48, borderRadius: 5, background: hashPalette(v.movie_title), display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 800, color: '#ffe082', flexShrink: 0 }}>
                              <Film size={13} />
                            </div>
                          )}
                          <div>
                            <strong>{v.movie_title}</strong>
                            <div className="card-sub">{v.group_type || 'Group'} &middot; {v.ticket_count} tix</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div>{v.theater_name}</div>
                        <div className="card-sub">{v.screen_format}</div>
                      </td>
                      <td><span className="badge">{v.platform}</span></td>
                      <td><strong style={{ color: '#ffe082' }}>{formatINR(pp)}</strong></td>
                      <td>
                        <div className="star-picker">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <button
                              key={s}
                              type="button"
                              className={`star-btn ${Number(v.rating || 0) >= s ? 'filled' : ''}`}
                              style={{ fontSize: 15 }}
                              onClick={() => handleRateVisit(v, s)}
                              title={`Rate ${s} star${s > 1 ? 's' : ''}`}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                        {v.notes && <div className="card-sub">{v.notes}</div>}
                      </td>
                      <td>
                        <button type="button" className="btn" style={{ padding: '5px 10px', fontSize: 12 }} onClick={() => onEditVisit(v)}>
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Film Detail Modal with Live Star Rating */}
      {selectedFilm && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setSelectedTitle(null); }}>
          <div className="modal-card" style={{ maxWidth: 700 }}>
            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
              <div className="lb-poster-wrap" style={{ width: 165, height: 245, flexShrink: 0, borderRadius: 14, background: selectedFilm.poster ? '#12131d' : hashPalette(selectedFilm.title) }}>
                {selectedFilm.poster ? (
                  <img src={selectedFilm.poster} alt={selectedFilm.title} className="lb-poster-img" />
                ) : (
                  <div className="lb-typographic-poster">
                    <div className="lb-tp-title" style={{ fontSize: 15 }}>{selectedFilm.title}</div>
                  </div>
                )}
              </div>

              <div style={{ flex: 1, minWidth: 250 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{selectedFilm.title}</h2>
                  <button type="button" className="btn" onClick={() => setSelectedTitle(null)}>Close</button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <span className="badge gold">{selectedFilm.visits.length} Visit{selectedFilm.visits.length > 1 ? 's' : ''}</span>
                  <span className="badge teal">Your Ticket Total: {formatINR(selectedFilm.totalIndividualSpend)}</span>
                  {selectedFilm.reReleaseYear && <span className="badge coral">Original Year: {selectedFilm.reReleaseYear}</span>}
                </div>

                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {selectedFilm.visits.map((v) => {
                    const pp = Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1));
                    return (
                      <div key={v.id} style={{ padding: 12, borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong><Calendar size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />{formatDateShort(v.show_date)} &middot; {v.show_time}</strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div className="star-picker" title="Click to rate in DB">
                              {[1, 2, 3, 4, 5].map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  className={`star-btn ${Number(v.rating || 0) >= s ? 'filled' : ''}`}
                                  onClick={() => handleRateVisit(v, s)}
                                >
                                  ★
                                </button>
                              ))}
                            </div>
                            <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => { setSelectedTitle(null); onEditVisit(v); }}>
                              Edit Details
                            </button>
                          </div>
                        </div>
                        <div className="card-sub" style={{ marginTop: 5 }}>
                          <MapPin size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />{v.theater_name} ({v.screen_format})
                        </div>
                        <div className="card-sub" style={{ marginTop: 4 }}>
                          Platform: <strong style={{ color: '#fff' }}>{v.platform}</strong> &middot; Your Share: <strong style={{ color: '#ffe082' }}>{formatINR(pp)}</strong>
                          {v.runtime_mins ? <> &middot; <Clock size={11} style={{ verticalAlign: '-1px' }} /> {v.runtime_mins}m</> : null}
                          {v.rating ? <> &middot; <Star size={11} style={{ verticalAlign: '-1px', color: '#f5c451' }} /> {v.rating}/5</> : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
