// Single Source of Truth for InvestMant Trading Rules, Thresholds, Closed-Candle Slicing,
// MTF/Overview Alignment, and LIVE Execution Gating.
// Pure ESM (zero DOM, zero Node builtins) — shared by Chart AI (ai.js), deepScanner.js,
// Local Demo (demoEngine.js), 24x7 Cloudflare Worker (quantEngine.js / worker.js),
// and Multi-Account MT5 Hub (autoExec.mjs via quantBundle.mjs).

export const ALIGNED_ENGINE_VERSION = 'QUANT_FULL_V37_PROVEN_1H';

/**
 * Timeframes cleared for automated live execution based on 18,000+ bar zero-bias backtest:
 *   1H+: WR 49.0%, +60.5R, PF 2.48 (6/7 pairs profitable, H1 & H2 OOS positive)
 *   15m/5m: WR 25.0%, -15.0R, PF 0.58 (watch-only — blocked from auto-entry)
 */
export function isAutoExecTf(tf = '1H') {
  return /^(1H|1h|2H|2h|4H|4h|6H|12H|1D|D|1W|W)$/.test(String(tf || '').trim());
}

/**
 * V37 Backtest-Proven 1H+ Trend-Continuation Gate (18,000+ bar zero-bias out-of-sample validated):
 *   Requires:
 *     1) Auto-exec timeframe (1H+)
 *     2) Strict HTF (1D) alignment (BULL for LONG, BEAR for SHORT — no MISSING/NEUTRAL)
 *     3) MTF/Sentiment alignment (no conflicts)
 *     4) Multi-EMA (20/50/200) aligned
 *     5) MACD histogram expanding in trade direction
 *     6) No opposing candle trigger
 *     7) Healthy RSI(14) zone (LONG 40-66, SHORT 34-60 — no chasing extremes)
 *     8) Directional score edge |score - 50| >= 12 (>=62 BUY / <=38 SELL)
 *     9) Safety blocks: LOW news, costPct <= maxCostPct, SL/ATR <= 2.8, no SMT/pattern conflict
 *   Intentionally does NOT require late ICT Sweep / ADX>=25 / chk>=5 (those reduced expectancy in backtest).
 */
export function evaluateTrendEdgeV37({
  side = 'LONG',
  tf = '1H',
  score = 50,
  htfBias = '',
  mtfAlign = null,
  fivePillar = null,
  macdMomentum = '',
  candleOpposes = false,
  rsi14 = null,
  newsRisk = 'LOW',
  costPctOfRisk = 0,
  maxCostPct = 18,
  smtBias = '',
  slAtrMult = null,
  patternOpposes = false,
} = {}) {
  const isLong = String(side || 'LONG').toUpperCase() === 'LONG';
  const want = isLong ? 'bull' : 'bear';
  const opp = isLong ? 'bear' : 'bull';
  if (!isAutoExecTf(tf)) {
    return { ok: false, reason: `LTF watch-only (${tf}) — V37 auto-trades 1H+` };
  }
  const htf = String(htfBias || '').toUpperCase();
  const htfOk = (isLong && htf === 'BULL') || (!isLong && htf === 'BEAR');
  if (!htfOk) {
    return { ok: false, reason: `HTF must strictly match ${side} (got ${htf || 'MISSING'})` };
  }
  if (!mtfAlign?.aligned) {
    return { ok: false, reason: `MTF conflict: ${(mtfAlign?.conflicts || [])[0] || 'unaligned'}` };
  }
  const emaSt = fivePillar?.pillars?.find((p) => p.key === 'EMA')?.status || '';
  if (emaSt !== 'ALIGNED') {
    return { ok: false, reason: `Multi-EMA not aligned (${emaSt || 'N/A'})` };
  }
  const mm = String(macdMomentum || '').toLowerCase();
  const macdOk = isLong ? mm === 'expanding_bull' : mm === 'expanding_bear';
  if (!macdOk) {
    return { ok: false, reason: `MACD not expanding ${want} (${mm || 'n/a'})` };
  }
  if (candleOpposes) {
    return { ok: false, reason: 'Opposing candle trigger' };
  }
  if (patternOpposes) {
    return { ok: false, reason: 'Opposing confirmed/retest chart pattern' };
  }
  if (smtBias === opp) {
    return { ok: false, reason: `SMT conflict (${smtBias} opposes ${side})` };
  }
  if (Number.isFinite(Number(rsi14)) && rsi14 !== null) {
    const r = Number(rsi14);
    const rsiOk = isLong ? (r > 40 && r < 66) : (r > 34 && r < 60);
    if (!rsiOk) {
      return { ok: false, reason: `RSI ${r.toFixed(1)} outside healthy ${isLong ? '40-66' : '34-60'} zone` };
    }
  }
  const sc = Number(score);
  if (!Number.isFinite(sc) || Math.abs(sc - 50) < 12) {
    return { ok: false, reason: `Score ${sc}/100 needs >=62 BUY or <=38 SELL` };
  }
  if (String(newsRisk || 'LOW').toUpperCase() !== 'LOW') {
    return { ok: false, reason: `Requires LOW news (got ${newsRisk})` };
  }
  if (Number(costPctOfRisk) > Number(maxCostPct || 18)) {
    return { ok: false, reason: `Cost ${Number(costPctOfRisk).toFixed(1)}% > ${maxCostPct}% cap` };
  }
  if (slAtrMult != null && Number.isFinite(Number(slAtrMult)) && Number(slAtrMult) > 2.8) {
    return { ok: false, reason: `SL too wide (${Number(slAtrMult).toFixed(2)}x ATR > 2.8x)` };
  }
  return { ok: true, reason: `V37 1H+ edge: HTF ${htf} + EMA + MACD ${mm} + RSI ${rsi14 != null ? Number(rsi14).toFixed(0) : 'n/a'}` };
}

export const ALIGNED_DEFAULTS = Object.freeze({
  strictChartAi: true,
  minScoreBuy: 66,
  maxScoreSell: 34,
  minChecklist: 5,
  maxCostPctOfRisk: 18,
  maxCostPct5m: 12,
  minAdxArm: 20,
  minAdxLive: 25,
  maxChaseRiskFrac: 0.35,
  maxChaseAtrMult: 0.5,
  minSlAtrMult: 1.15,
  maxSlAtrMult: 2.8,
  maxSlAtrMultFast: 2.5,
  maxRsiBuyLive: 67,
  minRsiSellLive: 33,
  maxOpenPerSymbol: 1,
  reentryCooldownMin: 60,
  dailyLossCapPct: 1.0,
  riskPct: 0.15,
  minRiskUsd: 100.0,
  maxRiskUsd: 200.0,
  requireLowNewsForLive: true,
});

