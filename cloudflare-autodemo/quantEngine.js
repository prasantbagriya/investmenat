// Full Institutional Quant Engine Adapter for InvestMant 24x7 Cloudflare Worker (v32 — Unified Chart AI + MTF + News + Portfolio Guard)
// Imports the EXACT same modules used by Chart AI & Local Browser Mode — zero rule drift!
// Bundled into a single zero-dependency ESM file via esbuild before upload.

import { runDeepRuleScan } from '../public/mws-charts/js/quant/deepScanner.js';
import { correlatedPairFor, relevantCurrencies } from '../public/mws-charts/js/quant/smc.js';
import { computeMarketSentiment } from '../public/mws-charts/js/quant/mtfBrain.js';
import { retrievePlaybook } from '../public/mws-charts/js/quant/knowledge.js';
import { getMarketStatus, isBarFeedFresh } from '../public/mws-charts/js/autodemo/marketHours.js';
import { sizePositionForAsset, getLotSpec, formatMinSpec } from '../public/mws-charts/js/autodemo/lotSpecs.js';
import { evaluateConviction } from '../public/mws-charts/js/autodemo/convictionEngine.js';
import { estimateMarketCosts, computeWinProbability } from '../public/mws-charts/js/autodemo/demoCosts.js';
import { checkPortfolioGuard } from '../public/mws-charts/js/autodemo/portfolioGuard.js';
import {
  ALIGNED_ENGINE_VERSION,
  ALIGNED_DEFAULTS,
  isAutoExecTf,
  evaluateTrendEdgeV37,
  sliceClosedBars,
  getAlignedThresholds,
  getHtfForTf,
  enforceMinSlPlan,
  checkMtfAlignment,
  checkSetupQuality,
  checkEntryChase,
  evaluateFivePillarAlignment,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  checkLiveExecutionGate,
} from '../public/mws-charts/js/quant/alignedRules.js';

export {
  ALIGNED_ENGINE_VERSION,
  ALIGNED_DEFAULTS,
  isAutoExecTf,
  evaluateTrendEdgeV37,
  sliceClosedBars,
  getAlignedThresholds,
  getHtfForTf,
  enforceMinSlPlan,
  checkMtfAlignment,
  checkSetupQuality,
  checkEntryChase,
  evaluateFivePillarAlignment,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  checkLiveExecutionGate,
  correlatedPairFor,
  relevantCurrencies,
  retrievePlaybook,
  getMarketStatus,
  isBarFeedFresh,
  sizePositionForAsset,
  getLotSpec,
  formatMinSpec,
  evaluateConviction,
  estimateMarketCosts,
  computeWinProbability,
  computeMarketSentiment,
  checkPortfolioGuard,
};

/**
 * Convert worker bar array [{t,o,h,l,c,v}] into quant columnar Float64Arrays.
 */
export function barsToColumns(arr = []) {
  const valid = (arr || []).filter((b) => Number.isFinite(b?.c) && b.c > 0);
  const n = valid.length;
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const b = valid[i];
    time[i] = b.t > 1e11 ? Math.floor(b.t / 1000) : Math.floor(b.t || 0);
    open[i] = Number(b.o) || Number(b.c);
    high[i] = Number(b.h) || Number(b.c);
    low[i] = Number(b.l) || Number(b.c);
    close[i] = Number(b.c);
    volume[i] = Number(b.v) || 0;
  }
  return { time, open, high, low, close, volume };
}

/**
 * Exact same feature-tag extractor as Local Browser Mode (demoEngine.js)
 * so D1 self-learning feedback uses identical rule tags!
 */
