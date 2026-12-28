// Smart Money Concepts (SMC), SMT Divergence, Macro News Filtering, and 6-Pillar Confluence Engine.
// Pure deterministic calculations over bars ({ time, open, high, low, close, volume }).

import { atr as atrLib, sma, ema, stdev, highest, lowest } from '../indicators/lib.js';
import { toF64Bars, rsi } from './rules.js';
import { pivots } from './analysis.js';

const fin = (x) => Number.isFinite(x);

function lastAtr(bars, len = 14) {
  const a = atrLib(bars, len);
  for (let i = a.length - 1; i >= 0; i--) {
    if (fin(a[i]) && a[i] > 0) return a[i];
  }
  const n = bars.close.length;
  if (!n) return 0;
  let sum = 0;
  const start = Math.max(0, n - len);
  for (let i = start; i < n; i++) sum += Math.max(0, bars.high[i] - bars.low[i]);
  return sum / Math.max(1, n - start);
}

/**
 * Active (unmitigated) Fair Value Gaps (3-candle imbalances).
 * Bullish FVG: low[i] > high[i-2]
 * Bearish FVG: high[i] < low[i-2]
 */
export function fairValueGaps(barsIn, { lookback = 140, minAtr = 0.25, maxActive = 4 } = {}) {
  const b = toF64Bars(barsIn);
  const { time, high, low, close } = b;
  const n = close.length;
  if (n < 15) return { available: false, reason: 'Need at least 15 bars', active: [], recent: [] };

  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const minGap = atrVal * minAtr;
  const start = Math.max(2, n - lookback);
  const all = [];

  for (let i = start; i < n; i++) {
    // Bullish FVG
    if (low[i] > high[i - 2] && (low[i] - high[i - 2]) >= minGap) {
      const bot = high[i - 2];
      const top = low[i];
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (low[j] <= bot) { mitigated = true; break; }
      }
      all.push({ type: 'bull', top, bot, mid: (top + bot) / 2, startTime: time[i - 1], i, size: top - bot, mitigated });
    }
    // Bearish FVG
    if (high[i] < low[i - 2] && (low[i - 2] - high[i]) >= minGap) {
      const top = low[i - 2];
      const bot = high[i];
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (high[j] >= top) { mitigated = true; break; }
      }
      all.push({ type: 'bear', top, bot, mid: (top + bot) / 2, startTime: time[i - 1], i, size: top - bot, mitigated });
    }
  }

  const lastClose = close[n - 1];
  const active = all
    .filter((g) => !g.mitigated)
    .sort((a, b2) => Math.abs(a.mid - lastClose) - Math.abs(b2.mid - lastClose))
    .slice(0, maxActive);

  return {
    available: true,
    active,
    recent: all.slice(-6).reverse(),
    bullCount: all.filter((g) => !g.mitigated && g.type === 'bull').length,
    bearCount: all.filter((g) => !g.mitigated && g.type === 'bear').length,
  };
}

/**
 * Active Order Blocks (last opposing candle prior to a displacement candle >= 1.2 * ATR).
 */
export function orderBlocks(barsIn, { lookback = 180, dispAtr = 1.15, maxActive = 4 } = {}) {
  const b = toF64Bars(barsIn);
  const { time, open, high, low, close } = b;
  const n = close.length;
  if (n < 20) return { available: false, reason: 'Need at least 20 bars', active: [] };

  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const start = Math.max(3, n - lookback);
  const obs = [];

  for (let i = start; i < n - 1; i++) {
    const body = Math.abs(close[i] - open[i]);
    if (body < atrVal * dispAtr) continue;

    // Bullish displacement -> look back 1..3 bars for last bearish candle
    if (close[i] > open[i]) {
      let obIdx = -1;
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
        if (close[k] < open[k]) { obIdx = k; break; }
      }
      if (obIdx < 0) continue;
      const top = Math.max(open[obIdx], high[obIdx]);
      const bot = low[obIdx];
      let broken = false;
      let tested = false;
      for (let j = i + 1; j < n; j++) {
        if (low[j] <= top && high[j] >= bot) tested = true;
        if (close[j] < bot) { broken = true; break; }
      }
      if (!broken) {
        obs.push({ type: 'bull', top, bot, mid: (top + bot) / 2, time: time[obIdx], i: obIdx, tested, strength: body / atrVal });
      }
    }

    // Bearish displacement -> look back 1..3 bars for last bullish candle
    if (close[i] < open[i]) {
      let obIdx = -1;
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
        if (close[k] > open[k]) { obIdx = k; break; }
      }
      if (obIdx < 0) continue;
      const top = high[obIdx];
      const bot = Math.min(open[obIdx], low[obIdx]);
      let broken = false;
      let tested = false;
      for (let j = i + 1; j < n; j++) {
        if (high[j] >= bot && low[j] <= top) tested = true;
        if (close[j] > top) { broken = true; break; }
      }
      if (!broken) {
        obs.push({ type: 'bear', top, bot, mid: (top + bot) / 2, time: time[obIdx], i: obIdx, tested, strength: body / atrVal });
      }
    }
  }

  const lastClose = close[n - 1];
  const deduped = [];
  for (const ob of obs.sort((a, b2) => Math.abs(a.mid - lastClose) - Math.abs(b2.mid - lastClose))) {
    if (deduped.some((x) => x.type === ob.type && Math.abs(x.mid - ob.mid) < atrVal * 0.45)) continue;
    deduped.push(ob);
    if (deduped.length >= maxActive) break;
  }
  return { available: true, active: deduped };
}

/**
 * Liquidity Sweeps (Stop Hunts) and Equal Highs / Equal Lows (EQH / EQL pools).
 */
export function liquiditySweeps(barsIn, { left = 4, right = 4, lookback = 120 } = {}) {
  const b = toF64Bars(barsIn);
  const { time, high, low, close } = b;
  const n = close.length;
  if (n < 25) return { available: false, reason: 'Need at least 25 bars', sweeps: [], pools: [] };

  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const eqTol = atrVal * 0.28;
  const pv = pivots(b, left, right).filter((p) => p.i >= n - lookback);
  const highs = pv.filter((p) => p.kind === 'high');
  const lows = pv.filter((p) => p.kind === 'low');

  const pools = [];
  for (let i = Math.max(0, highs.length - 8); i < highs.length; i++) {
    for (let j = i + 1; j < highs.length; j++) {
      if (Math.abs(highs[i].price - highs[j].price) <= eqTol) {
        pools.push({ kind: 'EQH', side: 'bsl', level: (highs[i].price + highs[j].price) / 2, t1: time[highs[i].i], t2: time[highs[j].i] });
      }
    }
  }
  for (let i = Math.max(0, lows.length - 8); i < lows.length; i++) {
    for (let j = i + 1; j < lows.length; j++) {
      if (Math.abs(lows[i].price - lows[j].price) <= eqTol) {
        pools.push({ kind: 'EQL', side: 'ssl', level: (lows[i].price + lows[j].price) / 2, t1: time[lows[i].i], t2: time[lows[j].i] });
      }
    }
  }

  const sweeps = [];
  const scanStart = Math.max(left + right, n - 25);
  for (let i = scanStart; i < n; i++) {
    for (const h of highs) {
      if (h.confirmedAt >= i) continue;
      if (high[i] > h.price && close[i] < h.price) {
        sweeps.push({ kind: 'bear', label: 'BSL Sweep', level: h.price, wickPrice: high[i], time: time[i], barsAgo: n - 1 - i });
        break;
      }
    }
    for (const l of lows) {
      if (l.confirmedAt >= i) continue;
      if (low[i] < l.price && close[i] > l.price) {
        sweeps.push({ kind: 'bull', label: 'SSL Sweep', level: l.price, wickPrice: low[i], time: time[i], barsAgo: n - 1 - i });
        break;
      }
    }
  }

  return {
    available: true,
    sweeps: sweeps.slice(-4).reverse(),
    pools: pools.slice(-4),
  };
}

/**
 * Premium / Discount / Equilibrium (50% of recent dealing range) + OTE (61.8% - 78.6%).
 */
export function dealingRange(barsIn, { lookback = 120 } = {}) {
  const b = toF64Bars(barsIn);
  const { high, low, close, time } = b;
  const n = close.length;
  if (n < 20) return { available: false, reason: 'Need at least 20 bars' };

  const start = Math.max(0, n - lookback);
  let rh = -Infinity, rl = Infinity, hiI = start, loI = start;
  for (let i = start; i < n; i++) {
    if (high[i] > rh) { rh = high[i]; hiI = i; }
    if (low[i] < rl) { rl = low[i]; loI = i; }
  }
  const span = rh - rl;
  if (!(span > 0)) return { available: false, reason: 'Flat price range' };

  const eq = (rh + rl) / 2;
  const price = close[n - 1];
  const pct = ((price - rl) / span) * 100; // 0 = low, 50 = EQ, 100 = high
  const zone = pct > 55 ? 'Premium' : pct < 45 ? 'Discount' : 'Equilibrium';
  return {
    available: true,
    high: rh,
    low: rl,
    highTime: time[hiI],
    lowTime: time[loI],
    eq,
    pct,
    zone,
    oteBull: { top: rh - span * 0.618, bot: rh - span * 0.786 },
    oteBear: { bot: rl + span * 0.618, top: rl + span * 0.786 },
    atr: lastAtr(b, 14),
  };
}