/**
 * Strip the unclosed live forming bar (index n - 1) so structural/SMC/trend/pattern/MTF
 * rules evaluate strictly on CLOSED candles (prevents live-bar repainting).
 */
export function sliceClosedBars(bars, minKeep = 30) {
  const n = bars?.close?.length || 0;
  if (!bars || n <= minKeep) return bars;
  const end = n - 1;
  const cut = (arr) => (arr && typeof arr.subarray === 'function' ? arr.subarray(0, end) : Array.isArray(arr) ? arr.slice(0, end) : arr);
  return {
    time: cut(bars.time),
    open: cut(bars.open),
    high: cut(bars.high),
    low: cut(bars.low),
    close: cut(bars.close),
    volume: cut(bars.volume),
  };
}

export function getHtfForTf(tf = '1H') {
  const t = String(tf || '1H');
  if (t === '1m' || t === '3m' || t === '5m' || t === '15m' || t === '30m') return '1H';
  if (t === '1H' || t === '1h' || t === '2H' || t === '4H' || t === '4h') return '1D';
  if (t === '1D' || t === 'D') return '1W';
  return null;
}

/**
 * Enforce realistic intraday minimum SL distance (avoids 2–3 pip noise stops & fake 60% cost drag)
 * and minimum TP1/TP2 reward-to-risk ratios across Chart AI, Demo, Worker, and MT5 Hub.
 */
export function enforceMinSlPlan({ pair = null, tf = '1H', side = 'LONG', entry, sl, tp1, tp2, atr = 0 }) {
  const e = Number(entry);
  let s = Number(sl);
  if (!(e > 0) || !(s > 0)) return { entry: e, sl: s, tp1: Number(tp1), tp2: Number(tp2), widened: false };
  const sym = String(pair?.label || pair?.symbol || pair?.key || pair || '').toUpperCase();
  const group = String(pair?.group || '').toLowerCase();
  const isLong = String(side || 'LONG').toUpperCase() === 'LONG';
  const isJpy = /JPY/.test(sym);
  const isGold = /XAU|GOLD/.test(sym);
  const isSilver = /XAG|SILVER/.test(sym);
  const isFx = group === 'forex' || sym.startsWith('MT5:') || isJpy || /^(EUR|GBP|AUD|NZD|USD|CAD|CHF){2}/.test(sym.replace(/^[A-Z]+:/, ''));

  const is5m = tf === '1m' || tf === '3m' || tf === '5m';
  const is15m = tf === '10m' || tf === '15m' || tf === '30m';
  let minFloor = 0;
  let atrMult = is5m ? 1.6 : is15m ? 1.5 : 1.4;
  if (isGold) minFloor = is5m ? 4.5 : is15m ? 6.0 : 10.0;
  else if (isSilver) minFloor = is5m ? 0.12 : is15m ? 0.16 : 0.25;
  else if (isJpy) minFloor = is5m ? 0.08 : is15m ? 0.10 : 0.15;
  else if (isFx) minFloor = is5m ? 0.0008 : is15m ? 0.0010 : 0.0014;
  else minFloor = e * (is5m ? 0.0025 : is15m ? 0.0035 : 0.005);

  const rawRisk = Math.abs(e - s);
  const atrFloor = Number(atr) > 0 ? Number(atr) * atrMult : 0;
  const targetRisk = Math.max(rawRisk, minFloor, atrFloor);
  const widened = targetRisk > rawRisk + 1e-9;

  const fmtPx = (v) => {
    const dec = e < 10 ? 5 : isJpy ? 3 : 2;
    return Number(Math.max(e * 0.0001, v).toFixed(dec));
  };

  s = fmtPx(isLong ? e - targetRisk : e + targetRisk);
  const riskDist = Math.max(1e-9, Math.abs(e - s));

  const rawTp1 = Number(tp1);
  const minTp1Dist = riskDist * 1.5;
  const tp1DistOk = Number.isFinite(rawTp1) && (isLong ? (rawTp1 - e) >= minTp1Dist : (e - rawTp1) >= minTp1Dist);
  const nextTp1 = fmtPx(tp1DistOk ? rawTp1 : (isLong ? e + minTp1Dist : e - minTp1Dist));

  const rawTp2 = Number(tp2);
  const minTp2 = isLong ? nextTp1 + riskDist * 1.0 : nextTp1 - riskDist * 1.0;
  const nextTp2 = fmtPx(
    isLong
      ? Math.max(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : e + riskDist * 2.5, minTp2)
      : Math.min(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : e - riskDist * 2.5, minTp2)
  );

  return { entry: fmtPx(e), sl: s, tp1: nextTp1, tp2: nextTp2, riskDist, widened };
}

export function getAlignedThresholds(settings = {}, tf = '1H') {
  const strictChartAi = settings?.strictChartAi !== false;
  const maxCostPctOfRisk = Math.max(8, Math.min(35, Number(settings?.maxCostPctOfRisk) || ALIGNED_DEFAULTS.maxCostPctOfRisk));
  const isFastTf = tf === '1m' || tf === '3m' || tf === '5m';
  const maxCostPct5m = Math.min(ALIGNED_DEFAULTS.maxCostPct5m, maxCostPctOfRisk);
  return {
    strictChartAi,
    minScoreBuy: strictChartAi
      ? Math.max(ALIGNED_DEFAULTS.minScoreBuy, Number(settings?.minScoreBuy) || ALIGNED_DEFAULTS.minScoreBuy)
      : Math.max(55, Number(settings?.minScoreBuy) || 62),
    maxScoreSell: strictChartAi
      ? Math.min(ALIGNED_DEFAULTS.maxScoreSell, Number(settings?.maxScoreSell) || ALIGNED_DEFAULTS.maxScoreSell)
      : Math.min(45, Number(settings?.maxScoreSell) || 38),
    minChecklist: strictChartAi
      ? Math.max(5, Number(settings?.minChecklist) || ALIGNED_DEFAULTS.minChecklist)
      : Math.max(4, Number(settings?.minChecklist) || 4),
    maxCostPctOfRisk,
    maxCostPct5m,
    maxCostPctForTf: isFastTf ? maxCostPct5m : maxCostPctOfRisk,
    maxOpenPerSymbol: Math.max(1, Math.min(2, Number(settings?.maxOpenPerSymbol ?? ALIGNED_DEFAULTS.maxOpenPerSymbol))),
    reentryCooldownMin: Math.max(0, Math.min(240, Number(settings?.reentryCooldownMin ?? ALIGNED_DEFAULTS.reentryCooldownMin))),
    requireLowNewsForLive: ALIGNED_DEFAULTS.requireLowNewsForLive,
  };
}

/**
 * Shared Top-Down Alignment Gate: requires HTF agreement, no PA vs EMA+RSI conflict,
 * no opposing sentiment, and no opposing SMT divergence.
 */
