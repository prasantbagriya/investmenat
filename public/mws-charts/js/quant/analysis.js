// MWS Charts - objective chart analysis for the Chart assistant panel. Pure functions over bars
// ({time, open, high, low, close, volume}); no DOM, no network, no language model. Every result is a
// calculation on the bars passed in; interpretation text is generated from those numbers by fixed rules.
//
// Swing pivots are CONFIRMED pivots: a pivot at bar j needs `left` bars before and `right` bars after it,
// so it only becomes known at bar j + right (`confirmedAt`). Analyses that use pivots never use a pivot
// before it is confirmed.

import { ema, sma, atr as atrLib, volumeProfile, nanArray } from '../indicators/lib.js';
import { rsi, adx as adxFn, toF64Bars } from './rules.js';
import { roundTrip } from './charges.js';
import { PATTERN_SPECS } from './knowledge.js?v=33';

const last = (a) => a[a.length - 1];
const fin = (x) => x === x && x !== Infinity && x !== -Infinity;

// ------------------------------------------------------------------ pivots

/**
 * Confirmed swing pivots. High at j: high[j] > every high in [j-left, j-1] and >= every high in [j+1, j+right]
 * (lows mirrored). Only emitted when bar j+right exists. Returns [{i, price, kind:'high'|'low', confirmedAt}]
 * sorted by i.
 */
export function pivots(bars, left = 5, right = 5) {
  const { high, low } = bars, n = high.length, out = [];
  for (let j = left; j + right < n; j++) {
    let isH = true, isL = true;
    for (let k = j - left; k < j && (isH || isL); k++) { if (!(high[j] > high[k])) isH = false; if (!(low[j] < low[k])) isL = false; }
    for (let k = j + 1; k <= j + right && (isH || isL); k++) { if (!(high[j] >= high[k])) isH = false; if (!(low[j] <= low[k])) isL = false; }
    if (isH) out.push({ i: j, price: high[j], kind: 'high', confirmedAt: j + right });
    if (isL) out.push({ i: j, price: low[j], kind: 'low', confirmedAt: j + right });
  }
  return out;
}

// ------------------------------------------------------------------ trend

export function trend(barsIn, { left = 5, right = 5 } = {}) {
  const bars = toF64Bars(barsIn), c = bars.close, n = c.length;
  if (n < 30) return { available: false, reason: `needs at least 30 bars (have ${n})` };
  const e20 = last(ema(c, 20)), e50 = last(ema(c, 50)), e200 = last(ema(c, 200));
  const a = adxFn(bars, 14);
  const adx = last(a.adx), pdi = last(a.plusDI), mdi = last(a.minusDI);
  const px = c[n - 1];
  let alignment = 'mixed';
  if (fin(e200)) {
    if (px > e20 && e20 > e50 && e50 > e200) alignment = 'bullish';
    else if (px < e20 && e20 < e50 && e50 < e200) alignment = 'bearish';
  } else if (fin(e50)) {
    if (px > e20 && e20 > e50) alignment = 'bullish (no EMA 200 yet)';
    else if (px < e20 && e20 < e50) alignment = 'bearish (no EMA 200 yet)';
  }
  const pv = pivots(bars, left, right);
  const hs = pv.filter((p) => p.kind === 'high').slice(-2), ls = pv.filter((p) => p.kind === 'low').slice(-2);
  const swingHighs = hs.length === 2 ? (hs[1].price > hs[0].price ? 'higher high' : hs[1].price < hs[0].price ? 'lower high' : 'equal highs') : 'not enough swings';
  const swingLows = ls.length === 2 ? (ls[1].price > ls[0].price ? 'higher low' : ls[1].price < ls[0].price ? 'lower low' : 'equal lows') : 'not enough swings';
  let score = 0;
  if (alignment.startsWith('bullish')) score++; if (alignment.startsWith('bearish')) score--;
  if (swingHighs === 'higher high') score++; if (swingHighs === 'lower high') score--;
  if (swingLows === 'higher low') score++; if (swingLows === 'lower low') score--;
  if (fin(pdi) && fin(mdi)) score += pdi > mdi ? 0.5 : -0.5;
  const strength = !fin(adx) ? 'unknown' : adx >= 25 ? 'trending (ADX >= 25)' : adx >= 20 ? 'borderline (ADX 20-25)' : 'weak / ranging (ADX < 20)';
  const bias = score >= 2 ? 'uptrend' : score <= -2 ? 'downtrend' : 'sideways / mixed';
  return { available: true, close: px, ema20: e20, ema50: e50, ema200: e200, alignment, adx, plusDI: pdi, minusDI: mdi, strength, swingHighs, swingLows, lastHighs: hs, lastLows: ls, score, bias, bars: n };
}

// ------------------------------------------------------------------ support / resistance

export function supportResistance(barsIn, { left = 5, right = 5, lookback = 400, tolAtr = 0.5, maxLevels = 6, rows = 24 } = {}) {
  const bars = toF64Bars(barsIn), n = bars.close.length;
  if (n < left + right + 5) return { available: false, reason: 'not enough bars' };
  const from = Math.max(0, n - lookback);
  const a = last(atrLib(bars, 14));
  const tol = fin(a) && a > 0 ? a * tolAtr : bars.close[n - 1] * 0.005;
  const pv = pivots(bars, left, right).filter((p) => p.i >= from).sort((x, y) => x.price - y.price);
  const clusters = [];
  for (const p of pv) {
    const cl = clusters[clusters.length - 1];
    if (cl && Math.abs(p.price - cl.sum / cl.items.length) <= tol) { cl.items.push(p); cl.sum += p.price; } else clusters.push({ items: [p], sum: p.price });
  }
  const px = bars.close[n - 1];
  const levels = clusters.map((cl) => {
    const level = cl.sum / cl.items.length;
    return { level, touches: cl.items.length, highs: cl.items.filter((p) => p.kind === 'high').length, lows: cl.items.filter((p) => p.kind === 'low').length, lastI: Math.max(...cl.items.map((p) => p.i)), lastTime: bars.time[Math.max(...cl.items.map((p) => p.i))], type: level < px ? 'support' : 'resistance', distancePct: ((level - px) / px) * 100 };
  }).sort((x, y) => y.touches - x.touches || y.lastI - x.lastI).slice(0, maxLevels).sort((x, y) => y.level - x.level);
  let poc = null;
  let volTotal = 0;
  for (let i = from; i < n; i++) volTotal += bars.volume[i] > 0 ? bars.volume[i] : 0;
  if (volTotal > 0) {
    const vp = volumeProfile(bars, from, n - 1, rows);
    if (vp) poc = { price: vp.poc, vah: vp.vah, val: vp.val, from: bars.time[from], bars: n - from };
  }
  return { available: true, levels, poc, pocNote: poc ? null : 'Volume profile not available: these bars carry no volume (typical for indices).', tolerance: tol, atr: a, close: px, lookbackBars: n - from };
}

// ------------------------------------------------------------------ RSI divergence

