// InvestMant 24x7 Autonomous AI Demo ($100) Paper Trader Backend
// Runs every 1 minute via Cloudflare Workers Cron Trigger — even when phone & PC are OFF.
// Persists full account ledger, recommendations, trades, post-mortems, events, and
// crisp annotated SVG candlestick screenshots inside Cloudflare D1 ('investmant-autodemo-db').

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

const ACTIVE_PAIRS = [
  // India (NSE / BSE)
  { key: 'NSE:99926000', label: 'NIFTY', group: 'india', tag: 'IN', yahoo: '^NSEI', cur: ['INR'] },
  { key: 'NSE:99926009', label: 'BANKNIFTY', group: 'india', tag: 'IN', yahoo: '^NSEBANK', cur: ['INR'] },
  { key: 'BSE:99919000', label: 'SENSEX', group: 'india', tag: 'IN', yahoo: '^BSESN', cur: ['INR'] },
  { key: 'NSE:RELIANCE', label: 'RELIANCE', group: 'india', tag: 'IN', yahoo: 'RELIANCE.NS', cur: ['INR'] },
  { key: 'NSE:HDFCBANK', label: 'HDFCBANK', group: 'india', tag: 'IN', yahoo: 'HDFCBANK.NS', cur: ['INR'] },
  { key: 'NSE:ICICIBANK', label: 'ICICIBANK', group: 'india', tag: 'IN', yahoo: 'ICICIBANK.NS', cur: ['INR'] },
  { key: 'NSE:INFY', label: 'INFY', group: 'india', tag: 'IN', yahoo: 'INFY.NS', cur: ['INR'] },
  { key: 'NSE:TCS', label: 'TCS', group: 'india', tag: 'IN', yahoo: 'TCS.NS', cur: ['INR'] },
  { key: 'NSE:SBIN', label: 'SBIN', group: 'india', tag: 'IN', yahoo: 'SBIN.NS', cur: ['INR'] },
  { key: 'NSE:BHARTIARTL', label: 'BHARTIARTL', group: 'india', tag: 'IN', yahoo: 'BHARTIARTL.NS', cur: ['INR'] },
  { key: 'NSE:LT', label: 'LT', group: 'india', tag: 'IN', yahoo: 'LT.NS', cur: ['INR'] },
  // Forex & Metals
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F', cur: ['USD'] },
  { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F', cur: ['USD'] },
  { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex', tag: 'FX', yahoo: 'EURUSD=X', cur: ['EUR', 'USD'] },
  { key: 'MT5:GBPUSD', label: 'GBPUSD', group: 'forex', tag: 'FX', yahoo: 'GBPUSD=X', cur: ['GBP', 'USD'] },
  { key: 'MT5:USDJPY', label: 'USDJPY', group: 'forex', tag: 'FX', yahoo: 'USDJPY=X', cur: ['USD', 'JPY'] },
  { key: 'MT5:GBPJPY', label: 'GBPJPY', group: 'forex', tag: 'FX', yahoo: 'GBPJPY=X', cur: ['GBP', 'JPY'] },
  { key: 'MT5:AUDUSD', label: 'AUDUSD', group: 'forex', tag: 'FX', yahoo: 'AUDUSD=X', cur: ['AUD', 'USD'] },
  // Crypto Spot (Binance + Yahoo fallback)
  { key: 'BINANCE:BTCUSDT', label: 'BTCUSDT', group: 'crypto', tag: 'CR', binance: 'BTCUSDT', yahoo: 'BTC-USD', cur: ['USD'] },
  { key: 'BINANCE:ETHUSDT', label: 'ETHUSDT', group: 'crypto', tag: 'CR', binance: 'ETHUSDT', yahoo: 'ETH-USD', cur: ['USD'] },
  { key: 'BINANCE:SOLUSDT', label: 'SOLUSDT', group: 'crypto', tag: 'CR', binance: 'SOLUSDT', yahoo: 'SOL-USD', cur: ['USD'] },
  { key: 'BINANCE:BNBUSDT', label: 'BNBUSDT', group: 'crypto', tag: 'CR', binance: 'BNBUSDT', yahoo: 'BNB-USD', cur: ['USD'] },
  { key: 'BINANCE:XRPUSDT', label: 'XRPUSDT', group: 'crypto', tag: 'CR', binance: 'XRPUSDT', yahoo: 'XRP-USD', cur: ['USD'] },
  // Mudrex Perpetual Futures (24/7 + Yahoo fallback)
  { key: 'MUDREX:BTCUSDT', label: 'BTCUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'BTC/USDT', yahoo: 'BTC-USD', cur: ['USD'] },
  { key: 'MUDREX:ETHUSDT', label: 'ETHUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'ETH/USDT', yahoo: 'ETH-USD', cur: ['USD'] },
  { key: 'MUDREX:SOLUSDT', label: 'SOLUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'SOL/USDT', yahoo: 'SOL-USD', cur: ['USD'] },
  { key: 'MUDREX:XAUUSDT', label: 'XAUUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAU/USDT', yahoo: 'GC=F', cur: ['USD'] },
  { key: 'MUDREX:XAGUSDT', label: 'XAGUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAG/USDT', yahoo: 'SI=F', cur: ['USD'] },
  { key: 'MUDREX:NVDAUSDT', label: 'NVDA.P', group: 'futures', tag: 'FUT', mudrex: 'NVDA/USDT', yahoo: 'NVDA', cur: ['USD'] },
  { key: 'MUDREX:TSLAUSDT', label: 'TSLA.P', group: 'futures', tag: 'FUT', mudrex: 'TSLA/USDT', yahoo: 'TSLA', cur: ['USD'] },
];
const PAIR_MAP = Object.fromEntries(ACTIVE_PAIRS.map((p) => [p.key, p]));

const FX_SPREAD_QUOTE = { EURUSD: 0.00008, GBPUSD: 0.00011, AUDUSD: 0.00009, USDJPY: 0.01, GBPJPY: 0.018, XAUUSD: 0.25, XAGUSD: 0.02 };
const FUT_SPREAD_PCT = { BTCUSDT: 0.0001, ETHUSDT: 0.00015, SOLUSDT: 0.0003, XAUUSDT: 0.0002, XAGUSDT: 0.00025, NVDAUSDT: 0.0004, TSLAUSDT: 0.0004 };

const DEFAULT_SETTINGS = {
  autoTrade: true,
  allowConditionalArm: true,
  multiTf: true,
  maxPerSymbol: 2,
  spotMaxMarginUsd: 25.0,
  dynamicRisk: true,
  minRiskUsd: 1.0,
  maxRiskUsd: 10.0,
  riskPct: 2.0,
  dailyLossCapPct: 15.0,
  maxOpen: 8,
  maxLev: 20,
  fxMaxLev: 100,
  usdInr: 85.0,
  usdJpy: 155.0,
  tf: '1H',
  minScoreBuy: 62,
  maxScoreSell: 38,
  minChecklist: 4,
  fxCommissionMode: 'standard',
};

const FAST_5M_KEYS = ['MT5:XAUUSD', 'MUDREX:XAUUSDT', 'MUDREX:ETHUSDT', 'MUDREX:SOLUSDT'];
const MID_15M_KEYS = [
  'MT5:XAUUSD', 'MUDREX:XAUUSDT', 'MT5:XAGUSD', 'MUDREX:XAGUSDT',
  'MUDREX:BTCUSDT', 'MUDREX:ETHUSDT', 'MUDREX:SOLUSDT',
  'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT', 'BINANCE:XRPUSDT',
  'MT5:EURUSD', 'MT5:GBPUSD', 'MT5:USDJPY', 'MT5:GBPJPY', 'MT5:AUDUSD',
];

function buildActiveScans(baseTf = '1H', multiTf = true) {
  const seen = new Set();
  const baseQ = [];
  const fastQ = [];
  const pushUnique = (q, pair, tf) => {
    if (!pair) return;
    const id = `${pair.key}|${tf}`;
    if (seen.has(id)) return;
    seen.add(id);
    q.push({ pair, tf, scanId: id });
  };
  for (const p of ACTIVE_PAIRS) pushUnique(baseQ, p, baseTf);
  if (multiTf !== false) {
    for (let i = 0; i < Math.max(FAST_5M_KEYS.length, MID_15M_KEYS.length); i++) {
      if (i < FAST_5M_KEYS.length) pushUnique(fastQ, PAIR_MAP[FAST_5M_KEYS[i]], '5m');
      if (i < MID_15M_KEYS.length) pushUnique(fastQ, PAIR_MAP[MID_15M_KEYS[i]], '15m');
    }
  }
  // Interleave fast (5m/15m Gold & Crypto/FX) across every batch so short-TF signals are checked every 1-2 min!
  const out = [];
  let bi = 0, fi = 0;
  while (bi < baseQ.length || fi < fastQ.length) {
    for (let k = 0; k < 2 && bi < baseQ.length; k++) out.push(baseQ[bi++]);
    if (fi < fastQ.length) out.push(fastQ[fi++]);
  }
  return out;
}

// Verified live against Binance Spot (/api/v3/exchangeInfo), Binance USD-M Futures (/fapi/v1/exchangeInfo),
// Exness/MT5 Standard specs, and 2026 SEBI NSE/BSE F&O lot sizes.
const LOT_SPECS = {
  'NSE:99926000': { id: 'NIFTY', market: 'india_index', venue: 'NSE F&O', contractSize: 65, minLot: 1, lotStep: 1, minUnits: 65, unitStep: 65, minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false },
  'NSE:99926009': { id: 'BANKNIFTY', market: 'india_index', venue: 'NSE F&O', contractSize: 30, minLot: 1, lotStep: 1, minUnits: 30, unitStep: 30, minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false },
  'BSE:99919000': { id: 'SENSEX', market: 'india_index', venue: 'BSE F&O', contractSize: 20, minLot: 1, lotStep: 1, minUnits: 20, unitStep: 20, minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false },
  'MT5:XAUUSD': { id: 'XAUUSD', market: 'metal', venue: 'Exness Std', contractSize: 100, minLot: 0.01, lotStep: 0.01, minUnits: 1, unitStep: 1, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'oz', usdBase: false },
  'MT5:XAGUSD': { id: 'XAGUSD', market: 'metal', venue: 'Exness Std', contractSize: 5000, minLot: 0.01, lotStep: 0.01, minUnits: 50, unitStep: 50, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'oz', usdBase: false },
  'MT5:EURUSD': { id: 'EURUSD', market: 'forex', venue: 'Exness Std', contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false },
  'MT5:GBPUSD': { id: 'GBPUSD', market: 'forex', venue: 'Exness Std', contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false },
  'MT5:AUDUSD': { id: 'AUDUSD', market: 'forex', venue: 'Exness Std', contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false },
  'MT5:USDJPY': { id: 'USDJPY', market: 'forex', venue: 'Exness Std', contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'USD', usdBase: true },
  'MT5:GBPJPY': { id: 'GBPJPY', market: 'forex', venue: 'Exness Std', contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000, minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'GBP', usdBase: false },
  'BINANCE:BTCUSDT': { id: 'BTCUSDT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.00001, lotStep: 0.00001, minUnits: 0.00001, unitStep: 0.00001, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'BTC', qtyUnit: 'BTC', usdBase: false },
  'BINANCE:ETHUSDT': { id: 'ETHUSDT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.0001, lotStep: 0.0001, minUnits: 0.0001, unitStep: 0.0001, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'ETH', qtyUnit: 'ETH', usdBase: false },
  'BINANCE:SOLUSDT': { id: 'SOLUSDT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'SOL', qtyUnit: 'SOL', usdBase: false },
  'BINANCE:BNBUSDT': { id: 'BNBUSDT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'BNB', qtyUnit: 'BNB', usdBase: false },
  'BINANCE:XRPUSDT': { id: 'XRPUSDT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.1, lotStep: 0.1, minUnits: 0.1, unitStep: 0.1, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'XRP', qtyUnit: 'XRP', usdBase: false },
  'MUDREX:BTCUSDT': { id: 'BTCUSDT.P', market: 'futures', venue: 'Perp Futures', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 50, defaultLev: 20, maxLev: 25, lotUnit: 'BTC', qtyUnit: 'BTC', usdBase: false },
  'MUDREX:ETHUSDT': { id: 'ETHUSDT.P', market: 'futures', venue: 'Perp Futures', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 20, defaultLev: 20, maxLev: 25, lotUnit: 'ETH', qtyUnit: 'ETH', usdBase: false },
  'MUDREX:SOLUSDT': { id: 'SOLUSDT.P', market: 'futures', venue: 'Perp Futures', contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01, minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'SOL', qtyUnit: 'SOL', usdBase: false },
  'MUDREX:XAUUSDT': { id: 'XAUUSDT.P', market: 'futures', venue: 'Gold Perp', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'XAU', qtyUnit: 'oz', usdBase: false },
  'MUDREX:XAGUSDT': { id: 'XAGUSDT.P', market: 'futures', venue: 'Silver Perp', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'XAG', qtyUnit: 'oz', usdBase: false },
  'MUDREX:NVDAUSDT': { id: 'NVDA.P', market: 'futures', venue: 'US Eq Perp', contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01, minNotionalUsd: 5, defaultLev: 10, maxLev: 10, lotUnit: 'NVDA', qtyUnit: 'sh', usdBase: false },
  'MUDREX:TSLAUSDT': { id: 'TSLA.P', market: 'futures', venue: 'US Eq Perp', contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01, minNotionalUsd: 5, defaultLev: 10, maxLev: 10, lotUnit: 'TSLA', qtyUnit: 'sh', usdBase: false },
};
function decimalsForStep(step) {
  const s = Number(step) || 1;
  if (s >= 1) return 0;
  const txt = s.toFixed(10).replace(/0+$/, '');
  const idx = txt.indexOf('.');
  return idx >= 0 ? txt.length - idx - 1 : 0;
}
function snapDown(value, step) {
  const v = Number(value) || 0, st = Number(step) || 1;
  if (v <= 0 || st <= 0) return 0;
  return Number((Math.floor(v / st + 1e-9) * st).toFixed(decimalsForStep(st)));
}
function getLotSpec(pairOrKey) {
  const key = typeof pairOrKey === 'string' ? pairOrKey.toUpperCase() : String(pairOrKey?.key || pairOrKey?.symbol || '').toUpperCase();
  if (LOT_SPECS[key]) return LOT_SPECS[key];
  if (key.startsWith('NSE:') || key.startsWith('BSE:') || pairOrKey?.group === 'india') {
    return { id: key.split(':').pop() || 'EQ', market: 'india_eq', venue: 'NSE Cash MIS', contractSize: 1, minLot: 1, lotStep: 1, minUnits: 1, unitStep: 1, minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'sh', qtyUnit: 'sh', usdBase: false };
  }
  return { id: key.split(':').pop() || 'SPOT', market: 'crypto', venue: 'Binance Spot', contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001, minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'unit', qtyUnit: 'unit', usdBase: false };
}
function formatMinSpec(spec) {
  if (spec.market === 'forex' || spec.market === 'metal') return `Min ${spec.minLot} lot (${spec.minUnits.toLocaleString()} ${spec.qtyUnit})`;
  if (spec.market === 'india_index') return `Min 1 lot (${spec.contractSize} qty)`;
  if (spec.market === 'india_eq') return 'Min 1 share (int)';
  return `Min ${spec.minLot} ${spec.lotUnit}${spec.minNotionalUsd > 0 ? ` · $${spec.minNotionalUsd}+` : ''}`;
}
function formatLotLabel(spec, lots, units) {
  if (spec.market === 'forex' || spec.market === 'metal') return `${Number(lots).toFixed(decimalsForStep(spec.lotStep))} lot (${Math.round(units).toLocaleString()} ${spec.qtyUnit})`;
  if (spec.market === 'india_index') return `${Math.round(lots)} lot${Math.round(lots) === 1 ? '' : 's'} (${Math.round(units)} qty)`;
  if (spec.market === 'india_eq') return `${Math.round(units)} share${Math.round(units) === 1 ? '' : 's'}`;
  return `${Number(units).toFixed(decimalsForStep(spec.unitStep))} ${spec.lotUnit}`;
}
function resolveAssetLeverage(spec, settings = {}) {
  if (spec.market === 'crypto') return 1;
  if (spec.market === 'forex' || spec.market === 'metal') {
    const fxLev = Number(settings.fxMaxLev);
    return Math.max(1, Math.min(spec.maxLev, Number.isFinite(fxLev) && fxLev >= 1 ? fxLev : spec.defaultLev));
  }
  const u = Number(settings.maxLev);
  return Math.max(1, Math.min(spec.maxLev, Number.isFinite(u) && u >= 1 ? u : spec.defaultLev));
}
function sizePositionForAsset({ pair, entry, sl, quoteToUsd: qUsdIn = 1, equityUsd = 100, freeMarginUsd = 100, targetRiskUsdOverride = 0, maxFlexRiskUsd = 0, convictionGrade = '', settings = {} }) {
  const spec = getLotSpec(pair);
  const px = Number(entry), stop = Number(sl), qUsd = Math.max(0, Number(qUsdIn) || 1);
  const stopDistUsd = Math.abs(px - stop) * qUsd;
  if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(stopDistUsd) || stopDistUsd <= 0) {
    return { ok: false, blocked: 'INVALID_SL', spec, minSpecLabel: formatMinSpec(spec), reason: 'Invalid entry/SL distance' };
  }
  const lev = resolveAssetLeverage(spec, settings);
  const riskPct = Math.max(0.25, Math.min(10, Number(settings.riskPct) || 2.0));
  const hardMaxRisk = Math.max(1, Math.min(10, Number(settings.maxRiskUsd) || 10.0));
  const baseEquity = Math.max(1, Number(equityUsd) || 100);
  const targetRiskUsd = targetRiskUsdOverride > 0
    ? Math.min(hardMaxRisk, Number(targetRiskUsdOverride))
    : Math.max(0.25, Math.min(hardMaxRisk, baseEquity * (riskPct / 100)));
  const flexCapUsd = maxFlexRiskUsd > 0 ? Math.min(hardMaxRisk, Number(maxFlexRiskUsd)) : targetRiskUsd;
  const notionalPerUnitUsd = spec.usdBase ? 1 : (px * qUsd);
  const marginPerUnitUsd = notionalPerUnitUsd / lev;
  const minLotNotionalUsd = spec.minUnits * notionalPerUnitUsd;
  const minLotMarginUsd = spec.minUnits * marginPerUnitUsd;
  const minLotRiskUsd = spec.minUnits * stopDistUsd;
  const minLotLabel = formatLotLabel(spec, spec.minLot, spec.minUnits);

  let rawUnits = targetRiskUsd / stopDistUsd;
  const spotCapUsd = Math.max(5, Math.min(100, Number(settings.spotMaxMarginUsd) || 25));
  let usableMarginUsd = Math.max(0, freeMarginUsd) * 0.85;
  if (spec.market === 'crypto') usableMarginUsd = Math.min(usableMarginUsd, spotCapUsd);
  let capped = false;
  if (rawUnits * marginPerUnitUsd > usableMarginUsd) { rawUnits = usableMarginUsd / marginPerUnitUsd; capped = true; }
  let units = snapDown(rawUnits, spec.unitStep);
  let flexed = false, flexNote = '';
  if (units < spec.minUnits && minLotRiskUsd <= flexCapUsd && minLotMarginUsd <= usableMarginUsd && freeMarginUsd >= 3) {
    units = spec.minUnits;
    flexed = true;
    flexNote = `Adjusted $${targetRiskUsd.toFixed(2)}→$${minLotRiskUsd.toFixed(2)} (min ${minLotLabel}${convictionGrade ? `, ${convictionGrade}` : ''})`;
  }
  const lots = snapDown(units / spec.contractSize, spec.lotStep);
  if (units < spec.minUnits) {
    const reason = (minLotRiskUsd > flexCapUsd && minLotMarginUsd > usableMarginUsd)
      ? `SKIP: Min ${minLotLabel} needs $${minLotMarginUsd.toFixed(2)} margin (free $${freeMarginUsd.toFixed(2)}) & SL risk $${minLotRiskUsd.toFixed(2)} > $${flexCapUsd.toFixed(2)} cap`
      : minLotRiskUsd > flexCapUsd
        ? `SKIP: Min ${minLotLabel} SL risk $${minLotRiskUsd.toFixed(2)} > $${flexCapUsd.toFixed(2)} cap${convictionGrade ? ` (${convictionGrade})` : ''}`
        : `SKIP: Min ${minLotLabel} needs $${minLotMarginUsd.toFixed(2)} margin at ${lev}x (usable $${usableMarginUsd.toFixed(2)})`;
    return {
      ok: false, blocked: minLotRiskUsd > flexCapUsd ? 'LOT_TOO_BIG' : 'LOW_MARGIN', spec, leverageUsed: lev,
      minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
      minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)), reason,
    };
  }
  const notionalUsd = units * notionalPerUnitUsd;
  const marginUsd = notionalUsd / lev;
  const actualRiskUsd = units * stopDistUsd;
  if (spec.minNotionalUsd > 0 && notionalUsd < spec.minNotionalUsd) {
    return {
      ok: false, blocked: 'MIN_NOTIONAL', spec, leverageUsed: lev, minSpecLabel: formatMinSpec(spec),
      minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)), minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)),
      minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
      reason: `SKIP: Notional $${notionalUsd.toFixed(2)} < min $${spec.minNotionalUsd} (${spec.venue})`,
    };
  }
  const maxSafeMarginUsd = freeMarginUsd * 0.92;
  if (freeMarginUsd < 3 || marginUsd > maxSafeMarginUsd) {
    return {
      ok: false, blocked: 'LOW_MARGIN', spec, leverageUsed: lev, minSpecLabel: formatMinSpec(spec),
      minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)), minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)),
      minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
      reason: freeMarginUsd < 3
        ? `SKIP: Free margin $${freeMarginUsd.toFixed(2)} < $3.00 min reserve`
        : `SKIP: Margin $${marginUsd.toFixed(2)} > usable $${maxSafeMarginUsd.toFixed(2)} (free $${freeMarginUsd.toFixed(2)})`,
    };
  }
  const tp1CloseUnits = snapDown(units * 0.5, spec.unitStep);
  const canPartialClose = tp1CloseUnits >= spec.minUnits && (units - tp1CloseUnits) >= spec.minUnits;
  return {
    ok: true, spec, venue: spec.venue, minSpecLabel: formatMinSpec(spec), units, lots,
    lotLabel: formatLotLabel(spec, lots, units), contractSize: spec.contractSize, minLot: spec.minLot,
    lotStep: spec.lotStep, unitStep: spec.unitStep, minUnits: spec.minUnits, minNotionalUsd: spec.minNotionalUsd,
    leverageUsed: lev, quoteToUsd: qUsd, notionalUsd: Number(notionalUsd.toFixed(2)), marginUsd: Number(marginUsd.toFixed(2)),
    riskUsd: Number(actualRiskUsd.toFixed(2)), targetRiskUsd: Number(targetRiskUsd.toFixed(2)),
    minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)), minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)),
    effLev: Number((notionalUsd / baseEquity).toFixed(2)), canPartialClose,
    tp1CloseUnits: canPartialClose ? tp1CloseUnits : 0, capped, flexed, flexNote,
  };
}