export function checkMtfAlignment({ side, curReport = null, htfReport = null, sentiment = null, smt = null }) {
  const sideBias = String(side || '').toUpperCase() === 'SHORT' ? 'bear' : 'bull';
  const conflicts = [];
  if (!htfReport?.available) {
    conflicts.push('HTF bars missing (cannot verify HTF bias)');
  } else if (htfReport.pa?.bias && htfReport.pa.bias !== 'neutral' && htfReport.pa.bias !== sideBias) {
    conflicts.push(`HTF ${htfReport.pa.label} opposes ${side}`);
  } else if (htfReport.pa?.bias === 'neutral' && htfReport.emaRsi?.bias !== sideBias) {
    conflicts.push(`HTF NEUTRAL (not aligned with ${side})`);
  }
  if (htfReport?.available && htfReport.emaRsi?.bias && htfReport.emaRsi.bias !== 'neutral' && htfReport.emaRsi.bias !== sideBias) {
    conflicts.push(`HTF EMA+RSI ${htfReport.emaRsi.label} opposes ${side}`);
  }
  if (curReport?.matchStatus === 'CONFLICT') {
    conflicts.push(`PA (${curReport.pa.label}) vs EMA+RSI (${curReport.emaRsi.label}) conflict`);
  }
  if (sentiment?.bias && sentiment.bias !== 'neutral' && sentiment.bias !== sideBias) {
    conflicts.push(`Sentiment ${sentiment.label} (${sentiment.score}/100) opposes ${side}`);
  }
  if (smt?.available && smt?.bias && smt.bias !== 'neutral' && smt.bias !== sideBias) {
    conflicts.push(`SMT (${String(smt.bias).toUpperCase()}) opposes ${side}`);
  }
  return {
    curPa: curReport?.available ? curReport.pa.label : '—',
    curEmaRsi: curReport?.available ? curReport.emaRsi.label : '—',
    curMatch: curReport?.available ? curReport.matchStatus : 'MISSING',
    htfPa: htfReport?.available ? htfReport.pa.label : 'MISSING',
    htfEmaRsi: htfReport?.available ? htfReport.emaRsi.label : 'MISSING',
    sentimentScore: sentiment?.score ?? 50,
    sentimentLabel: sentiment?.label || 'Neutral',
    newsTone: sentiment?.newsTone || 'Neutral headlines',
    conflicts,
    aligned: conflicts.length === 0,
  };
}

/**
 * Rejects low-quality / contradictory / exhausted setups identified from live D1 trade post-mortems (V34+V35):
 * - "Range Chop (Wait Expansion)" / "No-Trade (Wait for Confirmation)" labels
 * - Low ADX chop (<20 ARM, <25 LIVE)
 * - Opposing entry candle or Doji/Indecision candle on LIVE
 * - Fading / opposing MACD momentum on LIVE (both V35 losses had COUNTER_MACD)
 * - RSI overextension chase (>=67 LONG / <=33 SHORT on LIVE — fixes USDJPY RSI 70 top buy)
 * - Opposing regular RSI divergence or opposing CONFIRMED/RETEST chart pattern
 * - Exhausted aligned pattern target (<0.5R room left — fixes USDJPY double bottom target already hit)
 * - Opposing latest liquidity sweep on 5m/15m LIVE (fixes USDJPY BSL Sweep x2 LONG trap)
 * - Off-Killzone 5m Forex LIVE (fixes EURUSD 5m Off-KZ dead-hour bleed)
 * - Tight stop loss (<1.15x ATR) OR oversized wide stop loss (>2.5x ATR on 5m/15m, >2.8x ATR on 1H+ — fixes EURUSD 4.37x & GBPUSD 5.25x!)
 */
