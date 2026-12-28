// Unified Deep Institutional Market Analyzer & Rule Engine
// Combines ALL layers:
//   Layer 1: Fundamental & Volatility Context (52W range, Vol ratio, Ann. Volatility, 1M/3M/1Y returns, SMA 20/50/200)
//   Layer 2: Multi-Timeframe Structure (1W/1D/1H/15m) + Dipprofit 9-Step SMC Checklist + OB/FVG/IFVG/BPR/Breaker/IDM/Sweep + SMT
//   Layer 3: Indicators & Momentum (EMA, RSI 14 + Div, BB Squeeze/Walk, MACD Hist/Cross, ATR 14, Killzone)
//   Layer 4: Trade Type Classifier + Solid Entry / Stop Loss (structure + ATR) / TP1 / TP2 / TP3 / Invalidation
//   Layer 5: Risk, Capital, Lots & Safe Max Leverage (via positionCalc.js)
//   Layer 6: Memory & Delta vs Previous Analysis (via analysisHistory.js)

import { trend, supportResistance, divergences, breakouts, marketStructure, chartPatterns, trendlines } from './analysis.js';
import { fairValueGaps, orderBlocks, liquiditySweeps, dealingRange, smtDivergence, computeConfluence, inverseFvgAndBpr, breakerBlocks, inducementPoints, candlestickTrigger, sessionKillzone, dipprofitChecklist, indicatorSignals, solidVerdict } from './smc.js?v=33';
import { analyzeSingleTf } from './mtfBrain.js?v=33';
import { quickSizeSummary } from './positionCalc.js';
import { getLastAnalysis, saveAnalysisSnapshot, compareWithPrevious } from './analysisHistory.js';
import { sliceClosedBars, getAlignedThresholds, enforceMinSlPlan } from './alignedRules.js';

/**
 * Compute technical fundamentals from daily OHLCV bars (works 100% locally with zero extra API calls!).
 */