export function divergences(barsIn, { rsiLength = 14, left = 5, right = 5, maxGap = 60, minGap = 3, lookback = 300 } = {}) {
  const bars = toF64Bars(barsIn), n = bars.close.length;
  const r = rsi(bars.close, rsiLength);
  const pv = pivots(bars, left, right).filter((p) => p.i >= n - lookback);
  const out = [];
  for (const kind of ['low', 'high']) {
    const ps = pv.filter((p) => p.kind === kind);
    for (let k = 1; k < ps.length; k++) {
      const a = ps[k - 1], b = ps[k], gap = b.i - a.i;
      if (gap < minGap || gap > maxGap || !fin(r[a.i]) || !fin(r[b.i])) continue;
      let type = null;
      if (kind === 'low') {
        if (b.price < a.price && r[b.i] > r[a.i]) type = 'bullish regular';
        else if (b.price > a.price && r[b.i] < r[a.i]) type = 'bullish hidden';
      } else {
        if (b.price > a.price && r[b.i] < r[a.i]) type = 'bearish regular';
        else if (b.price < a.price && r[b.i] > r[a.i]) type = 'bearish hidden';
      }
      if (type) out.push({ type, kind, i1: a.i, i2: b.i, t1: bars.time[a.i], t2: bars.time[b.i], price1: a.price, price2: b.price, rsi1: r[a.i], rsi2: r[b.i], confirmedAt: b.confirmedAt, barsAgo: n - 1 - b.confirmedAt });
    }
  }
  return out.sort((x, y) => y.confirmedAt - x.confirmedAt);
}

// ------------------------------------------------------------------ breakouts

export function breakouts(barsIn, { length = 20, volLength = 20, scan = 10 } = {}) {
  const bars = toF64Bars(barsIn), { high, low, close, volume, time } = bars, n = close.length;
  const vavg = sma(volume, volLength);
  const out = [];
  for (let i = Math.max(length, n - scan); i < n; i++) {
    let hh = -Infinity, ll = Infinity;
    for (let k = i - length; k < i; k++) { if (high[k] > hh) hh = high[k]; if (low[k] < ll) ll = low[k]; }
    const va = vavg[i - 1], volOk = fin(va) && va > 0 ? volume[i] > va : null;
    if (close[i] > hh) out.push({ i, time: time[i], dir: 'up', close: close[i], level: hh, volume: volume[i], avgVolume: va, volumeConfirmed: volOk });
    else if (close[i] < ll) out.push({ i, time: time[i], dir: 'down', close: close[i], level: ll, volume: volume[i], avgVolume: va, volumeConfirmed: volOk });
  }
  return out.reverse();
}

// ------------------------------------------------------------------ market structure

export function marketStructure(barsIn, { left = 5, right = 5 } = {}) {
  const bars = toF64Bars(barsIn), { close, time } = bars, n = close.length;
  const pv = pivots(bars, left, right);
  const byConf = new Map();
  for (const p of pv) { if (!byConf.has(p.confirmedAt)) byConf.set(p.confirmedAt, []); byConf.get(p.confirmedAt).push(p); }
  let hi = null, lo = null, bias = 0;
  const events = [];
  for (let i = 0; i < n; i++) {
    for (const p of byConf.get(i) || []) { if (p.kind === 'high') hi = { ...p, broken: false }; else lo = { ...p, broken: false }; }
    if (hi && !hi.broken && close[i] > hi.price) {
      events.push({ i, time: time[i], kind: bias === -1 ? 'CHoCH' : 'BOS', dir: 'up', level: hi.price, swingI: hi.i });
      hi.broken = true; bias = 1;
    }
    if (lo && !lo.broken && close[i] < lo.price) {
      events.push({ i, time: time[i], kind: bias === 1 ? 'CHoCH' : 'BOS', dir: 'down', level: lo.price, swingI: lo.i });
      lo.broken = true; bias = -1;
    }
  }
  return { events, bias: bias === 1 ? 'bullish' : bias === -1 ? 'bearish' : 'undetermined', lastSwingHigh: hi, lastSwingLow: lo };
}

// ------------------------------------------------------------------ historical pattern matching

function zwin(c, from, len) {
  let m = 0; for (let k = 0; k < len; k++) m += c[from + k]; m /= len;
  let v = 0; for (let k = 0; k < len; k++) v += (c[from + k] - m) ** 2;
  const sd = Math.sqrt(v / len);
  const out = new Float64Array(len);
  if (!(sd > 0)) return null;
  for (let k = 0; k < len; k++) out[k] = (c[from + k] - m) / sd;
  return out;
}

const quantile = (s, q) => { if (!s.length) return NaN; const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); };

/**
 * Correlate the z-normalised last `window` closes with every earlier window whose following `horizon` bars
 * end before the current window starts (no overlap with the present). Returns the top `top` non-overlapping
 * matches with their forward return, and the distribution of forward returns over the best `pool` matches.
 */
export function patternMatch(barsIn, { window = 30, horizon = 10, top = 5, pool = 30 } = {}) {
  const c = Float64Array.from(barsIn.close, Number), time = barsIn.time, n = c.length;
  const qFrom = n - window;
  const lastEnd = n - window - horizon - 1; // analogue end index j: j + horizon <= n - window - 1
  if (lastEnd < window - 1 + 10) return { available: false, reason: `needs more history (have ${n} bars; window ${window} + horizon ${horizon} needs ~${2 * window + horizon + 10})` };
  const q = zwin(c, qFrom, window);
  if (!q) return { available: false, reason: 'the last window is flat' };
  const cands = [];
  for (let j = window - 1; j <= lastEnd; j++) {
    const z = zwin(c, j - window + 1, window);
    if (!z) continue;
    let s = 0; for (let k = 0; k < window; k++) s += z[k] * q[k];
    cands.push({ j, corr: s / window });
  }
  cands.sort((a, b) => b.corr - a.corr);
  const picked = [];
  for (const cd of cands) {
    if (picked.every((p) => Math.abs(p.j - cd.j) >= window)) picked.push(cd);
    if (picked.length >= pool) break;
  }
  const withRet = picked.map((p) => ({ endIndex: p.j, startTime: time[p.j - window + 1], endTime: time[p.j], corr: p.corr, forwardReturnPct: (c[p.j + horizon] / c[p.j] - 1) * 100 }));
  const rets = withRet.map((m) => m.forwardReturnPct).sort((a, b) => a - b);
  const dist = rets.length ? {
    count: rets.length, mean: rets.reduce((s, x) => s + x, 0) / rets.length, median: quantile(rets, 0.5),
    q25: quantile(rets, 0.25), q75: quantile(rets, 0.75), min: rets[0], max: rets[rets.length - 1],
    pctPositive: (rets.filter((x) => x > 0).length / rets.length) * 100,
  } : null;
  return { available: true, window, horizon, candidates: cands.length, top: withRet.slice(0, top), distribution: dist, note: 'Past analogues are not predictive: similar shapes have been followed by very different outcomes, as the spread shows.' };
}

// ------------------------------------------------------------------ risk / reward

