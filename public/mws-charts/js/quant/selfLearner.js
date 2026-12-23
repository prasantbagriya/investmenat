// InvestMant Closed-Loop Self-Learning & Backtest Calibration Engine
// Replays saved OHLCV history (5,000–10,000+ bars) to discover REAL empirical Win Rates,
// Profit Factor, Expectancy, and Feature-Level Edge Weights — completely offline in the browser!
// Also merges live auto-labeled WIN/LOSS verdicts from IndexedDB (trainerStore.js).

import { indicatorSignals } from './smc.js?v=29';
import { trend } from './analysis.js';
import { getTrainingStats } from './trainerStore.js';

const LEARN_KEY = 'investmant_learned_edge_v1';

export function loadLearnedEdge() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LEARN_KEY) : null;
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveLearnedEdge(stats) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LEARN_KEY, JSON.stringify(stats));
  } catch {}
  return stats;
}

function summarizeBucket(b) {
  const n = b.w + b.l;
  return {
    wins: b.w,
    losses: b.l,
    total: n,
    wrPct: n > 0 ? Number(((b.w / n) * 100).toFixed(1)) : 0,
  };
}

/**
 * Walk-forward backtest trainer over loaded/cached bars:
 * Samples historical setups, evaluates actual future candles against 1.5x ATR SL / 2.0R TP1,
 * and stores empirical feature win-rates so the AI learns which conditions actually win.
 */
export function trainOnBars(symbol, tf, bars, { step = 10, maxHorizon = 40 } = {}) {
  const n = bars?.close?.length || 0;
  if (n < 120) return { ok: false, reason: `Need >=120 bars to train (got ${n}).` };

  const prev = loadLearnedEdge() || {
    updatedAt: '',
    runs: 0,
    totalWins: 0,
    totalLosses: 0,
    symbols: {},
    features: {},
  };

  const buckets = { ...(prev.features || {}) };
  const bump = (name, won) => {
    const b = buckets[name] || { w: 0, l: 0 };
    if (won) b.w++;
    else b.l++;
    buckets[name] = b;
  };

  let wins = 0;
  let losses = 0;
  const start = 80;
  const end = n - maxHorizon - 2;
  const effectiveStep = Math.max(step, Math.floor((end - start) / 140) || step);

  for (let i = start; i <= end; i += effectiveStep) {
    // Slice window up to bar i (strictly NO lookahead bias!)
    const wStart = Math.max(0, i - 100);
    const sub = {
      time: bars.time.slice(wStart, i + 1),
      open: bars.open.slice(wStart, i + 1),
      high: bars.high.slice(wStart, i + 1),
      low: bars.low.slice(wStart, i + 1),
      close: bars.close.slice(wStart, i + 1),
      volume: bars.volume?.slice(wStart, i + 1) || [],
    };
    const tr = trend(sub);
    const ind = indicatorSignals(sub);
    if (!tr?.available || !ind?.available) continue;
    const isBull = tr.bias === 'uptrend' || tr.alignment === 'bull';
    const isBear = tr.bias === 'downtrend' || tr.alignment === 'bear';
    if (!isBull && !isBear) continue;

    const side = isBull ? 'LONG' : 'SHORT';
    const entry = bars.close[i];
    const atr = ind.atrPlan?.atr || entry * 0.008;
    const risk = Math.max(atr * 1.5, entry * 0.0015);
    const sl = side === 'LONG' ? entry - risk : entry + risk;
    const tp = side === 'LONG' ? entry + risk * 2.0 : entry - risk * 2.0;

    let outcome = null;
    for (let j = i + 1; j <= Math.min(n - 1, i + maxHorizon); j++) {
      const hi = bars.high[j], lo = bars.low[j];
      if (side === 'LONG') {
        if (lo <= sl) { outcome = false; break; }
        if (hi >= tp) { outcome = true; break; }
      } else {
        if (hi >= sl) { outcome = false; break; }
        if (lo <= tp) { outcome = true; break; }
      }
    }
    if (outcome === null) continue; // unresolved within horizon

    if (outcome) wins++;
    else losses++;

    bump('EMA_Trend_Aligned', outcome);
    if (tr.adx >= 25) bump('ADX_Strong_25+', outcome);
    else bump('ADX_Weak_<25', outcome);
    if (ind.bb?.squeeze) bump('BB_Squeeze_Setup', outcome);
    if (ind.macd?.histMomentum === 'expanding_bull' && side === 'LONG') bump('MACD_Aligned_Exp', outcome);
    else if (ind.macd?.histMomentum === 'expanding_bear' && side === 'SHORT') bump('MACD_Aligned_Exp', outcome);
    else bump('MACD_Mixed_Or_Fade', outcome);
    bump(`${tf}_Timeframe`, outcome);
  }

  const totalRun = wins + losses;
  if (!totalRun) return { ok: false, reason: 'No resolved setups found in window.' };

  const symKey = `${symbol}|${tf}`;
  const symPrev = prev.symbols?.[symKey] || { w: 0, l: 0 };
  const symbols = {
    ...(prev.symbols || {}),
    [symKey]: { w: symPrev.w + wins, l: symPrev.l + losses, lastWrPct: Number(((wins / totalRun) * 100).toFixed(1)) },
  };

  const next = {
    updatedAt: new Date().toISOString(),
    runs: (prev.runs || 0) + 1,
    totalWins: (prev.totalWins || 0) + wins,
    totalLosses: (prev.totalLosses || 0) + losses,
    lastRun: { symbol, tf, wins, losses, total: totalRun, wrPct: Number(((wins / totalRun) * 100).toFixed(1)) },
    symbols,
    features: buckets,
  };
  saveLearnedEdge(next);
  return { ok: true, stats: next };
}

