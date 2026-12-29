import { useMemo, useState } from 'react';
import { Calendar, Clock, Film, Grid, List, MapPin, Plus, QrCode, Repeat, Star } from 'lucide-react';
import { formatDateShort, formatINR, formatMinutes, parseHour24 } from '../utils/analytics';
import { getPosterForVisit } from '../data/posters';

const PALETTES = [
  'linear-gradient(155deg, #221a16 0%, #14151a 100%)',
  'linear-gradient(155deg, #162022 0%, #14151a 100%)',
  'linear-gradient(155deg, #211d14 0%, #14151a 100%)',
];

function hashPalette(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export default function FilmsDiaryView({ visits, stats, onOpenAdd, onOpenSync, onEditVisit, onQuickSave }) {
  const [viewMode, setViewMode] = useState('grid');
  const [sortBy, setSortBy] = useState('recent');
  const [quickTag, setQuickTag] = useState('ALL');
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
      {/* Clean MUBI / Letterboxd Editorial Header */}
      <div className="editorial-header">
        <div>
          <h2 className="editorial-title">Watched Filmography</h2>
          <div className="editorial-stats">
            <span><strong>{stats.uniqueMoviesCount}</strong> films</span>
            <span><strong>{stats.totalVisits}</strong> theater visits</span>
            <span><strong>{formatINR(stats.spending.totalIndividualTicketSpend)}</strong> spent (avg {formatINR(stats.spending.avgIndividualPrice)})</span>
            <span><strong>{stats.theatersRanked.length}</strong> venues</span>
            <span><strong>{formatMinutes(stats.timeSpent.estimatedTotalMins)}</strong> in dark rooms</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="nav-tabs">
            <button type="button" className={`tab-btn ${viewMode === 'grid' ? 'active' : ''}`} onClick={() => setViewMode('grid')}>
              <Grid size={13} /> Posters
            </button>
            <button type="button" className={`tab-btn ${viewMode === 'diary' ? 'active' : ''}`} onClick={() => setViewMode('diary')}>
              <List size={13} /> Diary
            </button>
          </div>
          <button type="button" className="btn" onClick={onOpenSync}><QrCode size={14} /> Sync Tickets</button>
          <button type="button" className="btn gold" onClick={onOpenAdd}><Plus size={14} /> Log Film</button>
        </div>
      </div>

      {/* Minimal Filter Chips & Search */}
      <div className="quick-chips">
        {[
          { id: 'ALL', label: `All (${stats.uniqueMoviesCount})` },
          { id: 'REWATCH', label: `Rewatches (${stats.repeatWatches.length})` },
          { id: 'PREMIUM', label: 'IMAX / Dolby / 4DX' },
          { id: 'LATE', label: 'Late Night 10PM+' },
          { id: 'SOLO', label: `Solo (${stats.soloCount})` },
          { id: 'RERELEASE', label: `Re-Releases (${stats.reReleases.length})` },
        ].map((chip) => (
          <button
            key={chip.id}
            type="button"
            className={`chip-btn ${quickTag === chip.id ? 'active' : ''}`}
            onClick={() => setQuickTag(chip.id)}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="filter-bar">
        <input
          type="text"
          className="input-ctrl"
          style={{ flex: '1 1 240px' }}
          placeholder="Filter by title, theater, city, format..."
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
            <option value="recent">Most Recent</option>
            <option value="cost_desc">Highest Cost</option>
            <option value="cost_asc">Lowest Cost</option>
            <option value="rewatches">Rewatches First</option>
            <option value="rating">Highest Rated</option>
          </select>
        )}
      </div>

      {/* Clean Poster Wall (Zero badge clutter on top of poster art) */}
      {groupedFilms.length === 0 && visits.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '54px 24px' }}>
          <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>Your cinema diary is empty</h3>
          <p className="card-sub" style={{ maxWidth: 420, margin: '0 auto 18px' }}>
            Every account has its own private film log, ticket spend, venues, and Theater Wrapped. Add your first movie visit to get started.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn gold" onClick={onOpenSync}><QrCode size={14} /> Sync Gmail / Upload QR</button>
            <button type="button" className="btn" onClick={onOpenAdd}><Plus size={14} /> Log Manually</button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="lb-grid">
          {groupedFilms.map((film) => {
            const latest = film.visits[film.visits.length - 1];
            return (
              <div
                key={film.title}
                className="lb-card"
                onClick={() => setSelectedTitle(film.title)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedTitle(film.title); } }}
              >
                <div className="lb-poster-wrap" style={{ background: film.poster ? '#181a20' : hashPalette(film.title) }}>
                  {film.poster ? (
                    <img src={film.poster} alt={`${film.title} poster`} className="lb-poster-img" loading="lazy" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="lb-typographic-poster">
                      <span className="lb-tp-badge">{film.reReleaseYear || latest.show_date.slice(0, 4)}</span>
                      <div className="lb-tp-title">{film.title}</div>
                      <div className="lb-tp-footer">
                        <span>{latest.screen_format}</span>
                        <span>{formatDateShort(film.latestDate).slice(0, 6)}</span>
                      </div>
                    </div>
                  )}

                  <div className="lb-hover-meta">
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{film.title}</div>
                    <div style={{ fontSize: 11.5, color: '#a8acb8', marginTop: 4 }}>{latest.theater_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 3 }}>{latest.screen_format}</div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11.5, color: '#f2f2f3' }}>
                      <span>{formatDateShort(film.latestDate)}</span>
                      <span>{formatINR(film.totalIndividualSpend)}</span>
                    </div>
                  </div>
                </div>

                <div className="lb-caption">
                  <div className="lb-caption-title" title={film.title}>{film.title}</div>
                  <div className="lb-caption-sub">
                    <span>
                      {formatDateShort(film.latestDate).slice(0, 6)} &middot; {formatINR(film.totalIndividualSpend)}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {film.visits.length > 1 && <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{film.visits.length}&times;</span>}
                      {film.rating > 0 && <span style={{ color: 'var(--accent)' }}>{'★'.repeat(film.rating)}</span>}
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
                  <th>Date</th>
                  <th>Film</th>
                  <th>Theater &amp; Format</th>
                  <th>Platform</th>
                  <th>Your Cost</th>
                  <th>Rating</th>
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
                            <img src={poster} alt="" style={{ width: 30, height: 45, objectFit: 'cover', borderRadius: 4, flexShrink: 0 }} />
                          ) : (
                            <div style={{ width: 30, height: 45, borderRadius: 4, background: '#1c1f26', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                              <Film size={12} color="#8f939e" />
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
                      <td style={{ color: 'var(--muted)' }}>{v.platform}</td>
                      <td style={{ fontFamily: 'var(--mono)', fontSize: 12.5 }}>{formatINR(pp)}</td>
                      <td>
                        <div className="star-picker">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <button
                              key={s}
                              type="button"
                              className={`star-btn ${Number(v.rating || 0) >= s ? 'filled' : ''}`}
                              style={{ fontSize: 14 }}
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
                        <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={() => onEditVisit(v)}>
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

      {/* Film Detail Modal */}
      {selectedFilm && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setSelectedTitle(null); }}>
          <div className="modal-card" style={{ maxWidth: 680 }}>
            <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
              <div className="lb-poster-wrap" style={{ width: 156, height: 234, flexShrink: 0, borderRadius: 6, background: selectedFilm.poster ? '#181a20' : hashPalette(selectedFilm.title) }}>
                {selectedFilm.poster ? (
                  <img src={selectedFilm.poster} alt={selectedFilm.title} className="lb-poster-img" />
                ) : (
                  <div className="lb-typographic-poster">
                    <div className="lb-tp-title" style={{ fontSize: 15 }}>{selectedFilm.title}</div>
                  </div>
                )}
              </div>

              <div style={{ flex: 1, minWidth: 240 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <h2 style={{ margin: 0, fontFamily: 'var(--sans)', fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>{selectedFilm.title}</h2>
                  <button type="button" className="btn" onClick={() => setSelectedTitle(null)}>Close</button>
                </div>
                <div className="editorial-stats" style={{ marginTop: 6 }}>
                  <span><strong>{selectedFilm.visits.length}</strong> visit{selectedFilm.visits.length > 1 ? 's' : ''}</span>
                  <span><strong>{formatINR(selectedFilm.totalIndividualSpend)}</strong> your share</span>
                  {selectedFilm.reReleaseYear && <span>Original year <strong>{selectedFilm.reReleaseYear}</strong></span>}
                </div>

                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {selectedFilm.visits.map((v) => {
                    const pp = Number(v.total_ticket_amount || 0) / Math.max(1, Number(v.ticket_count || 1));
                    return (
                      <div key={v.id} style={{ padding: 12, borderRadius: 6, background: 'var(--bg)', border: '1px solid var(--border)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 600 }}><Calendar size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />{formatDateShort(v.show_date)} &middot; {v.show_time}</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div className="star-picker" title="Rate in DB">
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
                              Edit
                            </button>
                          </div>
                        </div>
                        <div className="card-sub" style={{ marginTop: 5 }}>
                          <MapPin size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />{v.theater_name} ({v.screen_format})
                        </div>
                        <div className="card-sub" style={{ marginTop: 4 }}>
                          {v.platform} &middot; <strong style={{ color: 'var(--text)' }}>{formatINR(pp)}</strong>
                          {v.runtime_mins ? <> &middot; <Clock size={11} style={{ verticalAlign: '-1px' }} /> {v.runtime_mins}m</> : null}
                          {v.rating ? <> &middot; <Star size={11} style={{ verticalAlign: '-1px', color: 'var(--accent)' }} /> {v.rating}/5</> : null}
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
