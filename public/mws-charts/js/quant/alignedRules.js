// Single Source of Truth for InvestMant Trading Rules, Thresholds, Closed-Candle Slicing,
// MTF/Overview Alignment, and LIVE Execution Gating.
// Pure ESM (zero DOM, zero Node builtins) — shared by Chart AI (ai.js), deepScanner.js,
// Local Demo (demoEngine.js), 24x7 Cloudflare Worker (quantEngine.js / worker.js),
// and Multi-Account MT5 Hub (autoExec.mjs via quantBundle.mjs).

export const ALIGNED_ENGINE_VERSION = 'QUANT_FULL_V33_ALIGNED';

export const ALIGNED_DEFAULTS = Object.freeze({
  strictChartAi: true,
  minScoreBuy: 64,
  maxScoreSell: 36,
  minChecklist: 5,
  maxCostPctOfRisk: 18,
  maxCostPct5m: 15,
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

export function getAlignedThresholds(settings = {}, tf = '1H') {
  const strictChartAi = settings?.strictChartAi !== false;
  const maxCostPctOfRisk = Math.max(8, Math.min(35, Number(settings?.maxCostPctOfRisk) || ALIGNED_DEFAULTS.maxCostPctOfRisk));
  const isFastTf = tf === '1m' || tf === '3m' || tf === '5m';
  const maxCostPct5m = Math.min(ALIGNED_DEFAULTS.maxCostPct5m, maxCostPctOfRisk);
  return {
    strictChartAi,
    minScoreBuy: strictChartAi
      ? Math.max(64, Number(settings?.minScoreBuy) || ALIGNED_DEFAULTS.minScoreBuy)
      : Math.max(55, Number(settings?.minScoreBuy) || 62),
    maxScoreSell: strictChartAi
      ? Math.min(36, Number(settings?.maxScoreSell) || ALIGNED_DEFAULTS.maxScoreSell)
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
 * Shared LIVE Execution Gate enforced identically by Cloudflare Worker, Demo Engine, and MT5 Hub.
 * Blocks B/C/NONE grades, non-LOW news, HTF/MTF conflicts, insufficient checklist/score, and cost drag.
 */
export function checkLiveExecutionGate({
  score,
  checklistPassed,
  convictionGrade,
  newsRisk = 'LOW',
  mtfAlign = null,
  costPctOfRisk = 0,
  tf = '1H',
  settings = {},
}) {
  const th = getAlignedThresholds(settings, tf);
  const sc = Number(score);
  const chk = Number(checklistPassed) || 0;
  const cg = String(convictionGrade || '').toUpperCase();
  const nr = String(newsRisk || 'LOW').toUpperCase();
  const cost = Number(costPctOfRisk) || 0;

  if (nr !== 'LOW') {
    return { ok: false, reason: `LIVE requires LOW news risk (got ${nr})` };
  }
  if (cost > th.maxCostPctForTf) {
    return { ok: false, reason: `Cost drag ${cost.toFixed(1)}% > ${th.maxCostPctForTf}% cap (${tf})` };
  }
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
  }
  return { ok: true, thresholds: th };
}
