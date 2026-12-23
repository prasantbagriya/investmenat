// InvestMant v32 Multi-Account MT5 Signal + Guarded Auto-Executor.
// Runs the EXACT same v32 quantEngine (SMC/ICT + HowToTrade 60 patterns + 10 cheat sheets + MTF Brain + PortfolioGuard).
// Default autoTrade=false & allowLiveOrders=false. NEVER places an order without double-lock + valid SL + lot/daily-loss caps!

import {
  correlatedPairFor,
  getMarketStatus,
  analyzePairFullQuant,
  checkPortfolioGuard,
} from './quantBundle.mjs';

export const FX_PAIRS = [
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F', cur: ['USD'] },
  { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F', cur: ['USD'] },
  { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex', tag: 'FX', yahoo: 'EURUSD=X', cur: ['EUR', 'USD'] },
  { key: 'MT5:GBPUSD', label: 'GBPUSD', group: 'forex', tag: 'FX', yahoo: 'GBPUSD=X', cur: ['GBP', 'USD'] },
  { key: 'MT5:USDJPY', label: 'USDJPY', group: 'forex', tag: 'FX', yahoo: 'USDJPY=X', cur: ['USD', 'JPY'] },
  { key: 'MT5:GBPJPY', label: 'GBPJPY', group: 'forex', tag: 'FX', yahoo: 'GBPJPY=X', cur: ['GBP', 'JPY'] },
  { key: 'MT5:AUDUSD', label: 'AUDUSD', group: 'forex', tag: 'FX', yahoo: 'AUDUSD=X', cur: ['AUD', 'USD'] },
];
const PAIR_MAP = Object.fromEntries(FX_PAIRS.map((p) => [p.key, p]));

const yahooCache = new Map(); // `${ticker}|${tf}` -> { ts, bars }
let newsCache = { ts: 0, items: [] };
const lastAutoEntryMs = new Map(); // `${accountId}|${symKey}` -> ts
const dayStartEquity = new Map();  // `${accountId}|${YYYY-MM-DD}` -> equity

function tfToYahoo(tf) {
  if (tf === '3m') return { interval: '1m', range: '1d' };
  if (tf === '5m') return { interval: '5m', range: '5d' };
  if (tf === '15m') return { interval: '15m', range: '5d' };
  if (tf === '1H') return { interval: '60m', range: '1mo' };
  if (tf === '1D') return { interval: '1d', range: '1y' };
  return { interval: '60m', range: '1mo' };
}

function aggregateBars(bars, bucketSec) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const tSec = Math.floor(b[0] / 1000);
    const bt = Math.floor(tSec / bucketSec) * bucketSec * 1000;
    if (!cur || cur[0] !== bt) {
      if (cur) out.push(cur);
      cur = [bt, b[1], b[2], b[3], b[4], b[5] || 0];
    } else {
      cur[2] = Math.max(cur[2], b[2]);
      cur[3] = Math.min(cur[3], b[3]);
      cur[4] = b[4];
      cur[5] += (b[5] || 0);
    }
  }
  if (cur) out.push(cur);
  return out;
}