export function riskReward({ entry, stop, target, qty = 1, segment = 'EQ_INTRADAY' }) {
  entry = Number(entry); stop = Number(stop); target = Number(target); qty = Math.max(0, Math.floor(Number(qty) || 0));
  if (!(entry > 0 && stop > 0 && target > 0)) return { ok: false, error: 'Enter positive entry, stop and target prices.' };
  const side = target > entry ? 'long' : 'short';
  if ((side === 'long' && stop >= entry) || (side === 'short' && stop <= entry)) return { ok: false, error: 'The stop must be on the other side of the entry from the target.' };
  const risk = Math.abs(entry - stop), reward = Math.abs(target - entry);
  const out = { ok: true, side, riskPerUnit: risk, rewardPerUnit: reward, rMultiple: reward / risk, riskPct: (risk / entry) * 100, rewardPct: (reward / entry) * 100, breakevenWinRatePct: (risk / (risk + reward)) * 100, qty };
  if (qty > 0) {
    const [b1, s1] = side === 'long' ? [entry, target] : [target, entry];
    const [b2, s2] = side === 'long' ? [entry, stop] : [stop, entry];
    const win = roundTrip(qty, b1, s1, segment), loss = roundTrip(qty, b2, s2, segment);
    out.rupeeRisk = risk * qty; out.rupeeReward = reward * qty;
    out.netIfTarget = win.net; out.netIfStop = loss.net; out.chargesIfTarget = win.charges; out.chargesIfStop = loss.charges;
    out.netRMultiple = loss.net < 0 ? win.net / -loss.net : null;
  }
  return out;
}

// ------------------------------------------------------------------ chart patterns

function attachPatternMeta(pat) {
  const spec = PATTERN_SPECS[pat.type] || {};
  const family = pat.family || spec.family || 'bilateral';
  const bias = pat.bias || spec.bias || 'neutral';
  const entryRule = pat.entryRule || spec.entryRule || '';
  const trapNote = pat.trapNote || spec.trapNote || '';
  return { ...pat, family, bias, entryRule, trapNote };
}

function evalBreakState({ close, n, startIdx, level, isBull, atrVal, retestBand = 0.45 }) {
  let brokeAt = -1;
  for (let i = Math.max(0, startIdx); i < n; i++) {
    if (isBull ? close[i] > level : close[i] < level) { brokeAt = i; break; }
  }
  if (brokeAt < 0) return { state: 'FORMING', brokeAt: -1, status: 'forming (neckline not broken)' };
  const px = close[n - 1];
  const dist = Math.abs(px - level);
  // Failed breakout: closed back decisively inside pattern after breaking out
  const failed = isBull ? px < level - atrVal * 0.25 : px > level + atrVal * 0.25;
  if (failed) return { state: 'FAILED', brokeAt, status: 'FAILED breakout (closed back inside — trap)' };
  if (brokeAt < n - 1 && dist <= atrVal * retestBand) {
    return { state: 'RETEST', brokeAt, status: `breakout retest holding @ ${level.toFixed(level < 10 ? 5 : 2)}` };
  }
  return { state: 'CONFIRMED', brokeAt, status: isBull ? 'confirmed close above neckline' : 'confirmed close below neckline' };
}

