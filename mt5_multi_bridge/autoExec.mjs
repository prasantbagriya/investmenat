// InvestMant v32 Multi-Account MT5 Signal + Guarded Auto-Executor.
// Runs the EXACT same v32 quantEngine (SMC/ICT + HowToTrade 60 patterns + 10 cheat sheets + MTF Brain + PortfolioGuard).
// Default autoTrade=false & allowLiveOrders=false. NEVER places an order without double-lock + valid SL + lot/daily-loss caps!

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  correlatedPairFor,
  relevantCurrencies,
  getMarketStatus,
  analyzePairFullQuant,
  checkPortfolioGuard,
  getHtfForTf,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  ALIGNED_ENGINE_VERSION,
  ALIGNED_DEFAULTS,
  getAlignedThresholds,
  checkLiveExecutionGate,
} from './quantBundle.mjs';

export const FX_PAIRS = [
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F', cur: ['USD'] },
];
const PAIR_MAP = Object.fromEntries(FX_PAIRS.map((p) => [p.key, p]));
// Reference-only pairs for SMT Divergence (never traded!)
const SMT_REF_MAP = {
  'MT5:XAGUSD': { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F', cur: ['USD'] },
};

const yahooCache = new Map(); // `${ticker}|${tf}` -> { ts, bars }
let newsCache = { ts: 0, items: [] };
let ffCache = { ts: 0, items: [] };
const lastAutoEntryMs = new Map(); // `${accountId}|${symKey}` -> ts
const dayStartEquity = new Map();  // `${accountId}|${YYYY-MM-DD}` -> equity
const posMetaMap = new Map();      // `${accountId}|${ticket}` -> { origSl, origTp, tpExtCount, lastModMs }
let runtimeLoaded = false;

async function loadRuntimeState(dataDir) {
  if (runtimeLoaded || !dataDir) return;
  runtimeLoaded = true;
  try {
    const raw = await fs.readFile(path.join(dataDir, 'runtime_state.json'), 'utf8');
    const j = JSON.parse(raw);
    if (j?.lastAutoEntryMs && typeof j.lastAutoEntryMs === 'object') {
      for (const [k, v] of Object.entries(j.lastAutoEntryMs)) {
        if (Number.isFinite(Number(v))) lastAutoEntryMs.set(k, Number(v));
      }
    }
    if (j?.dayStartEquity && typeof j.dayStartEquity === 'object') {
      for (const [k, v] of Object.entries(j.dayStartEquity)) {
        if (Number.isFinite(Number(v)) && Number(v) > 0) dayStartEquity.set(k, Number(v));
      }
    }
    if (j?.posMeta && typeof j.posMeta === 'object') {
      for (const [k, v] of Object.entries(j.posMeta)) {
        if (v && Number(v.origSl) > 0) posMetaMap.set(k, v);
      }
    }
  } catch {}
}

async function saveRuntimeState(dataDir) {
  if (!dataDir) return;
  try {
    const fp = path.join(dataDir, 'runtime_state.json');
    const tmp = `${fp}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    const payload = {
      lastAutoEntryMs: Object.fromEntries(lastAutoEntryMs.entries()),
      dayStartEquity: Object.fromEntries(dayStartEquity.entries()),
      posMeta: Object.fromEntries(posMetaMap.entries()),
      updatedAt: new Date().toISOString(),
    };
    await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8');
    await fs.rename(tmp, fp);
  } catch {}
}

function computeDealLossStats(deals = []) {
  const closed = (Array.isArray(deals) ? deals : [])
    .filter((d) => Number.isFinite(Number(d?.profit)))
    .sort((a, b) => (Number(b.timeMs || b.time || 0) - Number(a.timeMs || a.time || 0)));
  let lossStreak = 0;
  for (const d of closed) {
    const net = Number(d.profit) + Number(d.commission || 0) + Number(d.swap || 0);
    if (net < 0) lossStreak++;
    else if (net > 0) break;
  }
  return { lossStreak };
}

function tfToYahoo(tf) {
  if (tf === '1m' || tf === '3m') return { interval: '1m', range: '1d' };
  if (tf === '5m') return { interval: '5m', range: '5d' };
  if (tf === '15m') return { interval: '15m', range: '5d' };
  if (tf === '1H') return { interval: '60m', range: '1mo' };
  if (tf === '1D') return { interval: '1d', range: '1y' };
  return { interval: '5m', range: '5d' };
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
  const ttl = tf === '1D' ? 30 * 60_000 : tf === '1H' ? 5 * 60_000 : 30_000;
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
    const r = await fetch('https://biquote.io/api/news/market?limit=15', { signal: ctrl.signal, headers: { 'User-Agent': 'InvestMantMT5Hub/1.0', Accept: 'application/json' } });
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

async function fetchFfEventsCached() {
  if (Date.now() - ffCache.ts < 15 * 60_000 && ffCache.items.length) return ffCache.items;
  const ctrl = new AbortController();
  const tm = setTimeout(() => ctrl.abort(), 7000);
  try {
    const r = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', { signal: ctrl.signal, headers: { 'User-Agent': 'InvestMantMT5Hub/1.0', Accept: 'application/json' } });
    if (r.ok) {
      const data = await r.json();
      const arr = Array.isArray(data) ? data : [];
      const clean = arr
        .filter((e) => /high/i.test(String(e?.impact || '')))
        .map((e) => ({
          title: String(e?.title || 'High Impact News'),
          country: String(e?.country || '').toUpperCase(),
          impact: 'High',
          timeMs: Date.parse(e?.date || '') || 0,
        }))
        .filter((e) => e.timeMs > 0);
      ffCache = { ts: Date.now(), items: clean };
    }
  } catch {} finally {
    clearTimeout(tm);
  }
  return ffCache.items;
}

function defaultQuoteToUsd(pair, px, usdJpy = 155) {
  const s = String(pair?.key || pair || '').toUpperCase().replace(/^(MT5|FX|OANDA):/, '');
  if (s.endsWith('USD') || s.endsWith('USDT')) return 1.0;
  if (s.endsWith('JPY')) return px > 0 ? 1 / px : (usdJpy > 0 ? 1 / usdJpy : 0);
  if (s.startsWith('USD') && px > 0) return 1 / px;
  return 0; // fail closed for unknown quote currency instead of assuming 1.0!
}

function tfBarMs(tf) {
  const map = { '1m': 60_000, '3m': 180_000, '5m': 300_000, '15m': 900_000, '30m': 1_800_000, '1H': 3_600_000, '4H': 14_400_000, '1D': 86_400_000 };
  return map[tf] || 900_000;
}

function parseTsMs(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const p = Date.parse(String(v || ''));
  return Number.isFinite(p) ? p : Date.now();
}

function getHtfTf(tf) {
  return getHtfForTf(tf);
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
export async function runAutoCycle({ registry, liveState, barCache, cmdQueues = new Map(), enqueueCmd, auditLog, tf = '1H', triggerSource = 'timer', dataDir = '' }) {
  const startedAt = new Date().toISOString();
  await loadRuntimeState(dataDir);
  const [newsArr, ffEvents] = await Promise.all([fetchNewsCached(), fetchFfEventsCached()]);
  const activeAccountId = [...liveState.entries()].sort((a, b) => (b[1].lastSeenMs || 0) - (a[1].lastSeenMs || 0))[0]?.[0] || null;
  const activeSt = activeAccountId ? liveState.get(activeAccountId) : null;
  const refEquity = Number(activeSt?.equity) > 0 ? Number(activeSt.equity) : 100000;
  const refFreeMargin = Number(activeSt?.freeMargin) > 0 ? Number(activeSt.freeMargin) : refEquity;
  const todayKey = new Date().toISOString().slice(0, 10);
  const refDayStart = activeAccountId ? (dayStartEquity.get(`${activeAccountId}|${todayKey}`) || refEquity) : refEquity;
  const refDailyLossUsd = Math.max(0, refDayStart - refEquity);
  const refDealStats = computeDealLossStats(activeSt?.deals || []);

  // Fetch USDJPY quickly for JPY sizing
  const jpyBars = await fetchYahooBars('USDJPY=X', '1H');
  const usdJpy = jpyBars?.length ? jpyBars[jpyBars.length - 1][4] : 155;

  const htfTf = getHtfTf(tf);
  const signals = [];
  const alignedTh = getAlignedThresholds({}, tf);

  for (const pair of FX_PAIRS) {
    const brokerBars = resolveBrokerBars(barCache, activeAccountId, pair.label, tf);
    if (!brokerBars && activeAccountId && typeof enqueueCmd === 'function') {
      const tk = (activeSt?.ticks || []).find((x) => String(x.s || '').toUpperCase() === pair.label);
      enqueueCmd(activeAccountId, { cmdId: `bars_${pair.label}_${tf}_${Date.now()}`, kind: 'BARS', symbol: tk?.raw || pair.label, baseSymbol: pair.label, tf, count: 250 });
    }
    const barsArr = brokerBars || await fetchYahooBars(pair.yahoo, tf);
    if (!barsArr || barsArr.length < 35) continue;

    const htfBarsArr = resolveBrokerBars(barCache, activeAccountId, pair.label, htfTf) || await fetchYahooBars(pair.yahoo, htfTf);
    const corr = correlatedPairFor({ key: pair.key, symbol: pair.label });
    const corrPair = corr ? (PAIR_MAP[corr.key] || SMT_REF_MAP[corr.key] || null) : null;
    const smtBarsArr = corrPair
      ? (resolveBrokerBars(barCache, activeAccountId, corrPair.label, tf) || await fetchYahooBars(corrPair.yahoo, tf))
      : null;

    const settings = {
      strictChartAi: alignedTh.strictChartAi,
      minScoreBuy: alignedTh.minScoreBuy,
      maxScoreSell: alignedTh.maxScoreSell,
      minChecklist: alignedTh.minChecklist,
      maxCostPctOfRisk: alignedTh.maxCostPctForTf,
      dailyLossCapPct: ALIGNED_DEFAULTS.dailyLossCapPct,
      riskPct: ALIGNED_DEFAULTS.riskPct,
      minRiskUsd: Math.min(ALIGNED_DEFAULTS.minRiskUsd, Math.max(2, refEquity * 0.001)),
      maxRiskUsd: Math.min(ALIGNED_DEFAULTS.maxRiskUsd, Math.max(5, refEquity * 0.002)),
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
        ffEvents,
        newsArr,
        account: { startingBalance: refEquity, settings },
        equityUsd: refEquity,
        freeMarginUsd: refFreeMargin,
        lossStreak: refDealStats.lossStreak,
        dailyLossUsd: refDailyLossUsd,
        learnedSummary: null,
        quoteToUsdFn: (p, px) => defaultQuoteToUsd(p, px, usdJpy),
        fmtIstFn: (ms) => new Date(parseTsMs(ms) + 19800_000).toISOString().slice(11, 16),
      });
      if (!rec) continue;
      rec.barSource = brokerBars ? `MT5 Broker (${activeAccountId})` : 'Yahoo Fallback (SIGNAL ONLY)';
      rec.isBrokerBars = !!brokerBars;
      rec.sourceAccountId = brokerBars ? activeAccountId : null;
      const lastBarTs = Number(barsArr[barsArr.length - 1]?.[0]) || 0;
      rec.barAgeMs = lastBarTs > 0 ? Math.max(0, Date.now() - lastBarTs) : Infinity;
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

    // Manage existing live MT5 positions with Steps 1/2/3 (EA enforces POSITION_MAGIC == IM_MAGIC + STOPS_LEVEL)
    if (typeof enqueueCmd === 'function' && Array.isArray(st.positions)) {
      const queuedList = cmdQueues.get(rec.accountId) || [];
      const activeTicketSet = new Set();
      let metaDirty = false;
      for (const p of st.positions) {
        const ticket = String(p.ticket || '').trim();
        if (!/^\d{1,20}$/.test(ticket)) continue;
        const mKey = `${rec.accountId}|${ticket}`;
        activeTicketSet.add(mKey);
        const entry = Number(p.openPrice) || 0;
        const curPx = Number(p.currentPrice) || 0;
        const curSl = Number(p.sl) || 0;
        const curTp = Number(p.tp) || 0;
        if (!(entry > 0) || !(curPx > 0) || !(curSl > 0)) continue;
        let meta = posMetaMap.get(mKey);
        if (!meta) {
          meta = { origSl: curSl, origTp: curTp, tpExtCount: 0, lastModMs: 0 };
          posMetaMap.set(mKey, meta);
          metaDirty = true;
        }
        if (Date.now() - (meta.lastModMs || 0) < 60_000) continue;
        if (queuedList.some((c) => String(c.ticket || '') === ticket && (c.kind === 'MODIFY_SLTP' || c.kind === 'CLOSE_POS'))) continue;

        const baseSym = String(p.baseSymbol || p.symbol || '').toUpperCase().replace(/[MCZ]$/, '');
        const symKey = `MT5:${baseSym}`;
        const isLong = String(p.side || 'LONG').toUpperCase() === 'LONG';
        const curRec = signals.find((s) => s.symbol === symKey) || null;
        const bars = toObjBars(resolveBrokerBars(barCache, rec.accountId, baseSym, tf) || []);
        let liveAtr = Number(curRec?.atr) || 0;
        if (bars && bars.length > 2) {
          const slc = bars.slice(-15);
          const trSum = slc.reduce((s, b, i, arr) => i === 0 ? s : s + Math.max(b.h - b.l, Math.abs(b.h - arr[i - 1].c), Math.abs(b.l - arr[i - 1].c)), 0);
          liveAtr = trSum / Math.max(1, slc.length - 1);
        }
        const riskFreeRunner = isLong ? curSl >= entry : curSl <= entry;
        const tradeObj = {
          symbol: symKey, display: baseSym, side: isLong ? 'LONG' : 'SHORT',
          entry, sl: meta.origSl, currentSl: curSl,
          tp2: curTp, originalTp2: meta.origTp || curTp,
          tp1Hit: riskFreeRunner, tpExtCount: meta.tpExtCount || 0, atr: liveAtr,
        };
        const tradeCurs = relevantCurrencies({ key: symKey, symbol: baseSym }) || [];
        const nowMs = Date.now();

        // Step 2: Condition-Flip Early Protection
        const flip = evaluateConditionFlipProtection({ trade: tradeObj, price: curPx, curRec, ffEvents, tradeCurrencies: tradeCurs, nowMs, atr: liveAtr });
        if (flip.action === 'EXIT') {
          const cmdId = `prot_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          enqueueCmd(rec.accountId, { cmdId, kind: 'CLOSE_POS', ticket });
          meta.lastModMs = nowMs; metaDirty = true;
          auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_PROTECT_EXIT', status: 'QUEUED', detail: `#${ticket} ${baseSym} ${flip.detail}`, at: new Date().toISOString() });
          continue;
        }
        // Step 3: Trailing Runner TP Extension (only risk-free runners with valid TP & ADX>=30)
        if (riskFreeRunner && curTp > 0 && flip.action === 'HOLD') {
          const ext = evaluateTpExtension({ trade: tradeObj, price: curPx, curRec, atr: liveAtr, nowMs });
          if (ext.extend) {
            const cmdId = `ext_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
            const cmd = { cmdId, kind: 'MODIFY_SLTP', ticket, tp: ext.nextTp2 };
            if (ext.slMoved) cmd.sl = ext.nextSl;
            enqueueCmd(rec.accountId, cmd);
            meta.tpExtCount = ext.extCount; meta.lastModMs = nowMs; metaDirty = true;
            auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_EXTEND_TP', status: 'QUEUED', detail: `#${ticket} ${baseSym} TP->${ext.nextTp2}${ext.slMoved ? ` SL->${ext.nextSl}` : ''} | ${ext.reason}`, at: new Date().toISOString() });
            continue;
          }
        }
        if (flip.action === 'TIGHTEN_BE') {
          const cmdId = `shield_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          enqueueCmd(rec.accountId, { cmdId, kind: 'MODIFY_SLTP', ticket, sl: flip.nextSl });
          meta.lastModMs = nowMs; metaDirty = true;
          auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_SHIELD_BE', status: 'QUEUED', detail: `#${ticket} ${baseSym} SL->${flip.nextSl} | ${flip.detail}`, at: new Date().toISOString() });
          continue;
        }
        // Step 1: Dynamic Trailing SL
        const trail = evaluateTrailingSl({ trade: tradeObj, price: curPx, atr: liveAtr });
        if (trail.move) {
          const cmdId = `trail_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          enqueueCmd(rec.accountId, { cmdId, kind: 'MODIFY_SLTP', ticket, sl: trail.nextSl });
          meta.lastModMs = nowMs; metaDirty = true;
          auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_TRAIL_SL', status: 'QUEUED', detail: `#${ticket} ${baseSym} SL->${trail.nextSl} | ${trail.reason}`, at: new Date().toISOString() });
        }
      }
      // Prune closed tickets from posMetaMap
      for (const k of [...posMetaMap.keys()]) {
        if (k.startsWith(`${rec.accountId}|`) && !activeTicketSet.has(k)) { posMetaMap.delete(k); metaDirty = true; }
      }
      if (metaDirty) await saveRuntimeState(dataDir);
    }

    // Account currency safety check: refuse unconvertible INR/USC/EUR sizing (prevents 85x oversize!)
    const acctCurrency = String(st.currency || 'USD').toUpperCase();
    if (acctCurrency !== 'USD') {
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'CURRENCY_UNSUPPORTED', detail: `Refused auto-sizing for non-USD account currency '${acctCurrency}'`, at: new Date().toISOString() });
      continue;
    }

    // Daily loss cap check (persisted across hub restarts!)
    const dayKey = `${rec.accountId}|${today}`;
    if (!dayStartEquity.has(dayKey)) {
      dayStartEquity.set(dayKey, eq);
      await saveRuntimeState(dataDir);
    }
    const startEq = dayStartEquity.get(dayKey);
    const capPct = Math.max(0.25, Math.min(5, Number(rec.dailyLossCapPct) || 1.0));
    const drawdownPct = startEq > 0 ? ((startEq - eq) / startEq) * 100 : 0;
    if (drawdownPct >= capPct) {
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'DAILY_CAP', detail: `DD ${drawdownPct.toFixed(2)}% >= ${capPct}%`, at: new Date().toISOString() });
      continue;
    }

    // Include open positions, pending broker orders, AND in-flight queued OPEN_MARKET cmds
    const openPositions = [
      ...(st.positions || []).map((p) => ({
        id: p.ticket,
        symbol: `MT5:${p.baseSymbol || p.symbol}`,
        display: p.baseSymbol || p.symbol,
        side: p.side,
        status: 'OPEN',
        tf,
      })),
      ...(st.orders || []).map((o) => ({
        id: `ord_${o.ticket}`,
        symbol: `MT5:${o.baseSymbol || o.symbol}`,
        display: o.baseSymbol || o.symbol,
        side: o.side,
        status: 'ARMED',
        tf,
      })),
      ...((cmdQueues.get(rec.accountId) || [])
        .filter((c) => c.kind === 'OPEN_MARKET')
        .map((c) => ({
          id: c.cmdId,
          symbol: `MT5:${String(c.symbol || '').toUpperCase().replace(/[MCZ]$/, '')}`,
          display: String(c.symbol || ''),
          side: c.side,
          status: 'OPEN',
          tf,
        }))),
    ];
    const maxOpen = Math.max(1, Math.min(5, Number(rec.maxOpen) || 3));
    if (openPositions.length >= maxOpen) continue;

    const maxLots = Math.max(0.01, Math.min(Number(rec.maxOrderLots) || 0.1, Number(st.maxOrderLots) || 0.1));
    const riskPct = Math.max(0.05, Math.min(1.0, Number(rec.riskPct) || 0.2));
    const configuredMaxRisk = rec.maxRiskUsd !== undefined && rec.maxRiskUsd !== null ? Number(rec.maxRiskUsd) : Math.min(200, eq * 0.002);
    if (!Number.isFinite(configuredMaxRisk) || configuredMaxRisk <= 0) continue;
    const maxRiskUsd = Math.min(500, configuredMaxRisk);
    const cooldownMin = Math.max(ALIGNED_DEFAULTS.reentryCooldownMin, Number(rec.reentryCooldownMin) || ALIGNED_DEFAULTS.reentryCooldownMin);

    for (const sig of signals) {
      if (openPositions.length >= maxOpen) break;
      if (sig.statusLabel !== 'LIVE READY') continue;
      if (sig.action !== 'BUY' && sig.action !== 'SELL') continue;
      const gate = checkLiveExecutionGate({
        score: sig.score,
        checklistPassed: sig.checklistPassed,
        convictionGrade: sig.convictionGrade,
        newsRisk: sig.newsRisk || 'LOW',
        mtfAlign: sig.mtfAlign || null,
        costPctOfRisk: Number(sig.costEst?.costPctOfRisk) || 0,
        tf,
        settings: rec,
      });
      if (!gate.ok) {
        auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'ALIGNED_GATE', detail: `Refused ${sig.display} ${tf}: ${gate.reason}`, at: new Date().toISOString() });
        continue;
      }

      // SAFETY: NEVER auto-execute live MT5 orders from Yahoo/delayed futures fallback bars or another account's feed!
      if (!sig.isBrokerBars || sig.sourceAccountId !== rec.accountId) {
        auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'NO_ACCOUNT_BROKER_BARS', detail: `Refused ${sig.display} ${tf}: requires fresh broker bars from '${rec.accountId}' (got ${sig.barSource})`, at: new Date().toISOString() });
        continue;
      }
      if ((sig.barAgeMs || Infinity) > tfBarMs(tf) * 2.5) {
        auditLog.push({ accountId: rec.accountId, kind: 'AUTO_BLOCK', status: 'STALE_BARS', detail: `Refused ${sig.display} ${tf}: bars stale`, at: new Date().toISOString() });
        continue;
      }

      const pair = PAIR_MAP[sig.symbol];
      if (!pair || !getMarketStatus(pair).canEnter) continue;

      const entry = Number(sig.entry);
      const sl = Number(sig.sl);
      const tp = Number(sig.tp1);
      const riskDist = Math.abs(entry - sl);
      if (!(entry > 0) || !(sl > 0) || !(riskDist > 0)) continue;
      if (sig.side === 'LONG' && sl >= entry) continue;
      if (sig.side === 'SHORT' && sl <= entry) continue;

      // Cooldown check
      const cdKey = `${rec.accountId}|${sig.symbol}`;
      if (Date.now() - (lastAutoEntryMs.get(cdKey) || 0) < cooldownMin * 60_000) continue;

      // Portfolio correlation guard (max 1/sym, 1 same-dir Metals, 1 same-dir JPY, 2 same-dir USD!)
      const pf = checkPortfolioGuard(openPositions, { symbol: sig.symbol, side: sig.side, maxActivePerSymbol: 1, maxMetalsSameDir: 1, maxJpySameDir: 1, maxUsdSameDir: 2 });
      if (!pf.ok) continue;

      // Strict risk-based sizing — NEVER force min lot past target/max risk cap!
      const targetRisk = Math.min(maxRiskUsd, eq * (riskPct / 100));
      const baseSym = pair.label;
      const contractSize = baseSym === 'XAUUSD' ? 100 : baseSym === 'XAGUSD' ? 5000 : 100000;
      const qUsd = defaultQuoteToUsd(pair, entry, usdJpy);
      if (!(qUsd > 0)) continue;
      const riskPerLotUsd = riskDist * contractSize * qUsd;
      if (!(riskPerLotUsd > 0)) continue;
      const rawLots = Math.floor((targetRisk / riskPerLotUsd) * 100) / 100;
      if (rawLots < 0.01) continue; // refuse when even 0.01 lot exceeds targetRisk!
      const lots = Math.min(maxLots, rawLots);
      const estRiskUsd = lots * riskPerLotUsd;
      if (estRiskUsd > Math.min(targetRisk * 1.05, maxRiskUsd)) continue;

      // Resolve broker's exact raw symbol (e.g. XAUUSDm on Exness, XAUUSD on FundedNext)
      const tk = (st.ticks || []).find((x) => String(x.s || '').toUpperCase() === baseSym);
      if (!tk?.raw || !(Number(tk.bid) > 0) || !(Number(tk.ask) > 0)) continue;
      const rawSym = tk.raw;

      const cmdId = `auto_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const cmd = { cmdId, kind: 'OPEN_MARKET', symbol: rawSym, side: sig.side, lots, sl, tp };
      enqueueCmd(rec.accountId, cmd);
      lastAutoEntryMs.set(cdKey, Date.now());
      await saveRuntimeState(dataDir);
      openPositions.push({ id: cmdId, symbol: sig.symbol, display: baseSym, side: sig.side, status: 'OPEN', tf });
      const msg = `${sig.side} ${lots} ${rawSym} (est risk $${estRiskUsd.toFixed(2)}, ${sig.score}/100, ${sig.tradeType})`;
      auditLog.push({ accountId: rec.accountId, cmdId, kind: 'AUTO_OPEN', status: 'QUEUED', detail: msg, at: new Date().toISOString() });
      autoActions.push({ accountId: rec.accountId, ...cmd, estRiskUsd: Number(estRiskUsd.toFixed(2)) });
    }
  }

  return { startedAt, finishedAt: new Date().toISOString(), tf, triggerSource, count: signals.length, liveReady: signals.filter((s) => s.statusLabel === 'LIVE READY').length, autoActions, signals };
}
