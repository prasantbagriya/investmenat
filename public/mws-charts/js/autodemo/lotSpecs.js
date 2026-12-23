// Authoritative per-asset Contract Size, Min Lot, Step Size, Min Notional & Leverage Specs.
// Verified against live Binance Spot (/api/v3/exchangeInfo), Binance USD-M Futures (/fapi/v1/exchangeInfo),
// Exness/MT5 Standard specifications, and 2026 SEBI NSE/BSE F&O lot sizes.
// Pure JS (zero DOM) — shared by demoEngine.js, demoPanel.js, and Node tests.

export const LOT_SPECS = {
  // ---------------- India NSE / BSE Indices (2026 SEBI lot sizes, MIS max 5x)
  'NSE:99926000': {
    id: 'NIFTY', market: 'india_index', venue: 'NSE F&O',
    contractSize: 65, minLot: 1, lotStep: 1, minUnits: 65, unitStep: 65,
    minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false,
    note: '1 lot = 65 qty (2026 SEBI revised from 75)',
  },
  'NSE:99926009': {
    id: 'BANKNIFTY', market: 'india_index', venue: 'NSE F&O',
    contractSize: 30, minLot: 1, lotStep: 1, minUnits: 30, unitStep: 30,
    minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false,
    note: '1 lot = 30 qty (2026 SEBI)',
  },
  'BSE:99919000': {
    id: 'SENSEX', market: 'india_index', venue: 'BSE F&O',
    contractSize: 20, minLot: 1, lotStep: 1, minUnits: 20, unitStep: 20,
    minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'lot', qtyUnit: 'qty', usdBase: false,
    note: '1 lot = 20 qty (2026)',
  },

  // ---------------- Metals & Commodities (Exness/MT5 Standard)
  'MT5:XAUUSD': {
    id: 'XAUUSD', market: 'metal', venue: 'Exness Std',
    contractSize: 100, minLot: 0.01, lotStep: 0.01, minUnits: 1, unitStep: 1,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'oz', usdBase: false,
    note: '1 lot = 100 oz · Min 0.01 lot = 1 oz',
  },
  'MT5:XAGUSD': {
    id: 'XAGUSD', market: 'metal', venue: 'Exness Std',
    contractSize: 5000, minLot: 0.01, lotStep: 0.01, minUnits: 50, unitStep: 50,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'oz', usdBase: false,
    note: '1 lot = 5,000 oz · Min 0.01 lot = 50 oz',
  },

  // ---------------- Forex Majors & Crosses (Exness/MT5 Standard: 1 lot = 100,000 units)
  'MT5:EURUSD': {
    id: 'EURUSD', market: 'forex', venue: 'Exness Std',
    contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false,
    note: '1 lot = 100,000 EUR · Min 0.01 lot = 1,000',
  },
  'MT5:GBPUSD': {
    id: 'GBPUSD', market: 'forex', venue: 'Exness Std',
    contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false,
    note: '1 lot = 100,000 GBP · Min 0.01 lot = 1,000',
  },
  'MT5:AUDUSD': {
    id: 'AUDUSD', market: 'forex', venue: 'Exness Std',
    contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'units', usdBase: false,
    note: '1 lot = 100,000 AUD · Min 0.01 lot = 1,000',
  },
  'MT5:USDJPY': {
    id: 'USDJPY', market: 'forex', venue: 'Exness Std',
    contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'USD', usdBase: true,
    note: '1 lot = 100,000 USD · Min 0.01 lot = $1,000',
  },
  'MT5:GBPJPY': {
    id: 'GBPJPY', market: 'forex', venue: 'Exness Std',
    contractSize: 100000, minLot: 0.01, lotStep: 0.01, minUnits: 1000, unitStep: 1000,
    minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: 'GBP', usdBase: false,
    note: '1 lot = 100,000 GBP · Min 0.01 lot = 1,000',
  },

  // ---------------- Binance Spot (STRICT 1x leverage, live exchangeInfo filters)
  'BINANCE:BTCUSDT': {
    id: 'BTCUSDT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.00001, lotStep: 0.00001, minUnits: 0.00001, unitStep: 0.00001,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'BTC', qtyUnit: 'BTC', usdBase: false,
    note: 'Spot 1x · Min 0.00001 BTC · Min $5',
  },
  'BINANCE:ETHUSDT': {
    id: 'ETHUSDT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.0001, lotStep: 0.0001, minUnits: 0.0001, unitStep: 0.0001,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'ETH', qtyUnit: 'ETH', usdBase: false,
    note: 'Spot 1x · Min 0.0001 ETH · Min $5',
  },
  'BINANCE:SOLUSDT': {
    id: 'SOLUSDT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'SOL', qtyUnit: 'SOL', usdBase: false,
    note: 'Spot 1x · Min 0.001 SOL · Min $5',
  },
  'BINANCE:BNBUSDT': {
    id: 'BNBUSDT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'BNB', qtyUnit: 'BNB', usdBase: false,
    note: 'Spot 1x · Min 0.001 BNB · Min $5',
  },
  'BINANCE:XRPUSDT': {
    id: 'XRPUSDT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.1, lotStep: 0.1, minUnits: 0.1, unitStep: 0.1,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'XRP', qtyUnit: 'XRP', usdBase: false,
    note: 'Spot 1x · Min 0.1 XRP · Min $5',
  },

  // ---------------- Perpetual Futures (Mudrex / USD-M exchangeInfo verified)
  'MUDREX:BTCUSDT': {
    id: 'BTCUSDT.P', market: 'futures', venue: 'Perp Futures',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 50, defaultLev: 20, maxLev: 25, lotUnit: 'BTC', qtyUnit: 'BTC', usdBase: false,
    note: 'Min 0.001 BTC · Min $50 notional',
  },
  'MUDREX:ETHUSDT': {
    id: 'ETHUSDT.P', market: 'futures', venue: 'Perp Futures',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 20, defaultLev: 20, maxLev: 25, lotUnit: 'ETH', qtyUnit: 'ETH', usdBase: false,
    note: 'Min 0.001 ETH · Min $20 notional',
  },
  'MUDREX:SOLUSDT': {
    id: 'SOLUSDT.P', market: 'futures', venue: 'Perp Futures',
    contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01,
    minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'SOL', qtyUnit: 'SOL', usdBase: false,
    note: 'Min 0.01 SOL · Min $5 notional',
  },
  'MUDREX:XAUUSDT': {
    id: 'XAUUSDT.P', market: 'futures', venue: 'Gold Perp',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'XAU', qtyUnit: 'oz', usdBase: false,
    note: 'Gold Perp · Min 0.001 oz · Min $5',
  },
  'MUDREX:XAGUSDT': {
    id: 'XAGUSDT.P', market: 'futures', venue: 'Silver Perp',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 5, defaultLev: 20, maxLev: 20, lotUnit: 'XAG', qtyUnit: 'oz', usdBase: false,
    note: 'Silver Perp · Min 0.001 oz · Min $5',
  },
  'MUDREX:NVDAUSDT': {
    id: 'NVDA.P', market: 'futures', venue: 'US Eq Perp',
    contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01,
    minNotionalUsd: 5, defaultLev: 10, maxLev: 10, lotUnit: 'NVDA', qtyUnit: 'sh', usdBase: false,
    note: 'Min 0.01 sh · Max 10x · Min $5',
  },
  'MUDREX:TSLAUSDT': {
    id: 'TSLA.P', market: 'futures', venue: 'US Eq Perp',
    contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01,
    minNotionalUsd: 5, defaultLev: 10, maxLev: 10, lotUnit: 'TSLA', qtyUnit: 'sh', usdBase: false,
    note: 'Min 0.01 sh · Max 10x · Min $5',
  },
};