export function checkSetupQuality({
  side = 'LONG',
  tradeType = '',
  adx = null,
  candleOpposes = false,
  smcDetail = null,
  slAtrMult = null,
  macdMomentum = '',
  rsi14 = null,
  entry = null,
  sl = null,
  tf = '1H',
  group = '',
  mode = 'LIVE',
} = {}) {
  const isLong = String(side || 'LONG').toUpperCase() === 'LONG';
  const isLive = mode === 'LIVE';
  const tt = String(tradeType || '');
  const tfStr = String(tf || '1H');
  const isFastTf = ['1m', '3m', '5m', '10m', '15m'].includes(tfStr);
  const isFast5m = ['1m', '3m', '5m'].includes(tfStr);
  const isFx = String(group || '').toLowerCase() === 'forex';

  if (/no-trade|range chop|wait expansion|wait for confirmation/i.test(tt)) {
    return { ok: false, reason: `Setup paused by regime label: ${tt}` };
  }
  const adxFloor = isLive ? ALIGNED_DEFAULTS.minAdxLive : ALIGNED_DEFAULTS.minAdxArm;
  if (Number.isFinite(adx) && adx !== null && adx < adxFloor) {
    return { ok: false, reason: `Chop filter: ADX ${Number(adx).toFixed(1)} < ${adxFloor} (${mode})` };
  }
  if (candleOpposes) {
    return { ok: false, reason: `Opposing entry candle (${smcDetail?.candle || 'counter-trend'})` };
  }
  if (isLive && smcDetail?.candle && /doji|indecision/i.test(String(smcDetail.candle))) {
    return { ok: false, reason: `Indecision candle (${smcDetail.candle}) — wait for directional close` };
  }
  if (isLive && macdMomentum) {
    const mm = String(macdMomentum).toLowerCase();
    const macdBad = (isLong && (mm.includes('fading') || mm.includes('bear')))
      || (!isLong && (mm.includes('fading') || mm.includes('bull')));
    if (macdBad) {
      return { ok: false, reason: `MACD momentum not aligned (${mm.replace('_', ' ')})` };
    }
  }
  if (isLive && Number.isFinite(rsi14) && rsi14 !== null) {
    if (isLong && rsi14 >= ALIGNED_DEFAULTS.maxRsiBuyLive) {
      return { ok: false, reason: `RSI chase blocked: ${Number(rsi14).toFixed(0)} >= ${ALIGNED_DEFAULTS.maxRsiBuyLive} (LONG)` };
    }
    if (!isLong && rsi14 <= ALIGNED_DEFAULTS.minRsiSellLive) {
      return { ok: false, reason: `RSI chase blocked: ${Number(rsi14).toFixed(0)} <= ${ALIGNED_DEFAULTS.minRsiSellLive} (SHORT)` };
    }
  }
  if (smcDetail) {
    const rDiv = String(smcDetail.rsiDiv || '').toLowerCase();
    if (isLong && rDiv.includes('bearish') && rDiv.includes('regular')) {
      return { ok: false, reason: `Opposing RSI divergence (${smcDetail.rsiDiv})` };
    }
    if (!isLong && rDiv.includes('bullish') && rDiv.includes('regular')) {
      return { ok: false, reason: `Opposing RSI divergence (${smcDetail.rsiDiv})` };
    }
    const pState = String(smcDetail.patternState || '').toUpperCase();
    const pBias = String(smcDetail.patternBias || '').toLowerCase();
    if (
      (pState === 'CONFIRMED' || pState === 'RETEST') &&
      ((isLong && pBias === 'bear') || (!isLong && pBias === 'bull'))
    ) {
      return { ok: false, reason: `Opposing ${pState} pattern: ${smcDetail.pattern || pBias}` };
    }
    // Exhausted aligned pattern target (<0.5R room left relative to SL)
    if (
      isLive &&
      (pState === 'CONFIRMED' || pState === 'RETEST') &&
      ((isLong && pBias === 'bull') || (!isLong && pBias === 'bear')) &&
      Number.isFinite(Number(smcDetail.patternTarget)) &&
      Number.isFinite(Number(entry)) && Number(entry) > 0 &&
      Number.isFinite(Number(sl)) && Number(sl) > 0
    ) {
      const riskDist = Math.abs(Number(entry) - Number(sl));
      const room = isLong ? (Number(smcDetail.patternTarget) - Number(entry)) : (Number(entry) - Number(smcDetail.patternTarget));
      if (riskDist > 0 && room < riskDist * 0.5) {
        return { ok: false, reason: `Pattern target exhausted (${smcDetail.pattern}: ${(room / riskDist).toFixed(2)}R left < 0.5R)` };
      }
    }
    // Off-Killzone guard on 5m Forex scalps
    if (isLive && isFast5m && isFx && String(smcDetail.killzone || '') === 'Off-KZ') {
      return { ok: false, reason: `5m FX paused outside Killzone (Off-KZ)` };
    }
    // Opposing fresh liquidity sweep exhaustion on 5m/15m LIVE
    if (isLive && isFastTf && smcDetail.latestSweep) {
      const ls = String(smcDetail.latestSweep).toUpperCase();
      if ((isLong && ls.includes('BSL')) || (!isLong && ls.includes('SSL'))) {
        return { ok: false, reason: `Opposing liquidity sweep (${smcDetail.latestSweep}) — exhaustion trap` };
      }
    }
  }
  if (Number.isFinite(slAtrMult) && slAtrMult !== null && slAtrMult > 0) {
    if (slAtrMult < ALIGNED_DEFAULTS.minSlAtrMult) {
      return { ok: false, reason: `SL too tight (${Number(slAtrMult).toFixed(2)}x ATR < ${ALIGNED_DEFAULTS.minSlAtrMult}x)` };
    }
    const maxSl = isFastTf ? ALIGNED_DEFAULTS.maxSlAtrMultFast : ALIGNED_DEFAULTS.maxSlAtrMult;
    if (slAtrMult > maxSl) {
      return { ok: false, reason: `SL too wide (${Number(slAtrMult).toFixed(2)}x ATR > ${maxSl}x cap for ${tfStr})` };
    }
  }
  return { ok: true };
}

/**
 * Prevents chasing far past planned entry toward TP1 (fixes EURUSD #1 +24 pip chase loss).
 */
export function checkEntryChase({ side = 'LONG', plannedEntry, triggerPrice, riskDist, atr = 0 }) {
  const pe = Number(plannedEntry);
  const tp = Number(triggerPrice);
  const rd = Number(riskDist);
  if (!(pe > 0) || !(tp > 0) || !(rd > 0)) return { ok: true, drift: 0 };
  const isLong = String(side || 'LONG').toUpperCase() === 'LONG';
  const favorableChase = isLong ? (tp - pe) : (pe - tp);
  if (favorableChase <= 0) return { ok: true, drift: favorableChase };
  const maxByRisk = rd * ALIGNED_DEFAULTS.maxChaseRiskFrac;
  const maxByAtr = Number(atr) > 0 ? Number(atr) * ALIGNED_DEFAULTS.maxChaseAtrMult : Infinity;
  const cap = Math.min(maxByRisk, maxByAtr);
  if (favorableChase > cap) {
    return {
      ok: false,
      drift: favorableChase,
      cap,
      reason: `Entry chase blocked: price drifted ${favorableChase.toFixed(5)} past plan (max ${cap.toFixed(5)})`,
    };
  }
  return { ok: true, drift: favorableChase };
}

/**
 * Step 1: Dynamic Trailing SL (Profit Lock) — strictly monotonic (never widens risk).
 * - Before TP1:
 *   - >= +1.00R => cut risk from -1.0R to -0.25R (gives pullback room before TP1)
 *   - >= +1.25R => move SL to Breakeven (0R)
 * - After TP1:
 *   - >= +2.00R => lock at least +0.80R profit
 *   - Strong runners => ATR trail (price -/+ 1.6*ATR) when strictly tighter than current SL
 */
export function evaluateTrailingSl({ trade = {}, price, atr = 0 } = {}) {
  const px = Number(price);
  const entry = Number(trade.entry);
  const origSl = Number(trade.sl);
  const curSl = Number(trade.currentSl ?? trade.sl);
  if (!(px > 0) || !(entry > 0) || !(origSl > 0) || !(curSl > 0)) {
    return { move: false, nextSl: curSl, stage: '', reason: '' };
  }
  const isLong = String(trade.side || 'LONG').toUpperCase() === 'LONG';
  const dir = isLong ? 1 : -1;
  const riskDist = Math.abs(entry - origSl);
  if (!(riskDist > 0)) return { move: false, nextSl: curSl, stage: '', reason: '' };

  const curR = ((px - entry) * dir) / riskDist;
  const isJpy = /JPY/i.test(String(trade.display || trade.symbol || ''));
  const dec = entry < 10 ? 5 : isJpy ? 3 : 2;
  const fmtPx = (v) => Number(Math.max(entry * 0.0001, v).toFixed(dec));
  const atrVal = Number(atr) > 0 ? Number(atr) : Number(trade.atr) || 0;
  const minBuffer = Math.max(riskDist * 0.1, atrVal * 0.25);

  let candidate = null;
  let stage = '';
  let reason = '';

  if (trade.tp1Hit) {
    // Keep breakeven floor at minimum after TP1
    if (curR >= 2.0) {
      const lockSl = entry + dir * riskDist * 0.8;
      candidate = lockSl;
      stage = 'LOCK_08R';
      reason = `TP1 runner at +${curR.toFixed(2)}R — locking +0.80R`;
    }
    if (curR >= 1.75 && atrVal > 0) {
      const atrTrail = px - dir * atrVal * 1.6;
      const betterThanLock = candidate === null || (isLong ? atrTrail > candidate : atrTrail < candidate);
      if (betterThanLock && (isLong ? atrTrail > entry : atrTrail < entry)) {
        candidate = atrTrail;
        stage = 'ATR_TRAIL';
        reason = `ATR trail (+${curR.toFixed(2)}R, 1.6x ATR)`;
      }
    }
  } else {
    if (curR >= 1.25) {
      candidate = entry;
      stage = 'BE_PRE_TP1';
      reason = `Approaching TP1 (+${curR.toFixed(2)}R) — SL moved to BE`;
    } else if (curR >= 1.0) {
      candidate = entry - dir * riskDist * 0.25;
      stage = 'RISK_CUT_025R';
      reason = `Reached +${curR.toFixed(2)}R — risk cut to -0.25R`;
    }
  }

  if (candidate === null) return { move: false, nextSl: curSl, stage: '', reason: '' };

  // Never trail past live price minus buffer (prevents instant self-stop)
  if (isLong && candidate > px - minBuffer) candidate = px - minBuffer;
  if (!isLong && candidate < px + minBuffer) candidate = px + minBuffer;

  const nextSl = fmtPx(candidate);
  const minStep = riskDist * 0.08;
  const improves = isLong ? (nextSl > curSl + minStep) : (nextSl < curSl - minStep);
  if (!improves) return { move: false, nextSl: curSl, stage: '', reason: '' };

  return { move: true, nextSl, stage, curR: Number(curR.toFixed(2)), reason };
}