function detectHarmonics(pv, close, time, atrVal, n) {
  const out = [];
  const nearTol = (val, lo, hi, pad = 0.08) => val >= lo - pad && val <= hi + pad;
  const px = close[n - 1];

  // Collect alternating swing pivots (last 10)
  const alt = [];
  for (const p of pv) {
    if (!alt.length || alt[alt.length - 1].kind !== p.kind) alt.push(p);
    else if (p.kind === 'high' ? p.price > alt[alt.length - 1].price : p.price < alt[alt.length - 1].price) {
      alt[alt.length - 1] = p;
    }
  }
  const tail = alt.slice(-9);

  // 1) AB=CD (4 alternating points: A-B-C-D)
  for (let idx = Math.max(0, tail.length - 6); idx + 3 < tail.length; idx++) {
    const [A, B, C, D] = [tail[idx], tail[idx + 1], tail[idx + 2], tail[idx + 3]];
    if (n - 1 - D.i > 22) continue;
    const isBull = A.kind === 'high' && B.kind === 'low' && C.kind === 'high' && D.kind === 'low';
    const isBear = A.kind === 'low' && B.kind === 'high' && C.kind === 'low' && D.kind === 'high';
    if (!isBull && !isBear) continue;
    const ab = Math.abs(A.price - B.price);
    const bc = Math.abs(C.price - B.price);
    const cd = Math.abs(D.price - C.price);
    if (ab < atrVal * 1.5 || bc <= 0 || cd <= 0) continue;
    const bcOfAb = bc / ab;
    const cdOfBc = cd / bc;
    if (nearTol(bcOfAb, 0.618, 0.786, 0.07) && nearTol(cdOfBc, 1.272, 1.618, 0.14)) {
      const ad = Math.abs(A.price - D.price);
      const nearPrz = Math.abs(px - D.price) <= atrVal * 2.5 || (isBull ? px > D.price && px <= D.price + ad * 0.42 : px < D.price && px >= D.price - ad * 0.42);
      if (!nearPrz) continue;
      const tp1 = isBull ? D.price + ad * 0.618 : D.price - ad * 0.618;
      const sl = isBull ? D.price - atrVal * 1.2 : D.price + atrVal * 1.2;
      const invalidated = isBull ? px < sl : px > sl;
      out.push(attachPatternMeta({
        type: isBull ? 'bullish ab=cd' : 'bearish ab=cd',
        state: invalidated ? 'FAILED' : (Math.abs(px - D.price) <= atrVal * 1.0 ? 'PRZ' : 'CONFIRMED'),
        status: invalidated ? 'invalidated past D' : `PRZ D @ ${D.price.toFixed(D.price < 10 ? 5 : 2)} (BC ${(bcOfAb * 100).toFixed(0)}%, CD ${(cdOfBc * 100).toFixed(0)}%)`,
        points: { A, B, C, D },
        ratios: { bcOfAb: Number(bcOfAb.toFixed(3)), cdOfBc: Number(cdOfBc.toFixed(3)) },
        breakoutLevel: D.price,
        invalidationSl: sl,
        targetPrice: tp1,
        height: ad,
        confidence: invalidated ? 20 : 72,
        confirmedAt: D.confirmedAt,
        lines: [{ pts: [A, B, C, D].map((p) => ({ i: p.i, t: time[p.i], p: p.price })) }],
      }));
    }
  }

  // 2) 5-point X-A-B-C-D harmonics (Bat, Butterfly, Crab, Cypher, Shark) — exact HowToTrade ratio specs
  for (let idx = Math.max(0, tail.length - 6); idx + 4 < tail.length; idx++) {
    const [X, A, B, C, D] = [tail[idx], tail[idx + 1], tail[idx + 2], tail[idx + 3], tail[idx + 4]];
    if (n - 1 - D.i > 22) continue;
    const isBull = X.kind === 'low' && A.kind === 'high' && B.kind === 'low' && C.kind === 'high' && D.kind === 'low';
    const isBear = X.kind === 'high' && A.kind === 'low' && B.kind === 'high' && C.kind === 'low' && D.kind === 'high';
    if (!isBull && !isBear) continue;
    const xa = Math.abs(A.price - X.price);
    const ab = Math.abs(B.price - A.price);
    const bc = Math.abs(C.price - B.price);
    const xd = Math.abs(A.price - D.price);
    const xc = Math.abs(C.price - X.price);
    const cd = Math.abs(D.price - C.price);
    if (xa < atrVal * 2.0 || ab <= 0 || bc <= 0) continue;

    const abOfXa = ab / xa;
    const bcOfAb = bc / ab;
    const xdOfXa = xd / xa;
    const xcOfXa = xc / xa;
    const cdOfBc = cd / bc;
    const cdOfXc = xc > 0 ? cd / xc : 0;
    const cPastA = isBull ? C.price > A.price : C.price < A.price;

    let name = null;
    let sl = null;
    let tp1 = null;
    let conf = 76;

    // Cypher: B 38.2-61.8% XA, C 127.2-141.4% XA (beyond A), D ~78.6% XC
    if (cPastA && nearTol(abOfXa, 0.382, 0.618, 0.06) && nearTol(xcOfXa, 1.272, 1.414, 0.12) && nearTol(cdOfXc, 0.786, 0.786, 0.10)) {
      name = 'cypher';
      sl = isBull ? X.price - atrVal * 0.5 : X.price + atrVal * 0.5;
      tp1 = isBull ? D.price + cd * 0.618 : D.price - cd * 0.618;
      conf = 80;
    }
    // Shark: AB 113-161.8% XA, BC 161.8-224% XA (beyond X)
    else if (cPastA && nearTol(abOfXa, 1.13, 1.618, 0.14) && nearTol(bc / xa, 1.618, 2.24, 0.18)) {
      name = 'shark';
      sl = isBull ? D.price - atrVal * 1.1 : D.price + atrVal * 1.1;
      tp1 = isBull ? D.price + bc * 0.5 : D.price - bc * 0.5;
      conf = 72;
    }
    // Bat: B 38.2-50% XA, C <= A, D ~88.6% XA
    else if (!cPastA && nearTol(abOfXa, 0.382, 0.50, 0.07) && nearTol(bcOfAb, 0.382, 0.886, 0.08) && nearTol(xdOfXa, 0.886, 0.886, 0.08)) {
      name = 'bat';
      sl = isBull ? X.price - atrVal * 0.5 : X.price + atrVal * 0.5;
      tp1 = isBull ? D.price + xd * 0.618 : D.price - xd * 0.618;
      conf = 82;
    }
    // Butterfly: B ~78.6% XA, BC 38.2-88.6% AB, D 127-161.8% XA
    else if (!cPastA && nearTol(abOfXa, 0.786, 0.786, 0.08) && nearTol(bcOfAb, 0.382, 0.886, 0.08) && nearTol(xdOfXa, 1.27, 1.618, 0.14)) {
      name = 'butterfly';
      sl = isBull ? D.price - atrVal * 1.2 : D.price + atrVal * 1.2;
      tp1 = isBull ? D.price + xd * 0.618 : D.price - xd * 0.618;
      conf = 78;
    }
    // Crab: B 38.2-61.8% XA, BC 38.2-88.6% AB, D ~161.8% XA & 224-361.8% BC
    else if (!cPastA && nearTol(abOfXa, 0.382, 0.618, 0.07) && nearTol(bcOfAb, 0.382, 0.886, 0.08) && nearTol(xdOfXa, 1.618, 1.618, 0.14) && nearTol(cdOfBc, 2.24, 3.618, 0.25)) {
      name = 'crab';
      sl = isBull ? D.price - atrVal * 1.2 : D.price + atrVal * 1.2;
      tp1 = isBull ? D.price + cd * 0.382 : D.price - cd * 0.382;
      conf = 77;
    }

    if (!name) continue;
    const spanD = Math.abs(tp1 - D.price);
    const nearPrz = Math.abs(px - D.price) <= atrVal * 2.5 || (isBull ? px > D.price && px <= D.price + spanD * 0.55 : px < D.price && px >= D.price - spanD * 0.55);
    if (!nearPrz) continue;
    const invalidated = isBull ? px < sl : px > sl;
    out.push(attachPatternMeta({
      type: `${isBull ? 'bullish' : 'bearish'} ${name}`,
      state: invalidated ? 'FAILED' : (Math.abs(px - D.price) <= atrVal * 1.0 ? 'PRZ' : 'CONFIRMED'),
      status: invalidated ? 'invalidated past X/D' : `PRZ D @ ${D.price.toFixed(D.price < 10 ? 5 : 2)} (B ${(abOfXa * 100).toFixed(0)}% XA, D ${(xdOfXa * 100).toFixed(0)}% XA)`,
      points: { X, A, B, C, D },
      ratios: { abOfXa: Number(abOfXa.toFixed(3)), bcOfAb: Number(bcOfAb.toFixed(3)), xdOfXa: Number(xdOfXa.toFixed(3)) },
      breakoutLevel: D.price,
      invalidationSl: sl,
      targetPrice: tp1,
      height: xa,
      confidence: invalidated ? 20 : conf,
      confirmedAt: D.confirmedAt,
      lines: [{ pts: [X, A, B, C, D].map((p) => ({ i: p.i, t: time[p.i], p: p.price })) }],
    }));
  }
  return out;
}