/**
 * Maps an instrument to its institutional SMT correlated asset.
 */
export function correlatedPairFor(ins) {
  const k = String(ins?.key || '').toUpperCase();
  const s = String(ins?.display || ins?.symbol || '').toUpperCase();
  if (s === 'NIFTY' || k === 'NSE:99926000') return { key: 'NSE:99926009', label: 'BANKNIFTY' };
  if (s === 'BANKNIFTY' || k === 'NSE:99926009') return { key: 'NSE:99926000', label: 'NIFTY' };
  if (s === 'FINNIFTY' || k === 'NSE:99926037') return { key: 'NSE:99926009', label: 'BANKNIFTY' };
  if (s === 'SENSEX' || k === 'BSE:99919000') return { key: 'NSE:99926000', label: 'NIFTY' };
  if (s.includes('EURUSD')) return { key: 'MT5:GBPUSD', label: 'GBPUSD' };
  if (s.includes('GBPUSD')) return { key: 'MT5:EURUSD', label: 'EURUSD' };
  if (s.includes('USDJPY')) return { key: 'MT5:GBPJPY', label: 'GBPJPY' };
  if (s.includes('GBPJPY')) return { key: 'MT5:USDJPY', label: 'USDJPY' };
  if (s.includes('XAUUSD')) return { key: 'MT5:XAGUSD', label: 'XAGUSD' };
  if (s.includes('XAGUSD')) return { key: 'MT5:XAUUSD', label: 'XAUUSD' };
  if (s.includes('BTCUSDT') || s === 'BTC') return { key: 'BINANCE:ETHUSDT', label: 'ETHUSDT' };
  if (s.includes('ETHUSDT') || s === 'ETH') return { key: 'BINANCE:BTCUSDT', label: 'BTCUSDT' };
  if (ins?.exch === 'NSE' || ins?.exch === 'BSE') return { key: 'NSE:99926000', label: 'NIFTY' };
  return null;
}

/**
 * Smart Money Technique (SMT) Divergence between primary and correlated asset bars.
 */
export function smtDivergence(primaryIn, corrIn, corrLabel = 'Correlated', { left = 4, right = 4 } = {}) {
  if (!primaryIn || !corrIn || !corrIn.close?.length) {
    return { available: false, reason: `${corrLabel} bars not available`, signals: [] };
  }
  const p = toF64Bars(primaryIn);
  const c = toF64Bars(corrIn);
  if (p.close.length < 30 || c.close.length < 30) {
    return { available: false, reason: 'Insufficient history for SMT', signals: [] };
  }

  const pPv = pivots(p, left, right);
  const cPv = pivots(c, left, right);
  const pHighs = pPv.filter((x) => x.kind === 'high').slice(-2);
  const pLows = pPv.filter((x) => x.kind === 'low').slice(-2);
  const cHighs = cPv.filter((x) => x.kind === 'high').slice(-2);
  const cLows = cPv.filter((x) => x.kind === 'low').slice(-2);

  // Align pivot pairs by timestamp tolerance (max 3 bars skew) to avoid false SMT signals
  const alignPivotPair = (prim, corrList) => {
    if (prim.length < 2 || corrList.length < 2) return null;
    const avgBarStep = Math.max(1, Math.abs(p.time[p.time.length - 1] - p.time[0]) / Math.max(1, p.time.length - 1));
    const maxSkew = avgBarStep * 3;
    const match = (pt) => corrList.reduce((best, cx) => {
      const d = Math.abs(c.time[cx.i] - p.time[pt.i]);
      return d <= maxSkew && (!best || d < best.d) ? { x: cx, d } : best;
    }, null)?.x || null;
    const c1 = match(prim[1]);
    const c0 = match(prim[0]);
    if (!c0 || !c1 || c0.i >= c1.i) return null;
    return [c0, c1];
  };

  const signals = [];
  const alignedHighs = alignPivotPair(pHighs, cHighs);
  if (alignedHighs && pHighs[1].price !== pHighs[0].price && alignedHighs[1].price !== alignedHighs[0].price) {
    const pDir = pHighs[1].price > pHighs[0].price ? 'HH' : 'LH';
    const cDir = alignedHighs[1].price > alignedHighs[0].price ? 'HH' : 'LH';
    if (pDir !== cDir) {
      signals.push({
        type: 'bear',
        label: 'Bearish SMT Divergence',
        detail: `Primary ${pDir} (${pHighs[0].price.toFixed(4)} -> ${pHighs[1].price.toFixed(4)}) vs ${corrLabel} ${cDir} (${alignedHighs[0].price.toFixed(4)} -> ${alignedHighs[1].price.toFixed(4)})`,
        time: p.time[pHighs[1].i],
      });
    }
  }
  const alignedLows = alignPivotPair(pLows, cLows);
  if (alignedLows && pLows[1].price !== pLows[0].price && alignedLows[1].price !== alignedLows[0].price) {
    const pDir = pLows[1].price < pLows[0].price ? 'LL' : 'HL';
    const cDir = alignedLows[1].price < alignedLows[0].price ? 'LL' : 'HL';
    if (pDir !== cDir) {
      signals.push({
        type: 'bull',
        label: 'Bullish SMT Divergence',
        detail: `Primary ${pDir} (${pLows[0].price.toFixed(4)} -> ${pLows[1].price.toFixed(4)}) vs ${corrLabel} ${cDir} (${alignedLows[0].price.toFixed(4)} -> ${alignedLows[1].price.toFixed(4)})`,
        time: p.time[pLows[1].i],
      });
    }
  }

  return {
    available: true,
    corrLabel,
    signals,
    bias: signals.some((s) => s.type === 'bull') && !signals.some((s) => s.type === 'bear')
      ? 'bull'
      : signals.some((s) => s.type === 'bear') && !signals.some((s) => s.type === 'bull')
        ? 'bear'
        : 'neutral',
  };
}

/**
 * Returns relevant currency codes for filtering Forex Factory calendar events.
 */
