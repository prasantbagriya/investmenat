// InvestMant Multi-Asset Position Sizing, Leverage, Liquidation, Charges & Risk Math Engine
// Pure JS (zero DOM required) — works in MWS Charts panels, AI verdict cards, and Node unit tests.

export const CALC_PREFS_KEY = 'investmant_calc_prefs_v1';

export const DEFAULT_CALC_PREFS = {
  accountBalance: 100000,
  accountCurrency: 'INR', // 'INR' | 'USD'
  riskPct: 1,
  usdInr: 84.5,
  leverage: 5,
  bufferPct: 35, // extra safety buffer past Stop Loss before liquidation
  takerFeePct: 0.05, // % per side for crypto futures (Binance taker ~0.05%)
  cryptoMode: 'futures', // 'futures' | 'spot'
  eqMode: 'intraday', // 'intraday' | 'delivery'
};

export const ASSET_PROFILES = [
  // Indian Indices (editable lot size because NSE/BSE revise lot sizes periodically)
  { id: 'NIFTY', label: 'NIFTY 50 (F&O)', market: 'india_index', quote: 'INR', lotSize: 65, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'BANKNIFTY', label: 'BANKNIFTY (F&O)', market: 'india_index', quote: 'INR', lotSize: 30, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'FINNIFTY', label: 'FINNIFTY (F&O)', market: 'india_index', quote: 'INR', lotSize: 65, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'MIDCPNIFTY', label: 'MIDCPNIFTY (F&O)', market: 'india_index', quote: 'INR', lotSize: 120, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'SENSEX', label: 'SENSEX (F&O)', market: 'india_index', quote: 'INR', lotSize: 20, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'BANKEX', label: 'BANKEX (F&O)', market: 'india_index', quote: 'INR', lotSize: 30, defaultLev: 5, mmr: 0, feeHint: '₹20/ord + STT', tick: 0.05 },
  { id: 'NSE_EQ', label: 'Indian Stock (Cash)', market: 'india_eq', quote: 'INR', lotSize: 1, defaultLev: 5, mmr: 0, feeHint: 'MIS 5x / CNC 1x', tick: 0.05 },
  // Metals & Commodities
  { id: 'XAUUSD', label: 'Gold (XAUUSD)', market: 'metal', quote: 'USD', contractSize: 100, pipSize: 0.1, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.01 },
  { id: 'XAGUSD', label: 'Silver (XAGUSD)', market: 'metal', quote: 'USD', contractSize: 5000, pipSize: 0.01, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.001 },
  { id: 'USOIL', label: 'Crude Oil (WTI)', market: 'metal', quote: 'USD', contractSize: 1000, pipSize: 0.01, minLot: 0.01, defaultLev: 50, mmr: 0.01, tick: 0.01 },
  // Forex Majors & Crosses (1 standard lot = 100,000 units)
  { id: 'EURUSD', label: 'EUR/USD', market: 'forex', quote: 'USD', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001 },
  { id: 'GBPUSD', label: 'GBP/USD', market: 'forex', quote: 'USD', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001 },
  { id: 'AUDUSD', label: 'AUD/USD', market: 'forex', quote: 'USD', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001 },
  { id: 'NZDUSD', label: 'NZD/USD', market: 'forex', quote: 'USD', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001 },
  { id: 'USDCAD', label: 'USD/CAD', market: 'forex', quote: 'CAD', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001, quotePerUsdFallback: 1.38 },
  { id: 'USDCHF', label: 'USD/CHF', market: 'forex', quote: 'CHF', contractSize: 100000, pipSize: 0.0001, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.00001, quotePerUsdFallback: 0.89 },
  { id: 'USDJPY', label: 'USD/JPY', market: 'forex', quote: 'JPY', contractSize: 100000, pipSize: 0.01, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.001, quotePerUsdFallback: 155 },
  { id: 'GBPJPY', label: 'GBP/JPY', market: 'forex', quote: 'JPY', contractSize: 100000, pipSize: 0.01, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.001, quotePerUsdFallback: 155 },
  { id: 'EURJPY', label: 'EUR/JPY', market: 'forex', quote: 'JPY', contractSize: 100000, pipSize: 0.01, minLot: 0.01, defaultLev: 100, mmr: 0.005, tick: 0.001, quotePerUsdFallback: 155 },
  // Crypto Perpetuals / Spot
  { id: 'BTCUSDT', label: 'BTC/USDT (Bitcoin)', market: 'crypto', quote: 'USD', stepQty: 0.001, minNotional: 50, defaultLev: 10, maxLev: 125, mmr: 0.004, tick: 0.01 },
  { id: 'ETHUSDT', label: 'ETH/USDT (Ethereum)', market: 'crypto', quote: 'USD', stepQty: 0.001, minNotional: 20, defaultLev: 10, maxLev: 100, mmr: 0.005, tick: 0.01 },
  { id: 'SOLUSDT', label: 'SOL/USDT (Solana)', market: 'crypto', quote: 'USD', stepQty: 0.01, minNotional: 5, defaultLev: 5, maxLev: 50, mmr: 0.01, tick: 0.01 },
  { id: 'BNBUSDT', label: 'BNB/USDT', market: 'crypto', quote: 'USD', stepQty: 0.01, minNotional: 5, defaultLev: 5, maxLev: 50, mmr: 0.005, tick: 0.01 },
  { id: 'XRPUSDT', label: 'XRP/USDT', market: 'crypto', quote: 'USD', stepQty: 0.1, minNotional: 5, defaultLev: 5, maxLev: 50, mmr: 0.01, tick: 0.0001 },
  { id: 'XAUUSDT_P', label: 'Gold Perp (Mudrex XAU/USDT)', market: 'crypto', quote: 'USD', stepQty: 0.001, minNotional: 5, defaultLev: 10, maxLev: 50, mmr: 0.005, tick: 0.01 },
  { id: 'XAGUSDT_P', label: 'Silver Perp (Mudrex XAG/USDT)', market: 'crypto', quote: 'USD', stepQty: 0.001, minNotional: 5, defaultLev: 5, maxLev: 25, mmr: 0.005, tick: 0.001 },
  { id: 'NVDAUSDT_P', label: 'NVDA Perp (Mudrex)', market: 'crypto', quote: 'USD', stepQty: 0.01, minNotional: 5, defaultLev: 10, maxLev: 10, mmr: 0.01, tick: 0.01 },
  { id: 'TSLAUSDT_P', label: 'TSLA Perp (Mudrex)', market: 'crypto', quote: 'USD', stepQty: 0.01, minNotional: 5, defaultLev: 10, maxLev: 10, mmr: 0.01, tick: 0.01 },
];