export async function getCombinedLearningSummary() {
  const edge = loadLearnedEdge();
  const live = await getTrainingStats().catch(() => ({ wins: 0, losses: 0, labeled: 0 }));
  const totalW = (edge?.totalWins || 0) + (live?.wins || 0);
  const totalL = (edge?.totalLosses || 0) + (live?.losses || 0);
  const total = totalW + totalL;
  const wrPct = total > 0 ? Number(((totalW / total) * 100).toFixed(1)) : 0;
  // At 1:2 R:R: Expectancy = WR*2 - (1-WR)*1
  const expectancyR = total > 0 ? Number((((totalW / total) * 2) - (totalL / total)).toFixed(2)) : 0;

  const featureRows = Object.entries(edge?.features || {})
    .map(([name, b]) => ({ name, ...summarizeBucket(b) }))
    .filter((x) => x.total >= 5)
    .sort((a, b) => b.wrPct - a.wrPct);

  return {
    hasData: total > 0,
    total,
    wins: totalW,
    losses: totalL,
    wrPct,
    expectancyR,
    runs: edge?.runs || 0,
    bestFeature: featureRows[0] || null,
    worstFeature: featureRows.length > 1 ? featureRows[featureRows.length - 1] : null,
    featureRows: featureRows.slice(0, 6),
    updatedAt: edge?.updatedAt || '',
  };
}

export function formatLearnedContext(summary) {
  if (!summary?.hasData) return '';
  const feats = summary.featureRows.map((f) => `${f.name}=${f.wrPct}% (n=${f.total})`).join(', ');
  return `SELF-LEARNED BACKTEST & LIVE ACCURACY (1:2 R:R baseline, NO lookahead): Overall=${summary.wrPct}% WR (${summary.wins}W/${summary.losses}L, Expectancy=${summary.expectancyR >= 0 ? '+' : ''}${summary.expectancyR}R)${feats ? ` | Feature Edges: ${feats}` : ''}. Weight your confidence higher when active signals match winning edges and lower when matching weak edges.`;
}

/**
 * Closed-loop feedback from AI Demo ($100) paper trades into empirical feature win-rates.
 */
export function recordDemoTradeOutcome({ symbol, tf = '1H', group = '', features = [], won, mistakeTags = [] }) {
  const prev = loadLearnedEdge() || {
    updatedAt: '',
    runs: 0,
    totalWins: 0,
    totalLosses: 0,
    symbols: {},
    features: {},
    demoTrades: 0,
  };
  const buckets = { ...(prev.features || {}) };
  const bump = (name) => {
    if (!name) return;
    const b = buckets[name] || { w: 0, l: 0 };
    if (won) b.w++;
    else b.l++;
    buckets[name] = b;
  };
  for (const f of features) bump(f);
  for (const t of mistakeTags) bump(`TAG_${t}`);
  if (group) bump(`MKT_${group.toUpperCase()}`);
  bump(`${tf}_Timeframe`);

  const symKey = `${symbol}|${tf}`;
  const symPrev = prev.symbols?.[symKey] || { w: 0, l: 0 };
  const w = symPrev.w + (won ? 1 : 0);
  const l = symPrev.l + (won ? 0 : 1);
  const next = {
    ...prev,
    updatedAt: new Date().toISOString(),
    totalWins: (prev.totalWins || 0) + (won ? 1 : 0),
    totalLosses: (prev.totalLosses || 0) + (won ? 0 : 1),
    demoTrades: (prev.demoTrades || 0) + 1,
    symbols: {
      ...(prev.symbols || {}),
      [symKey]: { w, l, lastWrPct: Number(((w / Math.max(1, w + l)) * 100).toFixed(1)) },
    },
    features: buckets,
  };
  saveLearnedEdge(next);
  return next;
}