export function decimalsForStep(step) {
  const s = Number(step) || 1;
  if (s >= 1) return 0;
  const txt = s.toFixed(10).replace(/0+$/, '');
  const idx = txt.indexOf('.');
  return idx >= 0 ? txt.length - idx - 1 : 0;
}

export function snapDown(value, step) {
  const v = Number(value) || 0;
  const st = Number(step) || 1;
  if (v <= 0 || st <= 0) return 0;
  const dec = decimalsForStep(st);
  const snapped = Math.floor(v / st + 1e-9) * st;
  return Number(snapped.toFixed(dec));
}

export function getLotSpec(pairOrKey) {
  const key = typeof pairOrKey === 'string'
    ? pairOrKey.toUpperCase()
    : String(pairOrKey?.key || pairOrKey?.symbol || '').toUpperCase();
  if (LOT_SPECS[key]) return LOT_SPECS[key];

  // Fallback for NSE/BSE cash equities (integer shares, SEBI MIS max 5x)
  if (key.startsWith('NSE:') || key.startsWith('BSE:') || pairOrKey?.group === 'india') {
    const clean = key.split(':').pop() || 'EQ';
    return {
      id: clean, market: 'india_eq', venue: 'NSE Cash MIS',
      contractSize: 1, minLot: 1, lotStep: 1, minUnits: 1, unitStep: 1,
      minNotionalUsd: 0, defaultLev: 5, maxLev: 5, lotUnit: 'sh', qtyUnit: 'sh', usdBase: false,
      note: 'Cash Equity MIS · Min 1 share (integer) · Max 5x',
    };
  }
  if (key.startsWith('MT5:')) {
    const isSilver = key.includes('XAG');
    const isGold = key.includes('XAU');
    const cs = isSilver ? 5000 : isGold ? 100 : 100000;
    const mu = cs * 0.01;
    return {
      id: key.slice(4), market: isSilver || isGold ? 'metal' : 'forex', venue: 'Exness Std',
      contractSize: cs, minLot: 0.01, lotStep: 0.01, minUnits: mu, unitStep: mu,
      minNotionalUsd: 0, defaultLev: 100, maxLev: 200, lotUnit: 'lot', qtyUnit: isSilver || isGold ? 'oz' : 'units',
      usdBase: key.startsWith('MT5:USD'),
      note: `1 lot = ${cs.toLocaleString()} · Min 0.01 lot`,
    };
  }
  if (key.startsWith('MUDREX:')) {
    return {
      id: key.slice(7), market: 'futures', venue: 'Perp Futures',
      contractSize: 1, minLot: 0.01, lotStep: 0.01, minUnits: 0.01, unitStep: 0.01,
      minNotionalUsd: 5, defaultLev: 10, maxLev: 20, lotUnit: 'ct', qtyUnit: 'ct', usdBase: false,
      note: 'Min 0.01 · Min $5 notional',
    };
  }
  return {
    id: key.split(':').pop() || 'SPOT', market: 'crypto', venue: 'Binance Spot',
    contractSize: 1, minLot: 0.001, lotStep: 0.001, minUnits: 0.001, unitStep: 0.001,
    minNotionalUsd: 5, defaultLev: 1, maxLev: 1, lotUnit: 'unit', qtyUnit: 'unit', usdBase: false,
    note: 'Spot 1x · Min $5',
  };
}

