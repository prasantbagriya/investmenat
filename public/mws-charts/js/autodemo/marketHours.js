// Universal Market Trading Hours & Pre-Close Auto Square-Off Guard
// Ensures zero new trades/arms in ANY closed market and squares off open positions 10 min BEFORE close.

export function getMarketStatus(pairOrKey, nowMs = Date.now()) {
  const key = typeof pairOrKey === 'string' ? pairOrKey.toUpperCase() : String(pairOrKey?.key || pairOrKey?.symbol || '').toUpperCase();
  const group = typeof pairOrKey === 'object' ? String(pairOrKey?.group || '').toLowerCase() : '';
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
  const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes();

  // 1. India NSE / BSE: Mon–Fri 09:15–15:30 IST (pre-close square-off 15:20, entry cutoff 15:15)
  if (group === 'india' || key.startsWith('NSE:') || key.startsWith('BSE:')) {
    const ist = new Date(nowMs + 330 * 60 * 1000);
    const istDay = ist.getUTCDay();
    const istMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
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

  // 2. US Stock Perpetuals (NVDA.P, TSLA.P, AAPL.P): follow NYSE/NASDAQ regular Mon–Fri 14:30–21:00 UTC (20:00–02:30 IST)
  if (/NVDA|TSLA|AAPL/.test(key)) {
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

  // 3. Forex & Metals (MT5:* plus XAUUSDT.P / XAGUSDT.P): Sun 22:00 UTC -> Fri 21:00 UTC
  if (group === 'forex' || key.startsWith('MT5:') || /XAU|XAG/.test(key)) {
    const isWeekendClosed = utcDay === 6 || (utcDay === 0 && utcMin < 1320) || (utcDay === 5 && utcMin >= 1260);
    if (isWeekendClosed) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX CLOSED', reason: 'Forex/Metals weekend closed (Sun 22:00–Fri 21:00 UTC).' };
    }
    if (utcDay === 5 && utcMin >= 1250) {
      return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before Friday FX close.' };
    }
    if ((utcDay === 5 && utcMin >= 1245) || (utcMin >= 1315 && utcMin < 1325)) {
      return { open: true, canEnter: false, shouldSquareOff: false, label: 'ROLLOVER HOLD', reason: 'Pre-close / daily rollover spread protection.' };
    }
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'FX OPEN', reason: '' };
  }

  // 4. Crypto Spot & Crypto Perpetuals: 24/7/365
  return { open: true, canEnter: true, shouldSquareOff: false, label: '24/7 OPEN', reason: '' };
}
