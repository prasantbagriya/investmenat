// Shared Portfolio-Level Exposure & Currency/Metals Correlation Guard.
// Pure JS (zero DOM) — imported by BOTH Cloudflare Worker (worker.js) and Local Browser Mode (demoEngine.js).

function normSym(symbol = '') {
  return String(symbol || '')
    .toUpperCase()
    .split(':')
    .pop()
    .replace(/\.P$/, '')
    .replace(/\.(PRO|RAW|ECN|STD|MINI|ZERO)$/i, '')
    .replace(/_I$/i, '')
    .replace(/([A-Z]{6})[MCZ]$/, '$1');
}

function isLongSide(side = 'LONG') {
  const u = String(side || '').toUpperCase();
  return u === 'LONG' || u === 'BUY';
}

function normSide(side = 'LONG') {
  const u = String(side || '').toUpperCase();
  if (u === 'BUY' || u === 'LONG') return 'LONG';
  if (u === 'SELL' || u === 'SHORT') return 'SHORT';
  return u;
}

export function getUsdExposure(symbol = '', side = 'LONG') {
  const s = normSym(symbol);
  const isLong = isLongSide(side);
  if (s === 'USDJPY' || s === 'USDCAD' || s === 'USDCHF') {
    return isLong ? 'LONG_USD' : 'SHORT_USD';
  }
  if (['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD', 'XAUUSD', 'XAGUSD', 'XAUUSDT', 'XAGUSDT'].includes(s)) {
    return isLong ? 'SHORT_USD' : 'LONG_USD';
  }
  return 'NONE';
}

export function getJpyExposure(symbol = '', side = 'LONG') {
  const s = normSym(symbol);
  if (!s.endsWith('JPY')) return 'NONE';
  const isLong = isLongSide(side);
  return isLong ? 'SHORT_JPY' : 'LONG_JPY';
}

export function isMetalSymbol(symbol = '') {
  const s = String(symbol || '').toUpperCase();
  return s.includes('XAU') || s.includes('XAG');
}

export function checkPortfolioGuard(trades = [], {
  symbol,
  side,
  excludeTradeId = '',
  maxActivePerSymbol = 1,
  maxMetalsSameDir = 1,
  maxUsdSameDir = 2,
  maxJpySameDir = 1,
} = {}) {
  const active = (trades || []).filter(
    (t) => t && t.id !== excludeTradeId && ['OPEN', 'PARTIAL', 'ARMED'].includes(t.status)
  );
  const symUpper = normSym(symbol);
  const sideUpper = normSide(side);

  // 1. No double-stacking OPEN + ARMED on the same symbol across different timeframes
  const sameSym = active.filter((t) => normSym(t.symbol) === symUpper);
  if (sameSym.length >= maxActivePerSymbol) {
    return {
      ok: false,
      blocked: 'SYM_STACK',
      reason: `Already ${sameSym[0].status} on ${sameSym[0].display || symUpper} (${sameSym[0].tf || '1H'}) — max ${maxActivePerSymbol} active/symbol`,
    };
  }

  // 2. Metals bucket guard (Gold + Silver ~0.85 correlated — never stack both same direction!)
  if (isMetalSymbol(symUpper)) {
    const sameMetals = active.filter((t) => isMetalSymbol(t.symbol) && normSide(t.side) === sideUpper);
    if (sameMetals.length >= maxMetalsSameDir) {
      return {
        ok: false,
        blocked: 'METALS_CORR',
        reason: `Metals correlation guard: already ${sameMetals[0].side} ${sameMetals[0].display || sameMetals[0].symbol} (${sameMetals[0].status})`,
      };
    }
  }

  // 3. Macro USD leg guard (prevent 3-4x same LONG_USD / SHORT_USD stack!)
  const usdLeg = getUsdExposure(symUpper, sideUpper);
  if (usdLeg !== 'NONE') {
    const sameUsd = active.filter((t) => getUsdExposure(t.symbol, t.side) === usdLeg);
    if (sameUsd.length >= maxUsdSameDir) {
      const names = sameUsd.map((t) => `${t.display || t.symbol}(${t.side})`).join(', ');
      return {
        ok: false,
        blocked: 'USD_CORR',
        reason: `USD correlation cap (${sameUsd.length}/${maxUsdSameDir} ${usdLeg}): ${names}`,
      };
    }
  }

  // 4. JPY cross correlation guard (HowToTrade Forex Correlation Cheat Sheet: USDJPY / GBPJPY / EURJPY cluster)
  const jpyLeg = getJpyExposure(symUpper, sideUpper);
  if (jpyLeg !== 'NONE') {
    const sameJpy = active.filter((t) => getJpyExposure(t.symbol, t.side) === jpyLeg);
    if (sameJpy.length >= maxJpySameDir) {
      const names = sameJpy.map((t) => `${t.display || t.symbol}(${t.side})`).join(', ');
      return {
        ok: false,
        blocked: 'JPY_CORR',
        reason: `JPY correlation cap (${sameJpy.length}/${maxJpySameDir} ${jpyLeg}): ${names}`,
      };
    }
  }

  return { ok: true, usdLeg, jpyLeg };
}
