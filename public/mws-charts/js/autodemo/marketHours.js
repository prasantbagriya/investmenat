// Universal Market Trading Hours, Global Holiday Calendar, Stale-Feed & Pre-Close Guard
// Ensures zero new trades/arms in closed/holiday/stale markets and squares off before close.

function easterSundayUtc(year) {
  // Anonymous Gregorian Computus — valid for any Gregorian year
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=Mar, 4=Apr
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(year, month - 1, day);
}

function isGoodFriday(year, month, day) {
  const gf = new Date(easterSundayUtc(year) - 2 * 86400 * 1000);
  return gf.getUTCFullYear() === year && (gf.getUTCMonth() + 1) === month && gf.getUTCDate() === day;
}

function mmdd(month, day) {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isBarFeedFresh(bars, tf = '1H', nowMs = Date.now()) {
  let rawTs = 0;
  if (Array.isArray(bars) && bars.length > 0) {
    const last = bars[bars.length - 1];
    rawTs = Number(last?.t ?? last?.time ?? (Array.isArray(last) ? last[0] : 0)) || 0;
  } else if (bars?.time?.length > 0) {
    rawTs = Number(bars.time[bars.time.length - 1]) || 0;
  } else {
    return { fresh: false, ageMin: Infinity, maxAgeMin: 0, reason: 'No candle data available.' };
  }
  const barMs = rawTs > 1e11 ? rawTs : rawTs * 1000;
  if (!(barMs > 0)) return { fresh: false, ageMin: Infinity, maxAgeMin: 0, reason: 'Invalid candle timestamp.' };
  const ageMin = Math.max(0, (nowMs - barMs) / 60000);
  const maxByTf = {
    '1m': 10,
    '3m': 15,
    '5m': 20,
    '15m': 45,
    '30m': 75,
    '1H': 120,
    '1h': 120,
    '4H': 360,
    '4h': 360,
    '1D': 4 * 24 * 60,
    'D': 4 * 24 * 60,
  };
  const maxAgeMin = maxByTf[tf] ?? 120;
  if (ageMin > maxAgeMin) {
    const ageTxt = ageMin >= 120 ? `${(ageMin / 60).toFixed(1)}h` : `${Math.round(ageMin)}m`;
    return { fresh: false, ageMin, maxAgeMin, reason: `Stale feed (${tf} last candle ${ageTxt} old — holiday/closed/frozen).` };
  }
  return { fresh: true, ageMin, maxAgeMin, reason: '' };
}

export function getMarketStatus(pairOrKey, nowMs = Date.now()) {
  const key = typeof pairOrKey === 'string' ? pairOrKey.toUpperCase() : String(pairOrKey?.key || pairOrKey?.symbol || '').toUpperCase();
  const group = typeof pairOrKey === 'object' ? String(pairOrKey?.group || '').toLowerCase() : '';
  const d = new Date(nowMs);
  const utcYear = d.getUTCFullYear();
  const utcMonth = d.getUTCMonth() + 1;
  const utcDate = d.getUTCDate();
  const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
  const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const utcMd = mmdd(utcMonth, utcDate);
  const gfUtc = isGoodFriday(utcYear, utcMonth, utcDate);

  // 1. India NSE / BSE: Mon–Fri 09:15–15:30 IST (pre-close square-off 15:20, entry cutoff 15:15)
  if (group === 'india' || key.startsWith('NSE:') || key.startsWith('BSE:')) {
    const ist = new Date(nowMs + 330 * 60 * 1000);
    const istDay = ist.getUTCDay();
    const istMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const istMd = mmdd(ist.getUTCMonth() + 1, ist.getUTCDate());
    const nseFixedHolidays = { '01-26': 'Republic Day', '08-15': 'Independence Day', '10-02': 'Gandhi Jayanti', '12-25': 'Christmas Day' };
    if (nseFixedHolidays[istMd]) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'NSE HOLIDAY', reason: `NSE/BSE closed for ${nseFixedHolidays[istMd]}.` };
    }
    if (istDay === 0 || istDay === 6 || istMin < 555 || istMin >= 930) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'NSE CLOSED', reason: 'Indian market closed (Mon–Fri 09:15–15:30 IST).' };
    }
    if (istMin >= 920) {
      return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before NSE 15:30 IST close.' };
    }
    if (istMin >= 915) {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'CLOSING SOON', reason: 'No new NSE entries in last 15 min before close.' };
    }
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'NSE OPEN', reason: '' };
  }

  // 2. US Stock Perpetuals (NVDA.P, TSLA.P, AAPL.P): follow NYSE/NASDAQ regular Mon–Fri 14:30–21:00 UTC
  if (/NVDA|TSLA|AAPL/.test(key)) {
    const usHolidays = { '01-01': "New Year's Day", '07-04': 'Independence Day', '12-25': 'Christmas Day' };
    if (usHolidays[utcMd] || gfUtc) {
      const hName = gfUtc ? 'Good Friday' : usHolidays[utcMd];
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'US HOLIDAY', reason: `US stock market closed for ${hName}.` };
    }
    if (utcDay === 0 || utcDay === 6 || utcMin < 870 || utcMin >= 1260) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'US MKT CLOSED', reason: 'US stock market closed (Mon–Fri 20:00–02:30 IST).' };
    }
    if (utcMin >= 1250) {
      return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before US market close.' };
    }
    if (utcMin >= 1245) {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'CLOSING SOON', reason: 'No new US stock entries in last 15 min.' };
    }
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'US MKT OPEN', reason: '' };
  }

  // 3. Forex & Metals (MT5:* plus XAUUSDT.P / XAGUSDT.P): Sun 22:00 UTC -> Fri 21:00 UTC + global bank holidays
  if (group === 'forex' || key.startsWith('MT5:') || /XAU|XAG/.test(key)) {
    if (utcMd === '12-25') {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX HOLIDAY', reason: 'Forex & Metals closed for Christmas Day (25 Dec).' };
    }
    if (utcMd === '01-01') {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX HOLIDAY', reason: "Forex & Metals closed for New Year's Day (1 Jan)." };
    }
    if (gfUtc) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX HOLIDAY', reason: 'Forex & Metals closed / illiquid on Good Friday.' };
    }
    if ((utcMd === '12-24' || utcMd === '12-31') && utcMin >= 1080) {
      return { open: true, canEnter: false, shouldSquareOff: true, label: 'HOLIDAY CLOSE', reason: `${utcMd === '12-24' ? 'Christmas Eve' : "New Year's Eve"} early cutoff (18:00 UTC).` };
    }
    if (utcMd === '12-26') {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'HOLIDAY THIN', reason: 'Boxing Day (26 Dec) thin liquidity — new entries paused.' };
    }
    const isWeekendClosed = utcDay === 6 || (utcDay === 0 && utcMin < 1320) || (utcDay === 5 && utcMin >= 1260);
    if (isWeekendClosed) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX CLOSED', reason: 'Forex/Metals weekend closed (Sun 22:00–Fri 21:00 UTC).' };
    }
    if (utcDay === 5 && utcMin >= 1250) {
      return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before Friday FX close.' };
    }
    if (utcDay === 0 && utcMin >= 1320) {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'SUNDAY OPEN HOLD', reason: 'Sunday opening gap/spread protection (entries start Monday 00:00 UTC).' };
    }
    if ((utcDay === 5 && utcMin >= 1245) || (utcMin >= 1310 && utcMin < 1340)) {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'ROLLOVER HOLD', reason: 'Pre-close / daily rollover spread protection (21:50–22:20 UTC).' };
    }
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'FX OPEN', reason: '' };
  }

  // 4. Crypto Spot & Crypto Perpetuals: 24/7/365
  return { open: true, canEnter: true, shouldSquareOff: false, label: '24/7 OPEN', reason: '' };
}