export function extractFeatureTags(snap, sideOverride = null) {
  const tags = [];
  const tr = snap?.tr;
  const ind = snap?.indSig;
  const side = String(sideOverride || snap?.enrichedPlan?.side || snap?.verdict?.plan?.side || (snap?.conf?.score >= 50 ? 'LONG' : 'SHORT')).toUpperCase();
  if (tr?.available) {
    const al = String(tr.alignment || '').toLowerCase();
    if (al.startsWith('bull') || al.startsWith('bear')) {
      const emaMatch = (side === 'LONG' && al.startsWith('bull')) || (side === 'SHORT' && al.startsWith('bear'));
      tags.push(emaMatch ? 'EMA_Trend_Aligned' : 'EMA_Trend_Counter');
    }
    tags.push(tr.adx >= 25 ? 'ADX_Strong_25+' : 'ADX_Weak_<25');
  }
  if (ind?.bb?.squeeze) tags.push('BB_Squeeze_Setup');
  if (ind?.macd && side) {
    const ok = (side === 'LONG' && ind.macd.histMomentum === 'expanding_bull') ||
      (side === 'SHORT' && ind.macd.histMomentum === 'expanding_bear');
    tags.push(ok ? 'MACD_Aligned_Exp' : 'MACD_Mixed_Or_Fade');
  }
  if ((snap?.ob?.active?.length || 0) > 0 && (snap?.fvg?.active?.length || 0) > 0) tags.push('OB_FVG_Confluence');
  if ((snap?.liq?.sweeps?.length || 0) > 0) tags.push('Liquidity_Sweep');
  if ((snap?.ifvgData?.ifvgs?.length || 0) > 0 || (snap?.ifvgData?.bprs?.length || 0) > 0) tags.push('IFVG_BPR_Active');
  if ((snap?.brkData?.blocks?.length || 0) > 0) tags.push('Breaker_Block');
  if ((snap?.smt?.signals?.length || 0) > 0) tags.push('SMT_Confirmed');
  if ((snap?.div?.length || 0) > 0) tags.push('RSI_Divergence');
  if (snap?.kz?.active) tags.push('In_Killzone');
  return tags;
}

/**
 * Run FULL Chart AI & Local Browser Mode deep rule scan on the 24x7 Cloudflare Worker!
 * Includes: OB, FVG, IFVG, BPR, Breaker, IDM, Liquidity Sweeps, BOS/CHoCH, Chart Patterns,
 * Trendlines, RSI Divergence, BB Squeeze, MACD, ADX, SMT Divergence, Killzones,
 * HTF (1D/1H) Confluence, DipProfit 9-Step Checklist, Fundamentals, Playbook RAG,
 * D1 Learned Edge feedback, $1-$10 Conviction Engine, and STRICT real-lot sizing!
 */