/**
 * Step 2: Condition-Flip Early Protection — reacts strictly to confirmed regime changes:
 * - High-impact red-folder news (<15 min) on trade's currency:
 *     in profit (>= +0.4R) => TIGHTEN_BE | otherwise => EXIT (NEWS_SHIELD_EXIT)
 * - Confirmed HTF flip + score flip + opposing BOS/CHoCH (fresh scan <= 20 min):
 *     EXIT (REVERSAL_EXIT_PROFIT / REVERSAL_EXIT)
 * - HTF flip warning while >= +0.5R:
 *     TIGHTEN_BE (COND_FLIP_BE)
 */
export function evaluateConditionFlipProtection({
  trade = {},
  price,
  curRec = null,
  ffEvents = [],
  tradeCurrencies = [],
  nowMs = Date.now(),
  atr = 0,
} = {}) {
  const px = Number(price);
  const entry = Number(trade.entry);
  const origSl = Number(trade.sl);
  const curSl = Number(trade.currentSl ?? trade.sl);
  if (!(px > 0) || !(entry > 0) || !(origSl > 0) || !(curSl > 0)) {
    return { action: 'HOLD', reason: '', detail: '' };
  }
  const isLong = String(trade.side || 'LONG').toUpperCase() === 'LONG';
  const dir = isLong ? 1 : -1;
  const riskDist = Math.abs(entry - origSl);
  if (!(riskDist > 0)) return { action: 'HOLD', reason: '', detail: '' };
  const curR = ((px - entry) * dir) / riskDist;
  const atrVal = Number(atr) > 0 ? Number(atr) : Number(trade.atr) || 0;
  const minBuffer = Math.max(riskDist * 0.1, atrVal * 0.25);
  const isJpy = /JPY/i.test(String(trade.display || trade.symbol || ''));
  const dec = entry < 10 ? 5 : isJpy ? 3 : 2;
  const fmtPx = (v) => Number(Math.max(entry * 0.0001, v).toFixed(dec));

  const tryTightenBe = (reason, detail) => {
    let target = entry;
    if (isLong && target > px - minBuffer) target = px - minBuffer;
    if (!isLong && target < px + minBuffer) target = px + minBuffer;
    const nextSl = fmtPx(target);
    const improves = isLong ? nextSl > curSl + riskDist * 0.02 : nextSl < curSl - riskDist * 0.02;
    if (!improves) return { action: 'HOLD', reason: '', detail: '' };
    return { action: 'TIGHTEN_BE', nextSl, reason, detail };
  };

  // A. Upcoming High-Impact Red-Folder News shield (< 15 min)
  const curSet = new Set((tradeCurrencies || []).map((c) => String(c || '').toUpperCase()).filter(Boolean));
  if (curSet.size && Array.isArray(ffEvents) && ffEvents.length) {
    const imminentHigh = ffEvents.find((e) => {
      if (String(e?.impact || '').toLowerCase() !== 'high') return false;
      const ctry = String(e?.country || '').toUpperCase();
      if (!ctry || !curSet.has(ctry)) return false;
      const tMs = Number(e?.timeMs);
      if (!Number.isFinite(tMs)) return false;
      const delta = tMs - nowMs;
      return delta >= -2 * 60_000 && delta <= 15 * 60_000;
    });
    if (imminentHigh) {
      const title = String(imminentHigh.title || 'High-impact news').slice(0, 60);
      if (curR >= 0.4) {
        return tryTightenBe('NEWS_SHIELD_BE', `High news (${imminentHigh.country}: ${title}) — SL tightened to BE at +${curR.toFixed(2)}R`);
      }
      if (curR > -0.8) {
        return {
          action: 'EXIT',
          reason: 'NEWS_SHIELD_EXIT',
          detail: `High news (${imminentHigh.country}: ${title}) imminent — exited at ${curR >= 0 ? '+' : ''}${curR.toFixed(2)}R`,
        };
      }
    }
  }

  // B & C. Fresh scan regime reversal check (<= 20 min old only)
  if (curRec && typeof curRec === 'object') {
    const scanMs = Date.parse(curRec.scannedAt || '') || 0;
    const fresh = scanMs > 0 && (nowMs - scanMs) <= 20 * 60_000;
    if (fresh) {
      const htf = String(curRec.htfBias || '').toUpperCase();
      const htfOpposes = (isLong && htf.includes('BEAR')) || (!isLong && htf.includes('BULL'));
      const sc = Number(curRec.score);
      const scoreFlipped = Number.isFinite(sc) && ((isLong && sc <= 35) || (!isLong && sc >= 65));
      const bosChoch = String(curRec.smcDetail?.bosChoch || '').toLowerCase();
      const msFlipped = (isLong && (bosChoch.includes('choch down') || bosChoch.includes('bos down')))
        || (!isLong && (bosChoch.includes('choch up') || bosChoch.includes('bos up')));

      if (htfOpposes && scoreFlipped && msFlipped) {
        return {
          action: 'EXIT',
          reason: curR >= 0.1 ? 'REVERSAL_EXIT_PROFIT' : 'REVERSAL_EXIT',
          detail: `Regime flip: HTF ${htf}, score ${sc}/100, ${curRec.smcDetail?.bosChoch} (${curR >= 0 ? '+' : ''}${curR.toFixed(2)}R)`,
        };
      }
      if (htfOpposes && curR >= 0.5) {
        return tryTightenBe('COND_FLIP_BE', `HTF flipped ${htf} while at +${curR.toFixed(2)}R — SL tightened to BE`);
      }
    }
  }

  return { action: 'HOLD', reason: '', detail: '' };
}

