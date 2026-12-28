import { proxyFetch } from '../utils/proxyFetch';

// proxyFetch will route `/api/upstox/...` correctly on web and native
const BASE_URL = `/api/upstox`;

function headers(token: string): Record<string, string> {
  return token && token.trim() ? { 'Authorization': `Bearer ${token.trim()}` } : {};
}

async function get(url: string, token: string) {
  const res = await proxyFetch(url, { headers: headers(token) });
  if (!res.ok) {
    let msg = `${res.status}: ${res.statusText}`;
    try { const errObj = await res.json(); if(errObj.errors) msg = errObj.errors[0].message; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

async function post(url: string, token: string, body: any) {
  const res = await proxyFetch(url, {
    method: 'POST',
    headers: { ...headers(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    let msg = `${res.status}: ${res.statusText}`;
    try { const errObj = await res.json(); if(errObj.errors) msg = errObj.errors[0].message; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export const upstoxApi = {
  // ─── Account ───────────────────────────────────────
  getProfile: (token: string) => get(`${BASE_URL}/profile`, token),
  getFunds: (token: string) => get(`${BASE_URL}/funds`, token),

  // ─── Portfolio ─────────────────────────────────────  // ✨ Portfolio ✨
  getHoldings: (token: string) => get(`${BASE_URL}/holdings`, token),
  getPositions: (token: string) => get(`${BASE_URL}/positions`, token),
  getShortTermPositions: (token: string) => get(`${BASE_URL}/short-term-positions`, token),
  getMutualFunds: (token: string) => get(`${BASE_URL}/mutual-funds`, token),

  // ─── Orders ────────────────────────────────────────
  getOrders: (token: string) => get(`${BASE_URL}/orders`, token),
  getGttOrders: (token: string) => get(`${BASE_URL}/gtt-orders`, token),
  placeOrder: (token: string, order: object) => post(`${BASE_URL}/order/place`, token, order),
  modifyOrder: (token: string, order: object) => post(`${BASE_URL}/order/modify`, token, order),
  cancelOrder: (token: string, orderId: string) => get(`${BASE_URL}/order/cancel?order_id=${orderId}`, token),
  exitAllPositions: (token: string) => get(`${BASE_URL}/order/exit-all-positions`, token),

  // ─── Market Quotes ─────────────────────────────────
  getMarketQuote: (symbol: string, token: string) =>
    get(`${BASE_URL}/market-quote?symbol=${encodeURIComponent(symbol)}`, token),

  getLtp: (instrumentKeys: string[], token: string) =>
    get(`${BASE_URL}/ltp?instrument_key=${encodeURIComponent(instrumentKeys.join(','))}`, token),

  // ─── Historical Data ───────────────────────────────
  getHistoricalData: (
    instrumentKey: string,
    token: string,
    interval?: string,
    toDate?: string,
    fromDate?: string
  ) => {
    let url = `${BASE_URL}/historical-data?instrument_key=${encodeURIComponent(instrumentKey)}`;
    if (interval && toDate && fromDate) {
      url += `&interval=${interval}&to_date=${toDate}&from_date=${fromDate}`;
    }
    return get(url, token);
  },

  // ─── Options ───────────────────────────────────────
  getOptionChain: (instrumentKey: string, expiryDate: string, token: string) =>
    get(`${BASE_URL}/option-chain?instrument_key=${encodeURIComponent(instrumentKey)}&expiry_date=${expiryDate}`, token),

  getOptionExpiry: (instrumentKey: string, token: string) =>
    get(`${BASE_URL}/option-expiry?instrument_key=${encodeURIComponent(instrumentKey)}`, token),


  // ─── Trade P&L ─────────────────────────────────────
  getTradePnl: (token: string, segment = 'EQ', financialYear = '2023-24', fromDate?: string, toDate?: string) => {
    let url = `${BASE_URL}/trade-pnl?segment=${segment}&financial_year=${financialYear}&page_number=1&page_size=100`;
    if (fromDate) url += `&from_date=${fromDate}`;
    if (toDate) url += `&to_date=${toDate}`;
    return get(url, token);
  },

  getTradePnlCharges: (token: string, segment = 'EQ', financialYear = '2023-24') =>
    get(`${BASE_URL}/trade-pnl-charges?segment=${segment}&financial_year=${financialYear}&page_number=1&page_size=100`, token),

  // ─── Market Information ────────────────────────────
  getMarketInfo: (token: string, infoType = 'gainers', dataType = 'cash_leaders') =>
    get(`${BASE_URL}/market-info?info_type=${infoType}&data_type=${dataType}`, token),

  getNews: (token: string, category: 'instrument_keys' | 'positions' | 'holdings' = 'positions', instrumentKeys?: string[]) => {
    let url = `${BASE_URL}/news?category=${category}`;
    if (instrumentKeys && instrumentKeys.length > 0) {
      url += `&instrument_keys=${encodeURIComponent(instrumentKeys.join(','))}`;
    }
    return get(url, token);
  },

  getFundamentals: (token: string, endpoint: string, instrumentKey: string) => 
    get(`${BASE_URL}/fundamentals/${endpoint}?instrument_key=${encodeURIComponent(instrumentKey)}`, token),

  // ─── Charges & Margins ─────────────────────────────
  getBrokerage: (
    token: string,
    instrumentKey: string,
    quantity: number,
    product = 'D',
    transactionType = 'BUY',
    price = 0
  ) =>
    get(
      `${BASE_URL}/brokerage?instrument_key=${encodeURIComponent(instrumentKey)}&quantity=${quantity}&product=${product}&transaction_type=${transactionType}&price=${price}`,
      token
    ),

  calculateMargin: (token: string, orders: object[]) =>
    post(`${BASE_URL}/margin`, token, { orders }),

  // ─── Position Conversion ────────────────────────────
  convertPosition: (token: string, data: object) =>
    post(`${BASE_URL}/positions/convert`, token, data),

  // ─── Mutual Funds ──────────────────────────────────
  getMutualFundHoldings: (token: string) => get(`${BASE_URL}/portfolio/mutual-fund`, token),

  // ─── Account Settings ──────────────────────────────
  getKillSwitchStatus: (token: string) => get(`${BASE_URL}/user/kill-switch`, token),
  updateKillSwitch: (token: string, action: string) => post(`${BASE_URL}/user/kill-switch`, token, { action }),
};

// ─── NSE / BSE Instrument Resolution ─────────────────────────────────────────
const UPSTOX_INDEX_MAP: Record<string, string> = {
  'NSE:NIFTY': 'NSE_INDEX|Nifty 50',
  'NSE:NIFTY50': 'NSE_INDEX|Nifty 50',
  'NSE:99926000': 'NSE_INDEX|Nifty 50',
  'NIFTY': 'NSE_INDEX|Nifty 50',
  'NIFTY 50': 'NSE_INDEX|Nifty 50',
  '^NSEI': 'NSE_INDEX|Nifty 50',
  'BSE:SENSEX': 'BSE_INDEX|SENSEX',
  'BSE:99919000': 'BSE_INDEX|SENSEX',
  'SENSEX': 'BSE_INDEX|SENSEX',
  '^BSESN': 'BSE_INDEX|SENSEX',
  'NSE:BANKNIFTY': 'NSE_INDEX|Nifty Bank',
  'NSE:99926009': 'NSE_INDEX|Nifty Bank',
  'BANKNIFTY': 'NSE_INDEX|Nifty Bank',
  'NIFTY BANK': 'NSE_INDEX|Nifty Bank',
  '^NSEBANK': 'NSE_INDEX|Nifty Bank',
  'NSE:FINNIFTY': 'NSE_INDEX|Nifty Fin Service',
  'NSE:99926037': 'NSE_INDEX|Nifty Fin Service',
  'FINNIFTY': 'NSE_INDEX|Nifty Fin Service',
  '^CNXFIN': 'NSE_INDEX|Nifty Fin Service',
  'NSE:INDIAVIX': 'NSE_INDEX|India VIX',
  'NSE:99926017': 'NSE_INDEX|India VIX',
  'INDIAVIX': 'NSE_INDEX|India VIX',
  '^INDIAVIX': 'NSE_INDEX|India VIX',
  'NSE:CNXIT': 'NSE_INDEX|Nifty IT',
  'NIFTY IT': 'NSE_INDEX|Nifty IT',
  '^CNXIT': 'NSE_INDEX|Nifty IT',
};

const INDIAN_ISIN_MAP: Record<string, string> = {
  RELIANCE: 'INE002A01018',
  TCS: 'INE467B01029',
  INFY: 'INE009A01021',
  HDFCBANK: 'INE040A01034',
  ICICIBANK: 'INE090A01021',
  SBIN: 'INE062A01020',
  SBI: 'INE062A01020',
  BHARTIARTL: 'INE397D01024',
  ITC: 'INE154A01025',
  LT: 'INE018A01030',
  BAJFINANCE: 'INE296A01024',
  AXISBANK: 'INE238A01034',
  WIPRO: 'INE075A01022',
  TATAMOTORS: 'INE155A01022',
  MARUTI: 'INE585B01010',
  SUNPHARMA: 'INE044A01036',
  ADANIENT: 'INE423A01024',
  KOTAKBANK: 'INE237A01028',
  HINDUNILVR: 'INE030A01027',
  ASIANPAINT: 'INE021A01026',
  TITAN: 'INE280A01028',
  ULTRACEMCO: 'INE481G01011',
  NESTLEIND: 'INE239A01024',
  POWERGRID: 'INE752E01010',
  NTPC: 'INE733E01010',
  ONGC: 'INE213A01029',
  JSWSTEEL: 'INE019A01038',
  TATASTEEL: 'INE081A01020',
  TECHM: 'INE669C01036',
  HCLTECH: 'INE860A01027',
  'M&M': 'INE101A01026',
  ZOMATO: 'INE758T01015',
  ETERNAL: 'INE758T01015',
  ADANIPORTS: 'INE742F01042',
  COALINDIA: 'INE522F01014',
  BAJAJFINSV: 'INE918I01026',
  TRENT: 'INE849A01020',
  BEL: 'INE263A01024',
  HAL: 'INE066F01020',
  INDUSINDBK: 'INE095A01012',
  DRREDDY: 'INE089A01031',
  CIPLA: 'INE059A01026',
  EICHERMOT: 'INE066A01021',
  HEROMOTOCO: 'INE158A01026',
  GRASIM: 'INE047A01021',
  DIVISLAB: 'INE361B01024',
  APOLLOHOSP: 'INE437A01024',
  NIFTYBEES: 'INF204KB14I2',
  GOLDBEES: 'INF204KB17I5',
  LIQUIDBEES: 'INF732E01037',
};

export function isNseBseSymbol(symbol: string): boolean {
  const s = symbol.trim().toUpperCase();
  if (!s) return false;
  if (s.startsWith('NSE:') || s.startsWith('BSE:') || s.startsWith('NSE_EQ|') || s.startsWith('BSE_EQ|') || s.startsWith('NSE_INDEX|') || s.startsWith('BSE_INDEX|') || s.startsWith('NSE_FO|') || s.startsWith('BSE_FO|')) {
    return true;
  }
  if (s.endsWith('.NS') || s.endsWith('.BO')) return true;
  if (UPSTOX_INDEX_MAP[s]) return true;
  if (!s.includes(':') && INDIAN_ISIN_MAP[s]) return true;
  return false;
}

export function toUpstoxInstrumentKey(symbol: string): string | null {
  const raw = symbol.trim();
  if (!raw) return null;
  if (raw.includes('|')) return raw;

  const upper = raw.toUpperCase();
  if (UPSTOX_INDEX_MAP[upper]) return UPSTOX_INDEX_MAP[upper];

  const isBse = upper.startsWith('BSE:') || upper.endsWith('.BO');
  let clean = upper
    .replace(/^NSE:/, '')
    .replace(/^BSE:/, '')
    .replace(/\.NS$/, '')
    .replace(/\.BO$/, '')
    .trim();

  if (UPSTOX_INDEX_MAP[clean]) return UPSTOX_INDEX_MAP[clean];

  const isin = INDIAN_ISIN_MAP[clean];
  if (isin) {
    return `${isBse ? 'BSE_EQ' : 'NSE_EQ'}|${isin}`;
  }

  return null;
}

async function getWithAnalyticsFallback(url: string, token: string) {
  try {
    return await get(url, token);
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (token && token.trim() && (msg.startsWith('401') || msg.startsWith('403'))) {
      return await get(url, '');
    }
    throw err;
  }
}

export async function fetchUpstoxQuoteData(symbol: string, token: string): Promise<{
  currentPrice: number;
  dayChangePercent: number;
  longName: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
} | null> {
  const instrumentKey = toUpstoxInstrumentKey(symbol);
  if (!instrumentKey) return null;

  try {
    const res = await getWithAnalyticsFallback(
      `${BASE_URL}/market-quote?symbol=${encodeURIComponent(instrumentKey)}`,
      token || ''
    );
    const dataMap = res?.data;
    if (!dataMap) return null;
    const firstKey = Object.keys(dataMap)[0];
    const q = firstKey ? dataMap[firstKey] : null;
    if (!q || q.last_price == null) return null;

    const lastPrice = Number(q.last_price);
    const ohlcClose = Number(q.ohlc?.close || lastPrice);
    const netChange = q.net_change != null ? Number(q.net_change) : (lastPrice - ohlcClose);
    const prevClose = q.net_change != null ? (lastPrice - netChange) : ohlcClose;
    const dayChangePercent = prevClose ? (netChange / prevClose) * 100 : 0;

    return {
      currentPrice: parseFloat(lastPrice.toFixed(2)),
      dayChangePercent: parseFloat(dayChangePercent.toFixed(2)),
      longName: (q.symbol || symbol).replace(/^(NSE|BSE):/i, '').replace(/\.(NS|BO)$/i, ''),
      open: q.ohlc?.open,
      high: q.ohlc?.high,
      low: q.ohlc?.low,
      close: prevClose,
      volume: q.volume,
    };
  } catch {
    return null;
  }
}

function indianSessionBucket(tsSec: number, bucketSec: number): number {
  const IST = 19800;
  const ANCHOR = 555 * 60; // 09:15 IST
  const local = tsSec + IST;
  const day0 = Math.floor(local / 86400) * 86400;
  const base = day0 + ANCHOR;
  const a = local < base ? base - 86400 : base;
  return a - IST + Math.floor((local - a) / bucketSec) * bucketSec;
}

export async function fetchUpstoxHistoricalBars(
  symbol: string,
  timeframe: string,
  token: string
): Promise<Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>> {
  const instrumentKey = toUpstoxInstrumentKey(symbol);
  if (!instrumentKey) return [];

  const tf = timeframe.trim();
  let interval = 'day';
  let daysBack = 730;
  let bucketSec = 0;

  if (tf === '1m') { interval = '1minute'; daysBack = 5; }
  else if (tf === '3m') { interval = '1minute'; daysBack = 7; bucketSec = 180; }
  else if (tf === '5m') { interval = '1minute'; daysBack = 14; bucketSec = 300; }
  else if (tf === '10m') { interval = '1minute'; daysBack = 14; bucketSec = 600; }
  else if (tf === '15m') { interval = '1minute'; daysBack = 14; bucketSec = 900; }
  else if (tf === '30m') { interval = '30minute'; daysBack = 60; }
  else if (tf === '1h' || tf === '1H') { interval = '30minute'; daysBack = 90; bucketSec = 3600; }
  else if (tf === '1W' || tf === 'W') { interval = 'week'; daysBack = 1825; }
  else if (tf === '1M' || tf === 'M') { interval = 'month'; daysBack = 3650; }

  const toDate = new Date().toISOString().slice(0, 10);
  const fromDate = new Date(Date.now() - daysBack * 86400 * 1000).toISOString().slice(0, 10);

  const histUrl = `${BASE_URL}/historical-data?instrument_key=${encodeURIComponent(instrumentKey)}&interval=${interval}&to_date=${toDate}&from_date=${fromDate}`;
  const reqs: Promise<any>[] = [
    getWithAnalyticsFallback(histUrl, token || '').catch(() => null),
  ];
  if (interval === '1minute' || interval === '30minute') {
    const intraUrl = `${BASE_URL}/historical-data?instrument_key=${encodeURIComponent(instrumentKey)}&interval=${interval}`;
    reqs.push(getWithAnalyticsFallback(intraUrl, token || '').catch(() => null));
  }

  const [histRes, intraRes] = await Promise.all(reqs);
  const mapArr = (arr: any[]) =>
    (arr || []).map((c: any[]) => ({
      timestamp: Math.floor(new Date(c[0]).getTime() / 1000),
      open: Number(c[1]),
      high: Number(c[2]),
      low: Number(c[3]),
      close: Number(c[4]),
      volume: Number(c[5] || 0),
    }));

  const combined = [...mapArr(histRes?.data?.candles), ...mapArr(intraRes?.data?.candles)]
    .filter((c) => Number.isFinite(c.timestamp) && Number.isFinite(c.close))
    .sort((a, b) => a.timestamp - b.timestamp);

  // Deduplicate by timestamp
  const deduped: typeof combined = [];
  for (const c of combined) {
    if (deduped.length > 0 && deduped[deduped.length - 1].timestamp === c.timestamp) {
      deduped[deduped.length - 1] = c;
    } else {
      deduped.push(c);
    }
  }

  if (!bucketSec || bucketSec <= 60) return deduped;

  const aggregated: typeof combined = [];
  for (const c of deduped) {
    const dIst = new Date((c.timestamp + 19800) * 1000);
    const minIst = dIst.getUTCHours() * 60 + dIst.getUTCMinutes();
    if (minIst >= 930 && c.volume === 0 && c.open === c.high && c.high === c.low && c.low === c.close) continue;
    const bt = indianSessionBucket(c.timestamp, bucketSec);
    const last = aggregated[aggregated.length - 1];
    if (!last || last.timestamp !== bt) {
      aggregated.push({ ...c, timestamp: bt });
    } else {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    }
  }
  return aggregated;
}