export function loadCalcPrefs() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CALC_PREFS_KEY) : null;
    if (!raw) return { ...DEFAULT_CALC_PREFS };
    return { ...DEFAULT_CALC_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CALC_PREFS };
  }
}

export function saveCalcPrefs(patch) {
  try {
    const next = { ...loadCalcPrefs(), ...patch };
    if (typeof localStorage !== 'undefined') localStorage.setItem(CALC_PREFS_KEY, JSON.stringify(next));
    return next;
  } catch {
    return { ...DEFAULT_CALC_PREFS, ...patch };
  }
}

export function getProfile(id) {
  return ASSET_PROFILES.find((p) => p.id === id) || ASSET_PROFILES[0];
}

export function autoDetectProfile(keyOrSymbol) {
  const s = String(keyOrSymbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!s) return ASSET_PROFILES[0];
  if (s.startsWith('MUDREX')) {
    const clean = s.replace(/^MUDREX/, '');
    if (clean.includes('BTC')) return getProfile('BTCUSDT');
    if (clean.includes('ETH')) return getProfile('ETHUSDT');
    if (clean.includes('SOL')) return getProfile('SOLUSDT');
    if (clean.includes('BNB')) return getProfile('BNBUSDT');
    if (clean.includes('XRP')) return getProfile('XRPUSDT');
    if (clean.includes('XAU') || clean.includes('PAXG')) return getProfile('XAUUSDT_P');
    if (clean.includes('XAG')) return getProfile('XAGUSDT_P');
    if (clean.includes('NVDA')) return getProfile('NVDAUSDT_P');
    if (clean.includes('TSLA')) return getProfile('TSLAUSDT_P');
    return getProfile('BTCUSDT');
  }
  if (s.includes('99926000') || s === 'NSENIFTY' || s === 'NIFTY' || s === 'NIFTY50' || s === 'NSEI') return getProfile('NIFTY');
  if (s.includes('99926009') || s.includes('BANKNIFTY') || s.includes('NSEBANK')) return getProfile('BANKNIFTY');
  if (s.includes('99926037') || s.includes('FINNIFTY')) return getProfile('FINNIFTY');
  if (s.includes('MIDCPNIFTY')) return getProfile('MIDCPNIFTY');
  if (s.includes('99919000') || s.includes('SENSEX') || s.includes('BSESN')) return getProfile('SENSEX');
  if (s.includes('BANKEX')) return getProfile('BANKEX');
  if (s.includes('XAU') || s.includes('GOLD') || s === 'GCF') return getProfile('XAUUSD');
  if (s.includes('XAG') || s.includes('SILVER') || s === 'SIF') return getProfile('XAGUSD');
  if (s.includes('WTI') || s.includes('USOIL') || s.includes('CRUDE')) return getProfile('USOIL');
  for (const id of ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'USDCAD', 'USDCHF', 'USDJPY', 'GBPJPY', 'EURJPY']) {
    if (s.includes(id)) return getProfile(id);
  }
  for (const id of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT']) {
    if (s.includes(id) || s.includes(id.replace('USDT', 'USD'))) return getProfile(id);
  }
  if (s.includes('BTC')) return getProfile('BTCUSDT');
  if (s.includes('ETH')) return getProfile('ETHUSDT');
  if (s.includes('SOL')) return getProfile('SOLUSDT');
  if (s.startsWith('BINANCE') || s.endsWith('USDT')) {
    return { id: 'BTCUSDT', label: s.replace(/^BINANCE/, ''), market: 'crypto', quote: 'USD', stepQty: 0.01, defaultLev: 5, maxLev: 25, mmr: 0.01, tick: 0.0001 };
  }
  return getProfile('NSE_EQ');
}