/**
 * Step 3: Trailing Runner TP Extension — extends TP2 strictly for confirmed strong-trend runners:
 * - Only after TP1 is secured (`trade.tp1Hit === true`) and price is >= 80% of the way to TP2.
 * - Requires fresh scan (<= 20 min), ADX >= 30, HTF aligned, score strongly aligned, no opposing BOS/CHoCH, no MEDIUM/HIGH news.
 * - Hard-capped at max 3 extensions and +4.5R beyond original TP2.
 * - Monotonically raises SL profit-lock floor (`max(1.0R, prevTp2R - 0.75R)`) so winners stay protected.
 */
export function evaluateTpExtension({
  trade = {},
  price,
  curRec = null,
  atr = 0,
  nowMs = Date.now(),
} = {}) {
  const no = { extend: false, nextTp2: Number(trade.tp2) || 0, nextSl: Number(trade.currentSl ?? trade.sl) || 0, slMoved: false, extCount: Number(trade.tpExtCount || 0), stage: '', reason: '' };
  if (!trade.tp1Hit) return no;
  const px = Number(price);
  const entry = Number(trade.entry);
  const origSl = Number(trade.sl);
  const curSl = Number(trade.currentSl ?? trade.sl);
  const curTp2 = Number(trade.tp2);
  const origTp2 = Number(trade.originalTp2 ?? trade.tp2);
  if (!(px > 0) || !(entry > 0) || !(origSl > 0) || !(curSl > 0) || !(curTp2 > 0) || !(origTp2 > 0)) return no;

  const isLong = String(trade.side || 'LONG').toUpperCase() === 'LONG';
  const dir = isLong ? 1 : -1;
  const riskDist = Math.abs(entry - origSl);
  if (!(riskDist > 0)) return no;

  const extCount = Number(trade.tpExtCount || 0);
  if (extCount >= 3) return no;

  const tp2Dist = (curTp2 - entry) * dir;
  if (!(tp2Dist > 0)) return no;
  const curDist = (px - entry) * dir;
  const progress = curDist / tp2Dist;
  if (progress < 0.8) return no;

  const maxTp2 = origTp2 + dir * riskDist * 4.5;
  if (isLong ? curTp2 >= maxTp2 - riskDist * 0.25 : curTp2 <= maxTp2 + riskDist * 0.25) return no;

  if (!curRec || typeof curRec !== 'object') return no;
  const scanMs = Date.parse(curRec.scannedAt || '') || 0;
  if (!(scanMs > 0 && (nowMs - scanMs) <= 20 * 60_000)) return no;

  const news = String(curRec.newsRisk || '').toUpperCase();
  if (news === 'HIGH' || news === 'MEDIUM') return no;

  const adx = Number(curRec.adx ?? curRec.entryMeta?.adx ?? 0);
  if (!(Number.isFinite(adx) && adx >= 30)) return no;

  const htf = String(curRec.htfBias || '').toUpperCase();
  const htfAligned = (isLong && htf.includes('BULL')) || (!isLong && htf.includes('BEAR'));
  if (!htfAligned) return no;

  const sc = Number(curRec.score);
  const scoreAligned = Number.isFinite(sc) && ((isLong && sc >= 62) || (!isLong && sc <= 38));
  if (!scoreAligned) return no;

  const bosChoch = String(curRec.smcDetail?.bosChoch || '').toLowerCase();
  const msOpposes = (isLong && (bosChoch.includes('choch down') || bosChoch.includes('bos down')))
    || (!isLong && (bosChoch.includes('choch up') || bosChoch.includes('bos up')));
  if (msOpposes) return no;

  const isJpy = /JPY/i.test(String(trade.display || trade.symbol || ''));
  const dec = entry < 10 ? 5 : isJpy ? 3 : 2;
  const fmtPx = (v) => Number(Math.max(entry * 0.0001, v).toFixed(dec));
  const atrVal = Number(atr) > 0 ? Number(atr) : Number(trade.atr) || 0;
  const extStep = Math.max(riskDist * 1.0, atrVal * 1.5);
  const baseRef = isLong ? Math.max(curTp2, px) : Math.min(curTp2, px);
  let targetTp2 = baseRef + dir * extStep;
  if (isLong && targetTp2 > maxTp2) targetTp2 = maxTp2;
  if (!isLong && targetTp2 < maxTp2) targetTp2 = maxTp2;

  const minGain = Math.max(riskDist * 0.25, atrVal * 0.25);
  const nextTp2 = fmtPx(targetTp2);
  const beatsCurTp2 = isLong ? nextTp2 > curTp2 + minGain : nextTp2 < curTp2 - minGain;
  const beatsPx = isLong ? nextTp2 > px + minGain : nextTp2 < px - minGain;
  if (!beatsCurTp2 || !beatsPx) return no;

  const prevTp2R = tp2Dist / riskDist;
  const floorR = Math.max(1.0, prevTp2R - 0.75);
  const minBuffer = Math.max(riskDist * 0.1, atrVal * 0.25);
  let lockTarget = entry + dir * riskDist * floorR;
  if (isLong && lockTarget > px - minBuffer) lockTarget = px - minBuffer;
  if (!isLong && lockTarget < px + minBuffer) lockTarget = px + minBuffer;
  const nextSlCand = fmtPx(lockTarget);
  const slMoved = isLong ? nextSlCand > curSl + riskDist * 0.02 : nextSlCand < curSl - riskDist * 0.02;
  const nextSl = slMoved ? nextSlCand : curSl;
  const newExtCount = extCount + 1;

  return {
    extend: true,
    nextTp2,
    nextSl,
    slMoved,
    extCount: newExtCount,
    stage: `TP2_EXT_${newExtCount}`,
    reason: `Strong trend (ADX ${adx.toFixed(0)}, HTF ${htf}, score ${sc}/100) — TP2 ext #${newExtCount} (${progress.toFixed(2)} of TP2)`,
  };
}

/**
 * Unified 5-Pillar Alignment Gate: Multi-EMA (20/50/200) · Multi-Timeframe (MTF) · SMT · Price Action (PA) · ICT.
 * - SMT is ALIGNED (bonus), NEUTRAL (no divergence — allowed), or CONFLICT (hard block).
 * - ICT checks aligned OB/FVG/IFVG/BPR/Breaker/Sweep count (>=2 for ALIGNED) + Premium/Discount dealing range trap.
 * - LIVE requires zero conflicts AND EMA + MTF + PA + ICT all ALIGNED.
 */
