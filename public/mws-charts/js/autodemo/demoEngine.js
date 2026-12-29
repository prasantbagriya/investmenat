// Autonomous AI Demo ($100) Paper Trading Engine.
// Scans active multi-market pairs using the FULL 6-layer rule system (deepScanner.js),
// builds ranked recommendations, arms conditional entry triggers, auto-executes inside $100 cap,
// manages SL / TP1 (50% + move SL->BE) / TP2, writes Hinglish Post-Mortem diagnostics,
// sends real-time notifications, and feeds every outcome back into selfLearner.js.

import { runDeepRuleScan } from '../quant/deepScanner.js?v=38';
import {
  getAlignedThresholds,
  getHtfForTf,
  checkMtfAlignment,
  checkSetupQuality,
  evaluateFivePillarAlignment,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  checkLiveExecutionGate,
  isAutoExecTf,
  evaluateTrendEdgeV37,
} from '../quant/alignedRules.js?v=38';
import { correlatedPairFor, relevantCurrencies } from '../quant/smc.js?v=33';
import { computeMarketSentiment } from '../quant/mtfBrain.js?v=33';
import { rowsToBars } from '../quant/mtf.js';
import { recordDemoTradeOutcome, getCombinedLearningSummary } from '../quant/selfLearner.js';
import { ACTIVE_PAIRS, PAIR_BY_KEY } from './symbols.js';
import { getMarketStatus } from './marketHours.js?v=38';
import { sizePositionForAsset, getLotSpec, formatMinSpec } from './lotSpecs.js?v=33';
import { evaluateConviction } from './convictionEngine.js?v=33';
import { checkPortfolioGuard } from './portfolioGuard.js?v=33';
import { estimateMarketCosts, computeWinProbability } from './demoCosts.js?v=38';
import { renderTradeScreenshot, fmtIstFull, syncShotToCloud, syncLedgerToCloud } from './chartShot.js';
import {
  getAccount,
  saveAccount,
  saveRecommendations,
  getRecommendations,
  saveTrade,
  getTrades,
  addEventLog,
  addAiLog,
  saveScreenshot,
  markScreenshotSynced,
} from './demoStore.js?v=33';

const _lastPrices = new Map();
const _lastBars = new Map();
const _lastRecsByKey = new Map();
let _lastFfEvents = [];
const _notifiedKeys = new Set();
let _apiGetRef = null;

export function setDemoApiGet(fn) {
  if (typeof fn === 'function') _apiGetRef = fn;
}

async function captureAndSyncShot(phase, trade, account, trades) {
  try {
    let bars = _lastBars.get(trade.symbol) || null;
    if (!bars && _apiGetRef) {
      try {
        const r = await _apiGetRef(`/api/history?key=${encodeURIComponent(trade.symbol)}&tf=${encodeURIComponent(trade.tf || '1H')}`);
        if (r?.bars?.length >= 10) {
          bars = rowsToBars(r.bars);
          _lastBars.set(trade.symbol, bars);
        }
      } catch {}
    }
    const shot = renderTradeScreenshot({ phase, trade, bars });
    if (!shot) return null;
    await saveScreenshot(shot);
    trade.shotIds = [...(trade.shotIds || []), shot.shotId];
    if (phase === 'OPEN') trade.openShotId = shot.shotId;
    if (phase === 'CLOSE') trade.closeShotId = shot.shotId;
    await saveTrade(trade);

    // Fire-and-forget cloud sync to owner-private Firebase Firestore (users/{uid}/cloudSync)
    syncShotToCloud(shot).then(async (res) => {
      if (res?.ok) {
        await markScreenshotSynced(shot.shotId, res.path, res.syncedAt);
        await addEventLog({ kind: 'sync', symbol: trade.symbol, message: `Shot synced to Firebase server (${phase} ${trade.display})` });
      }
    }).catch(() => {});
    syncLedgerToCloud(account, trades).catch(() => {});
    return shot;
  } catch {
    return null;
  }
}

function safeNotify(title, body, kind = 'info') {
  if (typeof window === 'undefined') return;
  import('../app/notifyEngine.js')
    .then((m) => m.fireNotification?.(title, body, kind))
    .catch(() => {});
}

function notifyOnce(dedupeKey, title, body, kind = 'info') {
  const day = new Date().toISOString().slice(0, 10);
  const full = `${dedupeKey}|${day}`;
  if (_notifiedKeys.has(full)) return false;
  _notifiedKeys.add(full);
  safeNotify(title, body, kind);
  return true;
}

export function quoteToUsdRate(pair, price, settings = {}) {
  const usdInr = Number(settings.usdInr) > 0 ? Number(settings.usdInr) : 85;
  const usdJpy = Number(settings.usdJpy) > 0 ? Number(settings.usdJpy) : 155;
  const key = String(pair?.key || '').toUpperCase();
  if (pair?.group === 'india' || key.startsWith('NSE:') || key.startsWith('BSE:')) {
    return 1 / usdInr;
  }
  if (key.includes('USDJPY')) {
    return price > 0 ? 1 / price : 1 / usdJpy;
  }
  if (key.includes('JPY')) {
    return 1 / usdJpy;
  }
  return 1.0;
}

export function priceFmt(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (Math.abs(n) >= 10) return n.toFixed(2);
  return n.toFixed(5);
}

export function usdFmt(v) {
  const n = Number(v) || 0;
  return `${n >= 0 ? '' : '-'}$${Math.abs(n).toFixed(2)}`;
}

/**
 * STRICT Real-Lot position sizing for a $100 account across ANY market (IN / FX / Metal / FUT / CR).
 * Supports conviction-based targetRiskUsd ($1-$10) and safe min-lot flex within maxFlexRiskUsd.
 */
export function computeDemoSize({ account, pair, entry, sl, freeMarginUsd, equityUsd, targetRiskUsdOverride = 0, maxFlexRiskUsd = 0, convictionGrade = '' }) {
  const s = account.settings || {};
  const qUsd = quoteToUsdRate(pair, entry, s);
  const unitCost = estimateMarketCosts(pair, { entry, sl, units: 1, quoteToUsd: qUsd, settings: s });
  return sizePositionForAsset({
    pair,
    entry,
    sl,
    quoteToUsd: qUsd,
    equityUsd: equityUsd || (account.cashUsd + account.lockedMarginUsd),
    freeMarginUsd,
    targetRiskUsdOverride,
    maxFlexRiskUsd,
    convictionGrade,
    estCostPerUnitUsd: unitCost.totalCostUsd,
    settings: s,
  });
}

function getRecentLossStreak(trades = []) {
  const closed = trades
    .filter((t) => t.status === 'CLOSED' && (t.postMortem?.outcome === 'WIN' || t.postMortem?.outcome === 'LOSS'))
    .sort((a, b) => String(b.closedAt || '').localeCompare(String(a.closedAt || '')));
  let streak = 0;
  for (const t of closed) {
    if (t.postMortem.outcome === 'LOSS') streak++;
    else break;
  }
  return streak;
}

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

export function computeOpenUnrealized(trade, livePrice) {
  if (!trade || (trade.status !== 'OPEN' && trade.status !== 'PARTIAL')) {
    return { grossUsd: 0, estExitCostUsd: 0, netUnrealizedUsd: 0, alreadyBookedNet: 0, totalNetIfClosedNow: 0 };
  }
  const px = Number(livePrice);
  const rem = Number(trade.remainingUnits) || 0;
  const init = Number(trade.initialUnits) || rem || 1;
  const grossUsd = (Number.isFinite(px) && px > 0)
    ? (px - trade.entry) * (trade.side === 'LONG' ? 1 : -1) * rem * (trade.quoteToUsd || 1)
    : 0;
  const remFrac = init > 0 ? Math.min(1, Math.max(0, rem / init)) : 1;
  const c = trade.costs || {};
  const estExitCostUsd = ((Number(c.commExitUsd) || 0) + (Number(c.spreadUsd) || 0) + (Number(c.slippageUsd) || 0)) * remFrac;
  const netUnrealizedUsd = grossUsd - estExitCostUsd;
  const alreadyBookedNet = trade.realizedPnlUsd != null ? Number(trade.realizedPnlUsd) : Number(trade.totalPnlUsd || 0);
  return {
    grossUsd: Number(grossUsd.toFixed(4)),
    estExitCostUsd: Number(estExitCostUsd.toFixed(4)),
    netUnrealizedUsd: Number(netUnrealizedUsd.toFixed(4)),
    alreadyBookedNet: Number(alreadyBookedNet.toFixed(4)),
    totalNetIfClosedNow: Number((alreadyBookedNet + netUnrealizedUsd).toFixed(4)),
  };
}

export function positionUnrealizedUsd(trade, livePrice) {
  return computeOpenUnrealized(trade, livePrice).netUnrealizedUsd;
}