export function relevantCurrencies(ins) {
  const s = String(ins?.display || ins?.symbol || '').toUpperCase();
  const ex = String(ins?.exch || '').toUpperCase();
  if (s.includes('EURUSD')) return ['EUR', 'USD'];
  if (s.includes('GBPUSD')) return ['GBP', 'USD'];
  if (s.includes('GBPJPY')) return ['GBP', 'JPY'];
  if (s.includes('AUDUSD')) return ['AUD', 'USD'];
  if (s.includes('NZDUSD')) return ['NZD', 'USD'];
  if (s.includes('USDCAD')) return ['USD', 'CAD'];
  if (s.includes('USDCHF')) return ['USD', 'CHF'];
  if (s.includes('USDJPY')) return ['USD', 'JPY'];
  if (s.includes('EURJPY')) return ['EUR', 'JPY'];
  if (s.includes('XAU') || s.includes('XAG') || s.includes('WTI') || s.includes('OIL')) return ['USD'];
  if (ex === 'BINANCE' || s.includes('BTC') || s.includes('ETH') || s.includes('SOL') || s.includes('BNB') || s.includes('XRP')) return ['USD'];
  if (['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ex)) return ['INR', 'USD'];
  return ['USD', 'EUR', 'GBP', 'INR'];
}

/**
 * Unified 6-Pillar Confluence Engine (score 0..100, direction, reasons, and rule-based trade setup).
 */
export function computeConfluence({ price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt, events }) {
  const pillars = [];
  let raw = 0; // -100..+100 approx weighted

  // 1. Trend & Momentum
  let p1 = 0;
  let p1Note = 'Neutral';
  if (tr?.available) {
    const bLow = String(tr.bias || '').toLowerCase();
    if (bLow.includes('bull') || bLow.includes('up')) { p1 += bLow.includes('strong') ? 18 : 12; }
    else if (bLow.includes('bear') || bLow.includes('down')) { p1 -= bLow.includes('strong') ? 18 : 12; }
    if (tr.adx >= 25) p1 *= 1.15;
    p1Note = `${tr.bias || 'mixed'} · ADX ${Number(tr.adx || 0).toFixed(1)}`;
  }
  if (div?.length) {
    const d0 = div[0];
    if (String(d0.type).toLowerCase().includes('bull')) { p1 += 7; p1Note += ' · Bull RSI Div'; }
    else if (String(d0.type).toLowerCase().includes('bear')) { p1 -= 7; p1Note += ' · Bear RSI Div'; }
  }
  pillars.push({ name: 'Trend & RSI', score: Math.round(p1), bias: p1 > 4 ? 'bull' : p1 < -4 ? 'bear' : 'neutral', note: p1Note });
  raw += Math.max(-25, Math.min(25, p1));

  // 2. Support / Resistance proximity
  let p2 = 0;
  let p2Note = 'Mid-range';
  if (sr?.available && sr.levels?.length) {
    const nearSup = sr.levels.filter((l) => l.level <= price).sort((a, b) => b.level - a.level)[0];
    const nearRes = sr.levels.filter((l) => l.level >= price).sort((a, b) => a.level - b.level)[0];
    const dSup = nearSup ? Math.abs((price - nearSup.level) / price) * 100 : 99;
    const dRes = nearRes ? Math.abs((nearRes.level - price) / price) * 100 : 99;
    if (dSup < 0.8 && dSup < dRes) { p2 = 10; p2Note = `Near Support (${dSup.toFixed(2)}%)`; }
    else if (dRes < 0.8 && dRes < dSup) { p2 = -10; p2Note = `Near Resistance (${dRes.toFixed(2)}%)`; }
    else if (sr.poc && price > sr.poc.price) { p2 = 4; p2Note = 'Above VP POC'; }
    else if (sr.poc && price < sr.poc.price) { p2 = -4; p2Note = 'Below VP POC'; }
  }
  pillars.push({ name: 'S/R & POC', score: p2, bias: p2 > 2 ? 'bull' : p2 < -2 ? 'bear' : 'neutral', note: p2Note });
  raw += p2;

  // 3. SMC (BOS/CHoCH, OB, FVG, Sweep, Premium/Discount)
  let p3 = 0;
  const smcNotes = [];
  if (ms?.bias === 'bullish') { p3 += 10; smcNotes.push('Bull MS'); }
  else if (ms?.bias === 'bearish') { p3 -= 10; smcNotes.push('Bear MS'); }
  if (ob?.active?.length) {
    const bullOb = ob.active.filter((x) => x.type === 'bull' && price >= x.bot && price <= x.top * 1.008).length;
    const bearOb = ob.active.filter((x) => x.type === 'bear' && price <= x.top && price >= x.bot * 0.992).length;
    if (bullOb) { p3 += 7; smcNotes.push('At Bull OB'); }
    if (bearOb) { p3 -= 7; smcNotes.push('At Bear OB'); }
  }
  if (fvg?.active?.length) {
    if (fvg.bullCount > fvg.bearCount) { p3 += 4; smcNotes.push(`${fvg.bullCount} Bull FVG`); }
    else if (fvg.bearCount > fvg.bullCount) { p3 -= 4; smcNotes.push(`${fvg.bearCount} Bear FVG`); }
  }
  if (liq?.sweeps?.length) {
    const sw = liq.sweeps[0];
    if (sw.kind === 'bull') { p3 += 8; smcNotes.push('SSL Sweep'); }
    else { p3 -= 8; smcNotes.push('BSL Sweep'); }
  }
  if (rng?.available) {
    if (rng.zone === 'Discount') { p3 += 4; smcNotes.push(`Discount ${rng.pct.toFixed(0)}%`); }
    else if (rng.zone === 'Premium') { p3 -= 4; smcNotes.push(`Premium ${rng.pct.toFixed(0)}%`); }
  }
  p3 = Math.max(-30, Math.min(30, p3));
  pillars.push({ name: 'SMC / ICT', score: p3, bias: p3 > 4 ? 'bull' : p3 < -4 ? 'bear' : 'neutral', note: smcNotes.join(' · ') || 'Neutral' });
  raw += p3;

  // 4. Chart Patterns, Trendlines & Breakouts
  let p4 = 0;
  const patNotes = [];
  if (bo?.length) {
    const b0 = bo[0];
    if (b0.dir === 'up') { p4 += 8; patNotes.push('Breakout UP'); }
    else { p4 -= 8; patNotes.push('Breakout DN'); }
  }
  if (pat?.patterns?.length) {
    const pt = pat.patterns[0];
    const tp = String(pt.type || '').toLowerCase();
    const st = pt.state || '';
    const bias = pt.bias || (/bottom|inverse head|ascending triangle|falling wedge|bull/.test(tp) ? 'bull' : /top|head and shoulders|descending triangle|rising wedge|bear/.test(tp) ? 'bear' : 'neutral');
    const wt = st === 'RETEST' ? 11 : (st === 'CONFIRMED' || st === 'PRZ') ? 9 : st === 'FAILED' ? -4 : 3;
    if (bias === 'bull') p4 += wt;
    else if (bias === 'bear') p4 -= wt;
    patNotes.push(`${pt.type}${st ? ` [${st}]` : ''}`);
  }
  if (tls?.lines?.length) {
    const supTl = tls.lines.filter((l) => l.kind === 'support').length;
    const resTl = tls.lines.filter((l) => l.kind === 'resistance').length;
    if (supTl > resTl) p4 += 2;
    else if (resTl > supTl) p4 -= 2;
  }
  p4 = Math.max(-18, Math.min(18, p4));
  pillars.push({ name: 'Patterns', score: p4, bias: p4 > 3 ? 'bull' : p4 < -3 ? 'bear' : 'neutral', note: patNotes.join(' · ') || 'No breakout' });
  raw += p4;

  // 5. SMT Divergence
  let p5 = 0;
  let p5Note = smt?.available ? `vs ${smt.corrLabel}: No div` : (smt?.reason || 'N/A');
  if (smt?.available && smt.signals?.length) {
    if (smt.bias === 'bull') { p5 = 12; p5Note = `Bull SMT vs ${smt.corrLabel}`; }
    else if (smt.bias === 'bear') { p5 = -12; p5Note = `Bear SMT vs ${smt.corrLabel}`; }
    else p5Note = `Mixed SMT vs ${smt.corrLabel}`;
  }
  pillars.push({ name: 'SMT Div', score: p5, bias: p5 > 0 ? 'bull' : p5 < 0 ? 'bear' : 'neutral', note: p5Note });
  raw += p5;

  // 6. Macro / Forex Factory High-Impact News Risk (ignore already-passed events!)
  const nowMs = Date.now();
  const upcomingHighEvents = (events || []).filter((e) => {
    if (!/high/i.test(String(e?.impact || e?.importance || ''))) return false;
    return Number.isFinite(e?.timeMs) && e.timeMs > nowMs - 30 * 60 * 1000;
  });
  const imminentHigh = upcomingHighEvents.filter((e) => (e.timeMs - nowMs) < 6 * 3600 * 1000);
  const newsRisk = imminentHigh.length > 0 ? 'HIGH' : upcomingHighEvents.length > 0 ? 'MEDIUM' : 'LOW';
  pillars.push({
    name: 'News / FF',
    score: 0,
    bias: newsRisk === 'HIGH' ? 'warn' : 'neutral',
    note: imminentHigh.length ? `${imminentHigh.length} High-Impact soon` : upcomingHighEvents.length ? `${upcomingHighEvents.length} High-Impact ahead` : 'Clear',
  });

  // Normalize score to 0..100 (50 = neutral)
  const score = Math.max(0, Math.min(100, Math.round(50 + raw * 0.55)));
  const bias = score >= 68 ? 'Strong Bullish'
    : score >= 57 ? 'Bullish'
      : score <= 32 ? 'Strong Bearish'
        : score <= 43 ? 'Bearish'
          : 'Neutral / Range';

  // Rule-based Trade Setup anchored to S/R, Order Blocks & ATR
  const atr = rng?.atr || price * 0.008;
  const side = score >= 55 ? 'long' : score <= 45 ? 'short' : null;
  let setup = null;
  if (side && price > 0) {
    if (side === 'long') {
      const bullOb = ob?.active?.find((x) => x.type === 'bull' && x.top <= price * 1.005);
      const nearSup = sr?.levels?.filter((l) => l.level < price).sort((a, b) => b.level - a.level)[0];
      const nextRes = sr?.levels?.filter((l) => l.level > price + atr * 0.5).sort((a, b) => a.level - b.level)[0];
      const sl = bullOb ? bullOb.bot - atr * 0.25 : nearSup ? Math.min(nearSup.level - atr * 0.3, price - atr * 0.8) : price - atr * 1.5;
      const risk = Math.max(atr * 0.5, price - sl);
      const tp1 = nextRes ? Math.max(nextRes.level, price + risk * 1.5) : price + risk * 1.8;
      const tp2 = Math.max(price + risk * 2.8, tp1 + risk * 1.0);
      setup = { side: 'LONG', entry: price, sl: price - risk, tp1, tp2, rr: (tp1 - price) / risk };
    } else {
      const bearOb = ob?.active?.find((x) => x.type === 'bear' && x.bot >= price * 0.995);
      const nearRes = sr?.levels?.filter((l) => l.level > price).sort((a, b) => a.level - b.level)[0];
      const nextSup = sr?.levels?.filter((l) => l.level < price - atr * 0.5).sort((a, b) => b.level - a.level)[0];
      const sl = bearOb ? bearOb.top + atr * 0.25 : nearRes ? Math.max(nearRes.level + atr * 0.3, price + atr * 0.8) : price + atr * 1.5;
      const risk = Math.max(atr * 0.5, sl - price);
      const tp1 = nextSup ? Math.min(nextSup.level, price - risk * 1.5) : price - risk * 1.8;
      const tp2 = Math.min(price - risk * 2.8, tp1 - risk * 1.0);
      setup = { side: 'SHORT', entry: price, sl: price + risk, tp1, tp2, rr: (price - tp1) / risk };
    }
  }

  return { score, raw: Math.round(raw), bias, pillars, newsRisk, imminentHigh, setup };
}

/**
 * Inverse Fair Value Gaps (IFVG), Balanced Price Range (BPR), and Volume Imbalance Gaps (VI).
 * Dipprofit rule: IFVG requires a CANDLE CLOSE through the FVG (not a wick sweep).
 */
export function inverseFvgAndBpr(barsIn, { lookback = 160, minAtr = 0.25, maxItems = 3 } = {}) {
  const b = toF64Bars(barsIn);
  const { time, open, high, low, close } = b;
  const n = close.length;
  if (n < 20) return { available: false, ifvgs: [], bprs: [], volImbalances: [] };

  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const minGap = atrVal * minAtr;
  const start = Math.max(2, n - lookback);
  const rawFvgs = [];
  const ifvgs = [];
  const volImbalances = [];

  for (let i = start; i < n; i++) {
    // Volume Imbalance: gap between consecutive candle bodies (even if wicks overlap)
    if (i >= n - 45) {
      const prevBodyHi = Math.max(open[i - 1], close[i - 1]);
      const prevBodyLo = Math.min(open[i - 1], close[i - 1]);
      const curBodyHi = Math.max(open[i], close[i]);
      const curBodyLo = Math.min(open[i], close[i]);
      if (curBodyLo > prevBodyHi && (curBodyLo - prevBodyHi) >= atrVal * 0.15) {
        volImbalances.push({ type: 'bull', bot: prevBodyHi, top: curBodyLo, time: time[i], i });
      } else if (curBodyHi < prevBodyLo && (prevBodyLo - curBodyHi) >= atrVal * 0.15) {
        volImbalances.push({ type: 'bear', bot: curBodyHi, top: prevBodyLo, time: time[i], i });
      }
    }

    // Bullish FVG -> check if a later CANDLE CLOSE broke below bot (becomes Bearish IFVG)
    if (low[i] > high[i - 2] && (low[i] - high[i - 2]) >= minGap) {
      const bot = high[i - 2], top = low[i];
      rawFvgs.push({ type: 'bull', top, bot, startTime: time[i - 1], i });
      let flipIdx = -1;
      for (let j = i + 1; j < n; j++) {
        if (close[j] < bot) { flipIdx = j; break; }
      }
      if (flipIdx !== -1) {
        let dead = false;
        for (let k = flipIdx + 1; k < n; k++) {
          if (close[k] > top) { dead = true; break; }
        }
        if (!dead) {
          ifvgs.push({ type: 'bear', label: 'Bear IFVG', top, bot, mid: (top + bot) / 2, startTime: time[i - 1], flipTime: time[flipIdx], flipAgo: n - 1 - flipIdx, retested: high.slice(flipIdx + 1).some((h) => h >= bot) });
        }
      }
    }
    // Bearish FVG -> check if a later CANDLE CLOSE broke above top (becomes Bullish IFVG)
    if (high[i] < low[i - 2] && (low[i - 2] - high[i]) >= minGap) {
      const top = low[i - 2], bot = high[i];
      rawFvgs.push({ type: 'bear', top, bot, startTime: time[i - 1], i });
      let flipIdx = -1;
      for (let j = i + 1; j < n; j++) {
        if (close[j] > top) { flipIdx = j; break; }
      }
      if (flipIdx !== -1) {
        let dead = false;
        for (let k = flipIdx + 1; k < n; k++) {
          if (close[k] < bot) { dead = true; break; }
        }
        if (!dead) {
          ifvgs.push({ type: 'bull', label: 'Bull IFVG', top, bot, mid: (top + bot) / 2, startTime: time[i - 1], flipTime: time[flipIdx], flipAgo: n - 1 - flipIdx, retested: low.slice(flipIdx + 1).some((l) => l <= top) });
        }
      }
    }
  }

  // Balanced Price Range (BPR): overlapping Bullish FVG + Bearish FVG
  const bprs = [];
  const bullRaw = rawFvgs.filter((g) => g.type === 'bull').slice(-18);
  const bearRaw = rawFvgs.filter((g) => g.type === 'bear').slice(-18);
  for (const bg of bullRaw) {
    for (const sg of bearRaw) {
      if (Math.abs(bg.i - sg.i) > 35) continue;
      const oTop = Math.min(bg.top, sg.top);
      const oBot = Math.max(bg.bot, sg.bot);
      if (oTop - oBot >= atrVal * 0.2) {
        bprs.push({ top: oTop, bot: oBot, mid: (oTop + oBot) / 2, startTime: Math.min(bg.startTime, sg.startTime) });
      }
    }
  }

  const px = close[n - 1];
  return {
    available: true,
    ifvgs: ifvgs.sort((a, z) => Math.abs(a.mid - px) - Math.abs(z.mid - px)).slice(0, maxItems),
    bprs: bprs.sort((a, z) => Math.abs(a.mid - px) - Math.abs(z.mid - px)).slice(0, 2),
    volImbalances: volImbalances.slice(-3).reverse(),
  };
}

/**
 * Breaker / Mitigation Blocks: failed Order Blocks where price closed cleanly beyond the OB extreme.
 */
export function breakerBlocks(barsIn, { lookback = 180, dispAtr = 1.15, maxItems = 3 } = {}) {
  const b = toF64Bars(barsIn);
  const { time, open, high, low, close } = b;
  const n = close.length;
  if (n < 25) return { available: false, blocks: [] };

  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const start = Math.max(3, n - lookback);
  const out = [];

  for (let i = start; i < n - 3; i++) {
    const body = Math.abs(close[i] - open[i]);
    if (body < atrVal * dispAtr) continue;

    // Bullish OB later broken downward -> Bearish Breaker/Mitigation
    if (close[i] > open[i]) {
      let obIdx = -1;
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) { if (close[k] < open[k]) { obIdx = k; break; } }
      if (obIdx < 0) continue;
      const top = Math.max(open[obIdx], high[obIdx]), bot = low[obIdx];
      let brk = -1;
      for (let j = i + 1; j < n; j++) { if (close[j] < bot) { brk = j; break; } }
      if (brk !== -1 && brk >= n - 60) {
        const reclaimed = close.slice(brk + 1).some((c2) => c2 > top);
        if (!reclaimed) out.push({ type: 'bear', label: 'Bear Breaker', top, bot, mid: (top + bot) / 2, time: time[obIdx], breakTime: time[brk] });
      }
    }
    // Bearish OB later broken upward -> Bullish Breaker/Mitigation
    if (close[i] < open[i]) {
      let obIdx = -1;
      for (let k = i - 1; k >= Math.max(0, i - 3); k--) { if (close[k] > open[k]) { obIdx = k; break; } }
      if (obIdx < 0) continue;
      const top = high[obIdx], bot = Math.min(open[obIdx], low[obIdx]);
      let brk = -1;
      for (let j = i + 1; j < n; j++) { if (close[j] > top) { brk = j; break; } }
      if (brk !== -1 && brk >= n - 60) {
        const lost = close.slice(brk + 1).some((c2) => c2 < bot);
        if (!lost) out.push({ type: 'bull', label: 'Bull Breaker', top, bot, mid: (top + bot) / 2, time: time[obIdx], breakTime: time[brk] });
      }
    }
  }

  const px = close[n - 1];
  return {
    available: true,
    blocks: out.sort((a, z) => Math.abs(a.mid - px) - Math.abs(z.mid - px)).slice(0, maxItems),
  };
}

/**
 * Inducement (IDM): minor internal swing high/low sitting just in front of an active Order Block.
 */
export function inducementPoints(barsIn, activeObs = []) {
  const b = toF64Bars(barsIn);
  const { time, high, low, close } = b;
  const n = close.length;
  if (n < 20 || !activeObs.length) return [];
  const minor = pivots(b, 2, 2).filter((p) => p.i >= n - 60);
  const atrVal = lastAtr(b, 14) || close[n - 1] * 0.002;
  const out = [];
  for (const ob of activeObs) {
    if (ob.type === 'bull') {
      const idm = minor.filter((p) => p.kind === 'low' && p.i > ob.i && p.price > ob.top).pop();
      if (idm && !out.some((x) => x.type === 'bull' && Math.abs(x.level - idm.price) <= atrVal * 0.12)) {
        out.push({ type: 'bull', label: 'IDM (Buy-side lure)', level: idm.price, time: time[idm.i], swept: low.slice(idm.i + 1).some((l) => l < idm.price) });
      }
    } else {
      const idm = minor.filter((p) => p.kind === 'high' && p.i > ob.i && p.price < ob.bot).pop();
      if (idm && !out.some((x) => x.type === 'bear' && Math.abs(x.level - idm.price) <= atrVal * 0.12)) {
        out.push({ type: 'bear', label: 'IDM (Sell-side lure)', level: idm.price, time: time[idm.i], swept: high.slice(idm.i + 1).some((h) => h > idm.price) });
      }
    }
  }
  return out.slice(0, 2);
}

/**
 * Latest Candlestick Entry Confirmation Trigger (24-pattern distilled essentials).
 * Detects Engulfing, Hammer/Pin Bar, Shooting Star, Morning/Evening Star,
 * Piercing Line, Dark Cloud Cover, Marubozu, Inside Bar, and Doji.
 */
export function candlestickTrigger(barsIn) {
  const b = toF64Bars(barsIn);
  const { open, high, low, close } = b;
  const n = close.length;
  if (n < 5) return { signal: 'None', bias: 'neutral', barOffset: 0 };

  // Skip flat/unclosed live tip bars (e.g. Yahoo Finance o=h=l=c forming bar) and use last CLOSED bar
  let i = n - 1;
  const tipSpan = Math.abs(high[i] - low[i]);
  const tipBody = Math.abs(close[i] - open[i]);
  const refPx = Math.max(1e-9, Math.abs(close[i]));
  const tipIsFlat = tipSpan <= refPx * 1e-6 && tipBody <= refPx * 1e-6;
  if (tipIsFlat) i = n - 2;
  if (i < 3) return { signal: 'None', bias: 'neutral', barOffset: 0 };
  const p = i - 1, p2 = i - 2;

  const atrVal = lastAtr(b, 14) || refPx * 0.002;
  const body = Math.abs(close[i] - open[i]);
  const span = high[i] - low[i];
  const barOffset = n - 1 - i;
  if (!(span > refPx * 1e-6) || span < atrVal * 0.12) {
    return { signal: 'Flat / Micro Bar', bias: 'neutral', barOffset };
  }

  const pBody = Math.abs(close[p] - open[p]);
  const pSpan = Math.max(1e-9, high[p] - low[p]);
  const p2Body = Math.abs(close[p2] - open[p2]);
  const p2Span = Math.max(1e-9, high[p2] - low[p2]);
  const upperWick = high[i] - Math.max(open[i], close[i]);
  const lowerWick = Math.min(open[i], close[i]) - low[i];
  const pBull = close[p] > open[p], pBear = close[p] < open[p];
  const p2Bull = close[p2] > open[p2], p2Bear = close[p2] < open[p2];
  const cBull = close[i] > open[i], cBear = close[i] < open[i];

  // 3-bar Morning Star / Evening Star
  if (p2Bear && p2Body > p2Span * 0.5 && pBody < p2Body * 0.45 && cBull && close[i] > (open[p2] + close[p2]) / 2) {
    return { signal: 'Morning Star (3-bar)', bias: 'bull', barOffset };
  }
  if (p2Bull && p2Body > p2Span * 0.5 && pBody < p2Body * 0.45 && cBear && close[i] < (open[p2] + close[p2]) / 2) {
    return { signal: 'Evening Star (3-bar)', bias: 'bear', barOffset };
  }
  // Three Inside Up / Three Inside Down (HowToTrade Advanced Candlestick Cheat Sheet)
  if (p2Bear && p2Body > p2Span * 0.5 && pBull && pBody >= p2Body * 0.45 && close[p] <= open[p2] && open[p] >= close[p2] && cBull && close[i] > open[p2]) {
    return { signal: 'Three Inside Up', bias: 'bull', barOffset };
  }
  if (p2Bull && p2Body > p2Span * 0.5 && pBear && pBody >= p2Body * 0.45 && open[p] <= close[p2] && close[p] >= open[p2] && cBear && close[i] < open[p2]) {
    return { signal: 'Three Inside Down', bias: 'bear', barOffset };
  }
  // 3 White Soldiers / 3 Black Crows (HowToTrade momentum trio)
  if (cBull && pBull && p2Bull && close[i] > close[p] && close[p] > close[p2] && body > span * 0.55 && pBody > pSpan * 0.55 && p2Body > p2Span * 0.55 && upperWick <= span * 0.25) {
    return { signal: 'Three White Soldiers', bias: 'bull', barOffset };
  }
  if (cBear && pBear && p2Bear && close[i] < close[p] && close[p] < close[p2] && body > span * 0.55 && pBody > pSpan * 0.55 && p2Body > p2Span * 0.55 && lowerWick <= span * 0.25) {
    return { signal: 'Three Black Crows', bias: 'bear', barOffset };
  }
  // 3-Bar Play (strong impulse bar -> small rest bar -> breakout close past impulse extreme)
  if (p2Bull && p2Body > atrVal * 0.85 && pBody < p2Body * 0.55 && cBull && close[i] > high[p2] && body > span * 0.5) {
    return { signal: 'Bullish 3-Bar Play', bias: 'bull', barOffset };
  }
  if (p2Bear && p2Body > atrVal * 0.85 && pBody < p2Body * 0.55 && cBear && close[i] < low[p2] && body > span * 0.5) {
    return { signal: 'Bearish 3-Bar Play', bias: 'bear', barOffset };
  }
  // Engulfing
  if (cBull && pBear && close[i] >= open[p] && open[i] <= close[p] && body > span * 0.45) {
    return { signal: 'Bullish Engulfing', bias: 'bull', barOffset };
  }
  if (cBear && pBull && close[i] <= open[p] && open[i] >= close[p] && body > span * 0.45) {
    return { signal: 'Bearish Engulfing', bias: 'bear', barOffset };
  }
  // Tweezer Top / Tweezer Bottom (matching extremes + opposite close)
  if (pBull && cBear && Math.abs(high[i] - high[p]) <= atrVal * 0.12 && upperWick >= span * 0.30) {
    return { signal: 'Tweezer Top', bias: 'bear', barOffset };
  }
  if (pBear && cBull && Math.abs(low[i] - low[p]) <= atrVal * 0.12 && lowerWick >= span * 0.30) {
    return { signal: 'Tweezer Bottom', bias: 'bull', barOffset };
  }
  // Piercing Line / Dark Cloud Cover
  const pMid = (open[p] + close[p]) / 2;
  if (pBear && pBody > pSpan * 0.5 && cBull && open[i] <= close[p] && close[i] > pMid && close[i] < open[p]) {
    return { signal: 'Piercing Line', bias: 'bull', barOffset };
  }
  if (pBull && pBody > pSpan * 0.5 && cBear && open[i] >= close[p] && close[i] < pMid && close[i] > open[p]) {
    return { signal: 'Dark Cloud Cover', bias: 'bear', barOffset };
  }
  // Real Pin Bar / Hammer / Shooting Star (strict non-zero body + dominant wick >= 55% of span!)
  if (body >= span * 0.05 && lowerWick >= span * 0.55 && lowerWick >= body * 2.1 && upperWick <= span * 0.20) {
    return { signal: 'Bullish Pin Bar / Hammer', bias: 'bull', barOffset };
  }
  if (body >= span * 0.05 && upperWick >= span * 0.55 && upperWick >= body * 2.1 && lowerWick <= span * 0.20) {
    return { signal: 'Bearish Shooting Star', bias: 'bear', barOffset };
  }
  // Marubozu momentum close
  if (body >= span * 0.85 && span > atrVal * 0.45) {
    return { signal: cBull ? 'Bullish Marubozu' : 'Bearish Marubozu', bias: cBull ? 'bull' : 'bear', barOffset };
  }
  // Bullish / Bearish Harami (small body inside strong prior body)
  if (pBear && pBody > pSpan * 0.5 && cBull && body < pBody * 0.5 && close[i] <= open[p] && open[i] >= close[p]) {
    return { signal: 'Bullish Harami', bias: 'bull', barOffset };
  }
  if (pBull && pBody > pSpan * 0.5 && cBear && body < pBody * 0.5 && open[i] <= close[p] && close[i] >= open[p]) {
    return { signal: 'Bearish Harami', bias: 'bear', barOffset };
  }
  // Inside Bar compression
  if (high[i] <= high[p] && low[i] >= low[p]) {
    return { signal: 'Inside Bar (Compression)', bias: 'neutral', barOffset };
  }
  if (body <= span * 0.12) {
    return { signal: 'Doji (Indecision)', bias: 'neutral', barOffset };
  }
  return { signal: cBull ? 'Bullish Close' : cBear ? 'Bearish Close' : 'Flat', bias: 'neutral', barOffset };
}

/**
 * Deterministic Bollinger Bands Squeeze/Walk, MACD Histogram Momentum,
 * ATR Stop-Loss Distances & Chandelier Trailing Exits (from Dipprofit PDF guides).
 */
export function indicatorSignals(barsIn) {
  const b = toF64Bars(barsIn);
  const { close, high, low } = b;
  const n = close.length;
  if (n < 35) return { available: false, reason: 'Need at least 35 bars' };
  const px = close[n - 1];
  const atrVal = lastAtr(b, 14) || px * 0.005;

  // Bollinger Bands (20, 2)
  const bbMidS = sma(close, 20);
  const bbSdS = stdev(close, 20);
  const mid = bbMidS[n - 1];
  const sd = bbSdS[n - 1];
  let bb = null;
  if (fin(mid) && fin(sd) && mid > 0) {
    const upper = mid + 2 * sd;
    const lower = mid - 2 * sd;
    const bw = ((upper - lower) / mid) * 100;
    const bws = [];
    for (let k = Math.max(19, n - 100); k < n; k++) {
      if (fin(bbMidS[k]) && fin(bbSdS[k]) && bbMidS[k] > 0) {
        bws.push(((4 * bbSdS[k]) / bbMidS[k]) * 100);
      }
    }
    const lowerCount = bws.filter((w) => w <= bw).length;
    const bwPct = bws.length ? Math.round((lowerCount / bws.length) * 100) : 50;
    const pctB = upper > lower ? ((px - lower) / (upper - lower)) * 100 : 50;
    const prevUpper = fin(bbMidS[n - 2]) && fin(bbSdS[n - 2]) ? bbMidS[n - 2] + 2 * bbSdS[n - 2] : upper;
    const prevLower = fin(bbMidS[n - 2]) && fin(bbSdS[n - 2]) ? bbMidS[n - 2] - 2 * bbSdS[n - 2] : lower;
    const bandWalk = (px >= upper * 0.996 && close[n - 2] >= prevUpper * 0.996) ? 'bull'
      : (px <= lower * 1.004 && close[n - 2] <= prevLower * 1.004) ? 'bear' : 'none';
    bb = { upper, mid, lower, bandwidthPct: bw, bwPercentile: bwPct, squeeze: bwPct <= 20, pctB, bandWalk };
  }

  // MACD (12, 26, 9)
  const e12 = ema(close, 12);
  const e26 = ema(close, 26);
  const macdLine = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    if (fin(e12[i]) && fin(e26[i])) macdLine[i] = e12[i] - e26[i];
  }
  const sigLine = ema(macdLine, 9);
  let macd = null;
  const mNow = macdLine[n - 1], sNow = sigLine[n - 1];
  const mPrev = macdLine[n - 2], sPrev = sigLine[n - 2];
  if (fin(mNow) && fin(sNow) && fin(mPrev) && fin(sPrev)) {
    const hist = mNow - sNow;
    const prevHist = mPrev - sPrev;
    const cross = mPrev <= sPrev && mNow > sNow ? 'bull' : mPrev >= sPrev && mNow < sNow ? 'bear' : 'none';
    const histMomentum = hist >= 0
      ? (hist >= prevHist ? 'expanding_bull' : 'fading_bull')
      : (hist <= prevHist ? 'expanding_bear' : 'fading_bear');
    macd = { macd: mNow, signal: sNow, hist, prevHist, cross, histMomentum, zeroSide: mNow >= 0 ? 'above' : 'below' };
  }

  // ATR (14) Stop Loss & Chandelier Exit (22, 3x ATR)
  const hh22 = highest(high, 22)[n - 1];
  const ll22 = lowest(low, 22)[n - 1];
  const risk15 = atrVal * 1.5;
  const risk20 = atrVal * 2.0;
  const atrPlan = {
    atr: atrVal,
    atrPct: px > 0 ? (atrVal / px) * 100 : 0,
    slLong15: px - risk15,
    slLong20: px - risk20,
    slShort15: px + risk15,
    slShort20: px + risk20,
    chandelierLong: fin(hh22) ? hh22 - 3 * atrVal : px - 3 * atrVal,
    chandelierShort: fin(ll22) ? ll22 + 3 * atrVal : px + 3 * atrVal,
    qty1PctPer100k15: risk15 > 0 ? Math.floor(1000 / risk15) : 0,
    qty1PctPer100k20: risk20 > 0 ? Math.floor(1000 / risk20) : 0,
  };

  // RSI (14) snapshot for extreme chasing guard
  const rsiArr = rsi(close, 14);
  const rsi14 = fin(rsiArr[n - 1]) ? rsiArr[n - 1] : null;

  return { available: true, bb, macd, atrPlan, rsi14 };
}