export function evaluateFivePillarAlignment({
  side = 'LONG',
  price = 0,
  atr = 0,
  tr = null,
  curReport = null,
  htfReport = null,
  smt = null,
  ms = null,
  candle = null,
  pat = null,
  div = null,
  ob = null,
  fvg = null,
  ifvgData = null,
  brkData = null,
  liq = null,
  rng = null,
  hasBreakout = false,
} = {}) {
  const isLong = String(side || 'LONG').toUpperCase() === 'LONG';
  const want = isLong ? 'bull' : 'bear';
  const opp = isLong ? 'bear' : 'bull';
  const dirWant = isLong ? 'up' : 'down';
  const dirOpp = isLong ? 'down' : 'up';
  const pillars = [];
  const conflicts = [];

  // 1. Multi-EMA (20 / 50 / 200 stack)
  let emaSt = 'PARTIAL';
  let emaNote = 'EMA mixed';
  if (tr?.available) {
    const al = String(tr.alignment || '').toLowerCase();
    const px = Number(price || tr.close || 0);
    const e20 = Number(tr.ema20);
    const e50 = Number(tr.ema50);
    const e200 = Number(tr.ema200);
    const has200 = Number.isFinite(e200) && e200 > 0;
    const has2050 = Number.isFinite(e20) && Number.isFinite(e50) && px > 0;
    if (al.startsWith(want)) {
      emaSt = 'ALIGNED';
      emaNote = has200 ? (isLong ? 'EMA20>50>200' : 'EMA20<50<200') : (isLong ? 'EMA20>50' : 'EMA20<50');
    } else if (al.startsWith(opp)) {
      emaSt = 'CONFLICT';
      emaNote = `Stack opposes (${al})`;
    } else if (has2050) {
      if (isLong && px > e20 && e20 >= e50 && (!has200 || px >= e200)) {
        emaSt = 'ALIGNED'; emaNote = 'Px>EMA20≥50';
      } else if (!isLong && px < e20 && e20 <= e50 && (!has200 || px <= e200)) {
        emaSt = 'ALIGNED'; emaNote = 'Px<EMA20≤50';
      } else if (isLong && px < e50 && e20 < e50) {
        emaSt = 'CONFLICT'; emaNote = 'Below EMA20/50';
      } else if (!isLong && px > e50 && e20 > e50) {
        emaSt = 'CONFLICT'; emaNote = 'Above EMA20/50';
      } else {
        emaSt = 'PARTIAL'; emaNote = 'EMA transition';
      }
    }
  }
  pillars.push({ key: 'EMA', status: emaSt, note: emaNote });
  if (emaSt === 'CONFLICT') conflicts.push(`Multi-EMA conflict: ${emaNote}`);

  // 2. Multi-Timeframe (MTF)
  let mtfSt = 'CONFLICT';
  let mtfNote = 'HTF missing';
  if (htfReport?.available) {
    const htfPa = htfReport.pa?.bias || 'neutral';
    const htfEr = htfReport.emaRsi?.bias || 'neutral';
    const curMatch = curReport?.matchStatus || 'PARTIAL';
    if (htfPa === opp || htfEr === opp) {
      mtfSt = 'CONFLICT';
      mtfNote = `HTF ${htfPa === opp ? htfReport.pa?.label : `EMA+RSI ${htfReport.emaRsi?.label}`} opposes`;
    } else if (curMatch === 'CONFLICT') {
      mtfSt = 'CONFLICT';
      mtfNote = 'LTF PA vs EMA+RSI conflict';
    } else if (htfPa === want || htfEr === want) {
      mtfSt = 'ALIGNED';
      mtfNote = `HTF ${htfReport.pa?.label || want.toUpperCase()} aligned`;
    } else {
      mtfSt = 'PARTIAL';
      mtfNote = 'HTF neutral';
    }
  }
  pillars.push({ key: 'MTF', status: mtfSt, note: mtfNote });
  if (mtfSt === 'CONFLICT') conflicts.push(`MTF conflict: ${mtfNote}`);

  // 3. SMT Divergence (correlated pair)
  let smtSt = 'NEUTRAL';
  let smtNote = 'No div';
  if (smt?.available) {
    if (smt.bias === want) { smtSt = 'ALIGNED'; smtNote = `SMT confirms vs ${smt.corrLabel || 'peer'}`; }
    else if (smt.bias === opp) { smtSt = 'CONFLICT'; smtNote = `SMT opposes vs ${smt.corrLabel || 'peer'}`; }
    else smtNote = `No div vs ${smt.corrLabel || 'peer'}`;
  } else {
    smtNote = 'N/A';
  }
  pillars.push({ key: 'SMT', status: smtSt, note: smtNote });
  if (smtSt === 'CONFLICT') conflicts.push(`SMT conflict: ${smtNote}`);

  // 4. Price Action (BOS/CHoCH + Candle + Pattern)
  const evs = Array.isArray(ms?.events) ? ms.events.slice(-4) : [];
  const lastMs = evs.length ? evs[evs.length - 1] : null;
  const msAligned = lastMs?.dir === dirWant || ms?.bias === want;
  const msOpposes = lastMs?.dir === dirOpp && ms?.bias === opp;
  const cBias = String(candle?.bias || 'neutral').toLowerCase();
  const cSig = String(candle?.signal || '');
  const cOpposes = cBias !== 'neutral' && cBias === opp;
  const cDoji = /doji|indecision/i.test(cSig);
  const topPat = pat?.patterns?.[0];
  const pState = String(topPat?.state || '').toUpperCase();
  const pBias = String(topPat?.bias || '').toLowerCase();
  const patOpposes = (pState === 'CONFIRMED' || pState === 'RETEST') && pBias === opp;
  const rawDiv = Array.isArray(div) && div.length ? String(div[0]?.type || '').toLowerCase() : '';
  const rsiDivOpposes = (isLong && rawDiv.includes('bearish') && rawDiv.includes('regular'))
    || (!isLong && rawDiv.includes('bullish') && rawDiv.includes('regular'));

  let paSt = 'PARTIAL';
  let paNote = lastMs ? `${lastMs.kind} ${lastMs.dir}` : 'Neutral PA';
  if (cOpposes || patOpposes || msOpposes || rsiDivOpposes) {
    paSt = 'CONFLICT';
    paNote = cOpposes ? cSig : patOpposes ? `Opposing ${topPat?.type}` : rsiDivOpposes ? `Opposing ${rawDiv}` : `Opposing ${lastMs?.kind} ${lastMs?.dir}`;
  } else if (msAligned && !cDoji && (curReport?.pa?.bias !== opp)) {
    paSt = 'ALIGNED';
    const showCandle = cSig && cSig !== 'None' && !/^(Bullish|Bearish) Close$/i.test(cSig);
    paNote = `${lastMs ? `${lastMs.kind} ${lastMs.dir}` : want.toUpperCase()}${showCandle ? ` · ${cSig}` : ''}`;
  }
  pillars.push({ key: 'PA', status: paSt, note: paNote });
  if (paSt === 'CONFLICT') conflicts.push(`PA conflict: ${paNote}`);

  // 5. ICT / SMC (NEAR Order Blocks, FVG, IFVG, BPR, Breaker, recent Sweep + Dealing Range P/D zone)
  const pxNum = Number(price) || 0;
  const atrRef = Number(atr) > 0 ? Number(atr) : (Number(rng?.atr) > 0 ? Number(rng.atr) : pxNum * 0.004);
  const ictProx = pxNum > 0 ? Math.min(atrRef * 2.5, pxNum * 0.015) : Infinity;
  const nearIctZone = (z) => {
    if (!pxNum || !Number.isFinite(Number(z?.bot)) || !Number.isFinite(Number(z?.top))) return true;
    return pxNum >= Number(z.bot) - ictProx && pxNum <= Number(z.top) + ictProx;
  };
  const hasOb = (ob?.active || []).some((z) => z.type === want && nearIctZone(z));
  const hasFvg = (fvg?.active || []).some((z) => z.type === want && nearIctZone(z));
  const hasIfvg = (ifvgData?.ifvgs || []).some((z) => z.type === want && nearIctZone(z));
  const hasBpr = (ifvgData?.bprs || []).some((z) => (!z.type || z.type === want) && nearIctZone(z));
  const hasBrk = (brkData?.blocks || []).some((z) => z.type === want && nearIctZone(z));
  const hasSwp = (liq?.sweeps || []).some((z) => z.kind === want && (z.barsAgo ?? 99) <= 20);
  const ictTags = [hasOb && 'OB', hasFvg && 'FVG', hasIfvg && 'IFVG', hasBpr && 'BPR', hasBrk && 'BRK', hasSwp && 'Sweep'].filter(Boolean);
  const rngPct = Number(rng?.pct);
  const pdTrap = rng?.available && Number.isFinite(rngPct) && !hasBreakout && ((isLong && rngPct > 72) || (!isLong && rngPct < 28));

  let ictSt = 'PARTIAL';
  let ictNote = ictTags.length ? ictTags.join('+') : 'No near ICT zone';
  if (pdTrap) {
    ictSt = 'CONFLICT';
    ictNote = isLong ? `Premium trap (${rngPct.toFixed(0)}%)` : `Discount trap (${rngPct.toFixed(0)}%)`;
  } else if (ictTags.length >= 2) {
    ictSt = 'ALIGNED';
    ictNote = `${ictTags.slice(0, 3).join('+')} (${ictTags.length})`;
  } else if (ictTags.length === 0) {
    ictSt = 'CONFLICT';
  }
  pillars.push({ key: 'ICT', status: ictSt, note: ictNote });
  if (ictSt === 'CONFLICT') conflicts.push(`ICT conflict: ${ictNote}`);

  const sym = (st) => (st === 'ALIGNED' ? '✓' : st === 'CONFLICT' ? '×' : '·');
  const alignedCount = pillars.filter((p) => p.status === 'ALIGNED').length;
  const allClean = conflicts.length === 0 && emaSt === 'ALIGNED' && mtfSt === 'ALIGNED' && paSt === 'ALIGNED' && ictSt === 'ALIGNED';
  const summary = `${pillars.map((p) => `${p.key}${sym(p.status)}`).join(' ')} (${alignedCount}/5)`;

  return { pillars, alignedCount, conflicts, allClean, summary };
}