export function computeLiveEquity(account, trades, priceMap = _lastPrices) {
  let unrealizedGross = 0;
  let unrealizedNet = 0;
  let estExitCosts = 0;
  let openRiskUsd = 0;
  let openCount = 0;
  let armedCount = 0;
  for (const t of trades) {
    if (t.status === 'ARMED') armedCount++;
    if (t.status === 'OPEN' || t.status === 'PARTIAL') {
      openCount++;
      if (!t.tp1Hit) openRiskUsd += Number(t.riskUsd || 0);
      const px = priceMap.get(t.symbol) ?? t.lastPrice ?? t.entry;
      const u = computeOpenUnrealized(t, px);
      unrealizedGross += u.grossUsd;
      unrealizedNet += u.netUnrealizedUsd;
      estExitCosts += u.estExitCostUsd;
    }
  }
  const grossEquityUsd = account.cashUsd + account.lockedMarginUsd + unrealizedGross;
  const equityUsd = account.cashUsd + account.lockedMarginUsd + unrealizedNet;
  const freeMarginUsd = Math.max(0, account.cashUsd);
  return {
    equityUsd: Number(equityUsd.toFixed(2)),
    grossEquityUsd: Number(grossEquityUsd.toFixed(2)),
    unrealizedUsd: Number(unrealizedNet.toFixed(2)),
    unrealizedGrossUsd: Number(unrealizedGross.toFixed(2)),
    estExitCostsUsd: Number(estExitCosts.toFixed(2)),
    openRiskUsd: Number(openRiskUsd.toFixed(2)),
    freeMarginUsd: Number(freeMarginUsd.toFixed(2)),
    openCount,
    armedCount,
  };
}

export function shouldTriggerEntry(plan, prevPrice, currPrice, atr = 0) {
  if (!plan || !Number.isFinite(currPrice) || currPrice <= 0) return false;
  if (plan.status === 'LIVE') return true;
  const tol = Math.max(atr * 0.2, plan.entry * 0.0014);
  if (Math.abs(currPrice - plan.entry) <= tol) return true;
  if (Number.isFinite(prevPrice) && prevPrice > 0) {
    if ((prevPrice < plan.entry && currPrice >= plan.entry) || (prevPrice > plan.entry && currPrice <= plan.entry)) {
      return true;
    }
  }
  return false;
}

export function buildPostMortem(trade) {
  const pnl = Number(trade.totalPnlUsd || 0);
  const won = pnl > 0.005;
  const lost = pnl < -0.005;
  const rMult = trade.riskUsd > 0 ? Number((pnl / trade.riskUsd).toFixed(2)) : 0;
  const holdMin = trade.closedAt && trade.openedAt
    ? Math.max(1, Math.round((Date.parse(trade.closedAt) - Date.parse(trade.openedAt)) / 60000))
    : 0;
  const snap = trade.entryMeta || {};
  const tags = [];
  const reasons = [];

  if (lost) {
    const htf = String(snap.htfBias || '').toUpperCase();
    if ((trade.side === 'LONG' && htf.includes('BEAR')) || (trade.side === 'SHORT' && htf.includes('BULL'))) {
      tags.push('HTF_CONFLICT');
      reasons.push(`HTF trend (${snap.htfBias}) trade ke opposite tha`);
    }
    if (Number.isFinite(snap.adx) && snap.adx < 22) {
      tags.push('LOW_ADX_CHOP');
      reasons.push(`Weak trend / chop market (ADX ${snap.adx.toFixed(0)})`);
    }
    if ((snap.checklistPassed ?? 9) < 5) {
      tags.push('LOW_SMC_SCORE');
      reasons.push(`SMC checklist weak tha (${snap.checklistPassed}/${snap.checklistTotal || 9})`);
    }
    if (snap.newsRisk === 'HIGH' || snap.newsRisk === 'MEDIUM') {
      tags.push('NEWS_SPIKE_RISK');
      reasons.push(`News risk ${snap.newsRisk} tha`);
    }
    if (snap.slAtrMult > 0 && snap.slAtrMult < 1.15) {
      tags.push('TIGHT_SL_NOISE');
      reasons.push(`SL bahut tight tha (${snap.slAtrMult.toFixed(2)}x ATR) — noise ne hit kar diya`);
    }
    if ((snap.features || []).includes('MACD_Mixed_Or_Fade')) {
      tags.push('COUNTER_MACD');
      reasons.push('MACD momentum trade direction ko support nahi kar raha tha');
    }
    if (holdMin > 0 && holdMin <= 20) {
      tags.push('FAST_STOPOUT');
      reasons.push(`Sirf ${holdMin} min mein SL hit — liquidity sweep/timing jaldi ho gayi`);
    }
    if (!reasons.length) reasons.push('Normal statistical loss — setup valid tha par market reversal aa gaya (SL protected $100 fund).');
  } else if (won) {
    if (trade.exitReason === 'TP2' || trade.exitReason === 'TP2_EXT') {
      tags.push(trade.exitReason === 'TP2_EXT' ? 'RUNNER_EXTENDED_WIN' : 'FULL_TP2_WIN');
      reasons.push(trade.exitReason === 'TP2_EXT' ? `Extended TP2 runner (#${trade.tpExtCount || 1}) hit hua` : 'Full plan execute hua: TP1 (50% book + BE) ke baad runner TP2 tak gaya');
    } else if (trade.exitReason === 'TP2_TRAIL') {
      tags.push('RUNNER_TRAIL_WIN');
      reasons.push(`TP2 extended (#${trade.tpExtCount || 1}) ke baad trailing SL profit lock par close`);
    } else if (trade.exitReason === 'TP1_BE') {
      tags.push('TP1_THEN_BE');
      reasons.push('TP1 par 50% book hua, runner BE par risk-free exit hua');
    } else {
      tags.push('MANUAL_PROFIT');
      reasons.push('Profit mein manually close kiya gaya');
    }
    if ((snap.features || []).includes('OB_FVG_Confluence')) reasons.push('OB + FVG SMC confluence ne strong reaction diya');
    if ((snap.features || []).includes('BB_Squeeze_Setup')) reasons.push('BB Squeeze breakout ne strong momentum diya');
    if (Number.isFinite(snap.adx) && snap.adx >= 25) reasons.push(`Strong ADX (${snap.adx.toFixed(0)}) ne move sustain kiya`);
  } else {
    tags.push('BREAKEVEN');
    reasons.push('Breakeven exit — capital protected raha.');
  }

  return {
    outcome: won ? 'WIN' : lost ? 'LOSS' : 'BE',
    rMultiple: rMult,
    holdMin,
    mistakeTags: lost ? tags : [],
    winTags: won ? tags : [],
    summary: won
      ? `Kyu Sahi Gaya: ${reasons.join(' · ')}`
      : lost
        ? `Kyu Galaat Hua: ${reasons.join(' · ')}`
        : reasons.join(' · '),
    lessonsLearned: lost
      ? `Next time avoid: ${tags.join(', ') || 'tight stop / weak trigger'}`
      : won
        ? `Repeat edge: ${(snap.features || []).slice(0, 3).join(', ') || 'disciplined execution'}`
        : 'Capital preserved.',
  };
}

function updatePeakDrawdown(account, equityUsd) {
  if (equityUsd > (account.peakEquityUsd || account.startingBalance)) {
    account.peakEquityUsd = Number(equityUsd.toFixed(2));
  }
  const peak = account.peakEquityUsd || account.startingBalance;
  const dd = peak > 0 ? ((peak - equityUsd) / peak) * 100 : 0;
  if (dd > (account.maxDrawdownPct || 0)) account.maxDrawdownPct = Number(dd.toFixed(2));
}