export function computeFundamentalsFromBars(bars) {
  const n = bars?.close?.length || 0;
  if (n < 20) return { available: false, reason: 'Need >=20 bars' };
  const close = bars.close[n - 1];
  const sma = (len) => {
    if (n < len) return null;
    let s = 0;
    for (let i = n - len; i < n; i++) s += bars.close[i];
    return s / len;
  };
  const ret = (back) => {
    if (n <= back || bars.close[n - 1 - back] <= 0) return null;
    return ((close - bars.close[n - 1 - back]) / bars.close[n - 1 - back]) * 100;
  };
  const look52 = Math.min(n, 252);
  let hi52 = -Infinity, lo52 = Infinity;
  for (let i = n - look52; i < n; i++) {
    if (bars.high[i] > hi52) hi52 = bars.high[i];
    if (bars.low[i] < lo52) lo52 = bars.low[i];
  }
  const rangePos52 = hi52 > lo52 ? ((close - lo52) / (hi52 - lo52)) * 100 : 50;

  let vAvg = 0;
  const vLen = Math.min(n, 20);
  for (let i = n - vLen; i < n; i++) vAvg += bars.volume?.[i] || 0;
  vAvg /= vLen;
  const volRatio = vAvg > 0 ? (bars.volume?.[n - 1] || 0) / vAvg : 1;

  // Annualized volatility from log returns (last up to 60 bars)
  const rLen = Math.min(n - 1, 60);
  const rets = [];
  for (let i = n - rLen; i < n; i++) {
    if (bars.close[i - 1] > 0 && bars.close[i] > 0) rets.push(Math.log(bars.close[i] / bars.close[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
  const varSum = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length);
  const annVolPct = Math.sqrt(varSum * 252) * 100;

  const sma20 = sma(20);
  const sma50 = sma(50);
  const sma200 = sma(200);
  const regime = sma200 != null
    ? (close > sma200 ? (sma50 != null && close > sma50 ? 'STRONG BULL REGIME' : 'ABOVE SMA200') : (sma50 != null && close < sma50 ? 'STRONG BEAR REGIME' : 'BELOW SMA200'))
    : (sma50 != null ? (close > sma50 ? 'BULL ABOVE SMA50' : 'BEAR BELOW SMA50') : 'DEVELOPING');

  return {
    available: true,
    hi52,
    lo52,
    rangePos52,
    volRatio,
    annVolPct,
    sma20,
    sma50,
    sma200,
    r1m: ret(21),
    r3m: ret(63),
    r6m: ret(126),
    r1y: ret(252),
    regime,
    scoreAdj: close > (sma200 ?? close) ? 4 : -4,
  };
}

/**
 * Classify exact institutional Trade Type from price action / SMC / indicators.
 */
export function classifyTradeType(snap) {
  const { verdict, liq, ob, fvg, ifvgData, brkData, indSig, tr, bo, ms, pat } = snap;
  if (verdict.action === 'WAIT') {
    if (indSig?.bb?.squeeze) return 'Squeeze Coiling (Wait Breakout)';
    if (verdict.blockers?.some((b) => /news/i.test(b))) return 'News Hold (No Forced Entry)';
    if (verdict.blockers?.some((b) => /chop|adx/i.test(b))) return 'Range Chop (Wait Expansion)';
    if (verdict.blockers?.some((b) => /oversold|overbought/i.test(b))) return 'RSI Extreme (No Chase)';
    return 'No-Trade (Wait for Confirmation)';
  }
  const side = verdict.plan?.side || (verdict.action === 'BUY' ? 'LONG' : 'SHORT');
  const wantType = side === 'LONG' ? 'bull' : 'bear';
  const wantDir = side === 'LONG' ? 'up' : 'down';
  const hasSweep = (liq?.sweeps || []).some((s) => s.kind === wantType && (s.barsAgo ?? 99) <= 20);
  const hasChoch = (ms?.events || []).slice(-6).some((e) => e.kind === 'CHoCH' && e.dir === wantDir);
  const hasBos = (ms?.events || []).slice(-6).some((e) => e.kind === 'BOS' && e.dir === wantDir);
  const hasOb = (ob?.active || []).some((z) => z.type === wantType);
  const hasFvg = (fvg?.active || []).some((z) => z.type === wantType) || (ifvgData?.ifvgs || []).some((z) => z.type === wantType);
  const hasBrk = (brkData?.blocks || []).some((z) => z.type === wantType);
  const alignedBo = (bo || []).some((x) => x.dir === wantDir);
  const p0 = pat?.patterns?.[0];
  const patAligned = p0 && p0.bias === wantType && (p0.state === 'CONFIRMED' || p0.state === 'RETEST' || p0.state === 'PRZ');
  if (patAligned && p0.family === 'harmonic') return `Harmonic Reversal (${p0.type})`;
  if (hasSweep && hasChoch) return 'ICT Sweep + CHoCH Reversal';
  if (patAligned && p0.state === 'RETEST') return `Pattern Retest (${p0.type})`;
  if (indSig?.bb?.squeeze && alignedBo) return 'BB Squeeze Breakout';
  if (patAligned && p0.state === 'CONFIRMED') return `Pattern Breakout (${p0.type})`;
  if (hasOb && hasFvg) return 'OB + FVG Pullback Retest';
  if (hasBrk) return 'Breaker Block Flip Retest';
  if (hasBos && (tr?.adx || 0) >= 22) return 'Trend Pullback Continuation';
  if (alignedBo) return 'Momentum Breakout';
  return `${verdict.action} Aligned Setup`;
}

/**
 * Upgrade a verdict plan with TP1 / TP2 / TP3, ATR-buffered Stop Loss, and Risk/Leverage sizing.
 */
export function enrichTradePlan(snap) {
  const p = snap.verdict?.plan;
  if (!p) return null;
  const atr = snap.indSig?.atrPlan?.atr || 0;
  const norm = enforceMinSlPlan({
    pair: snap.ins,
    tf: snap.tf || '1H',
    side: p.side,
    entry: p.entry,
    sl: p.sl,
    tp1: p.tp1,
    tp2: p.tp2,
    atr,
  });
  const entry = norm.entry;
  const sl = norm.sl;
  const tp1 = norm.tp1;
  const tp2 = norm.tp2;
  const riskDist = Math.abs(entry - sl);
  const isLong = p.side === 'LONG';
  const tp3 = isLong
    ? Math.max(entry + riskDist * 4.0, tp2 + riskDist * 1.0)
    : Math.min(entry - riskDist * 4.0, tp2 - riskDist * 1.0);
  const slAtrMult = atr > 0 ? riskDist / atr : 0;
  const adjPlan = { ...p, entry, sl, tp1, tp2, rr: riskDist > 0 ? Number((Math.abs(tp1 - entry) / riskDist).toFixed(2)) : p.rr };
  const sizing = quickSizeSummary(snap.ins?.key || snap.ins?.symbol, adjPlan);
  return {
    ...adjPlan,
    tp3,
    slAtrMult,
    slWidenedToFloor: norm.widened,
    invalidation: isLong
      ? `Candle close below ${sl.toFixed(sl < 10 ? 5 : 2)} invalidates LONG.`
      : `Candle close above ${sl.toFixed(sl < 10 ? 5 : 2)} invalidates SHORT.`,
    sizeText: sizing?.text || '',
    sizeSafety: sizing?.res?.levAnalysis?.safety || 'SAFE',
    safeMaxLev: sizing?.res?.levAnalysis?.safeMaxLev || null,
    lots: sizing?.res?.lots ?? null,
    qty: sizing?.res?.qty ?? null,
    marginAcc: sizing?.res?.marginAcc ?? null,
  };
}

/**
 * Run FULL multi-rule Deep Scan for a symbol/TF (used by Watchlist Auto-Scanner & AI panel!).
 */
export async function runDeepRuleScan({ ins, tf, bars, smtBars = null, smtLabel = '', events = [], news = [], htfBars = null, persist = true, thresholds = null }) {
  const price = bars.close[bars.close.length - 1];
  const evalBars = sliceClosedBars(bars);
  const evalHtfBars = htfBars ? sliceClosedBars(htfBars) : null;
  const evalSmtBars = smtBars ? sliceClosedBars(smtBars) : null;
  const formingBarDropped = (evalBars?.close?.length || 0) < (bars?.close?.length || 0);
  const th = getAlignedThresholds(thresholds || {}, tf);

  const tr = trend(evalBars);
  const sr = supportResistance(evalBars);
  const div = divergences(evalBars).slice(0, 4);
  const bo = breakouts(evalBars, { length: 20, volLength: 20, scan: 10 });
  const ms = marketStructure(evalBars);
  const pat = chartPatterns(evalBars);
  const tls = trendlines(evalBars);
  const fvg = fairValueGaps(evalBars);
  const ob = orderBlocks(evalBars);
  const liq = liquiditySweeps(evalBars);
  const rng = dealingRange(evalBars);
  const ifvgData = inverseFvgAndBpr(evalBars);
  const brkData = breakerBlocks(evalBars);
  const idms = inducementPoints(evalBars, ob.active || []);
  const candle = candlestickTrigger(evalBars);
  const indSig = indicatorSignals(evalBars);
  const kz = sessionKillzone(ins);
  const smt = evalSmtBars ? smtDivergence(evalBars, evalSmtBars, smtLabel) : { available: false, signals: [] };

  const conf = computeConfluence({
    price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt, events,
  });
  const wantSideChk = conf?.setup?.side || (conf.score >= 52 ? 'LONG' : conf.score <= 48 ? 'SHORT' : null);
  const checklist = dipprofitChecklist({
    price, atr: indSig?.atrPlan?.atr || 0, side: wantSideChk,
    tr, rng, liq, ms, fvg, ob, ifvgData, brkData, idms, candle, conf,
  });
  const htfReport = evalHtfBars ? analyzeSingleTf('HTF', evalHtfBars) : null;
  const curReport = analyzeSingleTf(tf, evalBars);
  const verdict = solidVerdict({
    price, tr, sr, bo, ms, pat, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, smt, kz, checklist, conf,
    htfBias: htfReport?.available ? htfReport.pa.label : '',
    minScoreBuy: thresholds?.minScoreBuy ?? th.minScoreBuy,
    maxScoreSell: thresholds?.maxScoreSell ?? th.maxScoreSell,
    minChecklist: thresholds?.minChecklist ?? th.minChecklist,
  });

  // Layer 1 Fundamentals (daily bars preferred; flag intraday approximation when HTF daily missing)
  const fundamentals = computeFundamentalsFromBars(evalHtfBars || evalBars);
  if (fundamentals?.available && !evalHtfBars && tf !== '1D') fundamentals.isIntradayApprox = true;

  const partialSnap = { ins, tf, price, tr, bo, ms, pat, liq, ob, fvg, ifvgData, brkData, indSig, verdict };
  const tradeType = classifyTradeType(partialSnap);
  const enrichedPlan = enrichTradePlan({ ins, tf, indSig, verdict });
  const p0 = pat?.patterns?.[0] || null;
  if (enrichedPlan && p0 && Number.isFinite(p0.targetPrice)) {
    enrichedPlan.patternRef = {
      type: p0.type, family: p0.family, bias: p0.bias, state: p0.state,
      targetPrice: p0.targetPrice, invalidationSl: p0.invalidationSl ?? null, confidence: p0.confidence ?? null,
    };
  }

  // Rule pass map for delta comparison
  const checklistMap = {};
  for (const s of checklist?.steps || []) checklistMap[s.label] = !!s.ok;

  const symbolKey = ins?.key || ins?.symbol || ins?.display;
  const prev = getLastAnalysis(symbolKey, tf);
  const record = {
    symbol: symbolKey,
    display: ins?.display || ins?.symbol || symbolKey,
    tf,
    price,
    action: verdict.action,
    score: conf.score,
    tradeType,
    checklistPassed: checklist?.passed ?? 0,
    checklistTotal: checklist?.total ?? 9,
    checklistMap,
    newsRisk: conf.newsRisk || 'LOW',
    htfBias: htfReport?.available ? htfReport.pa.label : 'MISSING',
    emaRsiBias: curReport?.available ? `${curReport.emaRsi.label} (RSI ${Number.isFinite(curReport.emaRsi.rsi) ? curReport.emaRsi.rsi.toFixed(0) : 'n/a'})` : '—',
    bbState: indSig?.bb ? (indSig.bb.squeeze ? `SQUEEZE (${indSig.bb.bwPercentile}p)` : indSig.bb.bandWalk) : 'n/a',
    regime: fundamentals?.available ? fundamentals.regime : '—',
    plan: enrichedPlan,
    formingBarDropped,
  };

  const delta = compareWithPrevious(prev, record);
  if (persist) saveAnalysisSnapshot(record);

  return {
    record,
    delta,
    fundamentals,
    htfReport,
    curReport,
    snap: {
      ins, tf, barsCount: evalBars.close.length, formingBarDropped, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, kz, checklist, smt, events, news, conf, verdict, fundamentals, tradeType, enrichedPlan, delta,
    },
  };
}