function getRecentLossStreak(trades = []) {
  const closed = trades
    .filter((t) => t.status === 'CLOSED' && (t.postMortem?.outcome === 'WIN' || t.postMortem?.outcome === 'LOSS'))
    .sort((a, b) => String(b.closedAt || '').localeCompare(String(a.closedAt || '')));
  let s = 0;
  for (const t of closed) { if (t.postMortem.outcome === 'LOSS') s++; else break; }
  return s;
}

function evaluateConviction({
  score = 50, side = 'LONG', checklistPassed = 0, checklistTotal = 9, htfBias = '', adx = null,
  winProbPct = 40, beWrPct = 36, evUsd = 0, newsRisk = 'LOW', costPctOfRisk = 0,
  bbSqueeze = false, hasSweep = false, hasFvg = false, emaAligned = false, macdAligned = false,
  recentLossStreak = 0, equityUsd = 100, dailyCapUsd = 15, dailyLossUsd = 0, settings = {},
}) {
  const dynamicOn = settings.dynamicRisk !== false;
  const minRiskUsd = Math.max(0.5, Math.min(5, Number(settings.minRiskUsd) || 1.0));
  const maxRiskUsd = Math.max(minRiskUsd, Math.min(10, Number(settings.maxRiskUsd) || 10.0));
  const flatRiskPct = Math.max(0.25, Math.min(10, Number(settings.riskPct) || 2.0));
  const baseEquity = Math.max(1, Number(equityUsd) || 100);
  const edgeVsBe = Number(winProbPct) - Number(beWrPct);
  const dist = Math.abs((Number(score) || 50) - 50);
  const htf = String(htfBias || '').toUpperCase();
  const htfAligned = (side === 'LONG' && htf.includes('BULL')) || (side === 'SHORT' && htf.includes('BEAR'));
  const htfConflict = (side === 'LONG' && htf.includes('BEAR')) || (side === 'SHORT' && htf.includes('BULL'));
  const remDaily = Math.max(0, Number(dailyCapUsd) - Number(dailyLossUsd));
  const eqHardCap = Math.min(maxRiskUsd, baseEquity * 0.10);
  const base = { grade: 'NONE', tier: 'SKIP', autoMode: 'HOLD', targetRiskUsd: 0, maxFlexRiskUsd: 0, edgeVsBePct: Number(edgeVsBe.toFixed(1)), htfAligned, convictionPts: 0, summary: '' };
  if (!dynamicOn) {
    const flat = Number(Math.min(maxRiskUsd, Math.max(0.25, baseEquity * (flatRiskPct / 100))).toFixed(2));
    const ok = newsRisk !== 'HIGH' && evUsd > 0 && checklistPassed >= 5 && dist >= 10;
    return { ...base, grade: ok ? 'FLAT' : 'NONE', tier: ok ? 'STANDARD' : 'SKIP', autoMode: ok && dist >= 18 && checklistPassed >= 6 ? 'LIVE' : ok ? 'ARM' : 'HOLD', targetRiskUsd: flat, maxFlexRiskUsd: Math.min(eqHardCap, Math.max(flat, minRiskUsd)), summary: ok ? `Flat ${flatRiskPct}% ($${flat.toFixed(2)})` : 'Flat mode wait' };
  }
  if (newsRisk === 'HIGH') return { ...base, summary: 'Blocked: High-impact news' };
  if (costPctOfRisk >= 35) return { ...base, summary: `Blocked: Cost ${costPctOfRisk}% of SL (>35%)` };
  if (remDaily < minRiskUsd) return { ...base, summary: `Daily guard: $${remDaily.toFixed(2)} left` };
  if (checklistPassed < 5) return { ...base, summary: `Wait: SMC ${checklistPassed}/${checklistTotal} (<5/9)` };
  if (evUsd <= 0 || edgeVsBe < 3.0) return { ...base, summary: `Wait: Weak edge (+${edgeVsBe.toFixed(1)}% vs BE)` };
  if (htfConflict && dist < 24) return { ...base, summary: `Wait: Counter-HTF (${htfBias})` };
  let pts = Math.min(28, dist * 1.1) + Math.min(24, Math.max(0, checklistPassed - 3) * 4.0) + (htfAligned ? 14 : 0) + Math.min(14, Math.max(0, edgeVsBe) * 0.9);
  if (Number.isFinite(adx)) pts += adx >= 25 ? 8 : adx >= 20 ? 5 : 0; else pts += emaAligned ? 5 : 0;
  pts += (hasSweep ? 5 : 0) + (hasFvg ? 3 : 0) + (bbSqueeze ? 3 : 0) + (macdAligned ? 3 : 0) - (newsRisk === 'MEDIUM' ? 6 : 0) - (recentLossStreak >= 2 ? 8 : 0);
  pts = Math.round(Math.max(0, Math.min(100, pts)));
  let grade = 'NONE', tier = 'SKIP', autoMode = 'HOLD', rawRisk = 0, flexCap = 0;
  if (pts >= 74 && checklistPassed >= 8 && htfAligned && newsRisk === 'LOW' && edgeVsBe >= 12 && recentLossStreak < 2) {
    grade = 'A+'; tier = 'MAX CONVICTION'; autoMode = 'LIVE'; rawRisk = Math.min(maxRiskUsd, 8.0 + (pts - 74) * 0.25); flexCap = maxRiskUsd;
  } else if (pts >= 60 && checklistPassed >= 7 && htfAligned && newsRisk === 'LOW' && edgeVsBe >= 9) {
    grade = 'A'; tier = 'HIGH CONVICTION'; autoMode = 'LIVE'; rawRisk = 5.0 + ((pts - 60) / 14) * 2.5; flexCap = Math.min(maxRiskUsd, 8.0);
  } else if (pts >= 42 && checklistPassed >= 6 && (htfAligned || dist >= 16) && edgeVsBe >= 5.5) {
    grade = 'B'; tier = 'STRONG SETUP'; autoMode = (dist >= 16 && checklistPassed >= 7 && htfAligned) ? 'LIVE' : 'ARM'; rawRisk = 2.5 + ((pts - 42) / 18) * 2.0; flexCap = Math.min(maxRiskUsd, 5.0);
  } else if (pts >= 30 && checklistPassed >= 5 && dist >= 7 && htfAligned && edgeVsBe >= 4.0 && (emaAligned || hasSweep || hasFvg)) {
    grade = 'C'; tier = 'STANDARD SETUP'; autoMode = 'ARM'; rawRisk = 1.0 + ((pts - 30) / 12) * 1.0; flexCap = Math.min(maxRiskUsd, 2.75);
  } else {
    return { ...base, convictionPts: pts, summary: `Wait: Conviction ${pts}/100` };
  }
  if (recentLossStreak >= 2) { rawRisk *= 0.65; flexCap = Math.min(flexCap, 4.0); }
  const capNow = Math.max(0, Math.min(eqHardCap, remDaily));
  const targetRiskUsd = Number(Math.max(Math.min(minRiskUsd, capNow), Math.min(rawRisk, capNow)).toFixed(2));
  const maxFlexRiskUsd = Number(Math.min(flexCap, capNow).toFixed(2));
  if (targetRiskUsd < 0.5) return { ...base, convictionPts: pts, summary: `Daily guard: $${capNow.toFixed(2)} left` };
  return { grade, tier, autoMode, targetRiskUsd, maxFlexRiskUsd, convictionPts: pts, edgeVsBePct: Number(edgeVsBe.toFixed(1)), htfAligned, summary: `${grade} (${pts}/100) · Risk $${targetRiskUsd.toFixed(2)} (flex ≤$${maxFlexRiskUsd.toFixed(2)}) · ${autoMode}` };
}