export async function openTradeFromRec(rec, triggerPrice, { account, trades, triggerNote = 'AUTO TRIGGER', isAuto = true }) {
  const pair = PAIR_BY_KEY[rec.symbol] || { key: rec.symbol, label: rec.display, group: rec.group || 'forex' };
  const allowedMkts = Array.isArray(account.settings?.allowedMarkets) && account.settings.allowedMarkets.length ? account.settings.allowedMarkets : ['forex'];
  if (!allowedMkts.includes(String(pair.group || '').toLowerCase())) {
    return { ok: false, reason: `Market '${pair.group}' disabled (Forex-only mode)` };
  }
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Market closed / near close` };
  const recTf = rec.tf || account.settings?.tf || '1H';
  const th = getAlignedThresholds(account.settings || {}, recTf);
  const existingOpen = trades.find((t) => t.symbol === rec.symbol && (t.status === 'OPEN' || t.status === 'PARTIAL'));
  if (existingOpen) return { ok: false, reason: 'Already open on this symbol' };
  if (isAuto && th.reentryCooldownMin > 0) {
    const lastClosed = trades
      .filter((t) => t.symbol === rec.symbol && t.status === 'CLOSED' && t.closedAt)
      .sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt))[0];
    if (lastClosed) {
      const elapsedMin = (Date.now() - Date.parse(lastClosed.closedAt)) / 60000;
      if (elapsedMin >= 0 && elapsedMin < th.reentryCooldownMin) {
        return { ok: false, reason: `Cooldown active on ${rec.display} (${Math.ceil(th.reentryCooldownMin - elapsedMin)}m left)` };
      }
    }
  }
  const pf = checkPortfolioGuard(trades, { symbol: rec.symbol, side: rec.side, maxActivePerSymbol: th.maxOpenPerSymbol, maxMetalsSameDir: 1, maxJpySameDir: 1, maxUsdSameDir: 1 });
  if (!pf.ok) return { ok: false, blocked: pf.blocked, reason: pf.reason };
  if (isAuto) {
    const useV37L = account.settings?.v37TrendEdge !== false;
    if (useV37L && !isAutoExecTf(recTf)) {
      return { ok: false, reason: `LTF watch-only (${recTf}) — V37 auto-trades 1H+` };
    }
    const v37MetaL = rec.v37Edge || rec.entryMeta?.v37Edge || null;
    if (useV37L && v37MetaL?.ok) {
      if (String(rec.newsRisk || 'LOW').toUpperCase() !== 'LOW') {
        return { ok: false, reason: `V37 requires LOW news (got ${rec.newsRisk})` };
      }
    } else {
      const gate = checkLiveExecutionGate({
        score: rec.score,
        side: rec.side || '',
        checklistPassed: rec.checklistPassed,
        convictionGrade: rec.convictionGrade,
        newsRisk: rec.newsRisk || 'LOW',
        mtfAlign: rec.mtfAlign || rec.entryMeta?.mtfAlign || null,
        costPctOfRisk: Number(rec.costEst?.costPctOfRisk) || 0,
        tf: recTf,
        tradeType: rec.tradeType || '',
        adx: rec.adx ?? rec.entryMeta?.adx ?? null,
        candleOpposes: rec.entryMeta?.candleOpposes ?? false,
        smcDetail: rec.smcDetail || rec.entryMeta?.smcDetail || null,
        slAtrMult: rec.slAtrMult ?? rec.entryMeta?.slAtrMult ?? null,
        macdMomentum: rec.entryMeta?.macdMomentum || '',
        rsi14: rec.entryMeta?.rsi14 ?? null,
        entry: Number(rec.entry) || null,
        sl: Number(rec.sl) || null,
        group: rec.group || '',
        fivePillar: rec.fivePillar || rec.entryMeta?.fivePillar || null,
        settings: account.settings || {},
      });
      if (!gate.ok) return { ok: false, reason: gate.reason };
    }
  } else if (rec.mtfAlign && !rec.mtfAlign.aligned) {
    return { ok: false, reason: `MTF/Overview conflict: ${(rec.mtfAlign.conflicts || [])[0] || 'unaligned'}` };
  }

  const liveStats = computeLiveEquity(account, trades);
  if (liveStats.openCount >= (account.settings?.maxOpen || 5)) {
    return { ok: false, reason: `Max open trades (${account.settings?.maxOpen || 5}) reached` };
  }
  const today = new Date().toISOString().slice(0, 10);
  const capPct = Number(account.settings?.dailyLossCapPct) || 1.0;
  const capUsd = (account.startingBalance || 100000) * (capPct / 100);
  const realizedDailyLoss = account.dailyLossDate === today ? (Number(account.dailyLossUsd) || 0) : 0;
  const floatingLoss = Math.max(0, -(liveStats.unrealizedUsd || 0));
  if (realizedDailyLoss + floatingLoss >= capUsd) {
    return { ok: false, reason: `Fund Guard: Daily loss cap (-$${capUsd.toFixed(2)} / ${capPct}%) hit (realized $${realizedDailyLoss.toFixed(2)} + floating $${floatingLoss.toFixed(2)})!` };
  }
  if (rec.newsRisk === 'HIGH') {
    return { ok: false, reason: 'Blocked: High-Impact news risk' };
  }

  const entry = Number(triggerPrice) > 0 ? Number(triggerPrice) : Number(rec.entry);
  const sl = Number(rec.sl);
  const side = rec.side;
  const riskDist = Math.abs(entry - sl);
  if (riskDist <= 0) return { ok: false, reason: 'Invalid stop loss' };
  if ((side === 'LONG' && sl >= entry) || (side === 'SHORT' && sl <= entry)) {
    return { ok: false, reason: 'Live price crossed invalidation SL before entry' };
  }

  const sz = computeDemoSize({
    account,
    pair,
    entry,
    sl,
    freeMarginUsd: liveStats.freeMarginUsd,
    equityUsd: liveStats.equityUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
  });
  if (!sz.ok) return sz;

  const rawTp1 = Number(rec.tp1);
  const safeTp1 = Number.isFinite(rawTp1) && rawTp1 > 0 ? rawTp1 : (side === 'LONG' ? entry + riskDist * 1.5 : entry - riskDist * 1.5);
  const tp1 = side === 'LONG' ? Math.max(safeTp1, entry + riskDist * 1.5) : Math.min(safeTp1, entry - riskDist * 1.5);
  const rawTp2 = Number(rec.tp2);
  const tp2 = side === 'LONG'
    ? Math.max(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : 0, entry + riskDist * 2.2, tp1 + riskDist * 1.0)
    : Math.min(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : Infinity, entry - riskDist * 2.2, tp1 - riskDist * 1.0);

  // Realistic Commission + Spread + Slippage calculation
  const costEst = estimateMarketCosts(pair, {
    entry,
    sl,
    units: sz.units,
    quoteToUsd: sz.quoteToUsd,
    settings: account.settings || {},
  });
  const learned = await getCombinedLearningSummary().catch(() => null);
  const rewardAtTp1Usd = Math.abs(tp1 - entry) * sz.units * sz.quoteToUsd;
  const winProb = computeWinProbability({
    score: rec.score,
    checklistPassed: rec.checklistPassed,
    checklistTotal: rec.checklistTotal,
    htfBias: rec.htfBias,
    side,
    adx: rec.adx,
    newsRisk: rec.newsRisk,
    learnedSummary: learned,
    features: rec.features || [],
    riskUsd: sz.riskUsd,
    rewardUsd: rewardAtTp1Usd,
    costUsd: costEst.totalCostUsd,
  });

  // Remove any armed order for same symbol
  const armed = trades.find((t) => t.symbol === rec.symbol && t.status === 'ARMED');
  if (armed) {
    armed.status = 'CANCELLED';
    armed.exitReason = 'REPLACED_BY_OPEN';
    armed.updatedAt = new Date().toISOString();
    await saveTrade(armed);
  }

  const trade = {
    id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: rec.symbol,
    display: rec.display,
    group: rec.group,
    tag: rec.tag,
    tf: rec.tf,
    side,
    status: 'OPEN',
    entry,
    plannedEntry: rec.entry,
    slippagePct: rec.entry > 0 ? Number((((entry - rec.entry) / rec.entry) * 100).toFixed(3)) : 0,
    sl,
    currentSl: sl,
    tp1,
    tp2,
    tp1Hit: false,
    initialUnits: sz.units,
    remainingUnits: sz.units,
    lots: sz.lots,
    lotLabel: sz.lotLabel,
    contractSize: sz.contractSize,
    minLot: sz.minLot,
    lotStep: sz.lotStep,
    unitStep: sz.unitStep,
    minUnits: sz.minUnits,
    venue: sz.venue,
    minSpecLabel: sz.minSpecLabel,
    leverageUsed: sz.leverageUsed,
    canPartialClose: sz.canPartialClose,
    tp1CloseUnits: sz.tp1CloseUnits,
    quoteToUsd: sz.quoteToUsd,
    initialMarginUsd: sz.marginUsd,
    lockedMarginUsd: sz.marginUsd,
    notionalUsd: sz.notionalUsd,
    riskUsd: sz.riskUsd,
    targetRiskUsd: sz.targetRiskUsd,
    flexNote: sz.flexNote || '',
    planLocked: true,
    convictionGrade: rec.convictionGrade || '',
    convictionPts: rec.convictionPts ?? null,
    convictionSummary: rec.convictionSummary || '',
    effLev: sz.effLev,
    costs: {
      ...costEst,
      commEntryChargedUsd: costEst.commEntryUsd,
      commExitChargedUsd: 0,
      spreadChargedUsd: 0,
      slippageChargedUsd: 0,
    },
    winProb,
    pillars: rec.pillars || [],
    planReason: rec.planReason || (rec.reasons || []).join(' · '),
    grossPnlUsd: 0,
    realizedPnlUsd: Number((-costEst.commEntryUsd).toFixed(4)),
    totalPnlUsd: Number((-costEst.commEntryUsd).toFixed(4)),
    lastPrice: entry,
    openedAt: new Date().toISOString(),
    openedAtIst: fmtIstFull(Date.now()),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    closedAt: '',
    closedAtIst: '',
    exitPrice: null,
    exitReason: '',
    triggerNote,
    shotIds: [],
    entryMeta: {
      score: rec.score,
      action: rec.action,
      tradeType: rec.tradeType,
      checklistPassed: rec.checklistPassed,
      checklistTotal: rec.checklistTotal,
      htfBias: rec.htfBias,
      emaRsiBias: rec.emaRsiBias,
      bbState: rec.bbState,
      regime: rec.regime,
      newsRisk: rec.newsRisk,
      adx: rec.adx,
      slAtrMult: rec.slAtrMult,
      reasons: rec.reasons || [],
      features: rec.features || [],
      learnedWrAtEntry: rec.learnedWrAtEntry ?? null,
    },
    aiEntryNote: `Rule Entry (${triggerNote}): ${rec.tradeType} | Score ${rec.score}/100 | SMC ${rec.checklistPassed}/${rec.checklistTotal} | HTF ${rec.htfBias} | ${(rec.reasons || []).join('; ')}`,
    aiPostMortem: '',
    postMortem: null,
  };

  // Charge entry commission immediately so cashUsd + lockedMargin === start + netRealized ALWAYS holds
  account.cashUsd = Number((account.cashUsd - sz.marginUsd - costEst.commEntryUsd).toFixed(4));
  account.lockedMarginUsd = Number((account.lockedMarginUsd + sz.marginUsd).toFixed(4));
  account.realizedPnlUsd = Number(((account.realizedPnlUsd || 0) - costEst.commEntryUsd).toFixed(4));
  account.totalFeesUsd = Number(((account.totalFeesUsd || 0) + costEst.commEntryUsd).toFixed(4));
  await saveAccount(account);
  await saveTrade(trade);
  trades.unshift(trade);
  await captureAndSyncShot('OPEN', trade, account, trades);

  await addAiLog({
    symbol: trade.symbol,
    tf: trade.tf,
    tradeId: trade.id,
    kind: 'entry',
    prompt: `${triggerNote} ${trade.side} ${trade.display} @ ${priceFmt(entry)}`,
    reply: `${trade.aiEntryNote} | WinProb ${winProb.winProbPct}% (BE ${winProb.beWrPct}%, EV ${winProb.evUsd >= 0 ? '+' : '-'}$${Math.abs(winProb.evUsd).toFixed(2)}) | Est Fees $${costEst.totalCostUsd.toFixed(3)} (${costEst.costPctOfRisk}% of Risk) | Margin $${sz.marginUsd.toFixed(2)} (${sz.effLev}x eff)`,
  });
  await addEventLog({
    kind: 'open',
    symbol: trade.symbol,
    message: `OPEN ${trade.side} ${trade.display} ${trade.lotLabel} @ ${priceFmt(entry)} (${trade.venue} ${trade.leverageUsed}x) | SL ${priceFmt(sl)} | TP1 ${priceFmt(tp1)} | Win% ${winProb.winProbPct}% | Fee $${costEst.commEntryUsd.toFixed(3)}`,
  });
  safeNotify(
    `AI Demo OPEN: ${trade.side} ${trade.display}`,
    `Entry ${priceFmt(entry)} · Win% ${winProb.winProbPct}% · Fees $${costEst.totalCostUsd.toFixed(2)} · Risk $${sz.riskUsd.toFixed(2)}`,
    trade.side === 'LONG' ? 'buy' : 'sell',
  );
  return { ok: true, trade };
}

export async function armPendingPlan(rec, { account, trades }) {
  const pair = PAIR_BY_KEY[rec.symbol] || { key: rec.symbol, label: rec.display, group: rec.group || 'forex' };
  const allowedMkts = Array.isArray(account.settings?.allowedMarkets) && account.settings.allowedMarkets.length ? account.settings.allowedMarkets : ['forex'];
  if (!allowedMkts.includes(String(pair.group || '').toLowerCase())) {
    return { ok: false, reason: `Market '${pair.group}' disabled (Forex-only mode)` };
  }
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Cannot arm in closed market` };
  const liveEq = computeLiveEquity(account, trades);
  const szCheck = computeDemoSize({
    account,
    pair,
    entry: rec.entry,
    sl: rec.sl,
    freeMarginUsd: Math.max(liveEq.freeMarginUsd, 0),
    equityUsd: liveEq.equityUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
  });
  if (!szCheck.ok) return { ok: false, blocked: szCheck.blocked, reason: szCheck.reason };
  const existing = trades.find((t) => t.symbol === rec.symbol && (t.status === 'OPEN' || t.status === 'PARTIAL' || t.status === 'ARMED'));
  if (existing) return { ok: false, reason: `Already ${existing.status}` };
  const pfArm = checkPortfolioGuard(trades, { symbol: rec.symbol, side: rec.side, maxActivePerSymbol: 1, maxMetalsSameDir: 1, maxUsdSameDir: 1 });
  if (!pfArm.ok) return { ok: false, blocked: pfArm.blocked, reason: pfArm.reason };
  if (rec.newsRisk === 'HIGH') return { ok: false, reason: 'News HIGH block' };

  const trade = {
    id: `arm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: rec.symbol,
    display: rec.display,
    group: rec.group,
    tag: rec.tag,
    tf: rec.tf,
    side: rec.side,
    status: 'ARMED',
    entry: rec.entry,
    plannedEntry: rec.entry,
    sl: rec.sl,
    currentSl: rec.sl,
    tp1: rec.tp1,
    tp2: rec.tp2,
    atr: rec.atr || 0,
    lastPrice: rec.price,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 12 * 3600 * 1000).toISOString(),
    planLocked: true,
    convictionGrade: rec.convictionGrade || '',
    convictionPts: rec.convictionPts ?? null,
    targetRiskUsd: szCheck.targetRiskUsd,
    riskUsd: szCheck.riskUsd,
    lotLabel: szCheck.lotLabel,
    triggerText: rec.trigger || `Wait price reaches ${priceFmt(rec.entry)}`,
    entryMeta: {
      score: rec.score,
      action: rec.action,
      tradeType: rec.tradeType,
      checklistPassed: rec.checklistPassed,
      checklistTotal: rec.checklistTotal,
      htfBias: rec.htfBias,
      emaRsiBias: rec.emaRsiBias,
      bbState: rec.bbState,
      regime: rec.regime,
      newsRisk: rec.newsRisk,
      adx: rec.adx,
      slAtrMult: rec.slAtrMult,
      reasons: rec.reasons || [],
      features: rec.features || [],
      learnedWrAtEntry: rec.learnedWrAtEntry ?? null,
    },
    recSnapshot: rec,
  };
  await saveTrade(trade);
  trades.unshift(trade);
  await addEventLog({ kind: 'arm', symbol: trade.symbol, message: `ARMED ${trade.side} ${trade.display} @ ${priceFmt(trade.entry)} (waiting trigger)` });
  notifyOnce(`arm|${trade.symbol}|${trade.side}`, `AI Plan Armed: ${trade.side} ${trade.display}`, `Waiting Entry ${priceFmt(trade.entry)} · SL ${priceFmt(trade.sl)} · Score ${rec.score}/100`, 'info');
  return { ok: true, trade };
}

export async function closeTradeSlice(trade, account, exitPrice, fraction, reason) {
  const dir = trade.side === 'LONG' ? 1 : -1;
  const qty = Math.min(trade.remainingUnits, trade.initialUnits * fraction);
  const ratio = trade.remainingUnits > 0 ? qty / trade.remainingUnits : 1;
  const fracOfInit = trade.initialUnits > 0 ? qty / trade.initialUnits : 1;
  const releasedMargin = trade.lockedMarginUsd * ratio;
  const grossSlicePnl = (exitPrice - trade.entry) * dir * qty * (trade.quoteToUsd || 1);

  // Proportional Exit Commission + Spread + Slippage deducted on close
  const commExitSlice = Number(((trade.costs?.commExitUsd ?? 0) * fracOfInit).toFixed(4));
  const spreadSlice = Number(((trade.costs?.spreadUsd ?? 0) * fracOfInit).toFixed(4));
  const slipSlice = Number(((trade.costs?.slippageUsd ?? 0) * fracOfInit).toFixed(4));
  const exitCostTotal = commExitSlice + spreadSlice + slipSlice;
  const netSlicePnl = grossSlicePnl - exitCostTotal;

  trade.remainingUnits = Math.max(0, trade.remainingUnits - qty);
  trade.lockedMarginUsd = Math.max(0, Number((trade.lockedMarginUsd - releasedMargin).toFixed(4)));
  trade.grossPnlUsd = Number(((trade.grossPnlUsd || 0) + grossSlicePnl).toFixed(4));
  if (trade.costs) {
    trade.costs.commExitChargedUsd = Number(((trade.costs.commExitChargedUsd || 0) + commExitSlice).toFixed(4));
    trade.costs.spreadChargedUsd = Number(((trade.costs.spreadChargedUsd || 0) + spreadSlice).toFixed(4));
    trade.costs.slippageChargedUsd = Number(((trade.costs.slippageChargedUsd || 0) + slipSlice).toFixed(4));
  }
  trade.realizedPnlUsd = Number(((trade.realizedPnlUsd || 0) + netSlicePnl).toFixed(4));
  trade.totalPnlUsd = trade.realizedPnlUsd;
  trade.lastPrice = exitPrice;
  trade.updatedAt = new Date().toISOString();

  account.lockedMarginUsd = Math.max(0, Number((account.lockedMarginUsd - releasedMargin).toFixed(4)));
  account.cashUsd = Number((account.cashUsd + releasedMargin + netSlicePnl).toFixed(4));
  account.grossRealizedPnlUsd = Number(((account.grossRealizedPnlUsd || 0) + grossSlicePnl).toFixed(4));
  account.realizedPnlUsd = Number(((account.realizedPnlUsd || 0) + netSlicePnl).toFixed(4));
  account.totalFeesUsd = Number(((account.totalFeesUsd || 0) + commExitSlice).toFixed(4));
  account.totalSpreadUsd = Number(((account.totalSpreadUsd || 0) + spreadSlice).toFixed(4));
  account.totalSlippageUsd = Number(((account.totalSlippageUsd || 0) + slipSlice).toFixed(4));

  const today = new Date().toISOString().slice(0, 10);
  if (account.dailyLossDate !== today) {
    account.dailyLossDate = today;
    account.dailyLossUsd = 0;
  }
  if (netSlicePnl < 0) account.dailyLossUsd = Number(((account.dailyLossUsd || 0) + Math.abs(netSlicePnl)).toFixed(4));

  const fullyClosed = trade.remainingUnits <= trade.initialUnits * 0.01 || fraction >= 0.99;
  if (fullyClosed) {
    trade.remainingUnits = 0;
    trade.lockedMarginUsd = 0;
    trade.status = 'CLOSED';
    trade.exitPrice = exitPrice;
    trade.exitReason = reason;
    trade.closedAt = new Date().toISOString();
    trade.closedAtIst = fmtIstFull(trade.closedAt);
    trade.postMortem = buildPostMortem(trade);

    // Closed-loop learning feedback into selfLearner.js (skip $0 breakeven exits so WR stays accurate)
    if (trade.postMortem.outcome === 'WIN' || trade.postMortem.outcome === 'LOSS') {
      recordDemoTradeOutcome({
        symbol: trade.symbol,
        tf: trade.tf,
        group: trade.group,
        features: trade.entryMeta?.features || [],
        won: trade.postMortem.outcome === 'WIN',
        mistakeTags: trade.postMortem.mistakeTags || [],
      });
    }

    await addAiLog({
      symbol: trade.symbol,
      tf: trade.tf,
      tradeId: trade.id,
      kind: 'postmortem',
      prompt: `Auto Post-Mortem: ${trade.side} ${trade.display} (${trade.postMortem.outcome})`,
      reply: `${trade.postMortem.summary} | Gross ${usdFmt(trade.grossPnlUsd)} − Cost $${Number(trade.costs?.totalCostUsd || 0).toFixed(3)} = NET ${usdFmt(trade.totalPnlUsd)} (${trade.postMortem.rMultiple >= 0 ? '+' : ''}${trade.postMortem.rMultiple}R) | ${trade.postMortem.lessonsLearned}`,
    });
    await addEventLog({
      kind: trade.postMortem.outcome === 'WIN' ? 'win' : 'loss',
      symbol: trade.symbol,
      message: `CLOSE ${trade.postMortem.outcome} ${trade.display} @ ${priceFmt(exitPrice)} | NET ${usdFmt(trade.totalPnlUsd)} (Gross ${usdFmt(trade.grossPnlUsd)}) — ${reason}`,
    });
    safeNotify(
      `Demo ${trade.postMortem.outcome}: ${trade.display} ${usdFmt(trade.totalPnlUsd)}`,
      `${reason} (${trade.postMortem.rMultiple >= 0 ? '+' : ''}${trade.postMortem.rMultiple}R) · Screenshot saved · ${trade.postMortem.summary.slice(0, 95)}`,
      trade.postMortem.outcome === 'WIN' ? 'buy' : 'sell',
    );
  } else {
    trade.status = 'PARTIAL';
    trade.tp1Hit = true;
    trade.currentSl = trade.entry; // Move SL to Risk-Free Breakeven!
    await addEventLog({
      kind: 'tp1',
      symbol: trade.symbol,
      message: `TP1 HIT ${trade.display} @ ${priceFmt(exitPrice)} | Booked 50% NET ${usdFmt(netSlicePnl)} · SL moved to BE ${priceFmt(trade.entry)}`,
    });
    safeNotify(
      `TP1 Hit (50% Booked): ${trade.display}`,
      `${usdFmt(netSlicePnl)} net locked! SL→BE (${priceFmt(trade.entry)}). Runner→TP2 ${priceFmt(trade.tp2)}`,
      'buy',
    );
  }

  await saveTrade(trade);
  await saveAccount(account);
  await captureAndSyncShot(fullyClosed ? 'CLOSE' : 'TP1', trade, account, await getTrades());
  return trade;
}

/**
 * Process live price tick / latest candle for ALL open, partial & armed demo trades.
 */
export async function checkLivePriceUpdates(priceObj = {}) {
  const account = await getAccount();
  const trades = await getTrades();
  let changed = false;

  for (const [sym, px] of Object.entries(priceObj)) {
    const num = Number(px);
    if (!Number.isFinite(num) || num <= 0) continue;
    const prev = _lastPrices.get(sym);
    _lastPrices.set(sym, num);
    const mkt = getMarketStatus(sym);

    // 1. Check ALL ARMED pending trigger orders on this symbol
    for (const armed of trades.filter((t) => t.symbol === sym && t.status === 'ARMED')) {
      if (!mkt.canEnter) {
        armed.status = 'CANCELLED';
        armed.exitReason = mkt.open ? 'PRE_CLOSE_CANCEL' : 'MKT_CLOSED_CANCEL';
        armed.updatedAt = new Date().toISOString();
        await saveTrade(armed);
        changed = true;
      } else if (armed.expiresAt && Date.now() > Date.parse(armed.expiresAt)) {
        armed.status = 'CANCELLED';
        armed.exitReason = 'EXPIRED_12H';
        armed.updatedAt = new Date().toISOString();
        await saveTrade(armed);
        changed = true;
      } else if (armed.side === 'LONG' ? num <= armed.sl : num >= armed.sl) {
        armed.status = 'CANCELLED';
        armed.exitReason = 'INVALIDATED_BY_SL';
        armed.updatedAt = new Date().toISOString();
        await saveTrade(armed);
        changed = true;
      } else if (account.settings?.autoTrade !== false && shouldTriggerEntry({ status: 'CONDITIONAL', entry: armed.entry }, prev, num, armed.atr || 0)) {
        const res = await openTradeFromRec(armed.recSnapshot || armed, num, {
          account,
          trades,
          excludeTradeId: armed.id,
          triggerNote: 'PRICE HIT ENTRY TRIGGER',
        });
        if (res.ok) changed = true;
      }
    }

    // 2. Check ALL OPEN / PARTIAL positions on this symbol for Pre-Close Square-Off, SL / TP1 / TP2
    for (const active of trades.filter((t) => t.symbol === sym && (t.status === 'OPEN' || t.status === 'PARTIAL'))) {
      if (mkt.shouldSquareOff) {
        await closeTradeSlice(active, account, num, 1.0, mkt.open ? 'PRE_CLOSE_EXIT' : 'MARKET_CLOSE');
        changed = true;
        continue;
      }
      active.lastPrice = num;
      const isLong = active.side === 'LONG';
      const hitSl = isLong ? num <= active.currentSl : num >= active.currentSl;
      if (hitSl) {
        const reason = active.tpExtCount > 0 ? 'TP2_TRAIL' : (active.tp1Hit ? 'TP1_BE' : 'SL');
        await closeTradeSlice(active, account, active.currentSl, 1.0, reason);
        changed = true;
        continue;
      }
      if (!active.tp1Hit) {
        const hitTp1 = isLong ? num >= active.tp1 : num <= active.tp1;
        if (hitTp1) {
          if (active.canPartialClose === false || !(active.tp1CloseUnits > 0)) {
            // Min lot (e.g. 0.01 FX or 1 NSE share) cannot split in half — move SL->BE and hold full real lot!
            active.status = 'PARTIAL';
            active.tp1Hit = true;
            active.currentSl = active.entry;
            active.updatedAt = new Date().toISOString();
            await saveTrade(active);
            await saveAccount(account);
            await addEventLog({ kind: 'tp1', symbol: active.symbol, message: `TP1 HIT ${active.display} @ ${priceFmt(active.tp1)} | Min lot (${active.lotLabel || ''}) cannot split — SL moved to BE ${priceFmt(active.entry)}` });
            await captureAndSyncShot('TP1', active, account, await getTrades());
          } else {
            const tp1Frac = active.initialUnits > 0 ? Math.min(0.95, active.tp1CloseUnits / active.initialUnits) : 0.5;
            await closeTradeSlice(active, account, active.tp1, tp1Frac, 'TP1');
          }
          changed = true;
          continue;
        }
      }

      const cachedBars = _lastBars.get(active.symbol);
      let liveAtr = Number(active.atr) || 0;
      if (cachedBars?.high?.length > 2) {
        const len = cachedBars.high.length;
        const start = Math.max(1, len - 14);
        let trSum = 0;
        for (let i = start; i < len; i++) {
          const prev = cachedBars.close[i - 1];
          trSum += Math.max(cachedBars.high[i] - cachedBars.low[i], Math.abs(cachedBars.high[i] - prev), Math.abs(cachedBars.low[i] - prev));
        }
        liveAtr = trSum / Math.max(1, len - start);
      }
      const hitTp2 = active.tp1Hit && (isLong ? num >= active.tp2 : num <= active.tp2);
      const tradeCurs = relevantCurrencies({ key: active.symbol, symbol: active.display }) || [];
      const curRec = _lastRecsByKey.get(`${active.symbol}|${active.tf || '1H'}`) || null;
      const nowMs = Date.now();

      // Step 2: Condition-Flip Early Protection
      const flip = evaluateConditionFlipProtection({
        trade: active, price: num, curRec, ffEvents: _lastFfEvents, tradeCurrencies: tradeCurs, nowMs, atr: liveAtr,
      });
      if (flip.action === 'EXIT' && !hitTp2) {
        await closeTradeSlice(active, account, num, 1.0, flip.reason);
        await addEventLog({ kind: 'info', symbol: active.symbol, message: `PROTECT EXIT ${active.display} — ${flip.detail}` });
        changed = true;
        continue;
      }

      // Step 3: Trailing Runner TP Extension (TP1 hit, strong aligned trend ADX>=30)
      if (active.tp1Hit && flip.action === 'HOLD') {
        const ext = evaluateTpExtension({ trade: active, price: num, curRec, atr: liveAtr, nowMs });
        if (ext.extend) {
          const oldTp2 = active.tp2;
          if (!(active.originalTp2 > 0)) active.originalTp2 = oldTp2;
          active.tp2 = ext.nextTp2;
          active.tpExtCount = ext.extCount;
          if (ext.slMoved) { active.currentSl = ext.nextSl; active.trailStage = ext.stage; }
          active.updatedAt = new Date().toISOString();
          await saveTrade(active);
          await addEventLog({ kind: 'info', symbol: active.symbol, message: `EXTEND TP2 ${active.display} ${priceFmt(oldTp2)} → ${priceFmt(ext.nextTp2)} | ${ext.reason}` });
          changed = true;
          continue;
        }
      }

      if (hitTp2) {
        await closeTradeSlice(active, account, active.tp2, 1.0, active.tpExtCount > 0 ? 'TP2_EXT' : 'TP2');
        changed = true;
        continue;
      }
      if (flip.action === 'TIGHTEN_BE') {
        const oldSl = active.currentSl;
        active.currentSl = flip.nextSl;
        active.condFlipShield = flip.reason;
        active.updatedAt = new Date().toISOString();
        await saveTrade(active);
        await addEventLog({ kind: 'info', symbol: active.symbol, message: `SHIELD SL->BE ${active.display} ${priceFmt(oldSl)} → ${priceFmt(flip.nextSl)} | ${flip.detail}` });
        changed = true;
        continue;
      }

      // Step 1: Dynamic Trailing SL (profit lock, strictly monotonic)
      const trail = evaluateTrailingSl({ trade: active, price: num, atr: liveAtr });
      if (trail.move) {
        const oldSl = active.currentSl;
        active.currentSl = trail.nextSl;
        active.trailStage = trail.stage;
        active.updatedAt = new Date().toISOString();
        await addEventLog({ kind: 'info', symbol: active.symbol, message: `TRAIL SL ${active.display} ${priceFmt(oldSl)} → ${priceFmt(trail.nextSl)} | ${trail.reason}` });
        changed = true;
      }
      await saveTrade(active);
    }
  }

  const live = computeLiveEquity(account, trades);
  updatePeakDrawdown(account, live.equityUsd);
  await saveAccount(account);
  return { account, trades, live, changed };
}

export async function manualCloseTrade(tradeId, livePrice = null) {
  const account = await getAccount();
  const trades = await getTrades();
  const tr = trades.find((t) => t.id === tradeId);
  if (!tr) return { ok: false, reason: 'Trade not found' };
  if (tr.status === 'ARMED') {
    tr.status = 'CANCELLED';
    tr.exitReason = 'MANUAL_CANCEL';
    tr.updatedAt = new Date().toISOString();
    await saveTrade(tr);
    return { ok: true, trade: tr };
  }
  if (tr.status !== 'OPEN' && tr.status !== 'PARTIAL') return { ok: false, reason: 'Not active' };
  const px = Number(livePrice) > 0 ? Number(livePrice) : (_lastPrices.get(tr.symbol) || tr.lastPrice || tr.entry);
  await closeTradeSlice(tr, account, px, 1.0, 'MANUAL');
  return { ok: true, trade: tr };
}

export async function manualTakeRec(recId) {
  const [account, recs, trades] = await Promise.all([getAccount(), getRecommendations(), getTrades()]);
  const rec = recs.find((r) => r.recId === recId);
  if (!rec) return { ok: false, reason: 'Recommendation not found' };
  const px = _lastPrices.get(rec.symbol) || rec.price;
  return openTradeFromRec(rec, px, { account, trades, triggerNote: 'MANUAL TAKE DEMO', isAuto: false });
}

export async function manualArmRec(recId) {
  const [account, recs, trades] = await Promise.all([getAccount(), getRecommendations(), getTrades()]);
  const rec = recs.find((r) => r.recId === recId);
  if (!rec) return { ok: false, reason: 'Recommendation not found' };
  return armPendingPlan(rec, { account, trades });
}

/**
 * Full Autonomous Multi-Market Scan across ALL 30 active pairs!
 */
let _scanRunning = false;
export async function scanAllMarketsAndAct({ apiGet, events = [], news = [], onProgress = null, pairs = ACTIVE_PAIRS }) {
  if (_scanRunning) return { skipped: true, reason: 'Scan already in progress' };
  _scanRunning = true;
  try {
  if (typeof apiGet === 'function') _apiGetRef = apiGet;
  const account = await getAccount();
  const trades = await getTrades();
  const s = account.settings || {};
  const allowedMkts = Array.isArray(s.allowedMarkets) && s.allowedMarkets.length ? s.allowedMarkets : ['forex'];
  const activePairs = pairs.filter((p) => allowedMkts.includes(String(p.group || '').toLowerCase()));
  const tf = s.tf || '1H';
  const learned = await getCombinedLearningSummary().catch(() => null);
  const recs = [];
  const priceUpdates = {};
  let done = 0;

  const batchSize = 5;
  for (let i = 0; i < activePairs.length; i += batchSize) {
    const batch = activePairs.slice(i, i + batchSize);
    await Promise.allSettled(batch.map(async (pair) => {
      try {
        const htfTf = getHtfForTf(tf);
        const [rCur, rD] = await Promise.all([
          apiGet(`/api/history?key=${encodeURIComponent(pair.key)}&tf=${encodeURIComponent(tf)}`),
          !htfTf ? Promise.resolve(null) : apiGet(`/api/history?key=${encodeURIComponent(pair.key)}&tf=${encodeURIComponent(htfTf)}`).catch(() => null),
        ]);
        if (!rCur?.bars?.length || rCur.bars.length < 30) return;
        const bars = rowsToBars(rCur.bars);
        _lastBars.set(pair.key, bars);
        const htfBars = rD?.bars?.length >= 25 ? rowsToBars(rD.bars) : null;
        const corr = correlatedPairFor({ key: pair.key, symbol: pair.label });
        const corrBars = corr
          ? await apiGet(`/api/history?key=${encodeURIComponent(corr.key)}&tf=${encodeURIComponent(tf)}`).then((x) => (x?.bars?.length ? rowsToBars(x.bars) : null)).catch(() => null)
          : null;

        const curSet = new Set(relevantCurrencies({ key: pair.key, symbol: pair.label }));
        const nowMsEv = Date.now();
        const relEvents = (events || [])
          .filter((e) => (!e.country || curSet.has(String(e.country).toUpperCase())) && (!e.timeMs || (Number.isFinite(e.timeMs) && e.timeMs >= nowMsEv - 15 * 60_000)))
          .sort((a, b) => (a.timeMs || Infinity) - (b.timeMs || Infinity))
          .slice(0, 8);

        const th = getAlignedThresholds(s, tf);
        const strictChartAi = th.strictChartAi;
        const minScoreBuy = th.minScoreBuy;
        const maxScoreSell = th.maxScoreSell;
        const minChecklist = th.minChecklist;
        const tfMaxCostPct = th.maxCostPctForTf;

        const res = await runDeepRuleScan({
          ins: { key: pair.key, symbol: pair.label, display: pair.label },
          tf,
          bars,
          htfBars,
          smtBars: corrBars,
          smtLabel: corr?.label || '',
          events: relEvents,
          news: (news || []).slice(0, 5),
          persist: true,
          thresholds: { minScoreBuy, maxScoreSell, minChecklist },
        });

        const { record, snap, htfReport, curReport } = res;
        const price = snap.price;
        priceUpdates[pair.key] = price;
        if (pair.key === 'MT5:USDJPY' && price > 50) account.settings.usdJpy = Number(price.toFixed(2));

        const plan = snap.enrichedPlan;
        const liveEq = computeLiveEquity(account, trades);
        const spec = getLotSpec(pair);
        const sidePlan = plan?.side || (record.score >= 50 ? 'LONG' : 'SHORT');
        const featTags = extractFeatureTags(snap, sidePlan);
        const qUsdPrev = quoteToUsdRate(pair, plan?.entry ?? price, s);
        const minCostEst = plan ? estimateMarketCosts(pair, { entry: plan.entry, sl: plan.sl, units: spec.minUnits, quoteToUsd: qUsdPrev, settings: s }) : null;
        const minRew1 = plan ? Math.abs(plan.tp1 - plan.entry) * spec.minUnits * qUsdPrev : 4;
        const minRisk1 = plan ? Math.abs(plan.entry - plan.sl) * spec.minUnits * qUsdPrev : 2;
        const winProbInit = computeWinProbability({
          score: record.score, checklistPassed: record.checklistPassed, checklistTotal: record.checklistTotal,
          htfBias: record.htfBias, side: sidePlan, adx: snap.tr?.adx ?? null, newsRisk: record.newsRisk,
          learnedSummary: learned, features: featTags, riskUsd: Math.max(0.5, minRisk1), rewardUsd: Math.max(1, minRew1), costUsd: minCostEst?.totalCostUsd || 0,
        });
        const capPct = Number(s.dailyLossCapPct) || 1.0;
        const dailyCapUsd = (account.startingBalance || 100000) * (capPct / 100);
        const today = new Date().toISOString().slice(0, 10);
        const wantTypeL = sidePlan === 'LONG' ? 'bull' : 'bear';
        const wantDirL = sidePlan === 'LONG' ? 'up' : 'down';
        const hasBreakoutL = (snap.bo || []).some((x) => x.dir === wantDirL);
        const candleOpposesL = !!(snap.candle?.bias && snap.candle.bias !== 'neutral' && snap.candle.bias !== wantTypeL);
        const rsi14L = snap.indSig?.rsi14;
        const rsiExtremeL = Number.isFinite(rsi14L) && ((sidePlan === 'SHORT' && rsi14L <= 33) || (sidePlan === 'LONG' && rsi14L >= 67));
        const macdMomL = String(snap.indSig?.macd?.histMomentum || '');
        const macdFadingL = Boolean(macdMomL) && ((sidePlan === 'LONG' && (macdMomL.includes('fading') || macdMomL.includes('bear'))) ||
          (sidePlan === 'SHORT' && (macdMomL.includes('fading') || macdMomL.includes('bull'))));
        const isFastTfL = ['1m', '3m', '5m', '10m', '15m'].includes(String(tf || '1H'));
        const atrL = Number(snap.indSig?.atrPlan?.atr || snap.rng?.atr || 0);
        const slAtrMultL = (plan && atrL > 0) ? Number((Math.abs(plan.entry - plan.sl) / atrL).toFixed(2)) : null;
        const slTooWideL = slAtrMultL != null && slAtrMultL > (isFastTfL ? 2.5 : 2.8);
        const topPatL = snap.pat?.patterns?.[0];
        const latestSwL = [...(snap.liq?.sweeps || [])].filter(Boolean).sort((a, b) => (a.barsAgo ?? 999) - (b.barsAgo ?? 999))[0] || null;
        const smcMiniL = {
          candle: snap.candle?.signal || 'None',
          rsiDiv: snap.div?.length ? `${snap.div[0].type}` : 'None',
          pattern: topPatL?.type || 'None',
          patternState: topPatL ? (topPatL.state || 'FORMING') : null,
          patternBias: topPatL ? (topPatL.bias || 'neutral') : null,
          patternTarget: topPatL && Number.isFinite(topPatL.targetPrice) ? topPatL.targetPrice : null,
          killzone: snap.kz?.active ? snap.kz.label : 'Off-KZ',
          latestSweep: latestSwL?.label || '',
        };
        const sentL = computeMarketSentiment({ tfReports: [curReport, htfReport].filter((r) => r?.available), news: news || [], smt: snap.smt });
        const mtfAlign = checkMtfAlignment({ side: sidePlan, curReport, htfReport, sentiment: sentL, smt: snap.smt });
        const fivePillarL = evaluateFivePillarAlignment({
          side: sidePlan, price, atr: atrL, tr: snap.tr, curReport, htfReport, smt: snap.smt,
          ms: snap.ms, candle: snap.candle, pat: snap.pat, div: snap.div,
          ob: snap.ob, fvg: snap.fvg, ifvgData: snap.ifvgData, brkData: snap.brkData,
          liq: snap.liq, rng: snap.rng, hasBreakout: hasBreakoutL,
        });
        const conv = evaluateConviction({
          score: record.score, side: sidePlan, checklistPassed: record.checklistPassed, checklistTotal: record.checklistTotal,
          htfBias: record.htfBias, adx: snap.tr?.adx ?? null, winProbPct: winProbInit.winProbPct, beWrPct: winProbInit.beWrPct,
          evUsd: winProbInit.evUsd, newsRisk: record.newsRisk, costPctOfRisk: minCostEst?.costPctOfRisk || 0,
          bbSqueeze: !!snap.indSig?.bb?.squeeze, hasBreakout: hasBreakoutL,
          hasSweep: (snap.liq?.sweeps || []).some((x) => x.kind === wantTypeL && (x.barsAgo ?? 99) <= 20),
          hasFvg: (snap.fvg?.active || []).some((x) => x.type === wantTypeL) || (snap.ifvgData?.ifvgs || []).some((x) => x.type === wantTypeL),
          emaAligned: (sidePlan === 'LONG' && String(snap.tr?.alignment || '').startsWith('bull')) || (sidePlan === 'SHORT' && String(snap.tr?.alignment || '').startsWith('bear')),
          macdAligned: (sidePlan === 'LONG' && macdMomL === 'expanding_bull') || (sidePlan === 'SHORT' && macdMomL === 'expanding_bear'),
          macdFading: macdFadingL, slTooWide: slTooWideL,
          candleOpposes: candleOpposesL, rsiExtreme: rsiExtremeL,
          recentLossStreak: getRecentLossStreak(trades),
          equityUsd: liveEq.equityUsd, dailyCapUsd, dailyLossUsd: account.dailyLossDate === today ? (account.dailyLossUsd || 0) : 0,
          openRiskUsd: liveEq.openRiskUsd, settings: s,
        });
        const previewSz = plan
          ? computeDemoSize({
            account, pair, entry: plan.entry, sl: plan.sl,
            freeMarginUsd: liveEq.freeMarginUsd, equityUsd: liveEq.equityUsd,
            targetRiskUsdOverride: conv.targetRiskUsd || 0,
            maxFlexRiskUsd: conv.maxFlexRiskUsd || 0,
            convictionGrade: conv.grade,
          })
          : { ok: false, blocked: 'NO_PLAN', reason: 'No valid entry/SL plan', minSpecLabel: formatMinSpec(spec), spec };
        const previewCosts = previewSz.ok
          ? estimateMarketCosts(pair, { entry: plan.entry, sl: plan.sl, units: previewSz.units, quoteToUsd: previewSz.quoteToUsd, settings: s })
          : minCostEst;
        const previewRew1 = previewSz.ok && plan ? Math.abs(plan.tp1 - plan.entry) * previewSz.units * previewSz.quoteToUsd : minRew1;
        const previewRew2 = previewSz.ok && plan ? Math.abs((plan.tp2 || plan.tp1) - plan.entry) * previewSz.units * previewSz.quoteToUsd : minRew1 * 1.5;
        const winProb = computeWinProbability({
          score: record.score,
          checklistPassed: record.checklistPassed,
          checklistTotal: record.checklistTotal,
          htfBias: record.htfBias,
          side: sidePlan,
          adx: snap.tr?.adx ?? null,
          newsRisk: record.newsRisk,
          learnedSummary: learned,
          features: featTags,
          riskUsd: previewSz.ok ? previewSz.riskUsd : Math.max(0.5, minRisk1),
          rewardUsd: previewRew1,
          costUsd: previewCosts?.totalCostUsd || 0,
        });
        const pillars = (snap.conf?.pillars || []).map((p) => ({ name: p.name, score: p.score, bias: p.bias, note: p.note }));
        const planReason = (snap.verdict?.reasons || []).length
          ? `${record.tradeType}: ${snap.verdict.reasons.join(' · ')}`
          : `${record.tradeType} — Score ${record.score}/100, SMC ${record.checklistPassed}/9`;
        const projection = previewSz.ok
          ? {
            worstSlNetUsd: Number((-(previewSz.riskUsd + (previewCosts?.totalCostUsd || 0))).toFixed(2)),
            tp1NetUsd: Number((previewRew1 - (previewCosts?.totalCostUsd || 0)).toFixed(2)),
            tp2NetUsd: Number((previewRew2 - (previewCosts?.totalCostUsd || 0)).toFixed(2)),
            evUsd: winProb.evUsd,
          }
          : null;

        const mkt = getMarketStatus(pair);
        const isChartAiSolidL = record.action === 'BUY' || record.action === 'SELL';
        const costPctL = Number(previewCosts?.costPctOfRisk) || 0;
        const costOkL = costPctL <= tfMaxCostPct;
        const armMinBuyL = Math.max(60, minScoreBuy - 4);
        const armMaxSellL = Math.min(40, maxScoreSell + 4);
        const scoreArmOkL = record.score >= armMinBuyL || record.score <= armMaxSellL;
        const chkArmOkL = record.checklistPassed >= minChecklist;
        const newsOkL = record.newsRisk === 'LOW';
        const armQualL = checkSetupQuality({
          side: sidePlan, tradeType: record.tradeType, adx: snap.tr?.adx ?? null, candleOpposes: candleOpposesL,
          smcDetail: smcMiniL, slAtrMult: slAtrMultL, macdMomentum: macdMomL, rsi14: rsi14L,
          entry: plan?.entry, sl: plan?.sl, tf, group: pair.group, mode: 'ARM',
        });
        const liveGateL = checkLiveExecutionGate({
          score: record.score, side: sidePlan, checklistPassed: record.checklistPassed, convictionGrade: conv.grade,
          newsRisk: record.newsRisk, mtfAlign, costPctOfRisk: costPctL, tf,
          tradeType: record.tradeType, adx: snap.tr?.adx ?? null, candleOpposes: candleOpposesL,
          smcDetail: smcMiniL, slAtrMult: slAtrMultL, macdMomentum: macdMomL, rsi14: rsi14L,
          entry: plan?.entry, sl: plan?.sl, group: pair.group, fivePillar: fivePillarL, settings: s,
        });
        const useV37L = s.v37TrendEdge !== false;
        const v37EdgeL = evaluateTrendEdgeV37({
          side: sidePlan, tf, score: record.score, htfBias: record.htfBias, mtfAlign, fivePillar: fivePillarL,
          macdMomentum: macdMomL, candleOpposes: candleOpposesL, rsi14: rsi14L, newsRisk: record.newsRisk,
          costPctOfRisk: costPctL, maxCostPct: tfMaxCostPct, smtBias: snap.smt?.bias || '',
          slAtrMult: slAtrMultL, patternOpposes: false,
        });
        const statusLabel = !mkt.canEnter
          ? 'MKT CLOSED'
          : record.newsRisk === 'HIGH'
            ? 'NEWS BLOCK'
            : !previewSz.ok
              ? 'SIZE BLOCK'
              : !costOkL
                ? 'COST BLOCK'
                : (useV37L ? v37EdgeL.ok : (isChartAiSolidL && conv.autoMode === 'LIVE' && liveGateL.ok))
                  ? 'LIVE READY'
                  : ((!useV37L || isAutoExecTf(tf)) && armQualL.ok && fivePillarL.conflicts.length === 0 && !rsiExtremeL && !(snap.indSig?.bb?.squeeze && !hasBreakoutL) && (strictChartAi ? (scoreArmOkL && chkArmOkL && conv.grade !== 'NONE' && (conv.autoMode === 'LIVE' || conv.autoMode === 'ARM') && mtfAlign.aligned && record.newsRisk !== 'HIGH' && costOkL) : (conv.autoMode === 'ARM' && record.newsRisk !== 'HIGH' && costOkL)) && plan)
                    ? 'ARM PLAN'
                    : 'HOLD';

        const priority =
          (statusLabel === 'LIVE READY' ? 1000 : statusLabel === 'ARM PLAN' ? 600 : statusLabel === 'MKT CLOSED' ? 10 : statusLabel === 'SIZE BLOCK' ? 80 : statusLabel === 'NEWS BLOCK' ? 100 : statusLabel === 'COST BLOCK' ? 120 : 200) +
          (conv.convictionPts || 0) * 2 +
          record.checklistPassed * 8;

        const rec = {
          recId: `${pair.key}|${tf}`,
          symbol: pair.key,
          display: pair.label,
          group: pair.group,
          tag: pair.tag,
          tf,
          price,
          action: record.action,
          statusLabel,
          marketOpen: mkt.open,
          canEnter: mkt.canEnter,
          marketLabel: mkt.label,
          marketReason: mkt.reason,
          score: record.score,
          checklistPassed: record.checklistPassed,
          checklistTotal: record.checklistTotal,
          tradeType: record.tradeType,
          htfBias: record.htfBias,
          mtfAlign,
          fivePillar: fivePillarL,
          emaRsiBias: record.emaRsiBias,
          bbState: record.bbState,
          regime: record.regime,
          newsRisk: record.newsRisk,
          adx: snap.tr?.adx ?? null,
          atr: snap.indSig?.atrPlan?.atr ?? 0,
          side: plan?.side || (record.score >= 50 ? 'LONG' : 'SHORT'),
          entry: plan?.entry ?? price,
          sl: plan?.sl ?? price,
          tp1: plan?.tp1 ?? price,
          tp2: plan?.tp2 ?? price,
          rr: plan?.rr ?? 2,
          slAtrMult: plan?.slAtrMult ?? 0,
          planStatus: plan?.status || 'CONDITIONAL',
          trigger: plan?.trigger || '',
          reasons: snap.verdict?.reasons || [],
          features: featTags,
          pillars,
          planReason,
          costEst: previewCosts,
          winProb,
          projection,
          estRiskUsd: previewSz.ok ? previewSz.riskUsd : null,
          estMarginUsd: previewSz.ok ? previewSz.marginUsd : null,
          targetRiskUsd: conv.targetRiskUsd || 0,
          maxFlexRiskUsd: conv.maxFlexRiskUsd || 0,
          convictionGrade: conv.grade,
          convictionPts: conv.convictionPts,
          convictionSummary: conv.summary,
          flexNote: previewSz.flexNote || '',
          sizeOk: !!previewSz.ok,
          sizeBlockReason: previewSz.ok ? '' : (previewSz.reason || ''),
          lots: previewSz.ok ? previewSz.lots : 0,
          lotLabel: previewSz.ok ? previewSz.lotLabel : '',
          venue: spec.venue,
          minSpecLabel: formatMinSpec(spec),
          leverageUsed: previewSz.leverageUsed ?? null,
          minLotRiskUsd: previewSz.minLotRiskUsd ?? null,
          minLotMarginUsd: previewSz.minLotMarginUsd ?? null,
          learnedWrAtEntry: learned?.hasData ? learned.wrPct : null,
          smcDetail: smcMiniL,
          entryMeta: {
            score: record.score,
            checklistPassed: record.checklistPassed,
            checklistTotal: record.checklistTotal,
            htfBias: record.htfBias,
            mtfAlign,
            fivePillar: fivePillarL,
            v37Edge: v37EdgeL,
            adx: snap.tr?.adx ?? null,
            newsRisk: record.newsRisk,
            slAtrMult: slAtrMultL,
            macdMomentum: macdMomL,
            rsi14: Number.isFinite(rsi14L) ? Number(rsi14L.toFixed(1)) : null,
            candleOpposes: candleOpposesL,
            group: pair.group,
            smcDetail: smcMiniL,
            features: featTags,
          },
          priority,
          scannedAt: new Date().toISOString(),
          scannedAtIst: fmtIstFull(Date.now()),
        };
        recs.push(rec);

        // Emit recommendation alert & auto-act when Auto-Trade is ON
        if (statusLabel === 'LIVE READY') {
          notifyOnce(
            `rec|${pair.key}|${rec.side}|LIVE`,
            `AI Rec LIVE: ${rec.side} ${pair.label} (${tf})`,
            `Score ${rec.score}/100 · SMC ${rec.checklistPassed}/9 · Entry ${priceFmt(rec.entry)} · SL ${priceFmt(rec.sl)}`,
            rec.side === 'LONG' ? 'buy' : 'sell',
          );
          if (s.autoTrade) {
            await openTradeFromRec(rec, price, { account, trades, triggerNote: 'AUTO LIVE SCAN' });
          }
        } else if (statusLabel === 'ARM PLAN' && s.allowConditionalArm && s.autoTrade) {
          await armPendingPlan(rec, { account, trades });
        }
      } catch {}
      done++;
      if (onProgress) onProgress(done, activePairs.length);
    }));
  }

  recs.sort((a, b) => b.priority - a.priority);
  _lastFfEvents = Array.isArray(events) ? events : [];
  for (const r of recs) {
    if (r?.symbol) _lastRecsByKey.set(`${r.symbol}|${r.tf || tf}`, r);
  }
  account.lastScanAt = new Date().toISOString();
  await saveRecommendations(recs);
  await saveAccount(account);

  // Immediately evaluate live prices against open/armed positions
  const checked = await checkLivePriceUpdates(priceUpdates);
  await addEventLog({
    kind: 'scan',
    message: `Scanned ${recs.length}/${activePairs.length} pairs (${tf}) · LIVE: ${recs.filter((r) => r.statusLabel === 'LIVE READY').length} · ARM: ${recs.filter((r) => r.statusLabel === 'ARM PLAN').length}`,
  });

  return {
    recommendations: recs,
    account: checked.account,
    trades: checked.trades,
    live: checked.live,
  };
  } finally {
    _scanRunning = false;
  }
}

export function computeDemoAnalytics(account, trades) {
  const closed = trades.filter((t) => t.status === 'CLOSED');
  const wins = closed.filter((t) => t.postMortem?.outcome === 'WIN');
  const losses = closed.filter((t) => t.postMortem?.outcome === 'LOSS');
  const grossWin = wins.reduce((s, t) => s + Math.max(0, t.totalPnlUsd || 0), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + Math.min(0, t.totalPnlUsd || 0), 0));
  const avgR = closed.length ? closed.reduce((s, t) => s + (t.postMortem?.rMultiple || 0), 0) / closed.length : 0;

  const mistakeMap = {};
  const mktMap = {};
  const featMap = {};

  for (const t of closed) {
    const won = t.postMortem?.outcome === 'WIN';
    const mk = (mktMap[t.tag || t.group || 'OTHER'] ||= { w: 0, l: 0, pnl: 0 });
    if (won) mk.w++;
    else if (t.postMortem?.outcome === 'LOSS') mk.l++;
    mk.pnl += t.totalPnlUsd || 0;

    for (const tag of t.postMortem?.mistakeTags || []) {
      const x = (mistakeMap[tag] ||= { count: 0, lossUsd: 0 });
      x.count++;
      x.lossUsd += Math.min(0, t.totalPnlUsd || 0);
    }
    if (won || t.postMortem?.outcome === 'LOSS') {
      for (const f of t.entryMeta?.features || []) {
        const x = (featMap[f] ||= { w: 0, l: 0 });
        if (won) x.w++;
        else x.l++;
      }
    }
  }

  return {
    totalClosed: closed.length,
    wins: wins.length,
    losses: losses.length,
    breakevens: Math.max(0, closed.length - wins.length - losses.length),
    wrPct: (wins.length + losses.length) ? Number(((wins.length / (wins.length + losses.length)) * 100).toFixed(1)) : 0,
    profitFactor: grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : (grossWin > 0 ? 99 : 0),
    expectancyR: Number(avgR.toFixed(2)),
    mistakes: Object.entries(mistakeMap).map(([tag, v]) => ({ tag, ...v })).sort((a, b) => b.count - a.count),
    markets: Object.entries(mktMap).map(([mkt, v]) => ({ mkt, ...v, pnl: Number(v.pnl.toFixed(2)) })),
    features: Object.entries(featMap).map(([name, v]) => ({ name, ...v, total: v.w + v.l, wrPct: Number(((v.w / Math.max(1, v.w + v.l)) * 100).toFixed(1)) })).sort((a, b) => b.wrPct - a.wrPct),
  };
}