async function fetchYahooBars(ticker, tf) {
  const k = `${ticker}|${tf}`;
  const hit = yahooCache.get(k);
  const ttl = tf === '1D' ? 30 * 60_000 : tf === '1H' ? 5 * 60_000 : 2 * 60_000;
  if (hit && Date.now() - hit.ts < ttl) return hit.bars;
  const { interval, range } = tfToYahoo(tf);
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`;
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: ctrl.signal });
    if (!res.ok) return hit?.bars || null;
    const j = await res.json();
    const r = j?.chart?.result?.[0];
    if (!r) return hit?.bars || null;
    const q = r.indicators?.quote?.[0] || {};
    const ts = r.timestamp || [];
    const bars = [];
    for (let i = 0; i < ts.length; i++) {
      if (q.open?.[i] == null || q.high?.[i] == null || q.low?.[i] == null || q.close?.[i] == null) continue;
      bars.push([ts[i] * 1000, Number(q.open[i]), Number(q.high[i]), Number(q.low[i]), Number(q.close[i]), Number(q.volume?.[i] || 0)]);
    }
    const finalBars = tf === '3m' ? aggregateBars(bars, 180) : bars;
    if (finalBars.length >= 20) {
      yahooCache.set(k, { ts: Date.now(), bars: finalBars });
      return finalBars;
    }
    return hit?.bars || null;
  } catch {
    return hit?.bars || null;
  } finally {
    clearTimeout(tm);
  }
}

async function fetchNewsCached() {
  if (Date.now() - newsCache.ts < 10 * 60_000 && newsCache.items.length) return newsCache.items;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 7000);
  try {
    const r = await fetch('https://biquote.io/api/news', { signal: ctrl.signal });
    if (r.ok) {
      const j = await r.json();
      const rows = Array.isArray(j?.articles) ? j.articles : Array.isArray(j?.news) ? j.news : Array.isArray(j) ? j : [];
      newsCache = { ts: Date.now(), items: rows.slice(0, 15).map((x) => ({ title: String(x.title || x.headline || ''), impact: x.impact || '' })).filter((x) => x.title) };
    }
  } catch {} finally {
    clearTimeout(tm);
  }
  return newsCache.items;
}

function defaultQuoteToUsd(pair, px, usdJpy = 155) {
  const s = String(pair?.key || '').toUpperCase();
  if (s.includes('JPY')) return px > 0 ? 1 / px : 1 / usdJpy;
  return 1.0;
}

function toObjBars(arr) {
  if (!Array.isArray(arr)) return null;
  return arr.map((b) => Array.isArray(b)
    ? { t: Number(b[0]), o: Number(b[1]), h: Number(b[2]), l: Number(b[3]), c: Number(b[4]), v: Number(b[5] || 0) }
    : b);
}

function resolveBrokerBars(barCache, accountId, baseSym, tf) {
  if (!accountId) return null;
  const k = `${accountId}|${baseSym}|${tf}`;
  const arr = barCache.get(k);
  if (Array.isArray(arr) && arr.length >= 35) return arr;
  return null;
}

export function buildHudPayload(sig, baseSym) {
  if (!sig) return null;
  const patTxt = sig.smcDetail?.pattern && sig.smcDetail.pattern !== 'None'
    ? `${sig.smcDetail.pattern} [${sig.smcDetail.patternState || ''}]`
    : 'No active pattern';
  const line1 = `InvestMant v32 | ${baseSym} ${sig.tf} | ${sig.statusLabel} (${sig.action})`;
  const line2 = `Score ${sig.score}/100 | SMC ${sig.checklistPassed}/${sig.checklistTotal} | ${sig.mtfAlign?.aligned ? 'MTF OK' : 'MTF CONFLICT'}`;
  const line3 = `Pat: ${patTxt}`;
  const line4 = sig.side
    ? `${sig.side} E:${sig.entry} SL:${sig.sl} TP1:${sig.tp1} TP2:${sig.tp2}`
    : 'No active trade setup';
  return {
    symbol: baseSym,
    tf: sig.tf,
    action: sig.action,
    statusLabel: sig.statusLabel,
    side: sig.side || '',
    score: sig.score,
    entry: Number(sig.entry) || 0,
    sl: Number(sig.sl) || 0,
    tp1: Number(sig.tp1) || 0,
    tp2: Number(sig.tp2) || 0,
    line1,
    line2,
    line3,
    line4,
    updatedAt: sig.updatedAt || new Date().toISOString(),
  };
}

/**
 * Runs a full v32 scan across all 7 FX/Metals pairs (prefers live MT5 broker bars, falls back to Yahoo).
 * Optionally executes strictly-guarded auto orders ONLY on accounts with allowLiveOrders + eaAllowLive + autoTrade = true.
 */
export async function runAutoCycle({ registry, liveState, barCache, enqueueCmd, auditLog, tf = '1H', triggerSource = 'timer' }) {
  const startedAt = new Date().toISOString();
  const newsArr = await fetchNewsCached();
  const activeAccountId = [...liveState.entries()].sort((a, b) => (b[1].lastSeenMs || 0) - (a[1].lastSeenMs || 0))[0]?.[0] || null;
  const activeSt = activeAccountId ? liveState.get(activeAccountId) : null;
  const refEquity = Number(activeSt?.equity) > 0 ? Number(activeSt.equity) : 100000;
  const refFreeMargin = Number(activeSt?.freeMargin) > 0 ? Number(activeSt.freeMargin) : refEquity;

  // Fetch USDJPY quickly for JPY sizing
  const jpyBars = await fetchYahooBars('USDJPY=X', '1H');
  const usdJpy = jpyBars?.length ? jpyBars[jpyBars.length - 1][4] : 155;

  const htfTf = tf === '1H' ? '1D' : tf === '15m' ? '1H' : '15m';
  const signals = [];

  for (const pair of FX_PAIRS) {
    const brokerBars = resolveBrokerBars(barCache, activeAccountId, pair.label, tf);
    const barsArr = brokerBars || await fetchYahooBars(pair.yahoo, tf);
    if (!barsArr || barsArr.length < 35) continue;

    const htfBarsArr = resolveBrokerBars(barCache, activeAccountId, pair.label, htfTf) || await fetchYahooBars(pair.yahoo, htfTf);
    const corr = correlatedPairFor({ key: pair.key, symbol: pair.label });
    const corrPair = corr && PAIR_MAP[corr.key] ? PAIR_MAP[corr.key] : null;
    const smtBarsArr = corrPair
      ? (resolveBrokerBars(barCache, activeAccountId, corrPair.label, tf) || await fetchYahooBars(corrPair.yahoo, tf))
      : null;

    const settings = {
      strictChartAi: true,
      minScoreBuy: 64,
      maxScoreSell: 36,
      minChecklist: 5,
      maxCostPctOfRisk: 18,
      dailyLossCapPct: 1.0,
      riskPct: 0.15,
      minRiskUsd: Math.min(100, Math.max(2, refEquity * 0.001)),
      maxRiskUsd: Math.min(200, Math.max(5, refEquity * 0.002)),
      usdJpy,
      usdInr: 85,
      fxMaxLev: 100,
    };

    try {
      const rec = await analyzePairFullQuant({
        pair,
        tf,
        barsArr: toObjBars(barsArr),
        htfBarsArr: toObjBars(htfBarsArr),
        smtBarsArr: toObjBars(smtBarsArr),
        smtLabel: corr?.label || '',
        ffEvents: [],
        newsArr,
        account: { startingBalance: refEquity, settings },
        equityUsd: refEquity,
        freeMarginUsd: refFreeMargin,
        lossStreak: 0,
        dailyLossUsd: 0,
        learnedSummary: null,
        quoteToUsdFn: (p, px) => defaultQuoteToUsd(p, px, usdJpy),
        fmtIstFn: (ms) => new Date((Number(ms) || Date.now()) + 19800_000).toISOString().slice(11, 16),
      });
      if (!rec) continue;
      rec.barSource = brokerBars ? `MT5 Broker (${activeAccountId})` : 'Yahoo Fallback';
      signals.push(rec);
    } catch (e) {
      signals.push({ recId: `${pair.key}|${tf}`, symbol: pair.key, display: pair.label, tf, action: 'WAIT', statusLabel: 'ERR', error: e?.message || String(e), updatedAt: new Date().toISOString() });
    }
  }

  // Sort LIVE READY first, then ARM PLAN, then priority
  signals.sort((a, b) => (b.priority || 0) - (a.priority || 0));

  // Strictly-guarded Auto-Execution across ALL opted-in ONLINE accounts
  const today = new Date().toISOString().slice(0, 10);
  const autoActions = [];

  for (const rec of registry.values()) {
    if (!rec.autoTrade || !rec.allowLiveOrders) continue;
    const st = liveState.get(rec.accountId);
    const online = !!st && (Date.now() - (st.lastSeenMs || 0) <= 20_000);
    if (!online) continue;
    if (!st.allowLiveOrders) continue; // EA-side double lock MUST also be true!
    if (!st.tradeAllowed) continue;
    // Strict broker-server identity guard: never execute Exness auto-bot if user switched terminal to FundedNext!
    const srvLow = String(st.server || '').toLowerCase();
    const idLow = String(rec.accountId || '').toLowerCase();
    if (idLow.includes('exness') && !srvLow.includes('exness')) {
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'SERVER_MISMATCH', detail: `Refused: MT5 logged into '${st.server || 'none'}', expected Exness`, at: new Date().toISOString() });
      continue;
    }
    if (idLow.includes('fundednext') && !srvLow.includes('fundednext')) {
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'SERVER_MISMATCH', detail: `Refused: MT5 logged into '${st.server || 'none'}', expected FundedNext`, at: new Date().toISOString() });
      continue;
    }

    const eq = Number(st.equity) || Number(st.balance) || 0;
    if (eq <= 0) continue;

    // Daily loss cap check (prop-firm safe!)
    const dayKey = `${rec.accountId}|${today}`;
    if (!dayStartEquity.has(dayKey)) dayStartEquity.set(dayKey, eq);
    const startEq = dayStartEquity.get(dayKey);
    const capPct = Math.max(0.25, Math.min(5, Number(rec.dailyLossCapPct) || 1.0));
    const drawdownPct = startEq > 0 ? ((startEq - eq) / startEq) * 100 : 0;
    if (drawdownPct >= capPct) {
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'DAILY_CAP', detail: `DD ${drawdownPct.toFixed(2)}% >= ${capPct}%`, at: new Date().toISOString() });
      continue;
    }

    const openPositions = (st.positions || []).map((p) => ({
      id: p.ticket,
      symbol: `MT5:${p.baseSymbol || p.symbol}`,
      display: p.baseSymbol || p.symbol,
      side: p.side,
      status: 'OPEN',
      tf,
    }));
    const maxOpen = Math.max(1, Math.min(5, Number(rec.maxOpen) || 3));
    if (openPositions.length >= maxOpen) continue;

    const maxLots = Math.max(0.01, Math.min(Number(rec.maxOrderLots) || 0.1, Number(st.maxOrderLots) || 0.1));
    const riskPct = Math.max(0.05, Math.min(1.0, Number(rec.riskPct) || 0.2));
    const maxRiskUsd = Math.max(2, Math.min(500, Number(rec.maxRiskUsd) || Math.min(200, eq * 0.002)));
    const cooldownMin = Math.max(15, Number(rec.reentryCooldownMin) || 60);

    for (const sig of signals) {
      if (openPositions.length >= maxOpen) break;
      if (sig.statusLabel !== 'LIVE READY') continue;
      if (!sig.mtfAlign?.aligned) continue;
      if (sig.newsRisk === 'HIGH') continue;
      if (sig.action !== 'BUY' && sig.action !== 'SELL') continue;

      const pair = PAIR_MAP[sig.symbol];
      if (!pair || !getMarketStatus(pair).canEnter) continue;

      const entry = Number(sig.entry);
      const sl = Number(sig.sl);
      const tp = Number(sig.tp1);
      const riskDist = Math.abs(entry - sl);
      if (!(entry > 0) || !(sl > 0) || !(riskDist > 0)) continue;

      // Cooldown check
      const cdKey = `${rec.accountId}|${sig.symbol}`;
      if (Date.now() - (lastAutoEntryMs.get(cdKey) || 0) < cooldownMin * 60_000) continue;

      // Portfolio correlation guard (max 1/sym, 1 same-dir Metals, 1 same-dir JPY, 2 same-dir USD!)
      const pf = checkPortfolioGuard(openPositions, { symbol: sig.symbol, side: sig.side, maxActivePerSymbol: 1, maxMetalsSameDir: 1, maxJpySameDir: 1, maxUsdSameDir: 2 });
      if (!pf.ok) continue;

      // Compute exact MT5 lot size strictly from REAL live equity & risk cap (standard contract sizes!)
      const targetRisk = Math.min(maxRiskUsd, eq * (riskPct / 100));
      const baseSym = pair.label;
      const contractSize = baseSym === 'XAUUSD' ? 100 : baseSym === 'XAGUSD' ? 5000 : 100000;
      const qUsd = defaultQuoteToUsd(pair, entry, usdJpy);
      const riskPerLotUsd = riskDist * contractSize * qUsd;
      if (!(riskPerLotUsd > 0)) continue;
      const rawLots = Math.floor((targetRisk / riskPerLotUsd) * 100) / 100;
      const lots = Math.max(0.01, Math.min(maxLots, rawLots));
      const estRiskUsd = lots * riskPerLotUsd;
      if (estRiskUsd > maxRiskUsd * 1.15) continue; // refuse if even 0.01 min-lot blows past risk cap!

      // Resolve broker's exact raw symbol (e.g. XAUUSDm on Exness, XAUUSD on FundedNext)
      const tk = (st.ticks || []).find((x) => String(x.s || '').toUpperCase() === baseSym);
      const rawSym = tk?.raw || baseSym;

      const cmdId = `auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const cmd = { cmdId, kind: 'OPEN_MARKET', symbol: rawSym, side: sig.side, lots, sl, tp };
      enqueueCmd(rec.accountId, cmd);
      lastAutoEntryMs.set(cdKey, Date.now());
      openPositions.push({ id: cmdId, symbol: sig.symbol, display: baseSym, side: sig.side, status: 'OPEN', tf });
      const msg = `${sig.side} ${lots} ${rawSym} (est risk $${estRiskUsd.toFixed(2)}, ${sig.score}/100, ${sig.tradeType})`;
      auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_OPEN', status: 'QUEUED', detail: msg, at: new Date().toISOString() });
      autoActions.push({ accountId: rec.accountId, ...cmd, estRiskUsd: Number(estRiskUsd.toFixed(2)) });
    }
  }

  return { startedAt, finishedAt: new Date().toISOString(), tf, triggerSource, count: signals.length, liveReady: signals.filter((s) => s.statusLabel === 'LIVE READY').length, autoActions, signals };
}