function getMarketStatus(pairOrKey, nowMs = Date.now()) {
  const key = typeof pairOrKey === 'string' ? pairOrKey.toUpperCase() : String(pairOrKey?.key || pairOrKey?.symbol || '').toUpperCase();
  const group = typeof pairOrKey === 'object' ? String(pairOrKey?.group || '').toLowerCase() : '';
  const d = new Date(nowMs);
  const utcDay = d.getUTCDay();
  const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (group === 'india' || key.startsWith('NSE:') || key.startsWith('BSE:')) {
    const ist = new Date(nowMs + 330 * 60 * 1000);
    const istDay = ist.getUTCDay();
    const istMin = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (istDay === 0 || istDay === 6 || istMin < 555 || istMin >= 930) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'NSE CLOSED', reason: 'Indian market closed (Mon–Fri 09:15–15:30 IST).' };
    }
    if (istMin >= 920) return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before NSE 15:30 IST close.' };
    if (istMin >= 915) return { open: true, canEnter: false, shouldSquareOff: false, label: 'CLOSING SOON', reason: 'No new NSE entries in last 15 min before close.' };
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'NSE OPEN', reason: '' };
  }
  if (/NVDA|TSLA|AAPL/.test(key)) {
    if (utcDay === 0 || utcDay === 6 || utcMin < 870 || utcMin >= 1260) {
      return { open: false, canEnter: false, shouldSquareOff: true, label: 'US MKT CLOSED', reason: 'US stock market closed (Mon–Fri 20:00–02:30 IST).' };
    }
    if (utcMin >= 1250) return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before US market close.' };
    if (utcMin >= 1245) return { open: true, canEnter: false, shouldSquareOff: false, label: 'CLOSING SOON', reason: 'No new US stock entries in last 15 min.' };
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'US MKT OPEN', reason: '' };
  }
  if (group === 'forex' || key.startsWith('MT5:') || /XAU|XAG/.test(key)) {
    const isWknd = utcDay === 6 || (utcDay === 0 && utcMin < 1320) || (utcDay === 5 && utcMin >= 1260);
    if (isWknd) return { open: false, canEnter: false, shouldSquareOff: true, label: 'FX CLOSED', reason: 'Forex/Metals weekend closed (Sun 22:00–Fri 21:00 UTC).' };
    if (utcDay === 5 && utcMin >= 1250) return { open: true, canEnter: false, shouldSquareOff: true, label: 'PRE-CLOSE EXIT', reason: 'Auto square-off 10 min before Friday FX close.' };
    if ((utcDay === 5 && utcMin >= 1245) || (utcMin >= 1315 && utcMin < 1325)) return { open: true, canEnter: false, shouldSquareOff: false, label: 'ROLLOVER HOLD', reason: 'Pre-close / daily rollover spread protection.' };
    return { open: true, canEnter: true, shouldSquareOff: false, label: 'FX OPEN', reason: '' };
  }
  return { open: true, canEnter: true, shouldSquareOff: false, label: '24/7 OPEN', reason: '' };
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}
function fmtIst(msOrIso = Date.now()) {
  try {
    return new Date(msOrIso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }) + ' IST';
  } catch {
    return new Date().toISOString();
  }
}
function fmtPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (Math.abs(n) >= 10) return n.toFixed(2);
  return n.toFixed(5);
}
function usdFmt(v) {
  const n = Number(v) || 0;
  return `${n >= 0 ? '' : '-'}$${Math.abs(n).toFixed(2)}`;
}
function escXml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function jsonRes(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// ------------------------------------------------------------ D1 helpers
async function getAccount(env) {
  const row = await env.DB.prepare('SELECT * FROM account WHERE id = ?').bind('main').first();
  if (!row) {
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO account (id, starting_balance, cash_usd, locked_margin_usd, gross_realized_pnl_usd, realized_pnl_usd, total_fees_usd, total_spread_usd, total_slippage_usd, peak_equity_usd, max_drawdown_pct, daily_loss_date, daily_loss_usd, cursor_idx, settings_json, last_scan_at, last_cron_at, cron_runs, updated_at)
       VALUES ('main', 100, 100, 0, 0, 0, 0, 0, 0, 100, 0, ?, 0, 0, ?, '', '', 0, ?)`
    ).bind(now.slice(0, 10), JSON.stringify(DEFAULT_SETTINGS), now).run();
    return {
      id: 'main', startingBalance: 100, cashUsd: 100, lockedMarginUsd: 0,
      grossRealizedPnlUsd: 0, realizedPnlUsd: 0, totalFeesUsd: 0, totalSpreadUsd: 0, totalSlippageUsd: 0,
      peakEquityUsd: 100, maxDrawdownPct: 0, dailyLossDate: now.slice(0, 10), dailyLossUsd: 0,
      cursorIdx: 0, settings: { ...DEFAULT_SETTINGS }, lastScanAt: '', lastCronAt: '', cronRuns: 0, updatedAt: now,
    };
  }
  let settings = { ...DEFAULT_SETTINGS };
  try { settings = { ...DEFAULT_SETTINGS, ...JSON.parse(row.settings_json || '{}') }; } catch {}
  return {
    id: row.id,
    startingBalance: row.starting_balance,
    cashUsd: row.cash_usd,
    lockedMarginUsd: row.locked_margin_usd,
    grossRealizedPnlUsd: row.gross_realized_pnl_usd,
    realizedPnlUsd: row.realized_pnl_usd,
    totalFeesUsd: row.total_fees_usd,
    totalSpreadUsd: row.total_spread_usd,
    totalSlippageUsd: row.total_slippage_usd,
    peakEquityUsd: row.peak_equity_usd,
    maxDrawdownPct: row.max_drawdown_pct,
    dailyLossDate: row.daily_loss_date,
    dailyLossUsd: row.daily_loss_usd,
    cursorIdx: row.cursor_idx,
    settings,
    lastScanAt: row.last_scan_at,
    lastCronAt: row.last_cron_at,
    cronRuns: row.cron_runs,
    updatedAt: row.updated_at,
  };
}

async function saveAccount(env, a) {
  a.updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE account SET starting_balance=?, cash_usd=?, locked_margin_usd=?, gross_realized_pnl_usd=?, realized_pnl_usd=?, total_fees_usd=?, total_spread_usd=?, total_slippage_usd=?, peak_equity_usd=?, max_drawdown_pct=?, daily_loss_date=?, daily_loss_usd=?, cursor_idx=?, settings_json=?, last_scan_at=?, last_cron_at=?, cron_runs=?, updated_at=? WHERE id='main'`
  ).bind(
    a.startingBalance, a.cashUsd, a.lockedMarginUsd, a.grossRealizedPnlUsd, a.realizedPnlUsd,
    a.totalFeesUsd, a.totalSpreadUsd, a.totalSlippageUsd, a.peakEquityUsd, a.maxDrawdownPct,
    a.dailyLossDate, a.dailyLossUsd, a.cursorIdx, JSON.stringify(a.settings || DEFAULT_SETTINGS),
    a.lastScanAt || '', a.lastCronAt || '', a.cronRuns || 0, a.updatedAt,
  ).run();
}

async function addEvent(env, kind, symbol, message) {
  await env.DB.prepare('INSERT INTO events_log (id, at, kind, symbol, message) VALUES (?, ?, ?, ?, ?)')
    .bind(uid('ev'), new Date().toISOString(), kind, symbol || '', String(message).slice(0, 400)).run();
}

async function getAllTrades(env) {
  const { results } = await env.DB.prepare('SELECT payload_json FROM trades ORDER BY updated_at DESC LIMIT 120').all();
  return (results || []).map((r) => JSON.parse(r.payload_json));
}
async function upsertTrade(env, t) {
  t.updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO trades (id, symbol, status, side, opened_at, closed_at, updated_at, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, side=excluded.side, closed_at=excluded.closed_at, updated_at=excluded.updated_at, payload_json=excluded.payload_json`
  ).bind(t.id, t.symbol, t.status, t.side, t.openedAt || '', t.closedAt || '', t.updatedAt, JSON.stringify(t)).run();
}
async function getAllRecs(env) {
  const { results } = await env.DB.prepare('SELECT payload_json FROM recommendations ORDER BY priority DESC LIMIT 80').all();
  return (results || []).map((r) => JSON.parse(r.payload_json));
}
async function upsertRec(env, r) {
  await env.DB.prepare(
    `INSERT INTO recommendations (rec_id, symbol, display, grp, tag, tf, price, status_label, action, side, score, priority, payload_json, scanned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(rec_id) DO UPDATE SET price=excluded.price, status_label=excluded.status_label, action=excluded.action, side=excluded.side, score=excluded.score, priority=excluded.priority, payload_json=excluded.payload_json, scanned_at=excluded.scanned_at`
  ).bind(r.recId, r.symbol, r.display, r.group, r.tag, r.tf, r.price, r.statusLabel, r.action, r.side, r.score, r.priority, JSON.stringify(r), r.scannedAt).run();
}

// ------------------------------------------------------------ Market data fetchers
async function fetchBarsForPair(pair, tf = '1H') {
  if (pair.mudrex) {
    try {
      const agg = tf === '5m' ? '5t' : tf === '15m' ? '15t' : tf === '1D' ? '1d' : '1h';
      const endSec = Math.floor(Date.now() / 1000);
      const startSec = endSec - (tf === '1D' ? 300 * 86400 : tf === '5m' ? 2 * 86400 : tf === '15m' ? 5 * 86400 : 12 * 86400);
      const url = `https://trade.mudrex.com/fapi/v1/price/kline?assets=${encodeURIComponent(pair.mudrex)}&aggregation=${agg}&start_time=${startSec}&end_time=${endSec}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' } });
      if (r.ok) {
        const d = await r.json();
        const rows = Array.isArray(d?.data) ? d.data : Array.isArray(d?.data?.candles) ? d.data.candles : Array.isArray(d) ? d : [];
        const parsed = rows.slice(-160).map((x) => ({
          t: Number(x.timestamp ?? x.t ?? x.start_time ?? 0),
          o: Number(x.open ?? x.o),
          h: Number(x.high ?? x.h),
          l: Number(x.low ?? x.l),
          c: Number(x.close ?? x.c),
          v: Number(x.volume ?? x.v ?? 0),
        })).filter((b) => Number.isFinite(b.c) && b.c > 0);
        if (parsed.length >= 25) return parsed;
      }
    } catch {}
  }
  if (pair.binance) {
    const iv = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1d' : '1h';
    for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
      try {
        const url = `${host}/api/v3/klines?symbol=${pair.binance}&interval=${iv}&limit=160`;
        const r = await fetch(url, { signal: AbortSignal.timeout(4500), headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (r.ok) {
          const arr = await r.json();
          if (Array.isArray(arr) && arr.length >= 25) {
            return arr.map((k) => ({ t: k[0], o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) }));
          }
        }
      } catch {}
    }
  }
  if (pair.yahoo) {
    try {
      const iv = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1d' : '1h';
      const rng = tf === '5m' ? '5d' : tf === '15m' ? '10d' : tf === '1D' ? '1y' : '30d';
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(pair.yahoo)}?interval=${iv}&range=${rng}`;
      const r = await fetch(url, {
        signal: AbortSignal.timeout(5500),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0', Accept: 'application/json' },
      });
      if (r.ok) {
        const d = await r.json();
        const res0 = d?.chart?.result?.[0];
        const ts = res0?.timestamp || [];
        const q = res0?.indicators?.quote?.[0] || {};
        const out = [];
        for (let i = 0; i < ts.length; i++) {
          if (q.open?.[i] != null && q.close?.[i] != null) {
            out.push({ t: ts[i] * 1000, o: Number(q.open[i]), h: Number(q.high[i]), l: Number(q.low[i]), c: Number(q.close[i]), v: Number(q.volume?.[i] ?? 0) });
          }
        }
        if (out.length >= 25) return out.slice(-160);
      }
    } catch {}
  }
  return null;
}

async function fetchFfEventsCached() {
  try {
    const cache = caches.default;
    const key = new Request('https://internal-cache.investmant/ff_calendar_v1');
    const hit = await cache.match(key);
    if (hit) return await hit.json();
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'InvestMantCron/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const arr = Array.isArray(data) ? data : [];
    const clean = arr.filter((e) => /high/i.test(e.impact || '')).map((e) => ({
      title: e.title || 'High Impact News',
      country: String(e.country || '').toUpperCase(),
      impact: 'High',
      timeMs: Date.parse(e.date || '') || 0,
    }));
    await cache.put(key, new Response(JSON.stringify(clean), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=900' } }));
    return clean;
  } catch {
    return [];
  }
}

// ------------------------------------------------------------ Fast Quant Analyzer (<<1ms CPU per pair)
function emaArr(values, len) {
  const k = 2 / (len + 1);
  let e = values[0];
  const out = [e];
  for (let i = 1; i < values.length; i++) { e = values[i] * k + e * (1 - k); out.push(e); }
  return out;
}
function rsiLast(closes, len = 14) {
  if (closes.length < len + 2) return 50;
  let g = 0, l = 0;
  for (let i = 1; i <= len; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) g += d; else l -= d;
  }
  let avgG = g / len, avgL = l / len;
  for (let i = len + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgG = (avgG * (len - 1) + Math.max(0, d)) / len;
    avgL = (avgL * (len - 1) + Math.max(0, -d)) / len;
  }
  return avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
}
function atrLast(bars, len = 14) {
  if (bars.length < len + 2) return bars[bars.length - 1].c * 0.008;
  let trs = [];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1].c;
    trs.push(Math.max(b.h - b.l, Math.abs(b.h - p), Math.abs(b.l - p)));
  }
  let atr = trs.slice(0, len).reduce((s, x) => s + x, 0) / len;
  for (let i = len; i < trs.length; i++) atr = (atr * (len - 1) + trs[i]) / len;
  return atr;
}
function macdState(closes) {
  if (closes.length < 35) return { hist: 0, mom: 'neutral' };
  const e12 = emaArr(closes, 12), e26 = emaArr(closes, 26);
  const macdLine = e12.map((x, i) => x - e26[i]);
  const sig = emaArr(macdLine, 9);
  const n = macdLine.length - 1;
  const hNow = macdLine[n] - sig[n];
  const hPrev = macdLine[n - 1] - sig[n - 1];
  const mom = hNow >= 0 ? (hNow > hPrev ? 'exp_bull' : 'fade_bull') : (hNow < hPrev ? 'exp_bear' : 'fade_bear');
  return { hist: hNow, mom };
}
function bbState(closes) {
  if (closes.length < 25) return { squeeze: false, pctB: 50 };
  const slice = closes.slice(-20);
  const mean = slice.reduce((s, x) => s + x, 0) / 20;
  const std = Math.sqrt(slice.reduce((s, x) => s + (x - mean) ** 2, 0) / 20);
  const bw = mean > 0 ? ((std * 4) / mean) * 100 : 0;
  const last = closes[closes.length - 1];
  const pctB = std > 0 ? ((last - (mean - 2 * std)) / (4 * std)) * 100 : 50;
  return { squeeze: bw < 1.2, bw, pctB };
}
function adxLast(bars, len = 14) {
  if (!bars || bars.length < len * 2 + 2) return null;
  let trs = [], pms = [], mms = [];
  for (let i = 1; i < bars.length; i++) {
    const c = bars[i], p = bars[i - 1];
    trs.push(Math.max(c.h - c.l, Math.abs(c.h - p.c), Math.abs(c.l - p.c)));
    const up = c.h - p.h, dn = p.l - c.l;
    pms.push(up > dn && up > 0 ? up : 0);
    mms.push(dn > up && dn > 0 ? dn : 0);
  }
  let sTr = trs.slice(0, len).reduce((a, b) => a + b, 0);
  let sPm = pms.slice(0, len).reduce((a, b) => a + b, 0);
  let sMm = mms.slice(0, len).reduce((a, b) => a + b, 0);
  let dx = [];
  for (let i = len; i < trs.length; i++) {
    sTr = sTr - sTr / len + trs[i];
    sPm = sPm - sPm / len + pms[i];
    sMm = sMm - sMm / len + mms[i];
    const pdi = sTr > 0 ? (sPm / sTr) * 100 : 0;
    const mdi = sTr > 0 ? (sMm / sTr) * 100 : 0;
    dx.push((pdi + mdi) > 0 ? (Math.abs(pdi - mdi) / (pdi + mdi)) * 100 : 0);
  }
  if (dx.length < len) return dx.length ? dx[dx.length - 1] : null;
  let adx = dx.slice(0, len).reduce((a, b) => a + b, 0) / len;
  for (let i = len; i < dx.length; i++) adx = (adx * (len - 1) + dx[i]) / len;
  return Number(adx.toFixed(1));
}

function quoteToUsd(pair, price, settings) {
  if (pair.group === 'india') return 1 / (Number(settings.usdInr) || 85);
  if (pair.label === 'USDJPY') return price > 0 ? 1 / price : 1 / (Number(settings.usdJpy) || 155);
  if (pair.label.includes('JPY')) return 1 / (Number(settings.usdJpy) || 155);
  return 1.0;
}

function estimateCosts(pair, entry, sl, units, qUsd, settings) {
  const clean = pair.label.replace(/\.P$/, '').toUpperCase();
  const notionalUsd = entry * units * qUsd;
  let commPerSide = 0.0004, spreadVal = 0.00015, spreadQuote = entry * spreadVal, slipSide = 0.0001, label = 'NSE ~0.04%/side';
  if (pair.group === 'futures') {
    commPerSide = 0.0005; spreadVal = FUT_SPREAD_PCT[clean] ?? 0.00025; spreadQuote = entry * spreadVal; label = 'Mudrex 0.05%/side';
  } else if (pair.group === 'crypto') {
    commPerSide = 0.001; spreadVal = FUT_SPREAD_PCT[clean] ?? 0.0002; spreadQuote = entry * spreadVal; label = 'Binance 0.10%/side';
  } else if (pair.group === 'forex') {
    const ecn = settings.fxCommissionMode === 'ecn';
    commPerSide = ecn ? 0.000035 : 0; spreadQuote = FX_SPREAD_QUOTE[clean] ?? 0.00012; label = ecn ? 'FX ECN $7/lot' : 'FX Std ($0 Comm)';
  }
  const commEntryUsd = notionalUsd * commPerSide;
  const commExitUsd = notionalUsd * commPerSide;
  const commTotalUsd = commEntryUsd + commExitUsd;
  const spreadUsd = spreadQuote * units * qUsd;
  const slippageUsd = notionalUsd * slipSide * 2;
  const totalCostUsd = commTotalUsd + spreadUsd + slippageUsd;
  const grossRiskUsd = Math.abs(entry - sl) * units * qUsd;
  return {
    market: label,
    commEntryUsd: Number(commEntryUsd.toFixed(4)),
    commExitUsd: Number(commExitUsd.toFixed(4)),
    commTotalUsd: Number(commTotalUsd.toFixed(4)),
    spreadUsd: Number(spreadUsd.toFixed(4)),
    slippageUsd: Number(slippageUsd.toFixed(4)),
    totalCostUsd: Number(totalCostUsd.toFixed(4)),
    costPctOfRisk: grossRiskUsd > 0 ? Number(((totalCostUsd / grossRiskUsd) * 100).toFixed(1)) : 0,
    highCostWarn: grossRiskUsd > 0 && totalCostUsd / grossRiskUsd >= 0.22,
  };
}

function analyzePair(pair, tf, bars, ffEvents, account, equityUsd, freeMarginUsd, lossStreak = 0, dailyLossUsd = 0) {
  const closes = bars.map((b) => b.c);
  const last = bars[bars.length - 1];
  const price = last.c;
  const e20 = emaArr(closes, 20), e50 = emaArr(closes, 50), e100 = emaArr(closes, Math.min(100, closes.length));
  const n = closes.length - 1;
  const emaBull = price > e20[n] && e20[n] >= e50[n];
  const emaBear = price < e20[n] && e20[n] <= e50[n];
  const rsi = rsiLast(closes, 14);
  const atr = atrLast(bars, 14);
  const adx = adxLast(bars, 14);
  const macd = macdState(closes);
  const bb = bbState(closes);

  // Dealing range (last 60 bars)
  const rngSlice = bars.slice(-60);
  const hiR = Math.max(...rngSlice.map((b) => b.h));
  const loR = Math.min(...rngSlice.map((b) => b.l));
  const rangePct = hiR > loR ? ((price - loR) / (hiR - loR)) * 100 : 50;

  // Liquidity sweep & displacement
  const prevHi = Math.max(...bars.slice(-22, -2).map((b) => b.h));
  const prevLo = Math.min(...bars.slice(-22, -2).map((b) => b.l));
  const bullSweep = bars.slice(-4).some((b) => b.l < prevLo && b.c > prevLo);
  const bearSweep = bars.slice(-4).some((b) => b.h > prevHi && b.c < prevHi);

  // FVG check (last 12 bars)
  let bullFvg = false, bearFvg = false;
  for (let i = bars.length - 12; i < bars.length - 1; i++) {
    if (i < 2) continue;
    if (bars[i].l > bars[i - 2].h) bullFvg = true;
    if (bars[i].h < bars[i - 2].l) bearFvg = true;
  }

  // News Risk (High-impact Forex Factory event within +/- 90 min matching currency)
  const now = Date.now();
  const relNews = ffEvents.filter((e) => pair.cur.includes(e.country) && Math.abs(e.timeMs - now) <= 90 * 60 * 1000);
  const newsRisk = relNews.length ? 'HIGH' : ffEvents.some((e) => pair.cur.includes(e.country) && e.timeMs > now && e.timeMs - now <= 6 * 3600 * 1000) ? 'MEDIUM' : 'LOW';

  // 6-Pillar Scores (0..100)
  const pTrend = emaBull ? 76 : emaBear ? 24 : (price > e50[n] ? 58 : 42);
  const pMom = macd.mom === 'exp_bull' ? 74 : macd.mom === 'exp_bear' ? 26 : rsi > 58 ? 62 : rsi < 42 ? 38 : 50;
  const pSmc = 50 + (bullSweep ? 16 : 0) - (bearSweep ? 16 : 0) + (bullFvg ? 8 : 0) - (bearFvg ? 8 : 0);
  const pZone = rangePct <= 38 ? 72 : rangePct >= 62 ? 28 : 50;
  const pStruct = price > e100[n] ? 64 : 36;
  const pNews = newsRisk === 'HIGH' ? 25 : newsRisk === 'MEDIUM' ? 45 : 65;

  const score = Math.max(0, Math.min(100, Math.round(pTrend * 0.28 + pMom * 0.22 + pSmc * 0.2 + pZone * 0.14 + pStruct * 0.16)));
  const side = score >= 50 ? 'LONG' : 'SHORT';

  // 9-Step Checklist
  const checks = [
    emaBull || emaBear,
    side === 'LONG' ? pStruct >= 60 : pStruct <= 40,
    side === 'LONG' ? rangePct <= 55 : rangePct >= 45,
    side === 'LONG' ? bullSweep : bearSweep,
    side === 'LONG' ? bullFvg : bearFvg,
    side === 'LONG' ? macd.mom.includes('bull') : macd.mom.includes('bear'),
    rsi >= 32 && rsi <= 72,
    atr / price >= 0.001,
    newsRisk !== 'HIGH',
  ];
  const checklistPassed = checks.filter(Boolean).length;

  const s = account.settings || DEFAULT_SETTINGS;
  const riskDist = Math.max(atr * 1.5, price * 0.002);
  const entry = side === 'LONG' ? Number((price - atr * 0.25).toFixed(price < 10 ? 5 : 2)) : Number((price + atr * 0.25).toFixed(price < 10 ? 5 : 2));
  const sl = side === 'LONG' ? Number((entry - riskDist).toFixed(price < 10 ? 5 : 2)) : Number((entry + riskDist).toFixed(price < 10 ? 5 : 2));
  const tp1 = side === 'LONG' ? Number((entry + riskDist * 2.0).toFixed(price < 10 ? 5 : 2)) : Number((entry - riskDist * 2.0).toFixed(price < 10 ? 5 : 2));
  const tp2 = side === 'LONG' ? Number((entry + riskDist * 3.0).toFixed(price < 10 ? 5 : 2)) : Number((entry - riskDist * 3.0).toFixed(price < 10 ? 5 : 2));

  // Multi-Parameter Win Probability + Conviction Engine ($1-$10) + STRICT real-lot Sizing
  const qUsd = quoteToUsd(pair, entry, s);
  const spec = getLotSpec(pair);
  const minUnits = spec.minUnits;
  const minCostEst = estimateCosts(pair, entry, sl, minUnits, qUsd, s);
  const minRiskUsd = Math.max(0.25, minUnits * riskDist * qUsd);
  const minRew1Usd = minRiskUsd * 2.0;

  let winProbPct = 35 + Math.min(14, Math.abs(score - 50) * 0.45) + (checklistPassed - 4) * 2.8 + (adx != null ? (adx >= 25 ? 4 : adx < 18 ? -4 : 0) : 0) - (newsRisk === 'HIGH' ? 12 : newsRisk === 'MEDIUM' ? 4 : 0);
  winProbPct = Number(Math.max(18, Math.min(72, winProbPct)).toFixed(1));
  const beWrInit = Number(Math.min(95, ((minRiskUsd + minCostEst.totalCostUsd) / (minRiskUsd + minRew1Usd)) * 100).toFixed(1));
  const evInit = Number(((winProbPct / 100) * (minRew1Usd - minCostEst.totalCostUsd) - (1 - winProbPct / 100) * (minRiskUsd + minCostEst.totalCostUsd)).toFixed(2));
  const htfBias = pStruct >= 60 ? 'BULL' : 'BEAR';
  const emaAligned = (side === 'LONG' && emaBull) || (side === 'SHORT' && emaBear);
  const macdAligned = (side === 'LONG' && macd.mom.includes('bull')) || (side === 'SHORT' && macd.mom.includes('bear'));
  const dailyCapUsd = (account.startingBalance || 100) * ((Number(s.dailyLossCapPct) || 15) / 100);
  const conv = evaluateConviction({
    score, side, checklistPassed, checklistTotal: 9, htfBias, adx,
    winProbPct, beWrPct: beWrInit, evUsd: evInit, newsRisk, costPctOfRisk: minCostEst.costPctOfRisk,
    bbSqueeze: bb.squeeze, hasSweep: bullSweep || bearSweep, hasFvg: bullFvg || bearFvg,
    emaAligned, macdAligned, recentLossStreak: lossStreak, equityUsd, dailyCapUsd, dailyLossUsd, settings: s,
  });

  const sz = sizePositionForAsset({
    pair, entry, sl, quoteToUsd: qUsd, equityUsd, freeMarginUsd,
    targetRiskUsdOverride: conv.targetRiskUsd || 0,
    maxFlexRiskUsd: conv.maxFlexRiskUsd || 0,
    convictionGrade: conv.grade,
    settings: s,
  });
  const previewUnits = sz.ok ? sz.units : spec.minUnits;
  const actualRiskUsd = sz.ok ? sz.riskUsd : (sz.minLotRiskUsd || previewUnits * riskDist * qUsd);
  const marginUsd = sz.ok ? sz.marginUsd : (sz.minLotMarginUsd || 0);
  const costEst = estimateCosts(pair, entry, sl, previewUnits, qUsd, s);
  const rew1Usd = actualRiskUsd * 2.0;
  const beWrPct = Number(Math.min(95, ((actualRiskUsd + costEst.totalCostUsd) / (actualRiskUsd + rew1Usd)) * 100).toFixed(1));
  const evUsd = Number(((winProbPct / 100) * (rew1Usd - costEst.totalCostUsd) - (1 - winProbPct / 100) * (actualRiskUsd + costEst.totalCostUsd)).toFixed(2));

  const reasons = [];
  if (emaBull) reasons.push('EMA20>EMA50 Bullish trend');
  if (emaBear) reasons.push('EMA20<EMA50 Bearish trend');
  if (bullSweep) reasons.push('SSL Liquidity Sweep');
  if (bearSweep) reasons.push('BSL Liquidity Sweep');
  if (bullFvg || bearFvg) reasons.push(`${bullFvg ? 'Bull' : 'Bear'} FVG active`);
  if (bb.squeeze) reasons.push('BB Squeeze breakout coiling');
  reasons.push(`RSI ${rsi.toFixed(0)}${adx != null ? ` · ADX ${adx.toFixed(0)}` : ''} · Zone ${rangePct.toFixed(0)}%`);

  const mkt = getMarketStatus(pair);
  const statusLabel = !mkt.canEnter ? 'MKT CLOSED' : newsRisk === 'HIGH' ? 'NEWS BLOCK' : !sz.ok ? 'SIZE BLOCK' : conv.autoMode === 'LIVE' ? 'LIVE READY' : conv.autoMode === 'ARM' ? 'ARM PLAN' : 'HOLD';
  const action = (!mkt.canEnter || !sz.ok || conv.grade === 'NONE') ? 'WAIT' : conv.autoMode === 'LIVE' ? (side === 'LONG' ? 'BUY' : 'SELL') : 'WAIT';
  const priority = (statusLabel === 'LIVE READY' ? 1000 : statusLabel === 'ARM PLAN' ? 600 : statusLabel === 'MKT CLOSED' ? 10 : statusLabel === 'SIZE BLOCK' ? 80 : statusLabel === 'NEWS BLOCK' ? 100 : 200) + conv.convictionPts * 2 + checklistPassed * 8;

  return {
    recId: `${pair.key}|${tf}`,
    symbol: pair.key,
    display: pair.label,
    group: pair.group,
    tag: pair.tag,
    tf,
    price,
    action,
    statusLabel,
    marketOpen: mkt.open,
    canEnter: mkt.canEnter,
    marketLabel: mkt.label,
    marketReason: mkt.reason,
    score,
    side,
    entry,
    sl,
    tp1,
    tp2,
    atr,
    rr: 2.0,
    checklistPassed,
    checklistTotal: 9,
    tradeType: bullSweep || bearSweep ? 'Liquidity Sweep Reversal' : bb.squeeze ? 'Volatility Breakout' : (bullFvg || bearFvg) ? 'FVG Pullback' : 'Trend Continuation',
    htfBias: pStruct >= 60 ? 'BULL' : 'BEAR',
    newsRisk,
    newsNote: relNews[0]?.title || '',
    reasons,
    planReason: reasons.join(' · '),
    pillars: [
      { name: 'Trend EMA', score: pTrend },
      { name: 'Momentum', score: pMom },
      { name: 'SMC/Sweep', score: Math.max(0, Math.min(100, pSmc)) },
      { name: 'Range Zone', score: pZone },
      { name: 'Structure', score: pStruct },
      { name: 'News Safety', score: pNews },
    ],
    costEst,
    winProb: {
      winProbPct,
      beWrPct,
      edgeVsBePct: Number((winProbPct - beWrPct).toFixed(1)),
      evUsd,
      evR: actualRiskUsd > 0 ? Number((evUsd / actualRiskUsd).toFixed(2)) : 0,
      edgeStatus: evUsd > 0.1 ? 'POSITIVE EV' : evUsd >= -0.05 ? 'MARGINAL' : 'NEGATIVE EV',
      sourceLabel: '24x7 Server Rule Engine',
    },
    projection: sz.ok ? {
      worstSlNetUsd: Number((-(actualRiskUsd + costEst.totalCostUsd)).toFixed(2)),
      tp1NetUsd: Number((rew1Usd - costEst.totalCostUsd).toFixed(2)),
      tp2NetUsd: Number((actualRiskUsd * 3 - costEst.totalCostUsd).toFixed(2)),
      evUsd,
    } : null,
    estRiskUsd: sz.ok ? Number(actualRiskUsd.toFixed(2)) : null,
    estMarginUsd: sz.ok ? Number(marginUsd.toFixed(2)) : null,
    targetRiskUsd: conv.targetRiskUsd || 0,
    maxFlexRiskUsd: conv.maxFlexRiskUsd || 0,
    convictionGrade: conv.grade,
    convictionPts: conv.convictionPts,
    convictionSummary: conv.summary,
    flexNote: sz.flexNote || '',
    adx,
    sizeOk: !!sz.ok,
    sizeBlockReason: sz.ok ? '' : (sz.reason || ''),
    lots: sz.ok ? sz.lots : 0,
    lotLabel: sz.ok ? sz.lotLabel : '',
    venue: spec.venue,
    minSpecLabel: formatMinSpec(spec),
    leverageUsed: sz.leverageUsed ?? null,
    minLotRiskUsd: sz.minLotRiskUsd ?? null,
    minLotMarginUsd: sz.minLotMarginUsd ?? null,
    priority,
    scannedAt: new Date().toISOString(),
    scannedAtIst: fmtIst(),
  };
}

// ------------------------------------------------------------ Server-side SVG Annotated Candlestick Screenshot
function generateSvgShot(phase, trade, bars) {
  const W = 760, H = 400, padL = 16, padR = 90, padT = 58, padB = 52;
  const pW = W - padL - padR, pH = H - padT - padB;
  const slice = (bars || []).slice(-60);
  const isWin = phase === 'CLOSE' && (trade.totalPnlUsd || 0) > 0.005;
  const isLoss = phase === 'CLOSE' && (trade.totalPnlUsd || 0) < -0.005;
  const accent = phase === 'OPEN' ? '#3b82f6' : phase === 'TP1' ? '#10b981' : isWin ? '#10b981' : isLoss ? '#ef4444' : '#f59e0b';
  const badge = phase === 'OPEN' ? `OPEN ${trade.side}` : phase === 'TP1' ? 'TP1 HIT (50%+BE)' : `CLOSE ${isWin ? 'WIN' : isLoss ? 'LOSS' : 'BE'} · ${trade.exitReason || 'MANUAL'}`;

  const levels = [trade.entry, trade.currentSl ?? trade.sl, trade.tp1, trade.tp2, trade.exitPrice].map(Number).filter((x) => Number.isFinite(x) && x > 0);
  let lo = Infinity, hi = -Infinity;
  for (const b of slice) { if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
  for (const lv of levels) { if (lv < lo) lo = lv; if (lv > hi) hi = lv; }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) { lo = trade.entry * 0.985; hi = trade.entry * 1.015; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const yOf = (px) => (padT + ((hi - px) / (hi - lo)) * pH).toFixed(1);

  const grid = [0, 1, 2, 3, 4].map((g) => {
    const gy = (padT + (pH * g) / 4).toFixed(1);
    const gpx = hi - ((hi - lo) * g) / 4;
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="#18243a"/><text x="${W - padR + 6}" y="${gy}" fill="#64748b" font-size="9.5" dominant-baseline="middle">${escXml(fmtPx(gpx))}</text>`;
  }).join('');

  let candles = '';
  if (slice.length >= 2) {
    const step = pW / slice.length;
    const cw = Math.max(2, Math.floor(step * 0.62));
    candles = slice.map((b, k) => {
      const cx = (padL + k * step + step / 2).toFixed(1);
      const col = b.c >= b.o ? '#10b981' : '#ef4444';
      const yTop = Math.min(Number(yOf(b.o)), Number(yOf(b.c))).toFixed(1);
      const bh = Math.max(1.5, Math.abs(Number(yOf(b.c)) - Number(yOf(b.o)))).toFixed(1);
      return `<line x1="${cx}" y1="${yOf(b.h)}" x2="${cx}" y2="${yOf(b.l)}" stroke="${col}" stroke-width="1.1"/><rect x="${(Number(cx) - cw / 2).toFixed(1)}" y="${yTop}" width="${cw}" height="${bh}" fill="${col}"/>`;
    }).join('');
  }

  const lvl = (px, lbl, col, dash = '5,4') => {
    if (!Number.isFinite(Number(px)) || Number(px) <= 0) return '';
    const y = yOf(Number(px));
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${col}" stroke-width="1.4" stroke-dasharray="${dash}"/><rect x="${W - padR + 2}" y="${(Number(y) - 8).toFixed(1)}" width="84" height="16" rx="3" fill="${col}"/><text x="${W - padR + 6}" y="${y}" fill="#fff" font-size="9" font-weight="700" dominant-baseline="middle">${escXml(`${lbl} ${fmtPx(px)}`.slice(0, 14))}</text>`;
  };

  const costTot = Number(trade.costs?.totalCostUsd || 0);
  const net = Number(trade.totalPnlUsd || 0);
  const foot1 = `${trade.venue || 'Server'} ${trade.leverageUsed ? `${trade.leverageUsed}x` : ''} · ${trade.lotLabel || trade.initialUnits} · Score ${trade.score ?? '—'}/100 · Win% ${trade.winProb?.winProbPct ?? '—'}% · Fee $${costTot.toFixed(3)}`;
  const foot2 = phase === 'CLOSE'
    ? `Gross ${usdFmt(trade.grossPnlUsd || 0)} - Cost $${costTot.toFixed(3)} = NET ${usdFmt(net)} | ${trade.postMortem?.summary || ''}`
    : `Entry ${fmtPx(trade.entry)} · SL ${fmtPx(trade.currentSl ?? trade.sl)} · TP1 ${fmtPx(trade.tp1)} · Risk $${Number(trade.riskUsd || 0).toFixed(2)}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="font-family:system-ui,-apple-system,sans-serif">
<rect width="${W}" height="${H}" fill="#0c1322"/>
<rect width="${W}" height="46" fill="#111b2e"/>
<line x1="0" y1="46" x2="${W}" y2="46" stroke="#1f2d47"/>
<rect x="14" y="11" width="166" height="24" rx="6" fill="${accent}"/>
<text x="24" y="23" fill="#fff" font-size="11" font-weight="700" dominant-baseline="middle">${escXml(badge)}</text>
<text x="192" y="23" fill="#f1f5f9" font-size="13.5" font-weight="700" dominant-baseline="middle">${escXml(`${trade.display} · ${trade.tf}`)}</text>
<text x="${W - 14}" y="23" fill="#94a3b8" font-size="11" text-anchor="end" dominant-baseline="middle">${escXml(fmtIst())}</text>
${grid}${candles}
${lvl(trade.entry, 'EN', '#3b82f6')}
${lvl(trade.currentSl ?? trade.sl, trade.tp1Hit ? 'BE' : 'SL', trade.tp1Hit ? '#f59e0b' : '#ef4444')}
${lvl(trade.tp1, 'TP1', '#10b981')}
${lvl(trade.tp2, 'TP2', '#059669', '0')}
${phase === 'CLOSE' && trade.exitPrice ? `<circle cx="${W - padR - 14}" cy="${yOf(trade.exitPrice)}" r="6" fill="${accent}" stroke="#fff" stroke-width="1.5"/>` : ''}
<rect x="0" y="${H - 42}" width="${W}" height="42" fill="#111b2e"/>
<line x1="0" y1="${H - 42}" x2="${W}" y2="${H - 42}" stroke="#1f2d47"/>
<text x="14" y="${H - 26}" fill="#e2e8f0" font-size="10.5">${escXml(foot1.slice(0, 118))}</text>
<text x="14" y="${H - 11}" fill="#94a3b8" font-size="10">${escXml(foot2.slice(0, 120))}</text>
</svg>`;
}