/**
 * Shared LIVE Execution Gate enforced identically by Cloudflare Worker, Demo Engine, and MT5 Hub.
 * Blocks B/C/NONE grades, non-LOW news, HTF/MTF conflicts, chop/contradictory setups, and cost drag.
 */
export function checkLiveExecutionGate({
  score,
  side = '',
  checklistPassed,
  convictionGrade,
  newsRisk = 'LOW',
  mtfAlign = null,
  costPctOfRisk = 0,
  tf = '1H',
  tradeType = '',
  adx = null,
  candleOpposes = false,
  smcDetail = null,
  slAtrMult = null,
  macdMomentum = '',
  rsi14 = null,
  entry = null,
  sl = null,
  group = '',
  fivePillar = null,
  settings = {},
}) {
  const th = getAlignedThresholds(settings, tf);
  const sc = Number(score);
  const chk = Number(checklistPassed) || 0;
  const cg = String(convictionGrade || '').toUpperCase();
  const nr = String(newsRisk || 'LOW').toUpperCase();
  const cost = Number(costPctOfRisk) || 0;
  const effSide = side ? String(side).toUpperCase() : (sc >= 50 ? 'LONG' : 'SHORT');

  if (nr !== 'LOW') {
    return { ok: false, reason: `LIVE requires LOW news risk (got ${nr})` };
  }
  if (cost > th.maxCostPctForTf) {
    return { ok: false, reason: `Cost drag ${cost.toFixed(1)}% > ${th.maxCostPctForTf}% cap (${tf})` };
  }
  const qual = checkSetupQuality({
    side: effSide, tradeType, adx, candleOpposes, smcDetail, slAtrMult,
    macdMomentum, rsi14, entry, sl, tf, group, mode: 'LIVE',
  });
  if (!qual.ok) return qual;
  if (th.strictChartAi) {
    if (!Number.isFinite(sc) || !(sc >= th.minScoreBuy || sc <= th.maxScoreSell)) {
      return { ok: false, reason: `Strict Chart AI: score ${sc} outside >=${th.minScoreBuy}/<=${th.maxScoreSell}` };
    }
    if (chk < th.minChecklist) {
      return { ok: false, reason: `Strict Chart AI: SMC ${chk}/9 < ${th.minChecklist}/9` };
    }
    if (!(cg === 'A+' || cg === 'A')) {
      return { ok: false, reason: `Strict Chart AI: LIVE requires A/A+ conviction (got ${cg || 'NONE'})` };
    }
    if (!mtfAlign || !mtfAlign.aligned) {
      return { ok: false, reason: `MTF/Overview conflict: ${(mtfAlign?.conflicts || [])[0] || 'unaligned'}` };
    }
    if (fivePillar && !fivePillar.allClean) {
      const firstC = (fivePillar.conflicts || [])[0];
      return { ok: false, reason: firstC || `5-Pillar incomplete: ${fivePillar.summary}` };
    }
  }
  return { ok: true, thresholds: th };
}