function fxQuoteToUsd(profile, entry, quoteRateOverride) {
  if (profile.quote === 'USD' || profile.quote === 'INR') return 1;
  if (Number.isFinite(quoteRateOverride) && quoteRateOverride > 0) return 1 / quoteRateOverride;
  // Direct USD-base pairs (USDJPY, USDCAD, USDCHF) convert profit directly via entry price!
  if (profile.id.startsWith('USD') && entry > 0) return 1 / entry;
  return 1 / (profile.quotePerUsdFallback || 1);
}

function convertCurrency(amount, from, to, usdInr) {
  const rate = Math.max(1, Number(usdInr) || 84.5);
  if (from === to) return amount;
  if (from === 'USD' && to === 'INR') return amount * rate;
  if (from === 'INR' && to === 'USD') return amount / rate;
  return amount;
}

/**
 * Isolated-margin liquidation price and max safe leverage so liquidation stays safely past SL.
 */
export function calcSafeLeverage({ entry, sl, side = 'LONG', mmr = 0.004, bufferPct = 35, userLev = 10 }) {
  const E = Number(entry);
  const S = Number(sl);
  const buf = Math.max(5, Number(bufferPct) || 35) / 100;
  const lev = Math.max(1, Number(userLev) || 1);
  if (!Number.isFinite(E) || E <= 0 || !Number.isFinite(S) || S <= 0 || Math.abs(E - S) < 1e-12) {
    return { valid: false, reason: 'Enter valid Entry and Stop Loss' };
  }
  const isLong = side === 'LONG';
  const slDistPct = Math.abs(E - S) / E;
  // Liq must be at least (1 + buffer) * slDistPct away from entry:
  // Long:  1/lev - mmr >= slDistPct * (1 + buf)  =>  lev <= 1 / (slDistPct*(1+buf) + mmr)
  // Short: 1/lev - mmr >= slDistPct * (1 + buf)
  const reqDist = slDistPct * (1 + buf) + mmr;
  const safeMaxLev = Math.max(1, Math.min(125, Math.floor(1 / Math.max(reqDist, 0.0005))));
  const theoreticalMaxLev = Math.max(1, Math.min(125, Math.floor(1 / Math.max(slDistPct + mmr, 0.0005))));
  const recommendedLev = Math.max(1, Math.min(safeMaxLev, Math.floor(safeMaxLev * 0.75) || 1));

  const liqPrice = isLong ? E * Math.max(0, 1 - 1 / lev + mmr) : E * (1 + 1 / lev - mmr);
  const safeLiqPrice = isLong ? E * Math.max(0, 1 - 1 / safeMaxLev + mmr) : E * (1 + 1 / safeMaxLev - mmr);
  const liqDistPct = (Math.abs(E - liqPrice) / E) * 100;
  const slHitBeforeLiq = isLong ? (S > liqPrice) : (S < liqPrice);
  const cushionPct = slHitBeforeLiq ? ((Math.abs(S - liqPrice) / Math.abs(E - S)) * 100) : 0;

  let safety = 'SAFE';
  if (!slHitBeforeLiq) safety = 'DANGER';
  else if (lev > safeMaxLev) safety = 'TIGHT';

  return {
    valid: true,
    side,
    entry: E,
    sl: S,
    slDistPct: slDistPct * 100,
    userLev: lev,
    liqPrice,
    liqDistPct,
    safeMaxLev,
    theoreticalMaxLev,
    recommendedLev,
    safeLiqPrice,
    slHitBeforeLiq,
    cushionPct,
    safety,
  };
}