function detectFlagsAndPennants(bars, a, n) {
  const { high, low, close, time } = bars;
  const out = [];
  if (n < 35) return out;
  const px = close[n - 1];

  // Scan recent flagpole impulses ending 5..22 bars ago (tight consolidation follows)
  for (const consLen of [6, 10, 14, 18]) {
    const consStart = n - consLen;
    if (consStart < 15) continue;
    for (const poleLen of [6, 10, 14]) {
      const poleStart = consStart - poleLen;
      if (poleStart < 2) continue;
      const move = close[consStart] - close[poleStart];
      const absMove = Math.abs(move);
      if (absMove < a * 3.2) continue;
      const isBull = move > 0;
      // Pole direction sanity: net close move >= 60% of high-low range in pole
      let pHi = -Infinity, pLo = Infinity;
      for (let i = poleStart; i <= consStart; i++) {
        if (high[i] > pHi) pHi = high[i];
        if (low[i] < pLo) pLo = low[i];
      }
      if ((pHi - pLo) <= 0 || absMove / (pHi - pLo) < 0.58) continue;

      // Consolidation stats (exclude last bar to check breakout)
      const cEnd = n - 2;
      if (cEnd - consStart < 4) continue;
      let cHi = -Infinity, cLo = Infinity;
      let earlyHi = -Infinity, earlyLo = Infinity, lateHi = -Infinity, lateLo = Infinity;
      const mid = Math.floor((consStart + cEnd) / 2);
      for (let i = consStart; i <= cEnd; i++) {
        if (high[i] > cHi) cHi = high[i];
        if (low[i] < cLo) cLo = low[i];
        if (i <= mid) { if (high[i] > earlyHi) earlyHi = high[i]; if (low[i] < earlyLo) earlyLo = low[i]; }
        else { if (high[i] > lateHi) lateHi = high[i]; if (low[i] < lateLo) lateLo = low[i]; }
      }
      const retrace = isBull ? (pHi - cLo) / absMove : (cHi - pLo) / absMove;
      if (retrace < 0.05 || retrace > 0.52) continue;
      const wEarly = earlyHi - earlyLo;
      const wLate = lateHi - lateLo;
      if (wEarly <= 0) continue;

      const isPennant = wLate < wEarly * 0.72;
      const isFlag = !isPennant && (cHi - cLo) <= absMove * 0.55;
      if (!isFlag && !isPennant) continue;

      const type = isBull
        ? (isPennant ? 'bull pennant' : 'bull flag')
        : (isPennant ? 'bear pennant' : 'bear flag');
      const trigLevel = isBull ? cHi : cLo;
      const broke = isBull ? px > trigLevel : px < trigLevel;
      const failed = isBull ? px < cLo - a * 0.25 : px > cHi + a * 0.25;
      const state = failed ? 'FAILED' : broke ? 'CONFIRMED' : 'FORMING';
      const tp = isBull ? trigLevel + absMove : trigLevel - absMove;
      const sl = isBull ? cLo - a * 0.35 : cHi + a * 0.35;
      out.push(attachPatternMeta({
        type,
        state,
        status: failed ? 'FAILED (lost flag boundary)' : broke ? `confirmed breakout past ${trigLevel.toFixed(trigLevel < 10 ? 5 : 2)}` : `coiling (${(retrace * 100).toFixed(0)}% pole retrace)`,
        breakoutLevel: trigLevel,
        invalidationSl: sl,
        targetPrice: tp,
        height: absMove,
        upperNow: cHi,
        lowerNow: cLo,
        retracePct: Math.round(retrace * 100),
        confidence: state === 'CONFIRMED' ? (retrace <= 0.38 ? 82 : 74) : state === 'FAILED' ? 18 : 60,
        confirmedAt: consStart + 4,
        lines: [
          { pts: [{ i: poleStart, t: time[poleStart], p: close[poleStart] }, { i: consStart, t: time[consStart], p: close[consStart] }] },
          { pts: [{ i: consStart, t: time[consStart], p: cHi }, { i: cEnd, t: time[cEnd], p: lateHi }] },
          { pts: [{ i: consStart, t: time[consStart], p: cLo }, { i: cEnd, t: time[cEnd], p: lateLo }] },
        ],
      }));
      break;
    }
    if (out.length) break;
  }
  return out;
}

