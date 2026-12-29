const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function parseHour24(timeStr) {
  if (!timeStr) return null;
  const match = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const ampm = match[3].toUpperCase();
  if (ampm === 'AM') {
    if (hour === 12) hour = 0;
  } else if (hour !== 12) {
    hour += 12;
  }
  return hour;
}

export function formatINR(value) {
  const n = Number(value || 0);
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDateShort(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return `${String(d).padStart(2, '0')} ${MONTH_NAMES[m - 1]} ${y}`;
}

export function formatMinutes(totalMins) {
  const mins = Math.round(totalMins || 0);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

export function detectFormatFlags(visit) {
  const raw = `${visit.screen_format || ''} ${(visit.format_tags || []).join(' ')}`.toUpperCase();
  return {
    isDolbyCinema: raw.includes('DOLBY CINEMA'),
    isImax: raw.includes('IMAX'),
    isEpiq: raw.includes('EPIQ'),
    isScreen1: /SCREEN[\s-]*1\b/.test(raw),
    is4dx: raw.includes('4DX'),
    is4kLaserAtmos: raw.includes('4K RGB LASER DOLBY ATMOS'),
    is3dOnly: !raw.includes('IMAX') && /\b3D\b/.test(raw),
  };
}

export function computeAnalytics(visits, assumedAvgMins = 145) {
  const sorted = [...visits].sort((a, b) => {
    if (a.show_date !== b.show_date) return a.show_date.localeCompare(b.show_date);
    const ha = a.hour_24 ?? parseHour24(a.show_time) ?? 23;
    const hb = b.hour_24 ?? parseHour24(b.show_time) ?? 23;
    return ha - hb;
  });

  const totalVisits = sorted.length;
  const movieCounts = new Map();
  const movieVisitsMap = new Map();
  const theaterMap = new Map();
  const cityMap = new Map();
  const platformMap = new Map();
  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    monthIndex: idx,
    short: MONTH_NAMES[idx],
    full: FULL_MONTHS[idx],
    visits: 0,
    individualSpend: 0,
    totalSpend: 0,
    extraSpend: 0,
  }));

  let h1Visits = 0;
  let h2Visits = 0;
  let lateNightExactCount = 0;
  let untimestampedNightCount = 0;
  let soloCount = 0;
  let groupCount = 0;
  let totalTicketsBooked = 0;
  let totalBookingVolume = 0;
  let totalIndividualTicketSpend = 0;
  let totalFbSpend = 0;
  let totalTravelSpend = 0;
  let loggedRuntimeCount = 0;
  let loggedRuntimeMins = 0;

  let dolbyCinemaCount = 0;
  let imaxCount = 0;
  let epiqCount = 0;
  let screen1Count = 0;
  let fourDxCount = 0;
  let laserAtmosCount = 0;
  let nonImax3dCount = 0;

  const byDate = new Map();
  const perPersonList = [];
  const reReleases = [];

  for (const v of sorted) {
    const tix = Math.max(1, Number(v.ticket_count || 1));
    const totalPaid = Number(v.total_ticket_amount || 0);
    const perPerson = Number((totalPaid / tix).toFixed(2));
    const fb = Number(v.fb_amount || 0);
    const travel = Number(v.travel_amount || 0);

    totalTicketsBooked += tix;
    totalBookingVolume += totalPaid;
    totalIndividualTicketSpend += perPerson;
    totalFbSpend += fb;
    totalTravelSpend += travel;
    perPersonList.push({ visit: v, perPerson });

    if (v.runtime_mins && Number(v.runtime_mins) > 0) {
      loggedRuntimeCount += 1;
      loggedRuntimeMins += Number(v.runtime_mins);
    }

    movieCounts.set(v.movie_title, (movieCounts.get(v.movie_title) || 0) + 1);
    if (!movieVisitsMap.has(v.movie_title)) movieVisitsMap.set(v.movie_title, []);
    movieVisitsMap.get(v.movie_title).push(v);

    const monthNum = v.show_date ? parseInt(v.show_date.slice(5, 7), 10) : 1;
    if (monthNum >= 1 && monthNum <= 12) {
      if (monthNum <= 6) h1Visits += 1;
      else h2Visits += 1;
      const mSlot = monthly[monthNum - 1];
      mSlot.visits += 1;
      mSlot.individualSpend += perPerson;
      mSlot.totalSpend += totalPaid;
      mSlot.extraSpend += fb + travel;
    }

    const plat = v.platform || 'Other';
    if (!platformMap.has(plat)) platformMap.set(plat, { name: plat, visits: 0, individualSpend: 0, totalSpend: 0 });
    const pSlot = platformMap.get(plat);
    pSlot.visits += 1;
    pSlot.individualSpend += perPerson;
    pSlot.totalSpend += totalPaid;

    const thName = v.theater_name || 'Unknown Theater';
    if (!theaterMap.has(thName)) {
      theaterMap.set(thName, {
        name: thName,
        city: v.city || (v.theater_location?.includes('Anantapur') ? 'Anantapur' : 'Bengaluru'),
        location: v.theater_location || '',
        visits: 0,
        individualSpend: 0,
        totalSpend: 0,
        formats: new Set(),
        lastDate: v.show_date,
      });
    }
    const thSlot = theaterMap.get(thName);
    thSlot.visits += 1;
    thSlot.individualSpend += perPerson;
    thSlot.totalSpend += totalPaid;
    if (v.screen_format) thSlot.formats.add(v.screen_format);
    if (v.show_date > thSlot.lastDate) thSlot.lastDate = v.show_date;

    const city = v.city || (v.theater_location?.includes('Anantapur') ? 'Anantapur' : 'Bengaluru');
    if (!cityMap.has(city)) cityMap.set(city, { name: city, visits: 0, individualSpend: 0 });
    const cSlot = cityMap.get(city);
    cSlot.visits += 1;
    cSlot.individualSpend += perPerson;

    const hr = v.hour_24 !== null && v.hour_24 !== undefined ? v.hour_24 : parseHour24(v.show_time);
    if (hr !== null && hr >= 22) lateNightExactCount += 1;
    else if (hr === null && String(v.show_time || '').toLowerCase().includes('night')) untimestampedNightCount += 1;

    if ((v.group_type || (tix === 1 ? 'Solo' : 'Group')).toLowerCase() === 'solo') soloCount += 1;
    else groupCount += 1;

    const flags = detectFormatFlags(v);
    if (flags.isDolbyCinema) dolbyCinemaCount += 1;
    if (flags.isImax) imaxCount += 1;
    if (flags.isEpiq) epiqCount += 1;
    if (flags.isScreen1) screen1Count += 1;
    if (flags.is4dx) fourDxCount += 1;
    if (flags.is4kLaserAtmos) laserAtmosCount += 1;
    if (flags.is3dOnly) nonImax3dCount += 1;

    if (v.show_date) {
      if (!byDate.has(v.show_date)) byDate.set(v.show_date, []);
      byDate.get(v.show_date).push(v);
    }

    if (v.re_release_year) {
      reReleases.push(v);
    }
  }

  const theatersRanked = Array.from(theaterMap.values())
    .map(t => ({
      ...t,
      formats: Array.from(t.formats),
      avgPerPerson: t.visits ? t.individualSpend / t.visits : 0,
    }))
    .sort((a, b) => b.visits - a.visits || b.individualSpend - a.individualSpend);

  const repeatWatches = Array.from(movieVisitsMap.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([title, list]) => {
      const formats = Array.from(new Set(list.map(x => x.screen_format)));
      return {
        title,
        count: list.length,
        visits: list,
        formats,
        hasFormatUpgrade: formats.length > 1,
      };
    });

  // Consecutive-day streaks
  const uniqueDates = Array.from(byDate.keys()).sort();
  const streaks = [];
  if (uniqueDates.length > 0) {
    let cur = [uniqueDates[0]];
    for (let i = 1; i < uniqueDates.length; i++) {
      const prevD = new Date(cur[cur.length - 1] + 'T00:00:00');
      const nextD = new Date(uniqueDates[i] + 'T00:00:00');
      const diffDays = Math.round((nextD - prevD) / 86400000);
      if (diffDays === 1) {
        cur.push(uniqueDates[i]);
      } else {
        streaks.push(cur);
        cur = [uniqueDates[i]];
      }
    }
    streaks.push(cur);
  }
  streaks.sort((a, b) => b.length - a.length);
  const longestStreak = streaks[0] || [];
  const multiDayStreaks = streaks.filter(s => s.length >= 2);

  const doubleHeaders = Array.from(byDate.entries())
    .filter(([, list]) => list.length >= 2)
    .map(([d, list]) => ({ date: d, visits: list }));

  const maxMonthlyVisits = Math.max(...monthly.map(m => m.visits), 0);
  const minMonthlyVisits = Math.min(...monthly.map(m => m.visits), 0);
  const peakMonths = monthly.filter(m => m.visits === maxMonthlyVisits && maxMonthlyVisits > 0);
  const lowestMonths = monthly.filter(m => m.visits === minMonthlyVisits);

  perPersonList.sort((a, b) => a.perPerson - b.perPerson);
  const lowestSpendVisit = perPersonList[0] || null;
  const highestSpendVisit = perPersonList[perPersonList.length - 1] || null;
  const avgIndividualPrice = totalVisits ? totalIndividualTicketSpend / totalVisits : 0;

  const estimatedUnloggedCount = totalVisits - loggedRuntimeCount;
  const estimatedTotalMins = loggedRuntimeMins + estimatedUnloggedCount * assumedAvgMins;

  return {
    visits: sorted,
    totalVisits,
    uniqueMoviesCount: movieCounts.size,
    repeatWatches,
    repeatWatchTitlesCount: repeatWatches.length,
    extraRepeatVisitsCount: repeatWatches.reduce((s, r) => s + (r.count - 1), 0),
    h1Visits,
    h2Visits,
    platforms: Array.from(platformMap.values()).sort((a, b) => b.visits - a.visits),
    theatersRanked,
    topFiveTheaters: theatersRanked.slice(0, 5),
    mostVisitedTheater: theatersRanked[0] || null,
    cities: Array.from(cityMap.values()).sort((a, b) => b.visits - a.visits),
    formats: {
      dolbyCinema: dolbyCinemaCount,
      imax: imaxCount,
      epiq: epiqCount,
      screen1: screen1Count,
      fourDx: fourDxCount,
      laserAtmos: laserAtmosCount,
      nonImax3d: nonImax3dCount,
    },
    monthly,
    maxMonthlyVisits,
    peakMonths,
    lowestMonths,
    lateNightExactCount,
    lateNightPct: totalVisits ? (lateNightExactCount / totalVisits) * 100 : 0,
    untimestampedNightCount,
    longestStreak,
    multiDayStreaks,
    doubleHeaders,
    soloCount,
    groupCount,
    soloPct: totalVisits ? (soloCount / totalVisits) * 100 : 0,
    groupPct: totalVisits ? (groupCount / totalVisits) * 100 : 0,
    reReleases,
    spending: {
      totalIndividualTicketSpend,
      totalBookingVolume,
      totalTicketsBooked,
      avgIndividualPrice,
      lowestSpendVisit,
      highestSpendVisit,
      totalFbSpend,
      totalTravelSpend,
      totalAllOutOfPocket: totalIndividualTicketSpend + totalFbSpend + totalTravelSpend,
    },
    timeSpent: {
      loggedRuntimeCount,
      loggedRuntimeMins,
      estimatedUnloggedCount,
      assumedAvgMins,
      estimatedTotalMins,
    },
  };
}
