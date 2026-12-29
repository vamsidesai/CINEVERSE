import { useMemo, useState } from 'react';
import { Calendar, Clock, Film, Grid, List, MapPin, Plus, Repeat, Star } from 'lucide-react';
import { formatDateShort, formatINR, formatMinutes } from '../utils/analytics';
import { getPosterForVisit } from '../data/posters';

const PALETTES = [
  'linear-gradient(155deg, #2a1810 0%, #100c14 62%, #3a1a22 100%)',
  'linear-gradient(155deg, #0d2629 0%, #090d14 62%, #1e1836 100%)',
  'linear-gradient(155deg, #261f0b 0%, #0c0d12 62%, #1a2420 100%)',
  'linear-gradient(155deg, #23112d 0%, #0a0b12 62%, #2c1518 100%)',
  'linear-gradient(155deg, #132136 0%, #080a10 62%, #2a1e0c 100%)',
];

function hashPalette(title) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export default function FilmsDiaryView({ visits, stats, onOpenAdd, onEditVisit }) {
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'diary'
  const [sortBy, setSortBy] = useState('recent'); // 'recent' | 'cost_desc' | 'cost_asc' | 'rewatches'
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [selectedFilm, setSelectedFilm] = useState(null);

  // Group visits by unique film title for the Letterboxd-style film wall
  const groupedFilms = useMemo(() => {
    const map = new Map();
    for (const v of visits) {
      if (platformFilter !== 'ALL' && v.platform !== platformFilter) continue;
      const q = search.trim().toLowerCase();
      if (
        q &&
        !v.movie_title.toLowerCase().includes(q) &&
        !v.theater_name.toLowerCase().includes(q) &&
        !(v.screen_format || '').toLowerCase().includes(q)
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

    const list = Array.from(map.values());
    if (sortBy === 'recent') list.sort((a, b) => b.latestDate.localeCompare(a.latestDate));
    else if (sortBy === 'cost_desc') list.sort((a, b) => b.totalIndividualSpend - a.totalIndividualSpend);
    else if (sortBy === 'cost_asc') list.sort((a, b) => a.totalIndividualSpend - b.totalIndividualSpend);
    else if (sortBy === 'rewatches') list.sort((a, b) => b.visits.length - a.visits.length || b.latestDate.localeCompare(a.latestDate));
    return list;
  }, [visits, search, platformFilter, sortBy]);

  const diaryRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...visits]
      .sort((a, b) => b.show_date.localeCompare(a.show_date))
      .filter((v) => {
        if (platformFilter !== 'ALL' && v.platform !== platformFilter) return false;
        if (!q) return true;
        return (
          v.movie_title.toLowerCase().includes(q) ||
          v.theater_name.toLowerCase().includes(q) ||
          (v.screen_format || '').toLowerCase().includes(q)
        );
      });
  }, [visits, search, platformFilter]);

  return (
    <div>
      {/* Letterboxd-style Profile / Season Banner */}
      <div className="card gold-border" style={{ marginBottom: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>Watched Filmography</h2>
            <span className="badge gold">{stats.uniqueMoviesCount} Unique Films</span>
            <span className="badge teal">{stats.totalVisits} Theater Visits</span>
          </div>
          <div className="card-sub" style={{ marginTop: 6 }}>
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

      {/* Filters */}
      <div className="filter-bar">
        <input
          type="text"
          className="input-ctrl"
          style={{ flex: '1 1 240px' }}
          placeholder="Search films, theaters, formats..."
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
          </select>
        )}
      </div>

      {/* Poster Wall Mode */}
      {viewMode === 'grid' ? (
        <div className="lb-grid">
          {groupedFilms.map((film) => {
            const latest = film.visits[film.visits.length - 1];
            const hasPremium = /IMAX|DOLBY CINEMA|4DX/i.test(film.visits.map((x) => x.screen_format).join(' '));
            return (
              <div
                key={film.title}
                className="lb-card"
                onClick={() => setSelectedFilm(film)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedFilm(film); } }}
              >
                <div className="lb-poster-wrap" style={{ background: film.poster ? '#12131d' : hashPalette(film.title) }}>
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

                  {/* Top overlay badges */}
                  <div className="lb-overlay-top">
                    {film.visits.length > 1 && (
                      <span className="badge gold" style={{ fontSize: 10, padding: '3px 7px' }}>
                        <Repeat size={10} /> {film.visits.length}&times;
                      </span>
                    )}
                    {film.reReleaseYear && (
                      <span className="badge coral" style={{ fontSize: 10, padding: '3px 7px' }}>
                        {film.reReleaseYear} Re-release
                      </span>
                    )}
                    {hasPremium && (
                      <span className="badge teal" style={{ fontSize: 10, padding: '3px 7px' }}>
                        Premium
                      </span>
                    )}
                  </div>

                  {/* Hover info overlay */}
                  <div className="lb-hover-meta">
                    <div style={{ fontWeight: 800, fontSize: 13 }}>{film.title}</div>
                    <div style={{ fontSize: 11, color: '#d0d3e2', marginTop: 4 }}>
                      {latest.theater_name}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11.5, fontWeight: 700, color: '#ffe082' }}>
                      <span>{formatDateShort(film.latestDate)}</span>
                      <span>{formatINR(film.totalIndividualSpend)}</span>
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
        /* Letterboxd-style Diary Chronological Rows */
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
                        {v.rating > 0 ? <span style={{ color: '#f5c451' }}>{'★'.repeat(v.rating)}</span> : <span style={{ color: '#65697b' }}>Unrated</span>}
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

      {/* Film Detail Modal */}
      {selectedFilm && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setSelectedFilm(null); }}>
          <div className="modal-card" style={{ maxWidth: 680 }}>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
              <div className="lb-poster-wrap" style={{ width: 150, height: 222, flexShrink: 0, borderRadius: 12, background: selectedFilm.poster ? '#12131d' : hashPalette(selectedFilm.title) }}>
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
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{selectedFilm.title}</h2>
                  <button type="button" className="btn" onClick={() => setSelectedFilm(null)}>Close</button>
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
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <strong><Calendar size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />{formatDateShort(v.show_date)} &middot; {v.show_time}</strong>
                          <button type="button" className="btn" style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => { setSelectedFilm(null); onEditVisit(v); }}>
                            Edit / Rate
                          </button>
                        </div>
                        <div className="card-sub" style={{ marginTop: 4 }}>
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