export function chartPatterns(barsIn, { left = 5, right = 5, lookback = 250, tolAtr = 0.6, depthAtr = 1.5 } = {}) {
  const bars = toF64Bars(barsIn), { high, low, close, time } = bars, n = close.length;
  const a = last(atrLib(bars, 14));
  if (!fin(a) || a <= 0) return { available: false, reason: 'not enough bars for ATR(14)', patterns: [] };
  const pv = pivots(bars, left, right).filter((p) => p.i >= n - lookback);
  const out = [];
  const px = close[n - 1];

  // 1. Double Top / Double Bottom (+ Adam & Eve distinction: sharp V-spike vs wide rounded U)
  for (const kind of ['high', 'low']) {
    const ps = pv.filter((p) => p.kind === kind);
    for (let k = 1; k < ps.length; k++) {
      const p1 = ps[k - 1], p2 = ps[k];
      if (Math.abs(p1.price - p2.price) > tolAtr * a || p2.i - p1.i < 5) continue;
      const between = pv.filter((p) => p.kind !== kind && p.i > p1.i && p.i < p2.i);
      if (!between.length) continue;
      const neck = kind === 'high'
        ? between.reduce((m, p) => (p.price < m.price ? p : m))
        : between.reduce((m, p) => (p.price > m.price ? p : m));
      const depth = kind === 'high' ? Math.min(p1.price, p2.price) - neck.price : neck.price - Math.max(p1.price, p2.price);
      if (depth < depthAtr * a) continue;
      // Sharpness heuristic for Adam & Eve: count bars within 0.35*ATR of peak/trough
      const nearCnt = (idx, prc) => {
        let c = 0;
        for (let j = Math.max(0, idx - 3); j <= Math.min(n - 1, idx + 3); j++) {
          const ref = kind === 'high' ? high[j] : low[j];
          if (Math.abs(ref - prc) <= a * 0.35) c++;
        }
        return c;
      };
      const isAdamEve = nearCnt(p1.i, p1.price) <= 2 && nearCnt(p2.i, p2.price) >= 4;
      const isBull = kind === 'low';
      const ev = evalBreakState({ close, n, startIdx: p2.confirmedAt, level: neck.price, isBull, atrVal: a });
      const baseType = kind === 'high' ? 'double top' : 'double bottom';
      const type = isAdamEve ? `adam & eve ${baseType}` : baseType;
      const sl = kind === 'high' ? Math.max(p1.price, p2.price) + a * 0.35 : Math.min(p1.price, p2.price) - a * 0.35;
      const targetPrice = isBull ? neck.price + depth : neck.price - depth;
      out.push(attachPatternMeta({
        type,
        state: ev.state,
        status: ev.status,
        p1, p2,
        neckline: neck.price,
        breakoutLevel: neck.price,
        invalidationSl: sl,
        targetPrice,
        height: depth,
        depthAtr: depth / a,
        brokeAt: ev.brokeAt,
        brokeTime: ev.brokeAt >= 0 ? time[ev.brokeAt] : null,
        confirmedAt: p2.confirmedAt,
        confidence: ev.state === 'RETEST' ? 84 : ev.state === 'CONFIRMED' ? (isAdamEve ? 82 : 76) : ev.state === 'FAILED' ? 22 : 52,
      }));
    }
  }

  // 2. Triple Top / Triple Bottom (3 consecutive same-kind pivots within tolAtr)
  for (const kind of ['high', 'low']) {
    const ps = pv.filter((p) => p.kind === kind);
    for (let k = 2; k < ps.length; k++) {
      const [p1, p2, p3] = [ps[k - 2], ps[k - 1], ps[k]];
      const hi = Math.max(p1.price, p2.price, p3.price), lo = Math.min(p1.price, p2.price, p3.price);
      if (hi - lo > tolAtr * 1.2 * a || p2.i - p1.i < 5 || p3.i - p2.i < 5) continue;
      const b1 = pv.filter((p) => p.kind !== kind && p.i > p1.i && p.i < p2.i);
      const b2 = pv.filter((p) => p.kind !== kind && p.i > p2.i && p.i < p3.i);
      if (!b1.length || !b2.length) continue;
      const neck = kind === 'high'
        ? Math.min(...b1.map((x) => x.price), ...b2.map((x) => x.price))
        : Math.max(...b1.map((x) => x.price), ...b2.map((x) => x.price));
      const depth = kind === 'high' ? lo - neck : neck - hi;
      if (depth < depthAtr * a) continue;
      const isBull = kind === 'low';
      const ev = evalBreakState({ close, n, startIdx: p3.confirmedAt, level: neck, isBull, atrVal: a });
      const sl = kind === 'high' ? hi + a * 0.35 : lo - a * 0.35;
      out.push(attachPatternMeta({
        type: kind === 'high' ? 'triple top' : 'triple bottom',
        state: ev.state,
        status: ev.status,
        p1, p2, p3,
        neckline: neck,
        breakoutLevel: neck,
        invalidationSl: sl,
        targetPrice: isBull ? neck + depth : neck - depth,
        height: depth,
        depthAtr: depth / a,
        brokeAt: ev.brokeAt,
        brokeTime: ev.brokeAt >= 0 ? time[ev.brokeAt] : null,
        confirmedAt: p3.confirmedAt,
        confidence: ev.state === 'RETEST' ? 86 : ev.state === 'CONFIRMED' ? 80 : ev.state === 'FAILED' ? 20 : 56,
      }));
    }
  }

  // 3. Head & Shoulders / Inverse Head & Shoulders (sloped or flat neckline + measured move)
  for (const kind of ['high', 'low']) {
    const ps = pv.filter((p) => p.kind === kind);
    for (let k = 2; k < ps.length; k++) {
      const [ls, hd, rs] = [ps[k - 2], ps[k - 1], ps[k]];
      if (hd.i - ls.i < 5 || rs.i - hd.i < 5) continue;
      const isTop = kind === 'high';
      const headLeads = isTop
        ? (hd.price > ls.price + a * 0.5 && hd.price > rs.price + a * 0.5)
        : (hd.price < ls.price - a * 0.5 && hd.price < rs.price - a * 0.5);
      if (!headLeads) continue;
      if (Math.abs(ls.price - rs.price) > a * 1.4) continue;
      const t1s = pv.filter((p) => p.kind !== kind && p.i > ls.i && p.i < hd.i);
      const t2s = pv.filter((p) => p.kind !== kind && p.i > hd.i && p.i < rs.i);
      if (!t1s.length || !t2s.length) continue;
      const n1 = isTop ? t1s.reduce((m, p) => (p.price < m.price ? p : m)) : t1s.reduce((m, p) => (p.price > m.price ? p : m));
      const n2 = isTop ? t2s.reduce((m, p) => (p.price < m.price ? p : m)) : t2s.reduce((m, p) => (p.price > m.price ? p : m));
      if (n2.i <= n1.i) continue;
      const neckSlope = (n2.price - n1.price) / (n2.i - n1.i);
      const rawNeckAt = (idx) => n1.price + neckSlope * (idx - n1.i);
      const rawHeight = Math.abs(hd.price - rawNeckAt(hd.i));
      if (rawHeight < depthAtr * a) continue;
      // Guard against runaway sloped-neckline extrapolation pushing target behind current price
      const maxNeckDrift = Math.max(rawHeight * 0.65, a * 2.5);
      const rawNeckNow = rawNeckAt(n - 1);
      const neckDrift = Math.max(-maxNeckDrift, Math.min(maxNeckDrift, rawNeckNow - n2.price));
      const neckNow = n2.price + neckDrift;
      const neckAt = (idx) => {
        const d = Math.max(-maxNeckDrift, Math.min(maxNeckDrift, rawNeckAt(idx) - n2.price));
        return n2.price + d;
      };
      const height = Math.abs(hd.price - neckAt(hd.i));
      if (height < depthAtr * a) continue;
      const isBull = !isTop;
      const targetPrice = isBull ? neckNow + height : neckNow - height;
      const ev = evalBreakState({ close, n, startIdx: rs.confirmedAt, level: neckNow, isBull, atrVal: a });
      const targetExhausted = isBull ? targetPrice <= px + a * 0.15 : targetPrice >= px - a * 0.15;
      // Refine live break vs neckline slope + block exhausted/inverted measured-move targets
      const liveBroke = isBull ? px > neckNow : px < neckNow;
      const state = targetExhausted
        ? 'FAILED'
        : ev.state === 'FAILED' ? 'FAILED' : (ev.brokeAt >= 0 && !liveBroke) ? 'FAILED' : ev.state;
      const sl = isTop ? rs.price + a * 0.35 : rs.price - a * 0.35;
      out.push(attachPatternMeta({
        type: isTop ? 'head and shoulders' : 'inverse head and shoulders',
        state,
        status: targetExhausted
          ? `target exhausted / invalid vs px (${targetPrice.toFixed(targetPrice < 10 ? 5 : 2)})`
          : state === 'RETEST' ? `retesting neckline @ ${neckNow.toFixed(neckNow < 10 ? 5 : 2)}`
            : state === 'CONFIRMED' ? (isBull ? 'confirmed break above neckline' : 'confirmed break below neckline')
              : state === 'FAILED' ? 'FAILED neckline break'
                : 'forming (neckline intact)',
        p1: ls, head: hd, p2: rs,
        neckline: neckNow,
        breakoutLevel: neckNow,
        invalidationSl: sl,
        targetPrice,
        height,
        depthAtr: height / a,
        brokeAt: ev.brokeAt,
        brokeTime: ev.brokeAt >= 0 ? time[ev.brokeAt] : null,
        confirmedAt: rs.confirmedAt,
        confidence: targetExhausted ? 15 : state === 'RETEST' ? 88 : state === 'CONFIRMED' ? 84 : state === 'FAILED' ? 18 : 58,
        lines: [{ pts: [{ i: n1.i, t: time[n1.i], p: n1.price }, { i: n - 1, t: time[n - 1], p: neckNow }] }],
      }));
    }
  }

  // 4. Cup & Handle / Inverse Cup & Handle (U-base + shallow handle pullback)
  if (n >= 45) {
    for (const isInv of [false, true]) {
      const look = Math.min(n - 10, 90);
      const start = n - look;
      // Handle window = last 6..16 bars
      const hLen = 10;
      const rimEnd = n - hLen;
      if (rimEnd - start < 24) continue;
      let cupExt = isInv ? -Infinity : Infinity;
      let cupExtI = start;
      let leftRim = isInv ? Infinity : -Infinity, leftRimI = start;
      let rightRim = isInv ? Infinity : -Infinity, rightRimI = rimEnd;
      const seg1End = start + Math.floor((rimEnd - start) * 0.25);
      const seg2Start = start + Math.floor((rimEnd - start) * 0.75);
      for (let i = start; i <= seg1End; i++) {
        if (isInv ? low[i] < leftRim : high[i] > leftRim) { leftRim = isInv ? low[i] : high[i]; leftRimI = i; }
      }
      for (let i = seg2Start; i <= rimEnd; i++) {
        if (isInv ? low[i] < rightRim : high[i] > rightRim) { rightRim = isInv ? low[i] : high[i]; rightRimI = i; }
      }
      for (let i = seg1End; i <= seg2Start; i++) {
        if (isInv ? high[i] > cupExt : low[i] < cupExt) { cupExt = isInv ? high[i] : low[i]; cupExtI = i; }
      }
      const rimAvg = (leftRim + rightRim) / 2;
      const depth = Math.abs(rimAvg - cupExt);
      if (Math.abs(leftRim - rightRim) <= a * 1.1 && depth >= a * 2.8 && cupExtI > leftRimI + 4 && rightRimI > cupExtI + 4) {
        let hHi = -Infinity, hLo = Infinity;
        for (let i = rimEnd; i < n - 1; i++) { if (high[i] > hHi) hHi = high[i]; if (low[i] < hLo) hLo = low[i]; }
        const hRet = isInv ? (hHi - rimAvg) / depth : (rimAvg - hLo) / depth;
        if (hRet >= 0.05 && hRet <= 0.42) {
          const isBull = !isInv;
          const broke = isBull ? px > Math.max(leftRim, rightRim) : px < Math.min(leftRim, rightRim);
          const trig = isBull ? Math.max(leftRim, rightRim) : Math.min(leftRim, rightRim);
          out.push(attachPatternMeta({
            type: isInv ? 'inverse cup and handle' : 'cup and handle',
            state: broke ? 'CONFIRMED' : 'FORMING',
            status: broke ? `confirmed break ${isBull ? 'above' : 'below'} rim` : `handle forming (${(hRet * 100).toFixed(0)}% cup depth)`,
            neckline: trig,
            breakoutLevel: trig,
            invalidationSl: isBull ? hLo - a * 0.35 : hHi + a * 0.35,
            targetPrice: isBull ? trig + depth : trig - depth,
            height: depth,
            confirmedAt: rimEnd,
            confidence: broke ? 80 : 54,
            lines: [{ pts: [{ i: leftRimI, t: time[leftRimI], p: leftRim }, { i: rightRimI, t: time[rightRimI], p: rightRim }] }],
          }));
        }
      }
    }
  }

  // 5. Triangles, Rising/Falling Wedges, Rectangles, Ascending/Descending Channels & Broadening Wedges
  const hs = pv.filter((p) => p.kind === 'high').slice(-3), ls = pv.filter((p) => p.kind === 'low').slice(-3);
  if (hs.length === 3 && ls.length === 3) {
    const fit = (ps) => {
      const xs = ps.map((p) => p.i), ys = ps.map((p) => p.price), m = 3;
      const mx = xs.reduce((s, x) => s + x, 0) / m, my = ys.reduce((s, x) => s + x, 0) / m;
      let num = 0, den = 0;
      for (let k = 0; k < m; k++) { num += (xs[k] - mx) * (ys[k] - my); den += (xs[k] - mx) ** 2; }
      const slope = den ? num / den : 0;
      return { slope, at: (i) => my + slope * (i - mx) };
    };
    const H = fit(hs), Lw = fit(ls);
    const start = Math.min(hs[0].i, ls[0].i), end = n - 1, span = Math.max(1, end - start);
    const flat = (s) => Math.abs(s * span) < 0.75 * a;
    const wStart = H.at(start) - Lw.at(start), wEnd = H.at(end) - Lw.at(end);
    const parallel = Math.abs((H.slope - Lw.slope) * span) < 0.85 * a;
    const converging = wEnd > 0 && wEnd < wStart * 0.85;
    const diverging = wStart > 0 && wEnd > wStart * 1.25;
    let type = null;
    if (converging) {
      if (flat(H.slope) && Lw.slope > 0 && !flat(Lw.slope)) type = 'ascending triangle';
      else if (flat(Lw.slope) && H.slope < 0 && !flat(H.slope)) type = 'descending triangle';
      else if (H.slope < 0 && Lw.slope > 0 && !flat(H.slope) && !flat(Lw.slope)) type = 'symmetrical triangle';
      else if (H.slope > 0 && Lw.slope > 0 && Lw.slope > H.slope) type = 'rising wedge';
      else if (H.slope < 0 && Lw.slope < 0 && H.slope < Lw.slope) type = 'falling wedge';
    } else if (parallel && wEnd > a * 1.1) {
      if (flat(H.slope) && flat(Lw.slope)) type = 'rectangle range';
      else if (H.slope > 0 && Lw.slope > 0) type = 'ascending channel';
      else if (H.slope < 0 && Lw.slope < 0) type = 'descending channel';
    } else if (diverging && H.slope > 0 && Lw.slope < 0) {
      type = 'broadening wedge';
    }
    if (type) {
      const upper = H.at(end), lower = Lw.at(end);
      const height = Math.max(a, Math.abs(wStart));
      const specBias = PATTERN_SPECS[type]?.bias || 'neutral';
      const brokeUp = px > upper + a * 0.05;
      const brokeDn = px < lower - a * 0.05;
      let state = 'FORMING', status = `price inside ${type}`, bias = specBias, trig = specBias === 'bear' ? lower : upper;
      let tp = specBias === 'bear' ? lower - height : upper + height;
      let sl = specBias === 'bear' ? upper + a * 0.35 : lower - a * 0.35;
      if (brokeUp) {
        state = 'CONFIRMED'; bias = 'bull'; trig = upper; tp = upper + height; sl = lower - a * 0.35;
        status = 'closed above the upper line';
      } else if (brokeDn) {
        state = 'CONFIRMED'; bias = 'bear'; trig = lower; tp = lower - height; sl = upper + a * 0.35;
        status = 'closed below the lower line';
      } else if (Math.abs(px - upper) <= a * 0.4 && specBias === 'bear') {
        status = 'testing upper resistance line';
      } else if (Math.abs(px - lower) <= a * 0.4 && specBias === 'bull') {
        status = 'testing lower support line';
      }
      out.push(attachPatternMeta({
        type, bias, state, status,
        highs: hs, lows: ls,
        upperNow: upper, lowerNow: lower,
        upperSlope: H.slope, lowerSlope: Lw.slope,
        breakoutLevel: trig,
        invalidationSl: sl,
        targetPrice: tp,
        height,
        confirmedAt: Math.max(hs[2].confirmedAt, ls[2].confirmedAt),
        confidence: state === 'CONFIRMED' ? (type === 'broadening wedge' ? 60 : 78) : 52,
        lines: [
          { pts: [{ i: start, t: time[start], p: H.at(start) }, { i: end, t: time[end], p: upper }] },
          { pts: [{ i: start, t: time[start], p: Lw.at(start) }, { i: end, t: time[end], p: lower }] },
        ],
      }));
    }
  }

  // 6. Bull/Bear Flags & Pennants
  out.push(...detectFlagsAndPennants(bars, a, n));

  // 7. Harmonic XABCD / AB=CD Patterns (verified HowToTrade Fib ratio specs)
  out.push(...detectHarmonics(pv, close, time, a, n));

  // Rank active patterns: CONFIRMED / RETEST / PRZ first, fresh (<45 bars since break), then confidence, then recency
  const stateRank = (p) => {
    const stale = p.brokeAt >= 0 && (n - 1 - p.brokeAt) > 45;
    if (stale) return 1;
    if (p.state === 'RETEST') return 5;
    if (p.state === 'CONFIRMED') return 4;
    if (p.state === 'PRZ') return 4;
    if (p.state === 'FORMING') return 2;
    return 0; // FAILED
  };
  const filtered = out.filter((p) => !(p.state === 'FAILED' && p.brokeAt >= 0 && (n - 1 - p.brokeAt) > 20));
  filtered.sort((x, y) => (stateRank(y) - stateRank(x)) || ((y.confidence || 0) - (x.confidence || 0)) || (y.confirmedAt - x.confirmedAt));

  return { available: true, atr: a, patterns: filtered.slice(0, 12) };
}