/**
 * Indian Equity & F&O realistic brokerage + statutory charges (Zerodha/Upstox-style flat ₹20/order).
 */
export function calcChargesIndia({ qty, entry, exit, segment = 'equity_intraday', brokeragePerOrder = 20 }) {
  const q = Math.max(0, Number(qty) || 0);
  const buy = Math.max(0, Number(entry) || 0);
  const sell = Math.max(0, Number(exit) || buy);
  const buyVal = q * buy;
  const sellVal = q * sell;
  const turnover = buyVal + sellVal;
  if (!q || !buy) return { total: 0, breakevenPts: 0, netPnl: 0, grossPnl: 0, breakdown: {} };

  let brokerage = 0;
  let stt = 0;
  let exchTxn = 0;
  let stamp = 0;
  const sebi = turnover * 0.000001; // ₹10 per crore

  if (segment === 'equity_intraday') {
    brokerage = Math.min(brokeragePerOrder, buyVal * 0.0003) + Math.min(brokeragePerOrder, sellVal * 0.0003);
    stt = sellVal * 0.00025; // 0.025% sell side
    exchTxn = turnover * 0.0000297;
    stamp = buyVal * 0.00003;
  } else if (segment === 'equity_delivery') {
    brokerage = 0; // discount broker CNC default
    stt = turnover * 0.001; // 0.1% both sides
    exchTxn = turnover * 0.0000297;
    stamp = buyVal * 0.00015;
  } else if (segment === 'fo_futures') {
    brokerage = Math.min(brokeragePerOrder, buyVal * 0.0003) + Math.min(brokeragePerOrder, sellVal * 0.0003);
    stt = sellVal * 0.0002; // 0.02% sell side
    exchTxn = turnover * 0.0000173;
    stamp = buyVal * 0.00002;
  } else {
    // fo_options
    brokerage = brokeragePerOrder * 2;
    stt = sellVal * 0.001; // 0.1% sell premium
    exchTxn = turnover * 0.0003503;
    stamp = buyVal * 0.00003;
  }
  const gst = (brokerage + exchTxn + sebi) * 0.18;
  const total = brokerage + stt + exchTxn + stamp + sebi + gst;
  const grossPnl = (sell - buy) * q;
  return {
    grossPnl,
    netPnl: grossPnl - total,
    total,
    breakevenPts: total / q,
    breakdown: { brokerage, stt, exchTxn, stamp, sebi, gst },
  };
}

/**
 * Unified Position Size Calculator across Indian Index/Equity, Forex, Gold/Commodities & Crypto.
 */