export function formatMinSpec(spec) {
  if (!spec) return '';
  if (spec.market === 'forex' || spec.market === 'metal') {
    return `Min ${spec.minLot} lot (${spec.minUnits.toLocaleString()} ${spec.qtyUnit})`;
  }
  if (spec.market === 'india_index') {
    return `Min 1 lot (${spec.contractSize} qty)`;
  }
  if (spec.market === 'india_eq') {
    return 'Min 1 share (int)';
  }
  return `Min ${spec.minLot} ${spec.lotUnit}${spec.minNotionalUsd > 0 ? ` · $${spec.minNotionalUsd}+` : ''}`;
}

export function formatLotLabel(spec, lots, units) {
  if (!spec) return `${units}`;
  if (spec.market === 'forex' || spec.market === 'metal') {
    return `${Number(lots).toFixed(decimalsForStep(spec.lotStep))} lot (${Math.round(units).toLocaleString()} ${spec.qtyUnit})`;
  }
  if (spec.market === 'india_index') {
    const n = Math.round(lots);
    return `${n} lot${n === 1 ? '' : 's'} (${Math.round(units)} qty)`;
  }
  if (spec.market === 'india_eq') {
    const n = Math.round(units);
    return `${n} share${n === 1 ? '' : 's'}`;
  }
  const dec = decimalsForStep(spec.unitStep);
  return `${Number(units).toFixed(dec)} ${spec.lotUnit}`;
}