export async function analyzePairFullQuant({
  pair,
  tf,
  barsArr,
  htfBarsArr = null,
  smtBarsArr = null,
  smtLabel = '',
  ffEvents = [],
  newsArr = [],
  account,
  equityUsd,
  freeMarginUsd,
  lossStreak = 0,
  dailyLossUsd = 0,
  learnedSummary = null,
  quoteToUsdFn,
  fmtIstFn,
}) {
  const bars = barsToColumns(barsArr);
  if (bars.close.length < 25) return null;
  const htfBars = htfBarsArr?.length >= 25 ? barsToColumns(htfBarsArr) : null;
  const smtBars = smtBarsArr?.length >= 30 ? barsToColumns(smtBarsArr) : null;

  const curList = relevantCurrencies({ key: pair.key, symbol: pair.label });
  const curSet = new Set(curList.length ? curList : (pair.cur || []));
  const nowMs = Date.now();
  const relEvents = (ffEvents || [])
    .filter((e) => {
      if (Number.isFinite(e?.timeMs) && e.timeMs < nowMs - 30 * 60_000) return false;
      return !e?.country || curSet.has(String(e.country).toUpperCase());
    })
    .sort((a, b) => (Number(a?.timeMs) || Infinity) - (Number(b?.timeMs) || Infinity))
    .slice(0, 10);

  const s = account.settings || {};
  const th = getAlignedThresholds(s, tf);
  const strictChartAi = th.strictChartAi;
  const minScoreBuy = th.minScoreBuy;
  const maxScoreSell = th.maxScoreSell;
  const minChecklist = th.minChecklist;
  const tfMaxCostPct = th.maxCostPctForTf;
  const effSettings = { ...s, maxCostPctOfRisk: tfMaxCostPct };

  const scan = await runDeepRuleScan({
    ins: { key: pair.key, symbol: pair.label, display: pair.label, group: pair.group, exch: pair.group === 'india' ? 'NSE' : undefined },
    tf,
    bars,
    htfBars,
    smtBars,
    smtLabel,
    events: relEvents,
    news: (newsArr || []).slice(0, 8),
    persist: false,
    thresholds: { minScoreBuy, maxScoreSell, minChecklist },
  });

  const { record, snap, htfReport, curReport } = scan;
  const price = snap.price;
  const score = record.score;
  const side = snap.enrichedPlan?.side || (score >= 50 ? 'LONG' : 'SHORT');
  const atr = Number(snap.indSig?.atrPlan?.atr || snap.rng?.atr || price * 0.008);
  const isJpy = /JPY/i.test(pair?.label || pair?.key || '');
  const fmtPx = (v) => Number(v.toFixed(price < 10 ? 5 : isJpy ? 3 : 2));

  // Build entry/SL/TP plan: prefer enriched SMC/OB/S/R plan from deepScanner, fall back to clean ATR anchor
  let plan = snap.enrichedPlan;
  if (!plan || !(Math.abs(plan.entry - plan.sl) > 0)) {
    const riskDist = Math.max(atr * 1.4, price * 0.002);
    const entry = fmtPx(side === 'LONG' ? price - atr * 0.2 : price + atr * 0.2);
    const sl = fmtPx(side === 'LONG' ? entry - riskDist : entry + riskDist);
    const tp1 = fmtPx(side === 'LONG' ? entry + riskDist * 2.0 : entry - riskDist * 2.0);
    const tp2 = fmtPx(side === 'LONG' ? entry + riskDist * 3.0 : entry - riskDist * 3.0);
    plan = { side, entry, sl, tp1, tp2, tp3: fmtPx(side === 'LONG' ? entry + riskDist * 4.0 : entry - riskDist * 4.0), rr: 2.0, slAtrMult: riskDist / Math.max(1e-9, atr) };
  }
  const normPlan = enforceMinSlPlan({
    pair,
    tf,
    side,
    entry: plan.entry,
    sl: plan.sl,
    tp1: plan.tp1,
    tp2: plan.tp2,
    atr,
  });
  const entry = normPlan.entry;
  const sl = normPlan.sl;
  const tp1 = normPlan.tp1;
  const tp2 = normPlan.tp2;
  const riskDist = Math.max(1e-9, Math.abs(entry - sl));

  const qUsd = quoteToUsdFn(pair, entry, effSettings);
  const spec = getLotSpec(pair);
  const featTags = extractFeatureTags(snap, side);
  const minCostEst = estimateMarketCosts(pair, { entry, sl, units: spec.minUnits, quoteToUsd: qUsd, settings: effSettings });
  const minRiskUsd = Math.max(0.25, spec.minUnits * riskDist * qUsd);
  const minRew1Usd = Math.max(0.5, Math.abs(tp1 - entry) * spec.minUnits * qUsd);

  const adx = Number.isFinite(snap.tr?.adx) ? Number(snap.tr.adx.toFixed(1)) : null;
  const htfBias = record.htfBias || '—';
  const newsRisk = record.newsRisk || 'LOW';
  const checklistPassed = record.checklistPassed ?? 0;
  const checklistTotal = record.checklistTotal ?? 9;

  // Initial blended win probability (Rule Prior + D1 Learned Edge if >=5 closed trades!)
  const winProbInit = computeWinProbability({
    score, checklistPassed, checklistTotal, htfBias, side, adx, newsRisk,
    learnedSummary, features: featTags,
    riskUsd: minRiskUsd, rewardUsd: minRew1Usd, costUsd: minCostEst.totalCostUsd,
  });

  const dailyCapUsd = (account.startingBalance || 100000) * ((Number(s.dailyLossCapPct) || 1) / 100);
  const wantType = side === 'LONG' ? 'bull' : 'bear';
  const wantDir = side === 'LONG' ? 'up' : 'down';
  const alignStr = String(snap.tr?.alignment || '');
  const emaAligned = (side === 'LONG' && alignStr.startsWith('bull')) || (side === 'SHORT' && alignStr.startsWith('bear'));
  const macdMomStr = String(snap.indSig?.macd?.histMomentum || '');
  const macdAligned = (side === 'LONG' && macdMomStr === 'expanding_bull') ||
    (side === 'SHORT' && macdMomStr === 'expanding_bear');
  const macdFading = Boolean(macdMomStr) && ((side === 'LONG' && (macdMomStr.includes('fading') || macdMomStr.includes('bear'))) ||
    (side === 'SHORT' && (macdMomStr.includes('fading') || macdMomStr.includes('bull'))));
  const isFastTf = ['1m', '3m', '5m', '10m', '15m'].includes(String(tf || '1H'));
  const hasBreakout = (snap.bo || []).some((x) => x.dir === wantDir);
  const hasAlignedSweep = (snap.liq?.sweeps || []).some((x) => x.kind === wantType && (x.barsAgo ?? 99) <= 20);
  const hasAlignedFvg = (snap.fvg?.active || []).some((x) => x.type === wantType) || (snap.ifvgData?.ifvgs || []).some((x) => x.type === wantType);
  const candleOpposes = !!(snap.candle?.bias && snap.candle.bias !== 'neutral' && snap.candle.bias !== wantType);
  const rsi14 = snap.indSig?.rsi14;
  const rsiExtreme = Number.isFinite(rsi14) && ((side === 'SHORT' && rsi14 <= 33) || (side === 'LONG' && rsi14 >= 67));
  const rawDiv = String(snap.div?.length ? snap.div[0].type : '').toLowerCase();
  const rsiDivOpposes = (side === 'LONG' && rawDiv.includes('bearish') && rawDiv.includes('regular'))
    || (side === 'SHORT' && rawDiv.includes('bullish') && rawDiv.includes('regular'));
  const topPat = snap.pat?.patterns?.[0];
  const patState = String(topPat?.state || '').toUpperCase();
  const patBias = String(topPat?.bias || '').toLowerCase();
  const patternOpposes = (patState === 'CONFIRMED' || patState === 'RETEST')
    && ((side === 'LONG' && patBias === 'bear') || (side === 'SHORT' && patBias === 'bull'));
  const slAtrMultVal = Number((riskDist / Math.max(1e-9, atr)).toFixed(2));
  const slTooWide = slAtrMultVal > (isFastTf ? 2.5 : 2.8);
  const latestSweepObj = [...(snap.liq?.sweeps || [])].filter(Boolean).sort((a, b) => (a.barsAgo ?? 999) - (b.barsAgo ?? 999))[0] || null;
  const smcMini = {
    candle: snap.candle?.signal || 'None',
    rsiDiv: snap.div?.length ? `${snap.div[0].type}` : 'None',
    pattern: topPat?.type || 'None',
    patternState: topPat ? (topPat.state || 'FORMING') : null,
    patternBias: topPat ? (topPat.bias || 'neutral') : null,
    patternTarget: topPat && Number.isFinite(topPat.targetPrice) ? topPat.targetPrice : null,
    killzone: snap.kz?.active ? snap.kz.label : 'Off-KZ',
    latestSweep: latestSweepObj?.label || '',
  };

  // Shared Chart AI Overview (MTF Brain) cross-check: PA/SMC vs EMA+RSI + HTF + Sentiment + SMT!
  const tfReps = [curReport, htfReport].filter((r) => r?.available);
  const sentiment = computeMarketSentiment({ tfReports: tfReps, news: newsArr || [], smt: snap.smt });
  const mtfAlign = checkMtfAlignment({ side, curReport, htfReport, sentiment, smt: snap.smt });
  const fivePillar = evaluateFivePillarAlignment({
    side, price, atr, tr: snap.tr, curReport, htfReport, smt: snap.smt,
    ms: snap.ms, candle: snap.candle, pat: snap.pat, div: snap.div,
    ob: snap.ob, fvg: snap.fvg, ifvgData: snap.ifvgData, brkData: snap.brkData,
    liq: snap.liq, rng: snap.rng, hasBreakout,
  });
  const mtfConflicts = mtfAlign.conflicts;

  const conv = evaluateConviction({
    score, side, checklistPassed, checklistTotal, htfBias, adx,
    winProbPct: winProbInit.winProbPct, beWrPct: winProbInit.beWrPct, evUsd: winProbInit.evUsd,
    newsRisk, costPctOfRisk: minCostEst.costPctOfRisk,
    bbSqueeze: !!snap.indSig?.bb?.squeeze,
    hasBreakout,
    hasSweep: hasAlignedSweep,
    hasFvg: hasAlignedFvg,
    emaAligned, macdAligned, macdFading, slTooWide, candleOpposes, rsiExtreme,
    rsiDivOpposes, patternOpposes, tradeType: record.tradeType,
    recentLossStreak: lossStreak, equityUsd, dailyCapUsd, dailyLossUsd, settings: effSettings,
  });

  const costPerUnitUsd = spec.minUnits > 0 ? (minCostEst.totalCostUsd / spec.minUnits) : 0;
  const sz = sizePositionForAsset({
    pair, entry, sl, quoteToUsd: qUsd, equityUsd, freeMarginUsd,
    targetRiskUsdOverride: conv.targetRiskUsd || 0,
    maxFlexRiskUsd: conv.maxFlexRiskUsd || 0,
    convictionGrade: conv.grade,
    estCostPerUnitUsd: costPerUnitUsd,
    settings: effSettings,
  });
  const previewUnits = sz.ok ? sz.units : spec.minUnits;
  const actualRiskUsd = sz.ok ? sz.riskUsd : (sz.minLotRiskUsd || minRiskUsd);
  const costEst = estimateMarketCosts(pair, { entry, sl, units: previewUnits, quoteToUsd: qUsd, settings: effSettings });
  const rew1Usd = Math.abs(tp1 - entry) * previewUnits * qUsd;
  const rew2Usd = Math.abs(tp2 - entry) * previewUnits * qUsd;

  const winProb = computeWinProbability({
    score, checklistPassed, checklistTotal, htfBias, side, adx, newsRisk,
    learnedSummary, features: featTags,
    riskUsd: Math.max(0.1, actualRiskUsd), rewardUsd: Math.max(0.2, rew1Usd), costUsd: costEst.totalCostUsd,
  });

  // Distilled playbook RAG context (Dipprofit + HowToTrade 60 Patterns & 10 Cheat Sheets + Tickertape)
  const playbookMods = retrievePlaybook(`${pair.label} ${record.tradeType} ${featTags.join(' ')}`, snap, 3) || [];
  const playbookRefs = playbookMods.map((m) => ({
    title: m.title,
    rules: (m.rules || []).slice(0, 2),
  }));

  const mktRaw = getMarketStatus(pair);
  const freshChk = isBarFeedFresh(barsArr, tf, nowMs);
  const mkt = (!mktRaw.canEnter || freshChk.fresh)
    ? mktRaw
    : { open: false, canEnter: false, shouldSquareOff: false, label: 'STALE FEED', reason: freshChk.reason };
  const isChartAiSolid = record.action === 'BUY' || record.action === 'SELL';
  const costPctActual = Number(costEst.costPctOfRisk) || 0;
  const costOk = costPctActual <= tfMaxCostPct;
  const newsOkForLive = newsRisk === 'LOW';
  const armMinBuy = Math.max(60, minScoreBuy - 4);
  const armMaxSell = Math.min(40, maxScoreSell + 4);
  const scoreArmOk = score >= armMinBuy || score <= armMaxSell;
  const chkArmOk = checklistPassed >= minChecklist;
  const useV37 = s.v37TrendEdge !== false;
  const v37RiskDist = Math.max(atr * 1.2, Math.abs(entry - sl));
  const v37SlAtr = Number((v37RiskDist / Math.max(1e-9, atr)).toFixed(2));
  const v37Edge = evaluateTrendEdgeV37({
    side, tf, score, htfBias, mtfAlign, fivePillar,
    macdMomentum: macdMomStr, candleOpposes, rsi14, newsRisk,
    costPctOfRisk: costPctActual, maxCostPct: tfMaxCostPct,
    smtBias: snap.smt?.bias || '', slAtrMult: useV37 ? v37SlAtr : slAtrMultVal,
    patternOpposes,
  });

  const gateBlockers = [];
  if (useV37) {
    if (!v37Edge.ok) gateBlockers.push(v37Edge.reason);
  } else {
    if (!isChartAiSolid && snap.verdict?.blockers?.length) gateBlockers.push(...snap.verdict.blockers.slice(0, 2));
    if (mtfConflicts.length) gateBlockers.push(...mtfConflicts.slice(0, 2));
    if (!costOk) gateBlockers.push(`Cost ${costPctActual.toFixed(1)}% > ${tfMaxCostPct}% cap (${tf})`);
    if (!newsOkForLive) gateBlockers.push(`LIVE requires LOW news (got ${newsRisk})`);
    if (isChartAiSolid && conv.autoMode !== 'LIVE') gateBlockers.push(`Conviction ${conv.grade} allows ${conv.autoMode} only (not LIVE)`);
  }

  // SINGLE SOURCE OF TRUTH: V37 backtest-proven 1H+ trend-continuation (default ON) vs legacy V36 strict ICT gate
  const armQuality = checkSetupQuality({
    side, tradeType: record.tradeType, adx, candleOpposes, smcDetail: smcMini, slAtrMult: slAtrMultVal,
    macdMomentum: macdMomStr, rsi14, entry, sl, tf, group: pair.group, mode: 'ARM',
  });
  const liveGate = checkLiveExecutionGate({
    score, side, checklistPassed, convictionGrade: conv.grade, newsRisk, mtfAlign, costPctOfRisk: costPctActual, tf,
    tradeType: record.tradeType, adx, candleOpposes, smcDetail: smcMini, slAtrMult: slAtrMultVal,
    macdMomentum: macdMomStr, rsi14, entry, sl, group: pair.group, fivePillar, settings: effSettings,
  });
  if (!useV37 && !liveGate.ok && !gateBlockers.includes(liveGate.reason) && !(!costOk && /^Cost drag /i.test(liveGate.reason))) {
    gateBlockers.push(liveGate.reason);
  }
  const canLive = useV37
    ? v37Edge.ok
    : (strictChartAi
      ? (isChartAiSolid && conv.autoMode === 'LIVE' && liveGate.ok)
      : ((isChartAiSolid || conv.autoMode === 'LIVE') && conv.grade !== 'NONE' && mtfAlign.aligned && newsOkForLive && costOk));
  const canArm = (!useV37 || isAutoExecTf(tf)) && armQuality.ok && fivePillar.conflicts.length === 0 && !rsiExtreme && !(snap.indSig?.bb?.squeeze && !hasBreakout)
    && (strictChartAi
      ? (scoreArmOk && chkArmOk && (conv.grade === 'A+' || conv.grade === 'A' || conv.grade === 'B') && (conv.autoMode === 'LIVE' || conv.autoMode === 'ARM') && mtfAlign.aligned && newsRisk !== 'HIGH' && costOk)
      : (conv.autoMode === 'ARM' && newsRisk !== 'HIGH' && costOk));

  // When V37 1H+ edge triggers, use exact backtest-validated market entry + 1.2x ATR floor + 2.0R/3.0R TP1/TP2!
  const v37Active = useV37 && v37Edge.ok;
  const effEntry = v37Active ? fmtPx(price) : entry;
  const effSl = v37Active ? fmtPx(side === 'LONG' ? price - v37RiskDist : price + v37RiskDist) : sl;
  const effTp1 = v37Active ? fmtPx(side === 'LONG' ? price + v37RiskDist * 2.0 : price - v37RiskDist * 2.0) : tp1;
  const effTp2 = v37Active ? fmtPx(side === 'LONG' ? price + v37RiskDist * 3.0 : price - v37RiskDist * 3.0) : tp2;
  const effRiskDist = Math.max(1e-9, Math.abs(effEntry - effSl));
  const v37Grade = (Math.abs(score - 50) >= 16 && Number.isFinite(adx) && adx >= 20) ? 'A+' : 'A';
  const v37MinR = Number(effSettings.minRiskUsd) || 100;
  const v37MaxR = Number(effSettings.maxRiskUsd) || 200;
  const v37TargetRisk = Number((v37Grade === 'A+' ? Math.min(v37MaxR, v37MinR + (v37MaxR - v37MinR) * 0.85) : (v37MinR + (v37MaxR - v37MinR) * 0.5)).toFixed(2));
  const effSz = v37Active
    ? sizePositionForAsset({
      pair, entry: effEntry, sl: effSl, quoteToUsd: qUsd, equityUsd, freeMarginUsd,
      targetRiskUsdOverride: v37TargetRisk, maxFlexRiskUsd: v37MaxR, convictionGrade: v37Grade,
      estCostPerUnitUsd: costPerUnitUsd, settings: effSettings,
    })
    : sz;
  const effUnits = effSz.ok ? effSz.units : previewUnits;
  const effCostEst = v37Active
    ? estimateMarketCosts(pair, { entry: effEntry, sl: effSl, units: effUnits, quoteToUsd: qUsd, settings: effSettings })
    : costEst;
  const effCostOk = (Number(effCostEst.costPctOfRisk) || 0) <= tfMaxCostPct;
  const effTradeType = v37Active ? 'V37 Trend Continuation (1H+ MTF+EMA+MACD)' : record.tradeType;
  const effConvGrade = v37Active ? v37Grade : conv.grade;
  const effConvPts = v37Active ? (v37Grade === 'A+' ? 82 : 72) : conv.convictionPts;
  const effRew1Usd = v37Active ? Math.abs(effTp1 - effEntry) * effUnits * qUsd : rew1Usd;
  const effRew2Usd = v37Active ? Math.abs(effTp2 - effEntry) * effUnits * qUsd : rew2Usd;

  const closedChip = (mkt.open && mkt.label) ? mkt.label : 'MKT CLOSED';
  const statusLabel = !mkt.canEnter
    ? closedChip
    : newsRisk === 'HIGH'
      ? 'NEWS BLOCK'
      : !effSz.ok
        ? 'SIZE BLOCK'
        : !effCostOk
          ? 'COST BLOCK'
          : canLive
            ? 'LIVE READY'
            : canArm
              ? 'ARM PLAN'
              : 'HOLD';
  const action = (!mkt.canEnter || !effSz.ok || !effCostOk || (!v37Active && conv.grade === 'NONE'))
    ? 'WAIT'
    : statusLabel === 'LIVE READY'
      ? (side === 'LONG' ? 'BUY' : 'SELL')
      : 'WAIT';

  const smtBonus = (snap.smt?.signals?.length || 0) > 0 && snap.smt?.bias === (side === 'LONG' ? 'bull' : 'bear') ? 40 : 0;
  const priority = (statusLabel === 'LIVE READY' ? 1000 : statusLabel === 'ARM PLAN' ? 600 : (statusLabel === 'MKT CLOSED' || statusLabel === closedChip) ? 10 : statusLabel === 'SIZE BLOCK' ? 80 : statusLabel === 'NEWS BLOCK' ? 100 : statusLabel === 'COST BLOCK' ? 120 : 200)
    + conv.convictionPts * 2 + checklistPassed * 8 + smtBonus;

  const pillars = (snap.conf?.pillars || []).map((p) => ({
    name: p.name,
    score: Math.max(0, Math.min(100, Math.round(50 + (Number(p.score) || 0) * 1.6))),
    rawScore: Number(p.score) || 0,
    bias: p.bias,
    note: p.note,
  }));
  const reasons = (snap.verdict?.reasons || []).length ? snap.verdict.reasons : [record.tradeType];
  const planReason = `${record.tradeType}: ${reasons.join(' · ')}`;
  const checklistSteps = (snap.checklist?.steps || []).map((st) => ({ label: st.label, ok: !!st.ok, note: st.note || '' }));
  const latestMs = snap.ms?.events?.length ? snap.ms.events[snap.ms.events.length - 1] : null;
  const smcDetail = {
    obs: (snap.ob?.active || []).length,
    fvgs: (snap.fvg?.active || []).length,
    ifvgs: (snap.ifvgData?.ifvgs || []).length,
    bprs: (snap.ifvgData?.bprs || []).length,
    breakers: (snap.brkData?.blocks || []).length,
    idms: (snap.idms || []).filter((x) => !x.swept).length,
    sweeps: (snap.liq?.sweeps || []).map((x) => x.label).slice(0, 2),
    bosChoch: latestMs ? `${latestMs.kind} ${latestMs.dir}` : (snap.ms?.bias || 'neutral'),
    smt: snap.smt?.available ? (snap.smt.signals?.length ? `${snap.smt.signals[0].label} vs ${snap.smt.corrLabel}` : `No div vs ${snap.smt.corrLabel}`) : 'N/A',
    killzone: snap.kz?.active ? snap.kz.label : 'Off-KZ',
    candle: snap.candle?.signal || 'None',
    rsiDiv: snap.div?.length ? `${snap.div[0].type}` : 'None',
    pattern: snap.pat?.patterns?.length ? snap.pat.patterns[0].type : 'None',
    patternState: snap.pat?.patterns?.length ? (snap.pat.patterns[0].state || 'FORMING') : null,
    patternBias: snap.pat?.patterns?.length ? (snap.pat.patterns[0].bias || 'neutral') : null,
    patternTarget: snap.pat?.patterns?.length && Number.isFinite(snap.pat.patterns[0].targetPrice) ? snap.pat.patterns[0].targetPrice : null,
    patternSl: snap.pat?.patterns?.length && Number.isFinite(snap.pat.patterns[0].invalidationSl) ? snap.pat.patterns[0].invalidationSl : null,
    patternConf: snap.pat?.patterns?.length ? (snap.pat.patterns[0].confidence ?? null) : null,
    bbState: record.bbState || 'n/a',
    emaRsiBias: record.emaRsiBias || '—',
    regime: record.regime || '—',
  };
  const fundamentals = snap.fundamentals?.available ? {
    regime: snap.fundamentals.regime,
    rangePos52: Number((snap.fundamentals.rangePos52 ?? 50).toFixed(1)),
    volRatio: Number((snap.fundamentals.volRatio ?? 1).toFixed(2)),
    annVolPct: Number((snap.fundamentals.annVolPct ?? 0).toFixed(1)),
  } : null;

  const nowIso = new Date().toISOString();
  return {
    recId: `${pair.key}|${tf}`,
    engine: ALIGNED_ENGINE_VERSION,
    symbol: pair.key,
    display: pair.label,
    group: pair.group,
    tag: pair.tag,
    tf,
    price,
    action,
    statusLabel,
    gateBlockers,
    costPctCap: tfMaxCostPct,
    marketOpen: mkt.open,
    canEnter: mkt.canEnter,
    marketLabel: mkt.label,
    marketReason: mkt.reason,
    score,
    side,
    entry: effEntry,
    sl: effSl,
    tp1: effTp1,
    tp2: effTp2,
    atr,
    rr: Number((Math.abs(effTp1 - effEntry) / effRiskDist).toFixed(2)),
    slAtrMult: Number((effRiskDist / Math.max(1e-9, atr)).toFixed(2)),
    checklistPassed,
    checklistTotal,
    checklistSteps,
    tradeType: effTradeType,
    htfBias,
    mtfAlign,
    fivePillar,
    v37Edge,
    newsRisk,
    newsNote: relEvents[0]?.title || newsArr?.[0]?.title || '',
    reasons: v37Active ? [v37Edge.reason, ...reasons].slice(0, 3) : reasons,
    planReason: v37Active ? `${effTradeType}: ${v37Edge.reason}` : planReason,
    pillars,
    smcDetail,
    fundamentals,
    playbookRefs,
    features: featTags,
    costEst: effCostEst,
    winProb,
    projection: effSz.ok ? {
      worstSlNetUsd: Number((-(effSz.riskUsd + effCostEst.totalCostUsd)).toFixed(2)),
      tp1NetUsd: Number((effRew1Usd - effCostEst.totalCostUsd).toFixed(2)),
      tp2NetUsd: Number((effRew2Usd - effCostEst.totalCostUsd).toFixed(2)),
      evUsd: winProb.evUsd,
    } : null,
    estRiskUsd: effSz.ok ? effSz.riskUsd : null,
    estMarginUsd: effSz.ok ? effSz.marginUsd : null,
    targetRiskUsd: v37Active ? v37TargetRisk : (conv.targetRiskUsd || 0),
    maxFlexRiskUsd: v37Active ? v37MaxR : (conv.maxFlexRiskUsd || 0),
    convictionGrade: effConvGrade,
    convictionPts: effConvPts,
    convictionSummary: v37Active ? `${v37Grade} (${effConvPts}/100) · Risk $${v37TargetRisk.toFixed(2)} · V37 1H+` : conv.summary,
    flexNote: effSz.flexNote || '',
    adx,
    sizeOk: effSz.ok,
    sizeBlockReason: effSz.ok ? '' : effSz.reason,
    lots: effSz.ok ? effSz.lots : null,
    lotLabel: effSz.ok ? effSz.lotLabel : '',
    venue: effSz.venue || spec.venue,
    minSpecLabel: effSz.minSpecLabel || formatMinSpec(spec),
    leverageUsed: effSz.leverageUsed || spec.defaultLev,
    minLotRiskUsd: effSz.minLotRiskUsd ?? null,
    minLotMarginUsd: effSz.minLotMarginUsd ?? null,
    priority,
    scannedAt: nowIso,
    scannedAtIst: fmtIstFn(nowIso),
    entryMeta: {
      score, checklistPassed, checklistTotal, htfBias, mtfAlign, fivePillar, v37Edge, adx, newsRisk,
      slAtrMult: Number((effRiskDist / Math.max(1e-9, atr)).toFixed(2)),
      macdMomentum: macdMomStr, rsi14: Number.isFinite(rsi14) ? Number(rsi14.toFixed(1)) : null,
      candleOpposes, group: pair.group,
      features: featTags,
      smcDetail,
      playbookTitles: playbookRefs.map((p) => p.title),
    },
  };
}