export function calcPositionSize({
  profileId = 'NIFTY',
  accountBalance = 100000,
  accountCurrency = 'INR',
  riskPct = 1,
  usdInr = 84.5,
  entry = 0,
  sl = 0,
  tp1 = 0,
  leverage = 5,
  bufferPct = 35,
  lotSizeOverride = 0,
  takerFeePct = 0.05,
  cryptoMode = 'futures',
  eqMode = 'intraday',
}) {
  const profile = getProfile(profileId);
  const E = Number(entry);
  const S = Number(sl);
  const T = Number(tp1) || 0;
  const bal = Math.max(0, Number(accountBalance) || 0);
  const rPct = Math.max(0.05, Math.min(25, Number(riskPct) || 1));
  const rate = Math.max(1, Number(usdInr) || 84.5);
  const userLev = cryptoMode === 'spot' && profile.market === 'crypto'
    ? 1
    : (eqMode === 'delivery' && profile.market === 'india_eq' ? 1 : Math.max(1, Number(leverage) || 1));

  if (!Number.isFinite(E) || E <= 0 || !Number.isFinite(S) || S <= 0 || Math.abs(E - S) < 1e-12 || bal <= 0) {
    return { valid: false, profile, reason: 'Enter valid Account Balance, Entry, and Stop Loss.' };
  }

  const side = T > 0 ? (T >= E ? 'LONG' : 'SHORT') : (E >= S ? 'LONG' : 'SHORT');
  const slPts = Math.abs(E - S);
  const tpPts = T > 0 ? Math.abs(T - E) : 0;
  const rr = tpPts > 0 ? tpPts / slPts : 0;
  const beWr = rr > 0 ? (100 / (1 + rr)) : 0;

  // Risk amount in account currency AND in the instrument's quote/USD currency
  const riskAmtAcc = bal * (rPct / 100);
  const nativeCurr = profile.quote === 'INR' ? 'INR' : 'USD';
  const riskAmtNative = convertCurrency(riskAmtAcc, accountCurrency, nativeCurr, rate);
  const balNative = convertCurrency(bal, accountCurrency, nativeCurr, rate);

  let qty = 0;
  let lots = 0;
  let unitLabel = 'units';
  let notionalNative = 0;
  let marginNative = 0;
  let actualRiskNative = riskAmtNative;
  let feeNative = 0;
  let warning = '';

  if (profile.market === 'india_index') {
    const lotSize = lotSizeOverride > 0 ? Math.floor(lotSizeOverride) : profile.lotSize;
    const rawUnits = riskAmtNative / slPts;
    lots = Math.floor(rawUnits / lotSize + 1e-9);
    qty = lots * lotSize;
    unitLabel = `lot${lots === 1 ? '' : 's'} (${lotSize}/lot)`;
    notionalNative = qty * E;
    marginNative = notionalNative / Math.max(1, userLev);
    actualRiskNative = qty * slPts;
    feeNative = qty > 0 ? calcChargesIndia({ qty, entry: E, exit: S, segment: 'fo_futures' }).total : 0;
    if (lots === 0) warning = `Risk ₹${riskAmtNative.toFixed(0)} is below 1 lot risk (₹${(lotSize * slPts).toFixed(0)}). Tighten SL or raise capital — do NOT force oversized trade.`;
  } else if (profile.market === 'india_eq') {
    qty = Math.floor(riskAmtNative / slPts + 1e-9);
    lots = qty;
    unitLabel = 'shares';
    notionalNative = qty * E;
    marginNative = notionalNative / (eqMode === 'delivery' ? 1 : Math.min(5, Math.max(1, userLev)));
    actualRiskNative = qty * slPts;
    feeNative = qty > 0 ? calcChargesIndia({ qty, entry: E, exit: S, segment: eqMode === 'delivery' ? 'equity_delivery' : 'equity_intraday' }).total : 0;
    if (qty === 0) warning = `Risk ₹${riskAmtNative.toFixed(0)} is smaller than 1 share SL (₹${slPts.toFixed(2)}).`;
  } else if (profile.market === 'forex' || profile.market === 'metal') {
    const cs = profile.contractSize || 100000;
    const qToUsd = fxQuoteToUsd(profile, E);
    const riskPerLotUsd = slPts * cs * qToUsd;
    const rawLots = riskAmtNative / Math.max(riskPerLotUsd, 1e-9);
    const minLot = profile.minLot || 0.01;
    lots = Math.max(0, Math.floor(rawLots / minLot + 1e-9) * minLot);
    lots = Number(lots.toFixed(2));
    qty = lots * cs;
    unitLabel = `lot${lots === 1 ? '' : 's'}`;
    // Notional in USD: for USD-base FX (USDJPY), 1 lot = $100,000; otherwise qty * E * qToUsd
    notionalNative = profile.id.startsWith('USD') ? lots * cs : qty * E * qToUsd;
    marginNative = notionalNative / Math.max(1, userLev);
    actualRiskNative = lots * riskPerLotUsd;
    const pips = slPts / (profile.pipSize || 0.0001);
    const pipValPerLotUsd = (profile.pipSize || 0.0001) * cs * qToUsd;
    if (lots < minLot) warning = `SL ${pips.toFixed(1)} pips costs $${(minLot * riskPerLotUsd).toFixed(2)} per 0.01 lot (> $${riskAmtNative.toFixed(2)} risk budget).`;
    // Attach FX helpers
    var fxInfo = { pips, pipValPerLotUsd, pipValActualUsd: lots * pipValPerLotUsd };
  } else {
    // Crypto spot or futures
    const step = profile.stepQty || 0.001;
    const feeRate = Math.max(0, Number(takerFeePct) || 0.05) / 100;
    // Account for round-trip taker fee in risk sizing!
    const lossPerCoin = slPts + (E + S) * feeRate;
    const rawQty = riskAmtNative / Math.max(lossPerCoin, 1e-9);
    qty = Math.floor(rawQty / step + 1e-9) * step;
    qty = Number(qty.toFixed(step < 0.01 ? 4 : step < 1 ? 2 : 0));
    lots = qty;
    unitLabel = profile.id.replace(/USDT$/, '');
    notionalNative = qty * E;
    marginNative = notionalNative / Math.max(1, userLev);
    feeNative = notionalNative * feeRate * 2;
    actualRiskNative = qty * slPts + feeNative;
    if (qty <= 0) warning = `Risk $${riskAmtNative.toFixed(2)} is below min step ${step} ${unitLabel}.`;
  }

  // Margin affordability check
  if (marginNative > balNative) {
    warning = (warning ? `${warning} ` : '') + `Required margin exceeds account balance (${((marginNative / balNative) * 100).toFixed(0)}%). Lower position size or check leverage.`;
  }

  const rewardNative = tpPts > 0 ? (profile.market === 'forex' || profile.market === 'metal'
    ? tpPts * qty * fxQuoteToUsd(profile, E)
    : tpPts * qty) : 0;

  const levAnalysis = calcSafeLeverage({
    entry: E,
    sl: S,
    side,
    mmr: profile.mmr || 0,
    bufferPct,
    userLev,
  });

  const toAcc = (v) => convertCurrency(v, nativeCurr, accountCurrency, rate);

  return {
    valid: true,
    profile,
    side,
    entry: E,
    sl: S,
    tp1: T,
    slPts,
    slPct: (slPts / E) * 100,
    tpPts,
    rr,
    beWr,
    accountCurrency,
    nativeCurr,
    riskPct: rPct,
    qty,
    lots,
    unitLabel,
    userLev,
    targetRiskAcc: riskAmtAcc,
    actualRiskAcc: toAcc(actualRiskNative),
    actualRiskNative,
    notionalAcc: toAcc(notionalNative),
    notionalNative,
    marginAcc: toAcc(marginNative),
    marginNative,
    marginPctOfBal: balNative > 0 ? (marginNative / balNative) * 100 : 0,
    rewardAcc: toAcc(rewardNative),
    rewardNative,
    feeAcc: toAcc(feeNative),
    feeNative,
    affordable: marginNative <= balNative,
    levAnalysis,
    fxInfo: typeof fxInfo !== 'undefined' ? fxInfo : null,
    warning: warning.trim(),
  };
}