// ------------------------------------------------------------------ trendlines

/**
 * Trendlines through >= minTouches confirmed pivots. Support lines use pivot lows, resistance lines pivot highs.
 * A line is kept only if no close from its first pivot to the last bar is beyond it by more than the tolerance.
 */
export function trendlines(barsIn, { left = 3, right = 3, maxPivots = 14, tolAtr = 0.3, minTouches = 3, perSide = 3 } = {}) {
  const bars = toF64Bars(barsIn), { close, time } = bars, n = close.length;
  const a = last(atrLib(bars, 14));
  if (!fin(a) || a <= 0) return { available: false, reason: 'not enough bars for ATR(14)', lines: [] };
  const tol = tolAtr * a;
  const pv = pivots(bars, left, right);
  const lines = [];
  for (const kind of ['low', 'high']) {
    const ps = pv.filter((p) => p.kind === kind).slice(-maxPivots);
    const found = [];
    for (let x = 0; x < ps.length; x++) for (let y = x + 1; y < ps.length; y++) {
      const A = ps[x], Bp = ps[y];
      const slope = (Bp.price - A.price) / (Bp.i - A.i);
      const at = (i) => A.price + slope * (i - A.i);
      const touches = ps.filter((p) => p.i >= A.i && Math.abs(p.price - at(p.i)) <= tol);
      if (touches.length < minTouches) continue;
      let ok = true;
      for (let i = A.i; i < n && ok; i++) if (kind === 'low' ? close[i] < at(i) - tol : close[i] > at(i) + tol) ok = false;
      if (!ok) continue;
      const lastTouch = touches[touches.length - 1];
      found.push({ kind: kind === 'low' ? 'support' : 'resistance', slope, touches: touches.length, touchIdx: touches.map((p) => p.i), first: A.i, lastTouch: lastTouch.i, nowPrice: at(n - 1), distancePct: ((at(n - 1) - close[n - 1]) / close[n - 1]) * 100,
        pts: [{ t: time[A.i], p: A.price }, { t: time[lastTouch.i], p: at(lastTouch.i) }], score: touches.length * 1000 + lastTouch.i });
    }
    found.sort((p, q) => q.score - p.score);
    const keep = [];
    for (const f of found) {
      if (keep.some((k) => Math.abs(k.nowPrice - f.nowPrice) < tol && Math.abs(k.slope - f.slope) * (n - f.first) < tol)) continue;
      keep.push(f);
      if (keep.length >= perSide) break;
    }
    lines.push(...keep);
  }
  return { available: true, lines, tolerance: tol };
}