async function saveSvgShot(env, phase, trade, bars) {
  const shotId = uid(`shot_${phase}`);
  const now = new Date().toISOString();
  const ist = fmtIst(now);
  const svg = generateSvgShot(phase, trade, bars);
  await env.DB.prepare(
    `INSERT INTO screenshots (shot_id, trade_id, symbol, display, phase, captured_at, captured_ist, pnl_usd, cost_usd, score, win_prob_pct, svg)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(shotId, trade.id, trade.symbol, trade.display, phase, now, ist, phase === 'CLOSE' ? Number((trade.totalPnlUsd || 0).toFixed(2)) : null, Number((trade.costs?.totalCostUsd || 0).toFixed(3)), trade.score ?? null, trade.winProb?.winProbPct ?? null, svg).run();
  return shotId;
}

function buildPostMortem(t) {
  const net = Number(t.totalPnlUsd || 0);
  const won = net > 0.005, lost = net < -0.005;
  const rMult = t.riskUsd > 0 ? Number((net / t.riskUsd).toFixed(2)) : 0;
  const tags = [], why = [];
  if (lost) {
    if ((t.side === 'LONG' && t.htfBias === 'BEAR') || (t.side === 'SHORT' && t.htfBias === 'BULL')) { tags.push('HTF_CONFLICT'); why.push('HTF trend opposite tha'); }
    if ((t.checklistPassed ?? 9) < 5) { tags.push('LOW_SMC_SCORE'); why.push(`SMC weak (${t.checklistPassed}/9)`); }
    if (t.newsRisk !== 'LOW') { tags.push('NEWS_SPIKE'); why.push(`News ${t.newsRisk} tha`); }
    if (!why.length) why.push('Normal SL — market reversal, capital protected inside $100 cap.');
  } else if (won) {
    why.push(t.exitReason === 'TP2' ? 'Full TP1 (50%+BE) → TP2 plan hit hua' : 'TP1 profit book + BE protection');
  } else {
    why.push('Breakeven exit — capital protected.');
  }
  return { outcome: won ? 'WIN' : lost ? 'LOSS' : 'BE', rMultiple: rMult, mistakeTags: tags, summary: won ? `Kyu Sahi Gaya: ${why.join(' · ')}` : lost ? `Kyu Galaat Hua: ${why.join(' · ')}` : why[0] };
}

function liveEquityOf(account, trades) {
  let unrealizedGross = 0, unrealizedNet = 0, estExitCosts = 0, openRiskUsd = 0, openCount = 0, armedCount = 0;
  for (const t of trades) {
    if (t.status === 'ARMED') armedCount++;
    if (t.status === 'OPEN' || t.status === 'PARTIAL') {
      openCount++;
      if (!t.tp1Hit) openRiskUsd += Number(t.riskUsd || 0);
      const dir = t.side === 'LONG' ? 1 : -1;
      const rem = Number(t.remainingUnits) || 0;
      const init = Number(t.initialUnits) || rem || 1;
      const gross = ((t.lastPrice ?? t.entry) - t.entry) * dir * rem * (t.quoteToUsd || 1);
      const remFrac = init > 0 ? Math.min(1, Math.max(0, rem / init)) : 1;
      const c = t.costs || {};
      const exitCost = ((Number(c.commExitUsd) || 0) + (Number(c.spreadUsd) || 0) + (Number(c.slippageUsd) || 0)) * remFrac;
      unrealizedGross += gross;
      unrealizedNet += (gross - exitCost);
      estExitCosts += exitCost;
    }
  }
  return {
    equityUsd: Number((account.cashUsd + account.lockedMarginUsd + unrealizedNet).toFixed(2)),
    grossEquityUsd: Number((account.cashUsd + account.lockedMarginUsd + unrealizedGross).toFixed(2)),
    unrealizedUsd: Number(unrealizedNet.toFixed(2)),
    unrealizedGrossUsd: Number(unrealizedGross.toFixed(2)),
    estExitCostsUsd: Number(estExitCosts.toFixed(2)),
    openRiskUsd: Number(openRiskUsd.toFixed(2)),
    freeMarginUsd: Math.max(0, Number(account.cashUsd.toFixed(2))),
    openCount,
    armedCount,
  };
}

async function openTrade(env, account, trades, rec, triggerPrice, bars, note = '24x7 CRON AUTO') {
  const pair = PAIR_MAP[rec.symbol];
  if (!pair) return { ok: false, reason: 'Unknown symbol' };
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Market closed / near close` };
  const recTf = rec.tf || '1H';
  const multiTf = account.settings.multiTf !== false;
  const maxPerSym = Math.max(1, Math.min(3, Number(account.settings.maxPerSymbol) || 2));
  const openOnSym = trades.filter((t) => t.symbol === rec.symbol && (t.status === 'OPEN' || t.status === 'PARTIAL'));
  if (!multiTf && openOnSym.length > 0) return { ok: false, reason: 'Already open' };
  if (openOnSym.some((t) => (t.tf || '1H') === recTf)) return { ok: false, reason: `Already open on ${recTf}` };
  if (openOnSym.length >= maxPerSym) return { ok: false, reason: `Max ${maxPerSym} plans already open on ${rec.display}` };
  const eq = liveEquityOf(account, trades);
  if (eq.openCount >= (account.settings.maxOpen || 5)) return { ok: false, reason: 'Max open reached' };
  const today = new Date().toISOString().slice(0, 10);
  if (account.dailyLossDate === today && account.dailyLossUsd >= account.startingBalance * ((account.settings.dailyLossCapPct || 6) / 100)) {
    return { ok: false, reason: 'Daily loss cap hit — protecting $100 fund' };
  }
  if (rec.newsRisk === 'HIGH') return { ok: false, reason: 'High-impact news block' };

  const entry = Number(triggerPrice) > 0 ? Number(triggerPrice) : Number(rec.entry);
  const sl = Number(rec.sl);
  const riskDist = Math.abs(entry - sl);
  if (riskDist <= 0 || (rec.side === 'LONG' && sl >= entry) || (rec.side === 'SHORT' && sl <= entry)) {
    return { ok: false, reason: 'Invalid SL vs live entry' };
  }
  const qUsd = quoteToUsd(pair, entry, account.settings);
  const sz = sizePositionForAsset({
    pair, entry, sl, quoteToUsd: qUsd, equityUsd: eq.equityUsd, freeMarginUsd: eq.freeMarginUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
    settings: account.settings,
  });
  if (!sz.ok) return { ok: false, blocked: sz.blocked, reason: sz.reason };
  const units = sz.units;
  const marginUsd = sz.marginUsd;
  const riskUsd = sz.riskUsd;
  const costs = estimateCosts(pair, entry, sl, units, qUsd, account.settings);

  // Cancel existing armed order on same (symbol, tf)
  for (const a of trades) {
    if (a.symbol === rec.symbol && (a.tf || '1H') === recTf && a.status === 'ARMED') {
      a.status = 'CANCELLED'; a.exitReason = 'REPLACED'; await upsertTrade(env, a);
    }
  }

  const tp1 = rec.side === 'LONG' ? Math.max(rec.tp1, entry + riskDist * 1.5) : Math.min(rec.tp1, entry - riskDist * 1.5);
  const tp2 = rec.side === 'LONG' ? Math.max(rec.tp2, entry + riskDist * 2.2) : Math.min(rec.tp2, entry - riskDist * 2.2);
  const now = new Date().toISOString();
  const trade = {
    id: uid('srv'),
    symbol: rec.symbol, display: rec.display, group: rec.group, tag: rec.tag, tf: rec.tf, side: rec.side,
    status: 'OPEN', entry, plannedEntry: rec.entry, sl, currentSl: sl, tp1, tp2, tp1Hit: false,
    initialUnits: units, remainingUnits: units, lots: sz.lots, lotLabel: sz.lotLabel,
    contractSize: sz.contractSize, minLot: sz.minLot, lotStep: sz.lotStep, unitStep: sz.unitStep, minUnits: sz.minUnits,
    venue: sz.venue, minSpecLabel: sz.minSpecLabel, leverageUsed: sz.leverageUsed, effLev: sz.effLev,
    notionalUsd: sz.notionalUsd, initialMarginUsd: sz.marginUsd,
    canPartialClose: sz.canPartialClose, tp1CloseUnits: sz.tp1CloseUnits,
    quoteToUsd: qUsd, lockedMarginUsd: marginUsd, riskUsd, targetRiskUsd: sz.targetRiskUsd, flexNote: sz.flexNote || '',
    planLocked: true, convictionGrade: rec.convictionGrade || '', convictionPts: rec.convictionPts ?? null, convictionSummary: rec.convictionSummary || '',
    score: rec.score, checklistPassed: rec.checklistPassed, htfBias: rec.htfBias, newsRisk: rec.newsRisk,
    tradeType: rec.tradeType, planReason: rec.planReason, winProb: rec.winProb, costs,
    grossPnlUsd: 0, totalPnlUsd: Number((-costs.commEntryUsd).toFixed(4)),
    lastPrice: entry, triggerNote: note, openedAt: now, openedAtIst: fmtIst(now), closedAt: '', closedAtIst: '',
    exitPrice: null, exitReason: '', postMortem: null, openShotId: '', closeShotId: '', updatedAt: now,
  };

  account.cashUsd = Number((account.cashUsd - marginUsd - costs.commEntryUsd).toFixed(4));
  account.lockedMarginUsd = Number((account.lockedMarginUsd + marginUsd).toFixed(4));
  account.realizedPnlUsd = Number((account.realizedPnlUsd - costs.commEntryUsd).toFixed(4));
  account.totalFeesUsd = Number((account.totalFeesUsd + costs.commEntryUsd).toFixed(4));

  trade.openShotId = await saveSvgShot(env, 'OPEN', trade, bars);
  await upsertTrade(env, trade);
  trades.unshift(trade);
  await addEvent(env, 'open', trade.symbol, `OPEN [${trade.convictionGrade || 'STD'}] ${trade.side} ${trade.display} ${sz.lotLabel} @ ${fmtPx(entry)} (${sz.venue} ${sz.leverageUsed}x · Risk $${riskUsd.toFixed(2)}) | SL ${fmtPx(sl)} | TP1 ${fmtPx(tp1)}`);
  return { ok: true, trade };
}