/**
 * Win-rate expectancy, Kelly criterion (Full / Half / Quarter), and compounding projection.
 */
export function calcRRAndExpectancy({ winRatePct = 45, avgRR = 2.0, riskPct = 1, startBalance = 100000, tradesPerMonth = 20, months = 6 }) {
  const wr = Math.max(0.01, Math.min(0.99, Number(winRatePct) / 100));
  const R = Math.max(0.1, Number(avgRR) || 2);
  const rPct = Math.max(0.1, Math.min(20, Number(riskPct) || 1)) / 100;
  const beWr = (1 / (1 + R)) * 100;
  const expectancyR = wr * R - (1 - wr);
  const kellyFull = Math.max(0, (wr - (1 - wr) / R) * 100);
  const kellyHalf = kellyFull / 2;
  const kellyQuarter = kellyFull / 4;
  // Geometric expected growth factor per trade (approx capped cleanly)
  const gPerTrade = Math.max(-0.5, expectancyR * rPct);
  const nTrades = Math.max(1, Math.min(200, Math.floor(Number(tradesPerMonth) || 20)));
  const nMonths = Math.max(1, Math.min(36, Math.floor(Number(months) || 6)));
  const timeline = [];
  let bal = Math.max(1, Number(startBalance) || 100000);
  for (let m = 1; m <= nMonths; m++) {
    bal = bal * Math.pow(1 + gPerTrade, nTrades);
    timeline.push({ month: m, balance: bal, gainPct: ((bal / startBalance) - 1) * 100 });
  }
  return {
    beWr,
    expectancyR,
    kellyFull,
    kellyHalf,
    kellyQuarter,
    profitable: expectancyR > 0,
    monthlyEstPct: (Math.pow(1 + gPerTrade, nTrades) - 1) * 100,
    timeline,
  };
}