// ------------------------------------------------------------------ indicator explanations (README table)

export function parseIndicatorReadme(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    if (!line.startsWith('|') || line.startsWith('|---') || line.startsWith('| id')) continue;
    const cells = line.split('|').slice(1, -1).map((s) => s.trim());
    if (cells.length >= 4) rows.push({ id: cells[0], name: cells[1], formula: cells[2], repaint: cells[3] });
  }
  return rows;
}

export function findIndicators(rows, question) {
  const q = ` ${String(question).toLowerCase().replace(/[^a-z0-9%+\- ]/g, ' ')} `;
  return rows.filter((r) => q.includes(` ${r.id.toLowerCase()} `) || q.includes(r.name.toLowerCase()) || r.name.toLowerCase().split(/[ /()]+/).filter((w) => w.length > 4).some((w) => q.includes(` ${w} `)));
}

// ------------------------------------------------------------------ question routing

export const ANALYZERS = {
  trend: { label: 'Trend', words: ['trend', 'direction', 'bullish', 'bearish', 'uptrend', 'downtrend', 'ema'] },
  sr: { label: 'Support and resistance', words: ['support', 'resistance', 'level', 'levels', 'poc', 'demand', 'supply'] },
  divergence: { label: 'RSI divergence', words: ['divergence', 'diverge', 'diverging'] },
  breakout: { label: 'Breakout candidates', words: ['breakout', 'break out', 'breaking', 'breakdown', 'range break'] },
  structure: { label: 'Market structure', words: ['structure', 'bos', 'choch', 'break of structure', 'change of character', 'swing'] },
  mtf: { label: 'Multi-timeframe', words: ['timeframe', 'time frame', 'multi', 'mtf', 'higher tf', 'daily', 'hourly', 'weekly'] },
  explain: { label: 'Indicator explanation', words: ['what is', 'explain', 'meaning', 'how does', 'how is', 'formula', 'calculated'] },
  analogues: { label: 'Historical pattern matching', words: ['similar', 'analog', 'analogue', 'historical', 'history', 'happened before', 'pattern match', 'past'] },
  rr: { label: 'Risk / reward', words: ['risk', 'reward', 'r:r', 'rr', 'r multiple', 'stop loss', 'position size'] },
  patterns: { label: 'Chart patterns', words: ['double top', 'double bottom', 'triangle', 'chart pattern', 'patterns', 'pattern'] },
  trendlines: { label: 'Trendlines', words: ['trendline', 'trend line', 'trendlines', 'trend lines'] },
};

/** Keyword router: question -> analyzer keys (ordered by first match position). Defaults to trend + levels. */
export function routeQuestion(question) {
  const q = ` ${String(question || '').toLowerCase()} `;
  const hits = [];
  for (const [k, a] of Object.entries(ANALYZERS)) {
    let pos = Infinity;
    for (const w of a.words) { const p = q.indexOf(w.includes(' ') ? w : ` ${w}`); if (p >= 0 && p < pos) pos = p; }
    if (pos < Infinity) hits.push([pos, k]);
  }
  if (hits.some(([, k]) => k === 'trendlines')) for (let i = hits.length - 1; i >= 0; i--) if (hits[i][1] === 'trend') hits.splice(i, 1);
  if (hits.some(([, k]) => k === 'analogues' || k === 'patterns')) for (let i = hits.length - 1; i >= 0; i--) if (hits[i][1] === 'patterns' && hits.some(([, k]) => k === 'analogues') && /pattern match/.test(q)) hits.splice(i, 1);
  hits.sort((x, y) => x[0] - y[0]);
  return hits.length ? [...new Set(hits.map(([, k]) => k))] : ['trend', 'sr'];
}

export { nanArray };