async function armPlan(env, account, trades, rec) {
  const pair = PAIR_MAP[rec.symbol] || rec.symbol;
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Cannot arm in closed market` };
  const recTf = rec.tf || '1H';
  const multiTf = account.settings.multiTf !== false;
  const maxPerSym = Math.max(1, Math.min(3, Number(account.settings.maxPerSymbol) || 2));
  const activeOnSym = trades.filter((t) => t.symbol === rec.symbol && ['OPEN', 'PARTIAL', 'ARMED'].includes(t.status));
  if (!multiTf && activeOnSym.length > 0) return { ok: false, reason: 'Already active/armed' };
  if (activeOnSym.some((t) => (t.tf || '1H') === recTf)) return { ok: false, reason: `Already active/armed on ${recTf}` };
  if (activeOnSym.length >= maxPerSym) return { ok: false, reason: `Max ${maxPerSym} active/armed plans on ${rec.display}` };
  const eq = liveEquityOf(account, trades);
  const qUsd = quoteToUsd(typeof pair === 'object' ? pair : { group: rec.group, label: rec.display }, rec.entry, account.settings);
  const sz = sizePositionForAsset({
    pair, entry: rec.entry, sl: rec.sl, quoteToUsd: qUsd, equityUsd: eq.equityUsd, freeMarginUsd: eq.freeMarginUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
    settings: account.settings,
  });
  if (!sz.ok) return { ok: false, blocked: sz.blocked, reason: sz.reason };
  const now = new Date().toISOString();
  const ttlHours = recTf === '5m' ? 1.5 : recTf === '15m' ? 4 : 12;
  const trade = {
    id: uid('sarm'),
    symbol: rec.symbol, display: rec.display, group: rec.group, tag: rec.tag, tf: recTf, side: rec.side,
    status: 'ARMED', entry: rec.entry, sl: rec.sl, currentSl: rec.sl, tp1: rec.tp1, tp2: rec.tp2, atr: rec.atr || 0,
    planLocked: true, expiresAt: new Date(Date.now() + ttlHours * 3600 * 1000).toISOString(),
    convictionGrade: rec.convictionGrade || '', convictionPts: rec.convictionPts ?? null, targetRiskUsd: sz.targetRiskUsd, riskUsd: sz.riskUsd, lotLabel: sz.lotLabel,
    score: rec.score, checklistPassed: rec.checklistPassed, htfBias: rec.htfBias, newsRisk: rec.newsRisk,
    tradeType: rec.tradeType, planReason: rec.planReason, winProb: rec.winProb, costs: rec.costEst,
    lastPrice: rec.price, recSnapshot: rec, openedAt: now, updatedAt: now,
  };
  await upsertTrade(env, trade);
  trades.unshift(trade);
  await addEvent(env, 'arm', trade.symbol, `ARMED ${trade.side} ${trade.display} @ ${fmtPx(rec.entry)} (waiting trigger)`);
  return { ok: true, trade };
}

async function closeSlice(env, account, t, exitPrice, fraction, reason, bars) {
  const dir = t.side === 'LONG' ? 1 : -1;
  const qty = Math.min(t.remainingUnits, t.initialUnits * fraction);
  const ratio = t.remainingUnits > 0 ? qty / t.remainingUnits : 1;
  const fracInit = t.initialUnits > 0 ? qty / t.initialUnits : 1;
  const relMargin = t.lockedMarginUsd * ratio;
  const gross = (exitPrice - t.entry) * dir * qty * (t.quoteToUsd || 1);
  const feeExit = (t.costs?.commExitUsd || 0) * fracInit;
  const spr = (t.costs?.spreadUsd || 0) * fracInit;
  const slp = (t.costs?.slippageUsd || 0) * fracInit;
  const net = gross - feeExit - spr - slp;

  t.remainingUnits = Math.max(0, t.remainingUnits - qty);
  t.lockedMarginUsd = Math.max(0, Number((t.lockedMarginUsd - relMargin).toFixed(4)));
  t.grossPnlUsd = Number(((t.grossPnlUsd || 0) + gross).toFixed(4));
  t.totalPnlUsd = Number(((t.totalPnlUsd || 0) + net).toFixed(4));
  t.lastPrice = exitPrice;

  account.lockedMarginUsd = Math.max(0, Number((account.lockedMarginUsd - relMargin).toFixed(4)));
  account.cashUsd = Number((account.cashUsd + relMargin + net).toFixed(4));
  account.grossRealizedPnlUsd = Number(((account.grossRealizedPnlUsd || 0) + gross).toFixed(4));
  account.realizedPnlUsd = Number(((account.realizedPnlUsd || 0) + net).toFixed(4));
  account.totalFeesUsd = Number(((account.totalFeesUsd || 0) + feeExit).toFixed(4));
  account.totalSpreadUsd = Number(((account.totalSpreadUsd || 0) + spr).toFixed(4));
  account.totalSlippageUsd = Number(((account.totalSlippageUsd || 0) + slp).toFixed(4));

  const today = new Date().toISOString().slice(0, 10);
  if (account.dailyLossDate !== today) { account.dailyLossDate = today; account.dailyLossUsd = 0; }
  if (net < 0) account.dailyLossUsd = Number((account.dailyLossUsd + Math.abs(net)).toFixed(4));

  const done = t.remainingUnits <= t.initialUnits * 0.01 || fraction >= 0.99;
  if (done) {
    t.remainingUnits = 0; t.lockedMarginUsd = 0; t.status = 'CLOSED';
    t.exitPrice = exitPrice; t.exitReason = reason;
    t.closedAt = new Date().toISOString(); t.closedAtIst = fmtIst(t.closedAt);
    t.postMortem = buildPostMortem(t);
    t.closeShotId = await saveSvgShot(env, 'CLOSE', t, bars);
    await addEvent(env, t.postMortem.outcome === 'WIN' ? 'win' : 'loss', t.symbol, `CLOSE ${t.postMortem.outcome} ${t.display} @ ${fmtPx(exitPrice)} | NET ${usdFmt(t.totalPnlUsd)} (${reason})`);
  } else {
    t.status = 'PARTIAL'; t.tp1Hit = true; t.currentSl = t.entry;
    await saveSvgShot(env, 'TP1', t, bars);
    await addEvent(env, 'tp1', t.symbol, `TP1 HIT ${t.display} @ ${fmtPx(exitPrice)} | 50% booked NET ${usdFmt(net)} · SL->BE`);
  }
  await upsertTrade(env, t);
}

// ------------------------------------------------------------ Atomic D1 Lease Lock
async function acquireCycleLock(env, ttlMs = 50000) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS cycle_lock (name TEXT PRIMARY KEY, owner TEXT, expires_at INTEGER)`
  ).run();
  const owner = uid('lock');
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO cycle_lock (name, owner, expires_at) VALUES ('main', ?, ?)
     ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
     WHERE cycle_lock.expires_at < ?`
  ).bind(owner, now + ttlMs, now).run();
  const row = await env.DB.prepare(`SELECT owner FROM cycle_lock WHERE name = 'main'`).first();
  return row?.owner === owner ? owner : null;
}
async function releaseCycleLock(env, owner) {
  if (!owner) return;
  try {
    await env.DB.prepare(`DELETE FROM cycle_lock WHERE name = 'main' AND owner = ?`).bind(owner).run();
  } catch {}
}

// ------------------------------------------------------------ Single Cron / Batch Cycle (<= ~14 subrequests)
async function runBatchCycle(env, source = 'cron', batchSize = 6) {
  const lockOwner = await acquireCycleLock(env, 50000);
  if (!lockOwner) {
    console.log(JSON.stringify({ event: 'autodemo_cycle_skipped', source, reason: 'lock_busy' }));
    return { skipped: true, reason: 'Another scan/trade cycle is currently running' };
  }
  try {
  const account = await getAccount(env);
  const trades = await getAllTrades(env);
  const ffEvents = await fetchFfEventsCached();
  const baseTf = account.settings.tf || '1H';
  const scans = buildActiveScans(baseTf, account.settings.multiTf !== false);

  const startIdx = account.cursorIdx % scans.length;
  const batchScans = [];
  for (let i = 0; i < Math.min(batchSize, scans.length); i++) batchScans.push(scans[(startIdx + i) % scans.length]);
  account.cursorIdx = (startIdx + batchSize) % scans.length;

  // Also refresh active OPEN/PARTIAL trades FIRST (then ARMED) on their exact TF (cap at +6 for 50-subrequest limit)
  const fetchIds = new Set(batchScans.map((sc) => sc.scanId));
  const activeExtra = [];
  const activeOrdered = [
    ...trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL'),
    ...trades.filter((t) => t.status === 'ARMED'),
  ];
  for (const t of activeOrdered) {
    const tTf = t.tf || baseTf;
    const scanId = `${t.symbol}|${tTf}`;
    if (!fetchIds.has(scanId) && PAIR_MAP[t.symbol] && activeExtra.length < 6) {
      fetchIds.add(scanId);
      activeExtra.push({ pair: PAIR_MAP[t.symbol], tf: tTf, scanId });
    }
  }

  const allFetch = [...batchScans, ...activeExtra];
  const barsByScanId = {};
  await Promise.allSettled(allFetch.map(async (sc) => {
    const bars = await fetchBarsForPair(sc.pair, sc.tf);
    if (bars) barsByScanId[sc.scanId] = bars;
  }));

  // 1. Update open/partial/armed positions FIRST (+ strict pre-close / closed-market auto square-off!)
  for (const t of [...trades]) {
    const pairObj = PAIR_MAP[t.symbol] || t.symbol;
    const mkt = getMarketStatus(pairObj);
    const tTf = t.tf || baseTf;
    const bars = barsByScanId[`${t.symbol}|${tTf}`] || null;
    const px = bars?.length ? bars[bars.length - 1].c : (t.lastPrice || t.entry);

    if (t.status === 'ARMED') {
      if (!mkt.canEnter) {
        t.status = 'CANCELLED';
        t.exitReason = mkt.open ? 'PRE_CLOSE_CANCEL' : 'MKT_CLOSED_CANCEL';
        await upsertTrade(env, t);
        await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} — ${mkt.label}`);
        continue;
      }
      if (t.expiresAt && Date.now() > Date.parse(t.expiresAt)) {
        t.status = 'CANCELLED';
        t.exitReason = 'EXPIRED_12H';
        await upsertTrade(env, t);
        await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} — 12h TTL expired`);
        continue;
      }
      if (!bars?.length) continue;
      if (t.side === 'LONG' ? px <= t.sl : px >= t.sl) {
        t.status = 'CANCELLED';
        t.exitReason = 'INVALIDATED_BY_SL';
        await upsertTrade(env, t);
        await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} — price hit invalidation SL before entry`);
        continue;
      }
      if (account.settings.autoTrade) {
        const tol = Math.max((t.atr || 0) * 0.25, t.entry * 0.0015);
        if (Math.abs(px - t.entry) <= tol) {
          await openTrade(env, account, trades, t.recSnapshot || t, px, bars, '24x7 TRIGGER HIT');
        }
      }
      continue;
    }
    if (t.status === 'OPEN' || t.status === 'PARTIAL') {
      if (mkt.shouldSquareOff) {
        const reason = mkt.open ? 'PRE_CLOSE_EXIT' : 'MARKET_CLOSE';
        await closeSlice(env, account, t, px, 1.0, reason, bars);
        await addEvent(env, 'info', t.symbol, `AUTO SQUARE-OFF ${t.display} — ${mkt.reason}`);
        continue;
      }
      if (!bars?.length) continue;
      t.lastPrice = px;
      const isLong = t.side === 'LONG';
      if (isLong ? px <= t.currentSl : px >= t.currentSl) {
        await closeSlice(env, account, t, t.currentSl, 1.0, t.tp1Hit ? 'TP1_BE' : 'SL', bars);
      } else if (!t.tp1Hit && (isLong ? px >= t.tp1 : px <= t.tp1)) {
        if (t.canPartialClose === false || !(t.tp1CloseUnits > 0)) {
          t.status = 'PARTIAL'; t.tp1Hit = true; t.currentSl = t.entry;
          await saveSvgShot(env, 'TP1', t, bars);
          await upsertTrade(env, t);
          await addEvent(env, 'tp1', t.symbol, `TP1 HIT ${t.display} @ ${fmtPx(t.tp1)} | Min lot (${t.lotLabel || ''}) cannot split — SL->BE`);
        } else {
          const tp1Frac = t.initialUnits > 0 ? Math.min(0.95, t.tp1CloseUnits / t.initialUnits) : 0.5;
          await closeSlice(env, account, t, t.tp1, tp1Frac, 'TP1', bars);
        }
      } else if (t.tp1Hit && (isLong ? px >= t.tp2 : px <= t.tp2)) {
        await closeSlice(env, account, t, t.tp2, 1.0, 'TP2', bars);
      } else {
        await upsertTrade(env, t);
      }
    }
  }

  // 2. Analyze batch (pair, tf) scans & upsert recommendations + auto-trade
  const lossStreak = getRecentLossStreak(trades);
  const today = new Date().toISOString().slice(0, 10);
  const dailyLossUsd = account.dailyLossDate === today ? (account.dailyLossUsd || 0) : 0;
  let scanned = 0;
  for (const sc of batchScans) {
    const bars = barsByScanId[sc.scanId];
    if (!bars) continue;
    scanned++;
    const eq = liveEquityOf(account, trades);
    const rec = analyzePair(sc.pair, sc.tf, bars, ffEvents, account, eq.equityUsd, eq.freeMarginUsd, lossStreak, dailyLossUsd);
    if (sc.pair.key === 'MT5:USDJPY' && rec.price > 50) account.settings.usdJpy = Number(rec.price.toFixed(2));
    await upsertRec(env, rec);

    if (account.settings.autoTrade) {
      if (rec.statusLabel === 'LIVE READY') {
        await openTrade(env, account, trades, rec, rec.price, bars, `24x7 CRON ${sc.tf}`);
      } else if (rec.statusLabel === 'ARM PLAN' && account.settings.allowConditionalArm) {
        await armPlan(env, account, trades, rec);
      }
    }
  }

  // 3. Peak Equity & Drawdown
  const eqEnd = liveEquityOf(account, trades);
  if (eqEnd.equityUsd > account.peakEquityUsd) account.peakEquityUsd = eqEnd.equityUsd;
  const dd = account.peakEquityUsd > 0 ? ((account.peakEquityUsd - eqEnd.equityUsd) / account.peakEquityUsd) * 100 : 0;
  if (dd > account.maxDrawdownPct) account.maxDrawdownPct = Number(dd.toFixed(2));

  const now = new Date().toISOString();
  account.lastScanAt = now;
  if (source === 'cron') { account.lastCronAt = now; account.cronRuns = (account.cronRuns || 0) + 1; }
  await saveAccount(env, account);

  const batchLabels = batchScans.map((sc) => `${sc.pair.label}:${sc.tf}`);
  console.log(JSON.stringify({ event: 'autodemo_cycle', source, scanned, totalScans: scans.length, batch: batchLabels, equity: eqEnd.equityUsd, open: eqEnd.openCount, armed: eqEnd.armedCount }));
  return { scanned, totalScans: scans.length, batch: batchLabels, equity: eqEnd.equityUsd, open: eqEnd.openCount, armed: eqEnd.armedCount };
  } finally {
    await releaseCycleLock(env, lockOwner);
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runBatchCycle(env, 'cron', 6).catch((err) => {
      console.error(JSON.stringify({ event: 'cron_error', msg: err?.message || String(err) }));
    }));
  },

  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/' || path === '/health') {
      const a = await getAccount(env);
      return jsonRes({ ok: true, service: 'investmant-autodemo-cron', cronRuns: a.cronRuns, lastCronAt: a.lastCronAt, serverTimeIst: fmtIst() });
    }

    if (path === '/api/state') {
      const [account, recs, trades, evRes, shRes] = await Promise.all([
        getAccount(env),
        getAllRecs(env),
        getAllTrades(env),
        env.DB.prepare('SELECT id, at, kind, symbol, message FROM events_log ORDER BY at DESC LIMIT 40').all(),
        env.DB.prepare('SELECT shot_id, trade_id, symbol, display, phase, captured_at, captured_ist, pnl_usd, cost_usd, score, win_prob_pct FROM screenshots ORDER BY captured_at DESC LIMIT 80').all(),
      ]);
      const live = liveEquityOf(account, trades);
      return jsonRes({ ok: true, serverTimeIst: fmtIst(), account, live, recommendations: recs, trades, events: evRes.results || [], shots: shRes.results || [] });
    }

    if (path.startsWith('/api/shot/')) {
      const shotId = decodeURIComponent(path.slice('/api/shot/'.length));
      const row = await env.DB.prepare('SELECT svg FROM screenshots WHERE shot_id = ?').bind(shotId).first();
      if (!row?.svg) return new Response('Not found', { status: 404, headers: CORS });
      return new Response(row.svg, { status: 200, headers: { ...CORS, 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
    }

    if (path === '/api/scan-now' && request.method === 'POST') {
      const res = await runBatchCycle(env, 'manual', 6);
      return jsonRes({ ok: true, ...res });
    }

    if (path === '/api/take' && request.method === 'POST') {
      const lockOwner = await acquireCycleLock(env, 20000);
      if (!lockOwner) return jsonRes({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409);
      try {
        const body = await request.json().catch(() => ({}));
        const [account, trades, recs] = await Promise.all([getAccount(env), getAllTrades(env), getAllRecs(env)]);
        const rec = recs.find((r) => r.recId === body.recId);
        if (!rec) return jsonRes({ ok: false, reason: 'Recommendation not found' }, 404);
        const bars = PAIR_MAP[rec.symbol] ? await fetchBarsForPair(PAIR_MAP[rec.symbol], rec.tf) : null;
        const px = bars?.[bars.length - 1]?.c || rec.price;
        const res = await openTrade(env, account, trades, rec, px, bars, 'MANUAL SERVER DEMO');
        if (res.ok) await saveAccount(env, account);
        return jsonRes(res, res.ok ? 200 : 400);
      } finally {
        await releaseCycleLock(env, lockOwner);
      }
    }

    if (path === '/api/arm' && request.method === 'POST') {
      const lockOwner = await acquireCycleLock(env, 20000);
      if (!lockOwner) return jsonRes({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409);
      try {
        const body = await request.json().catch(() => ({}));
        const [account, trades, recs] = await Promise.all([getAccount(env), getAllTrades(env), getAllRecs(env)]);
        const rec = recs.find((r) => r.recId === body.recId);
        if (!rec) return jsonRes({ ok: false, reason: 'Recommendation not found' }, 404);
        const res = await armPlan(env, account, trades, rec);
        return jsonRes(res, res.ok ? 200 : 400);
      } finally {
        await releaseCycleLock(env, lockOwner);
      }
    }

    if (path === '/api/close' && request.method === 'POST') {
      const lockOwner = await acquireCycleLock(env, 20000);
      if (!lockOwner) return jsonRes({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409);
      try {
        const body = await request.json().catch(() => ({}));
        const [account, trades] = await Promise.all([getAccount(env), getAllTrades(env)]);
        const t = trades.find((x) => x.id === body.tradeId);
        if (!t) return jsonRes({ ok: false, reason: 'Trade not found' }, 404);
        if (t.status === 'ARMED') {
          t.status = 'CANCELLED'; t.exitReason = 'MANUAL_CANCEL'; await upsertTrade(env, t);
          return jsonRes({ ok: true, trade: t });
        }
        const bars = PAIR_MAP[t.symbol] ? await fetchBarsForPair(PAIR_MAP[t.symbol], t.tf) : null;
        const px = bars?.[bars.length - 1]?.c || t.lastPrice || t.entry;
        await closeSlice(env, account, t, px, 1.0, 'MANUAL', bars);
        await saveAccount(env, account);
        return jsonRes({ ok: true, trade: t });
      } finally {
        await releaseCycleLock(env, lockOwner);
      }
    }

    if (path === '/api/settings' && request.method === 'POST') {
      const lockOwner = await acquireCycleLock(env, 15000);
      if (!lockOwner) return jsonRes({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409);
      try {
        const body = await request.json().catch(() => ({}));
        const account = await getAccount(env);
        const allowed = ['autoTrade', 'allowConditionalArm', 'multiTf', 'maxPerSymbol', 'spotMaxMarginUsd', 'dynamicRisk', 'minRiskUsd', 'maxRiskUsd', 'riskPct', 'dailyLossCapPct', 'maxOpen', 'maxLev', 'fxMaxLev', 'usdInr', 'tf', 'fxCommissionMode'];
        for (const k of allowed) if (k in body) account.settings[k] = body[k];
        await saveAccount(env, account);
        return jsonRes({ ok: true, settings: account.settings });
      } finally {
        await releaseCycleLock(env, lockOwner);
      }
    }

    if (path === '/api/reset' && request.method === 'POST') {
      const lockOwner = await acquireCycleLock(env, 20000);
      if (!lockOwner) return jsonRes({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409);
      try {
        const body = await request.json().catch(() => ({}));
        const bal = Number(body.balance) || 100;
        const now = new Date().toISOString();
        await Promise.all([
          env.DB.prepare('DELETE FROM recommendations').run(),
          env.DB.prepare('DELETE FROM trades').run(),
          env.DB.prepare('DELETE FROM events_log').run(),
          env.DB.prepare('DELETE FROM screenshots').run(),
        ]);
        const acc = await getAccount(env);
        acc.startingBalance = bal; acc.cashUsd = bal; acc.lockedMarginUsd = 0;
        acc.grossRealizedPnlUsd = 0; acc.realizedPnlUsd = 0;
        acc.totalFeesUsd = 0; acc.totalSpreadUsd = 0; acc.totalSlippageUsd = 0;
        acc.peakEquityUsd = bal; acc.maxDrawdownPct = 0;
        acc.dailyLossDate = now.slice(0, 10); acc.dailyLossUsd = 0; acc.cursorIdx = 0;
        await saveAccount(env, acc);
        await addEvent(env, 'reset', '', `Reset 24x7 server demo account to $${bal.toFixed(2)}`);
        return jsonRes({ ok: true, account: acc });
      } finally {
        await releaseCycleLock(env, lockOwner);
      }
    }

    return jsonRes({ error: 'Not found' }, 404);
  },
};