/**
 * DCA / Average Entry calculator for multiple legs.
 */
export function calcAverageEntry(legs = []) {
  let totalQty = 0;
  let totalCost = 0;
  for (const leg of legs) {
    const q = Number(leg.qty);
    const p = Number(leg.price);
    if (Number.isFinite(q) && q > 0 && Number.isFinite(p) && p > 0) {
      totalQty += q;
      totalCost += q * p;
    }
  }
  return {
    totalQty,
    totalCost,
    avgPrice: totalQty > 0 ? totalCost / totalQty : 0,
  };
}

/**
 * Ultra-short one-line summary for MWS Charts AI verdict cards.
 */
export function quickSizeSummary(keyOrSymbol, plan) {
  if (!plan?.entry || !plan?.sl) return null;
  const prefs = loadCalcPrefs();
  const profile = autoDetectProfile(keyOrSymbol);
  const res = calcPositionSize({
    profileId: profile.id,
    accountBalance: prefs.accountBalance,
    accountCurrency: prefs.accountCurrency,
    riskPct: prefs.riskPct,
    usdInr: prefs.usdInr,
    entry: plan.entry,
    sl: plan.sl,
    tp1: plan.tp1 || 0,
    leverage: prefs.leverage || profile.defaultLev,
    bufferPct: prefs.bufferPct,
    takerFeePct: prefs.takerFeePct,
    cryptoMode: prefs.cryptoMode,
    eqMode: prefs.eqMode,
  });
  if (!res.valid) return null;
  const cur = res.accountCurrency === 'INR' ? '₹' : '$';
  const sizeStr = res.profile.market === 'india_index'
    ? `${res.lots} lot${res.lots === 1 ? '' : 's'} (${res.qty} qty)`
    : res.profile.market === 'india_eq'
      ? `${res.qty} sh`
      : res.profile.market === 'crypto'
        ? `${res.qty} ${res.unitLabel}`
        : `${res.lots} lot`;
  const levStr = (res.profile.market === 'crypto' || res.profile.market === 'forex' || res.profile.market === 'metal') && res.levAnalysis?.valid
    ? ` · Safe ≤${res.levAnalysis.safeMaxLev}x`
    : '';
  return {
    res,
    text: `Size (${prefs.riskPct}% of ${cur}${Math.round(prefs.accountBalance).toLocaleString()}): ${sizeStr} · Risk ${cur}${Math.round(res.actualRiskAcc).toLocaleString()}${levStr}`,
  };
}