/**
 * Live ICT Session / Killzone & Silver Bullet window detector (IST + UTC).
 */
export function sessionKillzone(ins, nowMs = Date.now()) {
  const d = new Date(nowMs);
  const utcMin = d.getUTCHours() * 60 + d.getUTCMinutes();
  const istMin = (utcMin + 330) % 1440;
  const ex = String(ins?.exch || '').toUpperCase();
  if (['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ex)) {
    if (istMin >= 555 && istMin < 600) return { name: 'NSE Opening Power Hour', active: true, note: 'High volatility — wait for IDM/sweep' };
    if (istMin >= 600 && istMin < 870) return { name: 'NSE Mid-Session', active: true, note: 'Trend / S-R continuation' };
    if (istMin >= 870 && istMin <= 930) return { name: 'NSE Closing Power Hour', active: true, note: 'Institutional repositioning' };
    return { name: 'NSE Closed (Pre/Post)', active: false, note: 'Plan levels for 09:15 IST open' };
  }
  if (utcMin >= 480 && utcMin < 540) return { name: 'London Silver Bullet (ICT)', active: true, note: 'Prime FVG/IFVG window' };
  if (utcMin >= 420 && utcMin < 600) return { name: 'London Killzone', active: true, note: 'High liquidity sweep window' };
  if (utcMin >= 840 && utcMin < 900) return { name: 'NY AM Silver Bullet (ICT)', active: true, note: 'Prime US macro/index FVG window' };
  if (utcMin >= 720 && utcMin < 900) return { name: 'NY Killzone', active: true, note: 'Highest global volume & manipulation' };
  if (utcMin >= 0 && utcMin < 420) return { name: 'Asian Session (Range Build)', active: true, note: 'Mark Asia High/Low as liquidity targets' };
  return { name: 'Off-Killzone', active: false, note: 'Low-probability window; avoid forcing entries' };
}

/**
 * Dipprofit 9-Step SMC / ICT Institutional Trade Checklist — DIRECTION-ALIGNED & FRESH.
 * Never inflates score using opposite-side sweeps/candles or stale zones far from price.
 */
export function dipprofitChecklist({ price = 0, atr = 0, side = null, tr, rng, liq, ms, fvg, ob, ifvgData, brkData, idms, candle, conf }) {
  const score = conf?.score ?? 50;
  const wantSide = side || (conf?.setup?.side) || (score >= 50 ? 'LONG' : 'SHORT');
  const wantType = wantSide === 'LONG' ? 'bull' : 'bear';
  const wantDir = wantSide === 'LONG' ? 'up' : 'down';
  const px = Number(price) || 0;
  const baseAtr = Number(atr) > 0 ? Number(atr) : px * 0.002;
  const prox = Math.min(baseAtr * 1.2, px * 0.008);
  const nearZone = (z) => !px || ((px >= z.bot - prox) && (px <= z.top + prox));

  const zoneOk = !!(tr?.available && rng?.available && (
    wantSide === 'LONG' ? (rng.zone === 'Discount' || rng.pct <= 48)
      : wantSide === 'SHORT' ? (rng.zone === 'Premium' || rng.pct >= 52)
        : rng.zone !== 'Equilibrium'
  ));
  const alignedSweep = (liq?.sweeps || []).find((s) => (!wantType || s.kind === wantType) && (s.barsAgo ?? 99) <= 20) || null;
  const recentMs = (ms?.events || []).slice(-6);
  const alignedChoch = recentMs.find((e) => e.kind === 'CHoCH' && (!wantDir || e.dir === wantDir)) || null;
  const alignedBos = recentMs.find((e) => e.kind === 'BOS' && (!wantDir || e.dir === wantDir)) || null;
  const alignedFvgs = (fvg?.active || []).filter((z) => (!wantType || z.type === wantType) && nearZone(z));
  const alignedIfvgs = (ifvgData?.ifvgs || []).filter((z) => (!wantType || z.type === wantType) && nearZone(z));
  const nearBprs = (ifvgData?.bprs || []).filter((z) => (!wantType || !z.type || z.type === wantType) && nearZone(z));
  const alignedObs = (ob?.active || []).filter((z) => (!wantType || z.type === wantType) && nearZone(z));
  const alignedBrks = (brkData?.blocks || []).filter((z) => (!wantType || z.type === wantType) && nearZone(z));
  const alignedIdmSwept = (idms || []).some((x) => x.swept && (!wantType || x.type === wantType));
  const alignedCandle = wantType ? (candle?.bias === wantType) : (candle?.bias === 'bull' || candle?.bias === 'bear');
  const rrOk = !!(conf?.setup && conf.setup.rr >= 1.5 && (!wantSide || conf.setup.side === wantSide));

  const steps = [
    { label: 'HTF Bias / Range Zone', ok: zoneOk, val: rng?.available ? `${rng.zone} (${rng.pct.toFixed(0)}%)` : 'n/a' },
    { label: 'Liquidity Sweep (aligned ≤20b)', ok: !!alignedSweep, val: alignedSweep ? `${alignedSweep.label} (${alignedSweep.barsAgo}b)` : 'Pending' },
    { label: 'CHoCH (aligned)', ok: !!alignedChoch, val: alignedChoch ? `${alignedChoch.kind} ${alignedChoch.dir}` : 'None' },
    { label: 'BOS (aligned)', ok: !!alignedBos, val: alignedBos ? `${alignedBos.kind} ${alignedBos.dir}` : 'None' },
    { label: 'FVG / IFVG / BPR (near)', ok: (alignedFvgs.length + alignedIfvgs.length + nearBprs.length) > 0, val: `${alignedFvgs.length} FVG · ${alignedIfvgs.length} IFVG · ${nearBprs.length} BPR` },
    { label: 'Valid OB / Breaker (near)', ok: (alignedObs.length + alignedBrks.length) > 0, val: `${alignedObs.length} OB · ${alignedBrks.length} Breaker` },
    { label: 'Inducement (aligned swept)', ok: alignedIdmSwept, val: idms?.length ? (alignedIdmSwept ? 'Swept' : 'Unswept/opp') : 'None' },
    { label: 'Candlestick Trigger (aligned)', ok: alignedCandle, val: candle?.bias && candle.bias !== 'neutral' && wantType && candle.bias !== wantType ? `Opposes (${candle.signal})` : (candle?.signal || 'None') },
    { label: '1% Risk & Stop Outside Zone', ok: rrOk, val: conf?.setup ? `R:R 1:${conf.setup.rr.toFixed(2)} (BE ${(100 / (1 + conf.setup.rr)).toFixed(0)}%)` : 'WAIT' },
  ];
  return { steps, passed: steps.filter((s) => s.ok).length, total: steps.length, side: wantSide };
}

/**
 * Strict Solid-Setup Verdict Engine ("Zero Confusion Mode"):
 * Blocks opposing candles, opposing chart patterns, RSI extreme chasing, ADX chop,
 * BB Squeeze without aligned breakout, fading/opposing MACD, SMT conflict, and High-Impact news.
 */
export function solidVerdict({ price, tr, sr, bo, ms, pat = null, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, smt, kz, checklist, conf, htfBias = '', minScoreBuy = 64, maxScoreSell = 36, minChecklist = 5 }) {
  const score = conf?.score ?? 50;
  const buyTh = Number.isFinite(Number(minScoreBuy)) ? Number(minScoreBuy) : 64;
  const sellTh = Number.isFinite(Number(maxScoreSell)) ? Number(maxScoreSell) : 36;
  const chkTh = Number.isFinite(Number(minChecklist)) ? Number(minChecklist) : 5;
  const isBull = score >= buyTh;
  const isBear = score <= sellTh;
  const wantSide = isBull ? 'LONG' : isBear ? 'SHORT' : (score >= 55 ? 'LONG' : score <= 45 ? 'SHORT' : null);
  const wantType = wantSide === 'LONG' ? 'bull' : wantSide === 'SHORT' ? 'bear' : null;
  const wantDir = wantSide === 'LONG' ? 'up' : wantSide === 'SHORT' ? 'down' : null;
  const alignedBo = (bo || []).some((x) => !wantDir || x.dir === wantDir);

  const blockers = [];
  if (!isBull && !isBear) blockers.push(`Weak signal (${score}/100) — needs >=${buyTh} BUY or <=${sellTh} SELL`);
  if ((checklist?.passed || 0) < chkTh) blockers.push(`Checklist incomplete (${checklist?.passed || 0}/9, needs >=${chkTh})`);
  if (!conf?.setup || conf.setup.rr < 1.5) blockers.push('Clean R:R (>= 1:1.5) not available');
  if (conf?.newsRisk === 'HIGH') blockers.push('High-impact news soon — avoid forced entry');
  if ((isBull && smt?.bias === 'bear') || (isBear && smt?.bias === 'bull')) blockers.push(`SMT conflict vs ${smt.corrLabel}`);
  if (indSig?.bb?.squeeze && !alignedBo) blockers.push(`BB Squeeze (${indSig.bb.bwPercentile}p) — wait for aligned breakout close`);

  // Strict Candle Trigger Direction Gate (NEVER short into a real Bullish Hammer or buy into Shooting Star!)
  if (wantType && candle?.bias && candle.bias !== 'neutral' && candle.bias !== wantType) {
    blockers.push(`Opposing candle trigger: ${candle.signal}`);
  } else if (candle?.bias === 'neutral' && !alignedBo) {
    blockers.push(`No aligned trigger candle (${candle?.signal || 'None'})`);
  }

  // Opposing Chart Pattern Gate (hard-block strictly on CONFIRMED / RETEST / PRZ; treat FORMING as watch-trap!)
  const activePat = pat?.patterns?.[0] || null;
  const patType = String(activePat?.type || '').toLowerCase();
  const patState = activePat?.state || '';
  const patBias = activePat?.bias || (/bottom|inverse head|ascending triangle|falling wedge|bull/.test(patType) ? 'bull' : /top|head and shoulders|descending triangle|rising wedge|bear/.test(patType) ? 'bear' : 'neutral');
  const patOpposes = (wantSide === 'SHORT' && patBias === 'bull') || (wantSide === 'LONG' && patBias === 'bear');
  if (activePat && patOpposes && (patState === 'CONFIRMED' || patState === 'RETEST' || patState === 'PRZ' || !patState)) {
    blockers.push(`Opposing chart pattern: ${activePat.type} [${patState || 'ACTIVE'}]`);
  }
  const patWarn = activePat && patOpposes && patState === 'FORMING'
    ? `Forming opposing ${activePat.type} (unconfirmed — wait break/invalidation)`
    : activePat && patState === 'FAILED'
      ? `Trap alert: ${activePat.type} FAILED breakout`
      : null;

  // Extreme RSI Chasing Guard (don't sell capitulation bottoms or buy blow-off tops!)
  const rsi14 = indSig?.rsi14;
  if (Number.isFinite(rsi14)) {
    if (wantSide === 'SHORT' && rsi14 < 28) blockers.push(`Oversold RSI ${rsi14.toFixed(0)} (<28) — don't chase SHORT`);
    if (wantSide === 'LONG' && rsi14 > 72) blockers.push(`Overbought RSI ${rsi14.toFixed(0)} (>72) — don't chase LONG`);
  }

  // ADX Chop Guard (avoid trendless choppy entries unless fresh sweep + CHoCH with >=2R)
  const hasSweepChoch = (liq?.sweeps || []).some((s) => (!wantType || s.kind === wantType) && s.barsAgo <= 12)
    && (ms?.events || []).slice(-4).some((e) => e.kind === 'CHoCH' && (!wantDir || e.dir === wantDir));
  if (tr?.available && Number.isFinite(tr.adx) && tr.adx < 20 && !(hasSweepChoch && (conf?.setup?.rr || 0) >= 2.0)) {
    blockers.push(`Choppy market (ADX ${tr.adx.toFixed(0)} < 20) — wait for trend/expansion`);
  }

  // MACD Opposing Momentum Guard
  const mm = indSig?.macd?.histMomentum || '';
  if ((wantSide === 'SHORT' && mm === 'expanding_bull') || (wantSide === 'LONG' && mm === 'expanding_bear')) {
    blockers.push(`MACD opposes ${wantSide} (${mm.replace('_', ' ')})`);
  }

  const solidAction = blockers.length === 0 ? (isBull ? 'BUY' : 'SELL') : 'WAIT';

  // Bias direction helper for aligning sweeps & zones
  const alignedSweep = (liq?.sweeps || []).find((s) => !wantType || s.kind === wantType) || null;
  const counterSweep = wantType ? ((liq?.sweeps || []).find((s) => s.kind !== wantType) || null) : null;

  // Top 3 crisp "KYU?" reasons (only include bias-aligned liquidity sweep!)
  const reasons = [];
  if (tr?.available && tr.bias) {
    reasons.push(`Trend: ${tr.bias} (ADX ${Number(tr.adx || 0).toFixed(0)})`);
  }
  if (indSig?.macd) {
    const mm = indSig.macd.histMomentum.replace('_', ' ');
    reasons.push(`Momentum: MACD ${mm}${indSig.macd.cross !== 'none' ? ` + ${indSig.macd.cross.toUpperCase()} cross` : ''}`);
  }
  if (smt?.available && smt.signals?.length) {
    reasons.push(`${smt.signals[0].label} vs ${smt.corrLabel}`);
  }
  if (alignedSweep) {
    reasons.push(`${alignedSweep.label} detected (${alignedSweep.barsAgo}b ago)`);
  } else if (ms?.events?.length) {
    const e = ms.events[ms.events.length - 1];
    reasons.push(`Structure: ${e.kind} ${e.dir}`);
  }
  if (activePat && !patOpposes && (patState === 'CONFIRMED' || patState === 'RETEST' || patState === 'PRZ')) {
    const tpTxt = Number.isFinite(activePat.targetPrice) ? ` (MM TP ${activePat.targetPrice.toFixed(activePat.targetPrice < 10 ? 5 : 2)})` : '';
    reasons.push(`Pattern: ${activePat.type} [${patState}]${tpTxt}`);
  }
  if (indSig?.bb?.squeeze) {
    reasons.push(`Volatility tight (BB Squeeze ${indSig.bb.bwPercentile}p) — big move loading`);
  }
  const topReasons = reasons.slice(0, 3);

  // Pick single nearest Support & single nearest Resistance
  const nearSup = sr?.levels?.filter((l) => l.level < price).sort((a, b) => b.level - a.level)[0] || null;
  const nearRes = sr?.levels?.filter((l) => l.level > price).sort((a, b) => a.level - b.level)[0] || null;

  // Pick ONE best high-probability zone matching bias (prefer fresh OB -> IFVG -> BPR -> FVG)
  let bestZone = null;
  const obMatch = (ob?.active || []).find((z) => (!wantType || z.type === wantType) && !z.tested) || (ob?.active || []).find((z) => !wantType || z.type === wantType);
  const ifvgMatch = (ifvgData?.ifvgs || []).find((z) => !wantType || z.type === wantType);
  const bprMatch = (ifvgData?.bprs || [])[0];
  if (obMatch) bestZone = { label: obMatch.type === 'bull' ? 'Key Demand OB' : 'Key Supply OB', top: obMatch.top, bot: obMatch.bot, time: obMatch.time, type: obMatch.type };
  else if (ifvgMatch) bestZone = { label: ifvgMatch.label, top: ifvgMatch.top, bot: ifvgMatch.bot, time: ifvgMatch.flipTime || ifvgMatch.startTime, type: ifvgMatch.type };
  else if (bprMatch) bestZone = { label: 'Key BPR Zone', top: bprMatch.top, bot: bprMatch.bot, time: bprMatch.startTime, type: 'neutral' };
  else if (fvg?.active?.length) bestZone = { label: fvg.active[0].type === 'bull' ? 'Key Bull FVG' : 'Key Bear FVG', top: fvg.active[0].top, bot: fvg.active[0].bot, time: fvg.active[0].startTime, type: fvg.active[0].type };

  const keyIdm = (idms || []).find((x) => !x.swept) || null;
  const counterNote = counterSweep
    ? `Counter-signal: ${counterSweep.label} (${counterSweep.barsAgo}b ago) — watch for ${counterSweep.kind === 'bull' ? 'bounce' : 'rejection'}`
    : null;
  const keyTrap = keyIdm
    ? `IDM unswept @ ${keyIdm.level.toFixed(2)} — price may hunt it first${counterNote ? ` · ${counterNote}` : ''}`
    : patWarn || counterNote
      || ((rng?.available && wantSide === 'LONG' && rng.zone === 'Premium')
        ? `Price in Premium (${rng.pct.toFixed(0)}%) — wait for Discount pullback`
        : (rng?.available && wantSide === 'SHORT' && rng.zone === 'Discount')
          ? `Price in Discount (${rng.pct.toFixed(0)}%) — wait for Premium bounce`
          : (kz && !kz.active ? `${kz.name} — low-liquidity timing` : null));

  let waitFor = '';
  if (solidAction === 'WAIT') {
    if (indSig?.bb?.squeeze && nearSup && nearRes) {
      waitFor = `Wait for clean candle CLOSE below ${nearSup.level.toFixed(2)} (SELL) or above ${nearRes.level.toFixed(2)} (BUY).`;
    } else if (nearSup && nearRes) {
      waitFor = `Wait for Engulfing/Pin Bar reaction at Support (${nearSup.level.toFixed(2)}) or Resistance (${nearRes.level.toFixed(2)}).`;
    } else {
      waitFor = 'Wait for clear BOS/CHoCH + candle close trigger with >= 1:1.5 R:R.';
    }
  }

  // Always build an actionable Trade Plan (LIVE when solidAction !== WAIT, CONDITIONAL/PENDING otherwise!)
  // When WAIT and score is weak/near-neutral (38..62), keep directional bias aligned with HTF so LTF noise does not flip PLAN LONG against a BEAR HTF!
  const htfUp = String(htfBias || '').toUpperCase();
  const htfSide = htfUp.includes('BEAR') ? 'SHORT' : htfUp.includes('BULL') ? 'LONG' : null;
  const weakCounterScore = score > 38 && score < 62;
  const planSide = solidAction === 'BUY' ? 'LONG'
    : solidAction === 'SELL' ? 'SHORT'
      : (weakCounterScore && htfSide)
        ? htfSide
        : (wantSide || htfSide || ((tr?.bias && /bear/i.test(tr.bias)) ? 'SHORT' : (nearSup && nearRes && (price - nearSup.level) <= (nearRes.level - price)) ? 'LONG' : 'LONG'));
  const planIsLive = solidAction !== 'WAIT';
  const atrVal = indSig?.atrPlan?.atr || (price * 0.008);

  let builtPlan = null;
  if (planIsLive && conf?.setup) {
    builtPlan = {
      status: 'LIVE',
      side: conf.setup.side,
      entry: conf.setup.entry,
      sl: conf.setup.sl,
      tp1: conf.setup.tp1,
      tp2: (() => {
        const r = Math.max(1e-6, Math.abs(conf.setup.entry - conf.setup.sl));
        const isL = conf.setup.side === 'LONG';
        const base = conf.setup.tp2 || (isL ? conf.setup.entry + r * 3 : conf.setup.entry - r * 3);
        return isL ? Math.max(base, conf.setup.tp1 + r * 1.0) : Math.min(base, conf.setup.tp1 - r * 1.0);
      })(),
      rr: conf.setup.rr,
      beWr: (100 / (1 + conf.setup.rr)).toFixed(0),
      qty1Pct: Math.max(1, Math.floor(1000 / Math.max(1e-6, Math.abs(conf.setup.entry - conf.setup.sl)))),
      trigger: 'Active now — confirm execution with candle close & proper sizing.',
    };
  } else if (price > 0) {
    const isLong = planSide === 'LONG';
    // Anchor Entry cleanly to Best OB/IFVG/FVG zone or nearest S/R pullback (fallback: current price)
    let entry = price;
    let entryNote = 'Current market level';
    if (isLong && bestZone && bestZone.type === 'bull' && bestZone.top <= price * 1.01) {
      entry = (bestZone.top + bestZone.bot) / 2;
      entryNote = `Pullback into ${bestZone.label}`;
    } else if (!isLong && bestZone && bestZone.type === 'bear' && bestZone.bot >= price * 0.99) {
      entry = (bestZone.top + bestZone.bot) / 2;
      entryNote = `Pullback into ${bestZone.label}`;
    } else if (isLong && nearSup && (price - nearSup.level) / price < 0.04) {
      entry = nearSup.level;
      entryNote = 'Support retest bounce';
    } else if (!isLong && nearRes && (nearRes.level - price) / price < 0.04) {
      entry = nearRes.level;
      entryNote = 'Resistance rejection';
    } else if (indSig?.bb?.squeeze && nearSup && nearRes) {
      entry = isLong ? nearRes.level : nearSup.level;
      entryNote = isLong ? 'Breakout close above Resistance' : 'Breakdown close below Support';
    }

    // Stop Loss anchored OUTSIDE zone/structure + ATR buffer
    let sl = isLong ? entry - atrVal * 1.5 : entry + atrVal * 1.5;
    if (isLong && bestZone && bestZone.type === 'bull' && bestZone.bot < entry) {
      sl = Math.min(sl, bestZone.bot - atrVal * 0.4);
    } else if (!isLong && bestZone && bestZone.type === 'bear' && bestZone.top > entry) {
      sl = Math.max(sl, bestZone.top + atrVal * 0.4);
    }
    const risk = Math.max(atrVal * 0.6, Math.abs(entry - sl));
    sl = isLong ? entry - risk : entry + risk;

    const tp1 = isLong ? (nearRes && nearRes.level > entry + risk * 1.5 ? nearRes.level : entry + risk * 2.0) : (nearSup && nearSup.level < entry - risk * 1.5 ? nearSup.level : entry - risk * 2.0);
    const tp2 = isLong ? Math.max(entry + risk * 3.0, tp1 + risk * 1.0) : Math.min(entry - risk * 3.0, tp1 - risk * 1.0);
    const rr = Math.abs(tp1 - entry) / Math.max(1e-9, risk);

    builtPlan = {
      status: 'CONDITIONAL',
      side: planSide,
      entry,
      sl,
      tp1,
      tp2,
      rr,
      beWr: (100 / (1 + rr)).toFixed(0),
      qty1Pct: Math.max(1, Math.floor(1000 / Math.max(1e-6, risk))),
      trigger: `${entryNote} + ${isLong ? 'Bullish' : 'Bearish'} confirmation candle${conf?.newsRisk === 'HIGH' ? ' (AFTER high-impact news settles)' : ''}`,
    };
  }

  return {
    action: solidAction, // 'BUY' | 'SELL' | 'WAIT'
    score,
    headline: solidAction === 'BUY' ? 'BUY — Solid Setup' : solidAction === 'SELL' ? 'SELL — Solid Setup' : `PLAN ${planSide} (Wait Trigger)`,
    sub: solidAction === 'WAIT' ? `${blockers[0] || 'Pending confirmation'} — conditional ${planSide} plan ready below` : `${checklist?.passed || 0}/9 Checklist · ${kz?.name || ''}`,
    reasons: topReasons,
    blockers: blockers.slice(0, 3),
    trap: keyTrap,
    waitFor,
    nearSup,
    nearRes,
    bestZone,
    keyIdm,
    activePattern: activePat,
    plan: builtPlan,
    invalidation: builtPlan ? `Close ${builtPlan.side === 'LONG' ? 'below' : 'above'} ${builtPlan.sl.toFixed(builtPlan.sl < 10 ? 5 : 2)}` : null,
  };
}