/**
 * Resolve realistic broker leverage allowed for this specific instrument.
 * Crypto Spot is strictly 1x; India MIS strictly <=5x; Equity Perps <=10x; FX/Metals use fxMaxLev (default 100x).
 */
export function resolveAssetLeverage(spec, settings = {}) {
  if (spec.market === 'crypto') return 1;
  if (spec.market === 'forex' || spec.market === 'metal') {
    const fxLev = Number(settings.fxMaxLev);
    const req = Number.isFinite(fxLev) && fxLev >= 1 ? fxLev : spec.defaultLev;
    return Math.max(1, Math.min(spec.maxLev, req));
  }
  const userMax = Number(settings.maxLev);
  const req = Number.isFinite(userMax) && userMax >= 1 ? userMax : spec.defaultLev;
  return Math.max(1, Math.min(spec.maxLev, req));
}

/**
 * STRICT Real-Lot Position Sizer for ANY asset class.
 * Never fakes impossible fractional lots — returns { ok: false, blocked, reason } if min lot fails risk/margin/notional gates.
 */
export function sizePositionForAsset({
  pair,
  entry,
  sl,
  quoteToUsd = 1,
  equityUsd = 1000,
  freeMarginUsd = 1000,
  targetRiskUsdOverride = 0,
  maxFlexRiskUsd = 0,
  convictionGrade = '',
  estCostPerUnitUsd = 0,
  settings = {},
}) {
  const spec = getLotSpec(pair);
  const px = Number(entry);
  const stop = Number(sl);
  const qUsd = Math.max(0, Number(quoteToUsd) || 1);
  const stopDistQuote = Math.abs(px - stop);
  const stopDistUsd = stopDistQuote * qUsd;
  const costPerUnitUsd = Math.max(0, Number(estCostPerUnitUsd) || 0);
  const effStopDistUsd = stopDistUsd + costPerUnitUsd;

  if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(stopDistUsd) || stopDistUsd <= 0) {
    return { ok: false, blocked: 'INVALID_SL', spec, minSpecLabel: formatMinSpec(spec), reason: 'Invalid entry/SL distance' };
  }

  const lev = resolveAssetLeverage(spec, settings);
  const baseEquity = Math.max(1, Number(equityUsd) || 100000);
  const isProp = baseEquity >= 20000;
  const riskPct = Math.max(0.05, Math.min(isProp ? 1.0 : 10, Number(settings.riskPct) || (isProp ? 0.15 : 1.5)));
  const defaultMaxRisk = baseEquity < 300 ? 10.0 : isProp ? Number(Math.min(200, baseEquity * 0.002).toFixed(2)) : Number((baseEquity * 0.025).toFixed(2));
  const riskCeiling = isProp ? Number((baseEquity * 0.01).toFixed(2)) : Math.max(10, baseEquity * 0.10);
  const hardMaxRisk = Math.max(1, Math.min(riskCeiling, Number(settings.maxRiskUsd) || defaultMaxRisk));
  const targetRiskUsd = targetRiskUsdOverride > 0
    ? Math.min(hardMaxRisk, Number(targetRiskUsdOverride))
    : Math.max(0.25, Math.min(hardMaxRisk, baseEquity * (riskPct / 100)));
  const flexCapUsd = maxFlexRiskUsd > 0 ? Math.min(hardMaxRisk, Number(maxFlexRiskUsd)) : targetRiskUsd;

  // For USD-base FX pairs (e.g. USDJPY), 1 unit = $1 notional regardless of JPY quote price!
  const notionalPerUnitUsd = spec.usdBase ? 1 : (px * qUsd);
  const marginPerUnitUsd = notionalPerUnitUsd / lev;

  const minLotNotionalUsd = spec.minUnits * notionalPerUnitUsd;
  const minLotMarginUsd = spec.minUnits * marginPerUnitUsd;
  const minLotRiskUsd = spec.minUnits * stopDistUsd;
  const minLotAllInRiskUsd = spec.minUnits * effStopDistUsd;
  const minLotLabel = formatLotLabel(spec, spec.minLot, spec.minUnits);

  // Raw units sized so ALL-IN risk (SL + est spread/comm/slippage) stays inside targetRiskUsd!
  let rawUnits = targetRiskUsd / effStopDistUsd;
  const spotMaxAllowed = Math.max(100, baseEquity * 0.50);
  const defaultSpotCap = baseEquity < 300 ? 25 : isProp ? Number((baseEquity * 0.05).toFixed(2)) : Number((baseEquity * 0.15).toFixed(2));
  const spotCapUsd = Math.max(5, Math.min(spotMaxAllowed, Number(settings.spotMaxMarginUsd) || defaultSpotCap));
  const minReserveUsd = Math.min(2500, Math.max(3, Number((baseEquity * 0.02).toFixed(2))));
  let usableMarginUsd = Math.max(0, freeMarginUsd) * 0.85;
  if (spec.market === 'crypto') usableMarginUsd = Math.min(usableMarginUsd, spotCapUsd);
  let capped = false;
  if (rawUnits * marginPerUnitUsd > usableMarginUsd) {
    rawUnits = usableMarginUsd / marginPerUnitUsd;
    capped = true;
  }

  // Floor snap down to broker's real step size; only flex to EXACT minUnits if ALL-IN risk stays <= flexCapUsd!
  let units = snapDown(rawUnits, spec.unitStep);
  let flexed = false;
  let flexNote = '';
  if (units < spec.minUnits && minLotAllInRiskUsd <= flexCapUsd && minLotMarginUsd <= usableMarginUsd && freeMarginUsd >= minReserveUsd) {
    units = spec.minUnits;
    flexed = true;
    flexNote = `Adjusted $${targetRiskUsd.toFixed(2)}→$${minLotAllInRiskUsd.toFixed(2)} all-in (min ${minLotLabel}${convictionGrade ? `, ${convictionGrade}-grade` : ''})`;
  }
  const lots = snapDown(units / spec.contractSize, spec.lotStep);

  // Gate 1: Minimum lot/step affordability check
  if (units < spec.minUnits) {
    if (minLotAllInRiskUsd > flexCapUsd && minLotMarginUsd > usableMarginUsd) {
      return {
        ok: false, blocked: 'LOT_TOO_BIG', spec, leverageUsed: lev,
        minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
        minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
        reason: `SKIP: Min ${minLotLabel} needs $${minLotMarginUsd.toFixed(2)} margin (free $${freeMarginUsd.toFixed(2)}) & SL risk $${minLotAllInRiskUsd.toFixed(2)} > $${flexCapUsd.toFixed(2)} max cap`,
      };
    }
    if (minLotAllInRiskUsd > flexCapUsd) {
      return {
        ok: false, blocked: 'LOT_TOO_BIG', spec, leverageUsed: lev,
        minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
        minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
        reason: `SKIP: Min ${minLotLabel} SL risk $${minLotAllInRiskUsd.toFixed(2)} (incl. costs) > $${flexCapUsd.toFixed(2)} cap${convictionGrade ? ` (${convictionGrade})` : ''}`,
      };
    }
    return {
      ok: false, blocked: 'LOW_MARGIN', spec, leverageUsed: lev,
      minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
      minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
      reason: `SKIP: Min ${minLotLabel} needs $${minLotMarginUsd.toFixed(2)} margin at ${lev}x (usable $${usableMarginUsd.toFixed(2)})`,
    };
  }

  const notionalUsd = units * notionalPerUnitUsd;
  const marginUsd = notionalUsd / lev;
  const actualRiskUsd = units * stopDistUsd;
  const estCostUsd = units * costPerUnitUsd;
  const allInRiskUsd = actualRiskUsd + estCostUsd;

  // Gate 2: Exchange minimum notional (e.g. $50 BTCUSDT.P, $20 ETHUSDT.P, $5 Binance Spot)
  if (spec.minNotionalUsd > 0 && notionalUsd < spec.minNotionalUsd) {
    return {
      ok: false, blocked: 'MIN_NOTIONAL', spec, leverageUsed: lev,
      minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
      minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
      reason: `SKIP: Notional $${notionalUsd.toFixed(2)} < min $${spec.minNotionalUsd} (${spec.venue})`,
    };
  }

  // Gate 3: Free margin buffer
  const maxSafeMarginUsd = freeMarginUsd * 0.92;
  if (freeMarginUsd < minReserveUsd || marginUsd > maxSafeMarginUsd) {
    return {
      ok: false, blocked: 'LOW_MARGIN', spec, leverageUsed: lev,
      minSpecLabel: formatMinSpec(spec), minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
      minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)), minLotNotionalUsd: Number(minLotNotionalUsd.toFixed(2)),
      reason: freeMarginUsd < minReserveUsd
        ? `SKIP: Free margin $${freeMarginUsd.toFixed(2)} < $${minReserveUsd.toFixed(2)} min reserve`
        : `SKIP: Margin $${marginUsd.toFixed(2)} > usable $${maxSafeMarginUsd.toFixed(2)} (free $${freeMarginUsd.toFixed(2)})`,
    };
  }

  // Valid TP1 partial split (must keep both slices >= minUnits and snapped to unitStep!)
  const tp1CloseUnits = snapDown(units * 0.5, spec.unitStep);
  const canPartialClose = tp1CloseUnits >= spec.minUnits && (units - tp1CloseUnits) >= spec.minUnits;

  return {
    ok: true,
    spec,
    venue: spec.venue,
    minSpecLabel: formatMinSpec(spec),
    units,
    lots,
    lotLabel: formatLotLabel(spec, lots, units),
    contractSize: spec.contractSize,
    minLot: spec.minLot,
    lotStep: spec.lotStep,
    unitStep: spec.unitStep,
    minUnits: spec.minUnits,
    minNotionalUsd: spec.minNotionalUsd,
    leverageUsed: lev,
    quoteToUsd: qUsd,
    notionalUsd: Number(notionalUsd.toFixed(2)),
    marginUsd: Number(marginUsd.toFixed(2)),
    riskUsd: Number(actualRiskUsd.toFixed(2)),
    estCostUsd: Number(estCostUsd.toFixed(2)),
    allInRiskUsd: Number(allInRiskUsd.toFixed(2)),
    targetRiskUsd: Number(targetRiskUsd.toFixed(2)),
    minLotRiskUsd: Number(minLotRiskUsd.toFixed(2)),
    minLotMarginUsd: Number(minLotMarginUsd.toFixed(2)),
    effLev: Number((notionalUsd / baseEquity).toFixed(2)),
    canPartialClose,
    tp1CloseUnits: canPartialClose ? tp1CloseUnits : 0,
    capped,
    flexed,
    flexNote,
  };
}
