// Dedicated AI Demo ($100,000 · FX-Only · $100-$200 All-In Risk) Autonomous Paper Trading Panel.
// Clean line-by-line UI with expandable drawers, zero pill soup, and smart DOM/poll throttling.

import { h, put, QI } from '../quant/ui.js';
import { getCombinedLearningSummary } from '../quant/selfLearner.js';
import { ACTIVE_PAIRS } from './symbols.js';
import {
  getAccount,
  saveAccount,
  getRecommendations,
  getTrades,
  saveTrade,
  getAiLogs,
  getEventLogs,
  getScreenshots,
  markScreenshotSynced,
  addAiLog,
  resetDemoAccount,
  exportDemoJson,
} from './demoStore.js?v=33';
import {
  setDemoApiGet,
  scanAllMarketsAndAct,
  checkLivePriceUpdates,
  computeLiveEquity,
  computeOpenUnrealized,
  computeDemoAnalytics,
  manualTakeRec,
  manualArmRec,
  manualCloseTrade,
  priceFmt,
  usdFmt,
} from './demoEngine.js?v=58';
import {
  fmtIstFull,
  syncShotToCloud,
  loadCloudShotIndex,
  fetchCloudShotImage,
} from './chartShot.js';
import {
  buildEquityCurveSvg,
  buildPillarBars,
  buildWinProbBar,
  buildCostBar,
} from './demoCharts.js?v=35';
import {
  SERVER_DEMO_URL,
  srvGetState,
  srvScanNext,
  srvTakeRec,
  srvArmRec,
  srvCloseTrade,
  srvUpdateSettings,
  srvSaveAiNote,
  srvReset,
  srvAlertsTest,
  srvAlertsCheck,
  srvFetchShotBlobUrl,
  clearShotBlobCache,
  getServerDemoToken,
  setServerDemoToken,
  getNewAlertEvents,
} from './serverClient.js?v=58';

const SERVER_POLL_MS = 3_000;
const LOCAL_LEARN_TTL_MS = 60_000;

function askParentGemini(question, context) {
  return new Promise((resolve, reject) => {
    if (!window.parent || window.parent === window) {
      return reject(new Error('Parent AI bridge unavailable in standalone tab.'));
    }
    const requestId = 'demoai_' + Math.random().toString(36).slice(2, 9);
    const tm = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      reject(new Error('AI timeout'));
    }, 30000);
    function onMsg(ev) {
      if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
      const d = ev.data;
      if (!d || d.type !== 'INVESTMANT_AI_CHART_REPLY' || d.requestId !== requestId) return;
      clearTimeout(tm);
      window.removeEventListener('message', onMsg);
      if (d.error) reject(new Error(d.error));
      else resolve(d.reply || '');
    }
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type: 'INVESTMANT_AI_CHART_ASK', requestId, question, context }, window.location.origin);
  });
}

async function fetchMacroForDemo() {
  try {
    const m = await import('../app/notifyEngine.js');
    const events = await m.fetchLiveForexFactoryEvents().catch(() => []);
    const news = await fetch('https://investmant-market-proxy.prashantbagriya7877.workers.dev/api/news?region=forex&limit=12', { signal: AbortSignal.timeout(5500) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const arr = Array.isArray(data) ? data : (Array.isArray(data?.articles) ? data.articles : []);
        return arr.map((n) => ({ title: n.title || n.headline || '' })).filter((n) => n.title);
      })
      .catch(() => []);
    return { events, news };
  } catch {
    return { events: [], news: [] };
  }
}

function fmtDuration(startIso) {
  if (!startIso) return '0s';
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(startIso)) / 1000));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const secs = sec % 60;
  return hrs > 0 ? `${hrs}h ${mins}m` : mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
}

function fmtMoney(v) {
  const n = Number(v) || 0;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function statusMeta(r) {
  if (r.statusLabel === 'STALE FEED') {
    return { text: 'Stale feed', cls: 'bad', rank: 4, dim: true, rowSig: '' };
  }
  if (r.statusLabel === 'MKT CLOSED' || r.canEnter === false) {
    const lbl = r.marketLabel || 'Closed';
    return { text: lbl.replace(/\bFX\b/g, 'FX').replace(/HOLIDAY/i, 'holiday').replace(/CLOSED/i, 'closed').replace(/THIN/i, 'thin'), cls: 'bad', rank: 4, dim: true, rowSig: '' };
  }
  if (r.statusLabel === 'SIZE BLOCK' || r.sizeOk === false) {
    return { text: 'Size limit', cls: 'bad', rank: 3, dim: true, rowSig: '' };
  }
  if (r.statusLabel === 'LIVE READY') {
    return { text: 'Live ready', cls: 'on', rank: 0, dim: false, rowSig: r.side === 'LONG' ? 'sig-buy' : 'sig-sell' };
  }
  if (r.statusLabel === 'ARM PLAN') {
    return { text: 'Arm plan', cls: 'warn', rank: 1, dim: false, rowSig: 'sig-arm' };
  }
  if (r.statusLabel === 'COST BLOCK') {
    return { text: 'Cost block', cls: 'bad', rank: 2, dim: false, rowSig: '' };
  }
  if (r.statusLabel === 'NEWS BLOCK') {
    return { text: 'News block', cls: 'bad', rank: 2, dim: false, rowSig: '' };
  }
  return { text: 'Hold', cls: '', rank: 2, dim: false, rowSig: '' };
}

function engineShortLabel(engine) {
  const e = String(engine || '');
  if (!e) return 'Quant breakdown';
  if (e.includes('V34')) return 'V34 aligned breakdown';
  if (e.includes('V33')) return 'V33 aligned breakdown';
  if (e.includes('V31')) return 'V31 breakdown';
  if (e.includes('V30')) return 'V30 breakdown';
  if (e.includes('V28')) return 'V28 breakdown';
  return 'Quant breakdown';
}

function buildRulesSummary(acc) {
  const s = acc?.settings || {};
  const bal = Number(acc?.startingBalance || 100000);
  const mkts = (Array.isArray(s.allowedMarkets) && s.allowedMarkets.length ? s.allowedMarkets : ['forex'])
    .map((m) => m.toUpperCase())
    .join('+');
  const minScore = Number(s.minScoreBuy ?? 64);
  const maxSell = Number(s.maxScoreSell ?? 36);
  const minChk = Number(s.minChecklist ?? 5);
  const minRisk = Number(s.minRiskUsd ?? 100);
  const maxRisk = Number(s.maxRiskUsd ?? 200);
  const capPct = Number(s.dailyLossCapPct ?? 1);
  const maxCost = Number(s.maxCostPctOfRisk ?? 18);
  const cooldown = Number(s.reentryCooldownMin ?? 60);
  const maxSym = Number(s.maxOpenPerSymbol ?? 1);
  return `V34 Aligned · $${bal.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${mkts} · Score ≥${minScore}/≤${maxSell} · Checklist ≥${minChk}/9 · Risk $${minRisk}–$${maxRisk} · Daily cap ${capPct}% · Cost ≤${maxCost}% (5m ≤15%) · ${maxSym}/sym · ${cooldown}m cooldown · Closed bars`;
}

function makeKv(lbl, val, cls = '') {
  return h('div', { class: 'ad-kv' }, h('small', { text: lbl }), h('b', { class: cls, text: val }));
}

function makeStateFingerprint(mode, st, err) {
  const acc = st.account || {};
  const recsKey = (st.recs || [])
    .map((r) => `${r.recId}:${r.price}:${r.score}:${r.statusLabel}:${r.checklistPassed}`)
    .join('|');
  const trKey = (st.trades || [])
    .map((t) => `${t.id}:${t.status}:${t.lastPrice}:${t.currentSl}:${t.totalPnlUsd}:${t.aiPostMortem ? 1 : 0}`)
    .join('|');
  return [
    mode,
    err || '',
    acc.cronRuns ?? 0,
    acc.cashUsd ?? 0,
    acc.realizedPnlUsd ?? 0,
    acc.lockedMarginUsd ?? 0,
    acc.settings?.autoTrade !== false ? 1 : 0,
    acc.settings?.maxOpen ?? '',
    acc.settings?.minRiskUsd ?? '',
    acc.settings?.maxRiskUsd ?? '',
    (st.shots || []).length,
    (st.evLogs || []).length,
    st.evLogs?.[0]?.id || '',
    recsKey,
    trKey,
  ].join('#');
}

export default {
  id: 'autodemo',
  title: 'AI Demo ($100K FX)',
  area: 'bottom',
  icon: QI.ai,
  mount(el, app) {
    el.classList.add('ad-root');
    setDemoApiGet((path) => app.api.get(path));

    let mode = 'server';
    let tab = 'recs';
    let filter = 'all';
    let tfFilter = 'all';
    let searchQuery = '';
    let busy = false;
    let showCfg = false;
    let progressText = '';
    let nextScanAt = Date.now() + SERVER_POLL_MS;
    let lastSyncMs = 0;
    let refreshing = false;
    let destroyed = false;
    let cloudShots = [];
    let serverErr = '';
    let lastRenderFp = '';
    let cachedLocalLearn = { ts: 0, val: null };

    const expandedRecs = new Set();
    const expandedTrades = new Set();

    let state = {
      account: null,
      serverLive: null,
      recs: [],
      trades: [],
      aiLogs: [],
      evLogs: [],
      shots: [],
      learned: null,
      liveMap: {},
    };

    const headEl = h('div', { class: 'ad-head' });
    const kpiEl = h('div', { class: 'ad-kpis' });
    const cfgEl = h('div', { class: 'ad-cfg' });
    const tabsEl = h('div', { class: 'ad-tabs' });
    const bodyEl = h('div', { class: 'ad-body' });
    el.append(headEl, kpiEl, cfgEl, tabsEl, bodyEl);

    function isPanelVisible() {
      if (destroyed || document.hidden || !el.isConnected) return false;
      if (el.classList.contains('hidden')) return false;
      const bot = document.getElementById('bottom');
      if (bot && bot.classList.contains('collapsed')) return false;
      return true;
    }

    function openShotModal(shot) {
      const back = h('div', { class: 'ad-modal-back', onclick: (e) => { if (e.target === back) back.remove(); } });
      const imgEl = h('img', { src: shot.dataUrl || '', alt: `${shot.display} ${shot.phase}` });
      const modal = h('div', { class: 'ad-modal' },
        h('div', { class: 'ad-row-top' },
          h('b', { text: `${shot.phase} · ${shot.display} (${shot.tf})${shot.side ? ` · ${shot.side}` : ''}` }),
          h('button', { class: 'btn sm', text: 'Close', onclick: () => back.remove() }),
        ),
        imgEl,
        h('div', { class: 'muted', style: 'font-size:11px', text: `${shot.capturedIst || fmtIstFull(shot.capturedAt)}${shot.entry ? ` · Entry ${priceFmt(shot.entry)}` : ''}${shot.exitPrice ? ` · Exit ${priceFmt(shot.exitPrice)}` : ''}${shot.costUsd != null ? ` · Fees $${Number(shot.costUsd).toFixed(2)}` : ''}${shot.synced ? ' · Synced to cloud' : ' · Local only'}` }),
      );
      back.append(modal);
      document.body.append(back);
      if (!shot.dataUrl && shot.shotId) {
        if (shot.isServerShot) {
          srvFetchShotBlobUrl(shot.shotId).then((blobUrl) => {
            if (blobUrl) imgEl.src = blobUrl;
          });
        } else {
          fetchCloudShotImage(shot.shotId).then((res) => {
            if (res?.ok && res.shot?.dataUrl) imgEl.src = res.shot.dataUrl;
          });
        }
      }
    }

    function collectLiveTicks() {
      const obj = {};
      const map = app.live?.ticks;
      if (map?.forEach) {
        for (const p of ACTIVE_PAIRS) {
          const tk = map.get(p.key);
          const ltp = Number(tk?.ltp ?? tk?.price ?? 0);
          if (Number.isFinite(ltp) && ltp > 0) obj[p.key] = ltp;
        }
      }
      state.liveMap = obj;
      return obj;
    }

    async function getLocalLearnCached(force = false) {
      if (!force && cachedLocalLearn.val && Date.now() - cachedLocalLearn.ts < LOCAL_LEARN_TTL_MS) {
        return cachedLocalLearn.val;
      }
      const val = await getCombinedLearningSummary().catch(() => null);
      cachedLocalLearn = { ts: Date.now(), val };
      return val;
    }

    async function refresh(forceRender = false) {
      if (refreshing || destroyed) return;
      refreshing = true;
      try {
        if (mode === 'server') {
          try {
            const res = await srvGetState();
            if (destroyed) return;
            if (res?.ok) {
              serverErr = '';
              lastSyncMs = Date.now();
              nextScanAt = Date.now() + SERVER_POLL_MS;
              const shots = (res.shots || []).map((s) => ({
                shotId: s.shot_id,
                tradeId: s.trade_id,
                symbol: s.symbol,
                display: s.display,
                tf: s.tf || '',
                side: s.side || '',
                phase: s.phase,
                capturedAt: s.captured_at,
                capturedIst: s.captured_ist,
                pnlUsd: s.pnl_usd,
                costUsd: s.cost_usd,
                score: s.score,
                winProbPct: s.win_prob_pct,
                dataUrl: '',
                isServerShot: true,
                synced: true,
                cloudPath: `Cloudflare D1 (${SERVER_DEMO_URL})`,
              }));
              const evs = res.events || [];
              const fresh = getNewAlertEvents(evs);
              if (fresh.length) {
                import('../app/notifyEngine.js').then((m) => {
                  for (const fe of fresh.slice(0, 3)) {
                    m.fireNotification?.(`AI Demo (${fe.kind.toUpperCase()})`, fe.message, fe.kind === 'loss' ? 'sell' : 'buy');
                  }
                }).catch(() => {});
              }
              const liveMap = {};
              for (const r of res.recommendations || []) liveMap[r.symbol] = r.price;
              for (const t of res.trades || []) {
                if ((t.status === 'OPEN' || t.status === 'PARTIAL') && Number(t.lastPrice) > 0) {
                  liveMap[t.symbol] = t.lastPrice;
                }
              }
              let learned = res.learned?.hasData ? res.learned : (res.learned || null);
              if (tab === 'learn' && !res.learned?.hasData) {
                const localL = await getLocalLearnCached(false);
                if (localL) learned = localL;
              }
              state = {
                account: res.account,
                serverLive: res.live || null,
                alertsSummary: res.alertsSummary || null,
                recs: res.recommendations || [],
                trades: res.trades || [],
                aiLogs: [],
                evLogs: evs,
                shots,
                learned,
                liveMap,
              };
              app.setDemoPlan?.({ recs: state.recs, trades: state.trades });
            } else {
              serverErr = res?.error || res?.reason || 'Could not reach 24x7 server';
              if (/unauthorized|401/i.test(serverErr)) showCfg = false;
            }
          } catch (e) {
            serverErr = e?.message || 'Server unreachable';
          }
          const fp = makeStateFingerprint(mode, state, serverErr);
          if (forceRender || fp !== lastRenderFp) {
            lastRenderFp = fp;
            render();
          } else {
            updateClockNodes();
          }
          return;
        }

        const [account, recs, trades, aiLogs, evLogs, shots, learned] = await Promise.all([
          getAccount(),
          getRecommendations(),
          getTrades(),
          getAiLogs(50),
          getEventLogs(50),
          getScreenshots(100),
          tab === 'learn' ? getLocalLearnCached(false) : Promise.resolve(state.learned),
        ]);
        if (destroyed) return;
        collectLiveTicks();
        state = { ...state, account, serverLive: null, recs, trades, aiLogs, evLogs, shots, learned };
        app.setDemoPlan?.({ recs: state.recs, trades: state.trades });
        const fp = makeStateFingerprint(mode, state, '');
        if (forceRender || fp !== lastRenderFp) {
          lastRenderFp = fp;
          render();
        }
      } finally {
        refreshing = false;
      }
    }

    async function syncPendingShots() {
      const pending = state.shots.filter((s) => !s.synced && s.dataUrl);
      if (!pending.length) {
        app.toast?.('All screenshots already synced.', 'ok');
        return;
      }
      let okCnt = 0;
      let lastErr = '';
      for (const s of pending) {
        const res = await syncShotToCloud(s);
        if (res?.ok) {
          await markScreenshotSynced(s.shotId, res.path, res.syncedAt);
          okCnt++;
        } else {
          lastErr = res?.reason || 'Sync failed';
        }
      }
      app.toast?.(okCnt ? `Synced ${okCnt}/${pending.length} screenshot(s).` : `Sync failed: ${lastErr}`, okCnt ? 'ok' : 'warn');
      await refresh(true);
    }

    async function runFullScan(notifyToast = false) {
      if (busy) return;
      busy = true;
      nextScanAt = Date.now() + (mode === 'server' ? SERVER_POLL_MS : 60_000);
      progressText = mode === 'server' ? 'batch' : `0/${ACTIVE_PAIRS.length}`;
      renderHead();
      try {
        if (mode === 'server') {
          const r = await srvScanNext();
          if (notifyToast) {
            app.toast?.(r.ok ? `Scanned ${r.scanned}: ${(r.batch || []).join(', ')}` : (r.reason || 'Scan failed'), r.ok ? 'ok' : 'warn');
          }
        } else {
          const macro = await fetchMacroForDemo();
          const res = await scanAllMarketsAndAct({
            apiGet: (path) => app.api.get(path),
            events: macro.events,
            news: macro.news,
            onProgress: (d, tot) => {
              progressText = `${d}/${tot}`;
              renderHead();
            },
          });
          if (notifyToast) {
            const liveCnt = res.recommendations.filter((r) => r.statusLabel === 'LIVE READY').length;
            const armCnt = res.recommendations.filter((r) => r.statusLabel === 'ARM PLAN').length;
            app.toast?.(`Scanned ${res.recommendations.length} pairs · ${liveCnt} live · ${armCnt} arm`, 'ok');
          }
        }
      } catch (e) {
        app.toast?.(`Scan error: ${e?.message || e}`, 'warn');
      } finally {
        busy = false;
        nextScanAt = Date.now() + (mode === 'server' ? SERVER_POLL_MS : 60_000);
        progressText = '';
        await refresh(true);
      }
    }

    async function requestAiNote(trade, kind) {
      try {
        app.toast?.(`Requesting AI ${kind} for ${trade.display}…`, 'ok');
        const bal = Math.round(state.account?.startingBalance || 100000).toLocaleString('en-US');
        const q = kind === 'postmortem'
          ? `Analyze this CLOSED $${bal} AI Demo paper trade concisely. Explain WHY it ${trade.postMortem?.outcome === 'WIN' ? 'won' : 'lost'}, verify costs (spread/commission/slippage) and win probability vs result, and give 1 concrete rule improvement.`
          : `Review this ${trade.status} ${trade.side} ${trade.display} AI Demo trade concisely: entry justification, win probability vs break-even, cost drag, and risk.`;
        const ctx = JSON.stringify({
          symbol: trade.symbol, display: trade.display, tf: trade.tf, side: trade.side,
          status: trade.status, entry: trade.entry, sl: trade.sl, tp1: trade.tp1, tp2: trade.tp2,
          exitPrice: trade.exitPrice, exitReason: trade.exitReason,
          grossPnlUsd: trade.grossPnlUsd, netPnlUsd: trade.totalPnlUsd, costs: trade.costs,
          winProb: trade.winProb, meta: trade.entryMeta, autoPostMortem: trade.postMortem,
        }, null, 2);
        const reply = await askParentGemini(q, ctx);
        if (kind === 'postmortem') trade.aiPostMortem = reply;
        else trade.aiEntryNote = `${trade.aiEntryNote || ''}\n\nGemini: ${reply}`.trim();
        if (mode === 'server') {
          const saved = await srvSaveAiNote(trade.id, kind, kind === 'postmortem' ? trade.aiPostMortem : trade.aiEntryNote);
          if (!saved?.ok) throw new Error(saved?.error || 'Could not persist AI note on server');
        } else {
          await saveTrade(trade);
          await addAiLog({ symbol: trade.symbol, tf: trade.tf, tradeId: trade.id, kind, prompt: q, reply });
        }
        app.toast?.('AI response saved.', 'ok');
        await refresh(true);
      } catch (e) {
        app.toast?.(`AI failed: ${e?.message || e}`, 'warn');
      }
    }

    function updateClockNodes() {
      const clk = tabsEl.querySelector('#ad-live-clock');
      if (clk) clk.textContent = fmtIstFull(Date.now());
      const syncEl = headEl.querySelector('#ad-sync-txt');
      if (syncEl) {
        const autoOn = state.account?.settings?.autoTrade !== false;
        if (busy) syncEl.textContent = `Scanning ${progressText}…`;
        else if (serverErr && mode === 'server') syncEl.textContent = 'Sync error';
        else if (!autoOn) syncEl.textContent = 'Auto paused';
        else {
          const left = Math.max(0, Math.ceil((nextScanAt - Date.now()) / 1000));
          const ago = lastSyncMs ? `${Math.max(0, Math.round((Date.now() - lastSyncMs) / 1000))}s ago` : '';
          syncEl.textContent = mode === 'server'
            ? `Cron #${state.account?.cronRuns ?? 0}${ago ? ` · ${ago}` : ''} · next ${left}s`
            : `Auto · next ${left}s`;
        }
      }
      if (tab === 'active') {
        bodyEl.querySelectorAll('[data-live-dur]').forEach((node) => {
          const started = node.getAttribute('data-live-dur');
          if (started) node.textContent = fmtDuration(started);
        });
      }
    }

    function renderHead() {
      const acc = state.account;
      const autoOn = acc?.settings?.autoTrade !== false;
      const dotCls = busy ? 'warn' : (serverErr && mode === 'server') ? 'bad' : autoOn ? 'on' : 'warn';
      const balShort = acc?.startingBalance
        ? `$${(Number(acc.startingBalance) / 1000).toFixed(0)}K`
        : '$100K';
      const mkts = (Array.isArray(acc?.settings?.allowedMarkets) && acc.settings.allowedMarkets.length ? acc.settings.allowedMarkets : ['forex'])
        .map((m) => m.toUpperCase())
        .join('+');

      put(headEl,
        h('div', { class: 'ad-head-left' },
          h('span', { class: 'ad-brand', text: `AI Demo · ${balShort} ${mkts}` }),
          h('div', { class: 'ad-seg', role: 'tablist', 'aria-label': 'Execution mode' },
            h('button', {
              class: mode === 'server' ? 'on' : '',
              text: '24×7 Server',
              onclick: () => { if (mode !== 'server') { mode = 'server'; lastRenderFp = ''; refresh(true); } },
            }),
            h('button', {
              class: mode === 'local' ? 'on' : '',
              text: 'Local',
              onclick: () => { if (mode !== 'local') { mode = 'local'; serverErr = ''; lastRenderFp = ''; refresh(true); } },
            }),
          ),
          h('span', { class: 'ad-status-line' },
            h('span', { class: `ad-dot ${dotCls}` }),
            h('span', { id: 'ad-sync-txt', text: '' }),
          ),
        ),
        h('div', { class: 'ad-ctrls' }, [
          h('button', {
            class: `btn sm ${app.demoOverlayOn !== false ? 'on' : 'ad-btn-ghost'}`,
            style: app.demoOverlayOn !== false ? 'border-color:var(--accent);color:var(--accent);background:color-mix(in srgb,var(--accent) 10%,transparent)' : '',
            title: 'Show or hide AI Demo Entry / SL / TP lines on the chart',
            text: app.demoOverlayOn !== false ? 'Lines: On' : 'Lines: Off',
            onclick: () => {
              const on = app.toggleDemoOverlay?.();
              app.toast?.(on ? 'Chart trade lines enabled.' : 'Chart trade lines hidden.', 'ok');
              renderHead();
            },
          }),
          h('button', {
            class: 'btn sm ad-btn-ghost',
            title: 'Refresh state now',
            text: 'Refresh',
            onclick: () => refresh(true),
          }),
          h('button', {
            class: 'btn sm primary',
            disabled: busy,
            text: busy ? 'Scanning…' : (mode === 'server' ? 'Scan Next 5' : 'Scan All'),
            onclick: () => runFullScan(true),
          }),
          h('button', {
            class: 'btn sm ad-btn-ghost',
            text: autoOn ? 'Pause' : 'Resume',
            onclick: async () => {
              if (!acc) return;
              if (mode === 'server') {
                const r = await srvUpdateSettings({ autoTrade: !autoOn });
                if (!r?.ok) { app.toast?.(r?.error || r?.reason || 'Settings update failed', 'warn'); return; }
              } else { acc.settings.autoTrade = !autoOn; await saveAccount(acc); }
              await refresh(true);
            },
          }),
          h('button', {
            class: `btn sm ${showCfg ? 'primary' : 'ad-btn-ghost'}`,
            text: 'Settings',
            onclick: () => { showCfg = !showCfg; renderCfg(); renderHead(); },
          }),
          h('button', {
            class: 'btn sm ad-btn-ghost',
            text: 'Export',
            onclick: async () => {
              if (mode === 'server') {
                const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), server: SERVER_DEMO_URL, ...state }, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `investmant-demo-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.append(a);
                a.click();
                setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
              } else {
                await exportDemoJson();
              }
              app.toast?.('Exported audit JSON.', 'ok');
            },
          }),
          h('button', {
            class: 'btn sm ad-btn-ghost ad-btn-danger',
            text: 'Reset',
            onclick: async () => {
              if (!window.confirm(`Reset ${mode === 'server' ? '24×7 server' : 'local'} AI Demo to $100,000.00? All demo trades and learned stats will be cleared.`)) return;
              if (mode === 'server') {
                const r = await srvReset(100000);
                if (!r?.ok) { app.toast?.(r?.error || r?.reason || 'Reset failed', 'warn'); return; }
              } else await resetDemoAccount(100000);
              expandedRecs.clear();
              expandedTrades.clear();
              app.toast?.('Account reset to $100,000.00.', 'ok');
              await refresh(true);
            },
          }),
        ]),
      );
      updateClockNodes();
    }

    function renderKpis() {
      const acc = state.account;
      if (!acc) {
        put(kpiEl);
        kpiEl.style.display = 'none';
        return;
      }
      kpiEl.style.display = '';
      const pm = new Map(Object.entries(state.liveMap));
      for (const t of state.trades) {
        if ((t.status === 'OPEN' || t.status === 'PARTIAL') && Number(t.lastPrice) > 0) pm.set(t.symbol, t.lastPrice);
        else if (!pm.has(t.symbol) && t.lastPrice) pm.set(t.symbol, t.lastPrice);
      }
      const live = (mode === 'server' && state.serverLive) ? state.serverLive : computeLiveEquity(acc, state.trades, pm);
      const ana = computeDemoAnalytics(acc, state.trades);
      const retPct = ((live.equityUsd - acc.startingBalance) / acc.startingBalance) * 100;
      const wlDecided = ana.wins + ana.losses;
      const totalDrag = (acc.totalFeesUsd || 0) + (acc.totalSpreadUsd || 0) + (acc.totalSlippageUsd || 0);
      const dailyCapUsd = (acc.startingBalance || 100000) * ((Number(acc.settings?.dailyLossCapPct) || 1) / 100);

      const cell = (lbl, val, cls = '') => h('div', { class: 'ad-kpi' }, h('small', { text: lbl }), h('b', { class: cls, text: val }));
      put(kpiEl,
        cell('Equity (net)', fmtMoney(live.equityUsd), retPct >= 0 ? 'up' : 'down'),
        cell('Unrealized', usdFmt(live.unrealizedUsd), live.unrealizedUsd >= 0 ? 'up' : 'down'),
        cell('Realized', usdFmt(acc.realizedPnlUsd || 0), (acc.realizedPnlUsd || 0) >= 0 ? 'up' : 'down'),
        cell('Open / Armed', `${live.openCount} / ${live.armedCount}`),
        cell('Win rate', wlDecided ? `${ana.wrPct}% (${ana.wins}W/${ana.losses}L)` : (ana.breakevens ? `0% (${ana.breakevens} BE)` : '—'), wlDecided ? (ana.wrPct >= 40 ? 'up' : 'down') : ''),
        cell('Free cash', fmtMoney(live.freeMarginUsd)),
        cell('Costs paid', totalDrag > 0 ? `-$${totalDrag.toFixed(2)}` : '$0.00', totalDrag > 0 ? 'down' : ''),
        cell('Risk / Cap', `$${(live.openRiskUsd || 0).toFixed(0)} / $${dailyCapUsd.toFixed(0)}`),
      );
    }

    function renderCfg() {
      const acc = state.account;
      const lockedView = mode === 'server' && !acc && !!serverErr;
      cfgEl.hidden = !showCfg || lockedView;
      if (!showCfg || lockedView) return;
      if (!acc) {
        if (mode === 'server') {
          const tokInput = h('input', {
            class: 'input',
            type: 'password',
            style: 'width:260px',
            placeholder: 'Paste ADMIN_TOKEN…',
            value: getServerDemoToken(),
          });
          const saveBtn = h('button', {
            class: 'btn sm primary',
            text: 'Unlock',
            onclick: async () => { setServerDemoToken(tokInput.value); await refresh(true); },
          });
          tokInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBtn.click(); });
          put(cfgEl,
            h('div', { class: 'ad-cfg-group' },
              h('span', { class: 'ad-cfg-label', text: 'Server auth' }),
              tokInput,
              saveBtn,
              h('span', { class: 'muted', style: 'font-size:11px', text: 'Sign in with owner Google account for auto-unlock, or store token in sessionStorage.' }),
            ),
          );
        }
        return;
      }

      const s = acc.settings;
      const update = async (k, v) => {
        s[k] = v;
        if (mode === 'server') await srvUpdateSettings({ [k]: v });
        else await saveAccount(acc);
        await refresh(true);
      };
      const balNum = Number(acc.startingBalance || 100000);
      const allowedMkts = Array.isArray(s.allowedMarkets) && s.allowedMarkets.length ? s.allowedMarkets : ['forex'];
      const toggleMkt = (mktId, on) => {
        const cur = new Set(allowedMkts);
        if (on) cur.add(mktId);
        else cur.delete(mktId);
        if (!cur.size) { app.toast?.('At least 1 market must stay enabled.', 'warn'); return; }
        update('allowedMarkets', [...cur]);
      };

      put(cfgEl,
        h('div', { class: 'ad-cfg-group' },
          h('span', { class: 'ad-cfg-label', text: 'Markets' }),
          h('label', {}, 'TF', h('select', { class: 'select', onchange: (e) => update('tf', e.target.value) },
            ['15m', '1H', '1D'].map((t) => h('option', { value: t, selected: s.tf === t, text: t })))),
          ...[['forex', 'FX'], ['india', 'India'], ['futures', 'Futures'], ['crypto', 'Crypto']].map(([id, lbl]) =>
            h('label', { style: 'cursor:pointer' },
              h('input', { type: 'checkbox', checked: allowedMkts.includes(id), onchange: (e) => toggleMkt(id, e.target.checked) }),
              lbl)),
          h('label', { style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: s.multiTf !== false, onchange: (e) => update('multiTf', e.target.checked) }),
            'Multi-TF (5m/15m/1H)'),
          h('label', { style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: s.strictChartAi !== false, onchange: (e) => update('strictChartAi', e.target.checked) }),
            'Strict Chart AI'),
          h('label', { style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: !!s.allowConditionalArm, onchange: (e) => update('allowConditionalArm', e.target.checked) }),
            'Auto-arm'),
        ),
        h('div', { class: 'ad-cfg-group' },
          h('span', { class: 'ad-cfg-label', text: 'Risk limits' }),
          h('label', { style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: s.dynamicRisk !== false, onchange: (e) => update('dynamicRisk', e.target.checked) }),
            'Dynamic risk'),
          h('label', {}, 'Min $', h('input', { class: 'input', type: 'number', step: '10', min: '1', max: String(Math.max(1000, Math.round(balNum * 0.01))), value: String(s.minRiskUsd ?? 100), onchange: (e) => update('minRiskUsd', Math.max(1, Math.min(Math.round(balNum * 0.01), Number(e.target.value) || 100))) })),
          h('label', {}, 'Max $', h('input', { class: 'input', type: 'number', step: '10', min: '5', max: String(Math.max(1000, Math.round(balNum * 0.01))), value: String(s.maxRiskUsd ?? 200), onchange: (e) => update('maxRiskUsd', Math.max(5, Math.min(Math.round(balNum * 0.01), Number(e.target.value) || 200))) })),
          h('label', {}, 'Daily cap %', h('input', { class: 'input', type: 'number', step: '0.5', min: '0.5', max: '10', value: String(s.dailyLossCapPct ?? 1), onchange: (e) => update('dailyLossCapPct', Math.max(0.5, Math.min(10, Number(e.target.value) || 1))) })),
          h('label', {}, 'Max open', h('input', { class: 'input', type: 'number', min: '1', max: '10', value: String(s.maxOpen ?? 5), onchange: (e) => update('maxOpen', Number(e.target.value) || 5) })),
          h('label', {}, 'Per sym', h('input', { class: 'input', type: 'number', min: '1', max: '2', value: String(s.maxOpenPerSymbol ?? 1), onchange: (e) => update('maxOpenPerSymbol', Math.max(1, Math.min(2, Number(e.target.value) || 1))) })),
          h('label', {}, 'Max cost %', h('input', { class: 'input', type: 'number', min: '8', max: '35', value: String(s.maxCostPctOfRisk ?? 18), onchange: (e) => update('maxCostPctOfRisk', Math.max(8, Math.min(35, Number(e.target.value) || 18))) })),
          h('label', {}, 'Cooldown (m)', h('input', { class: 'input', type: 'number', min: '0', max: '240', step: '15', value: String(s.reentryCooldownMin ?? 60), onchange: (e) => update('reentryCooldownMin', Math.max(0, Math.min(240, Number(e.target.value) || 0))) })),
        ),
        h('div', { class: 'ad-cfg-group' },
          h('span', { class: 'ad-cfg-label', text: 'Execution' }),
          h('label', {}, 'FX lev', h('select', { class: 'select', onchange: (e) => update('fxMaxLev', Number(e.target.value) || 100) },
            [[20, '20x'], [50, '50x'], [100, '100x'], [200, '200x']].map(([v, lbl]) =>
              h('option', { value: String(v), selected: (Number(s.fxMaxLev) || 100) === v, text: lbl })))),
          h('label', {}, 'FX fee', h('select', { class: 'select', style: 'width:92px', onchange: (e) => update('fxCommissionMode', e.target.value) }, [
            h('option', { value: 'standard', selected: s.fxCommissionMode !== 'ecn', text: 'Std ($0)' }),
            h('option', { value: 'ecn', selected: s.fxCommissionMode === 'ecn', text: 'ECN ($7)' }),
          ])),
          h('label', {}, 'Perp lev', h('input', { class: 'input', type: 'number', min: '1', max: '25', value: String(s.maxLev ?? 20), onchange: (e) => update('maxLev', Number(e.target.value) || 20) })),
          h('label', {}, 'Max arm/sym', h('input', { class: 'input', type: 'number', min: '1', max: '3', value: String(s.maxPerSymbol ?? 2), onchange: (e) => update('maxPerSymbol', Math.max(1, Math.min(3, Number(e.target.value) || 2))) })),
          mode === 'server' ? h('label', {}, 'Token',
            h('input', {
              class: 'input',
              type: 'password',
              style: 'width:150px',
              placeholder: 'ADMIN_TOKEN',
              value: getServerDemoToken(),
              onchange: async (e) => { setServerDemoToken(e.target.value); await refresh(true); },
            }),
          ) : null,
        ),
        mode === 'server' ? h('div', { class: 'ad-cfg-group' },
          h('span', { class: 'ad-cfg-label', text: 'Alerts & Telegram' }),
          h('span', {
            class: 'ad-note',
            style: `color:${state.alertsSummary?.botConfigured ? '#10b981' : '#f59e0b'}`,
            text: state.alertsSummary?.botConfigured
              ? `Bot: Connected · Active alerts: ${state.alertsSummary?.activeCount ?? 0}`
              : `Bot: Not set (run wrangler secret put TELEGRAM_BOT_TOKEN) · Active alerts: ${state.alertsSummary?.activeCount ?? 0}`,
          }),
          h('label', { style: 'cursor:pointer' },
            h('input', { type: 'checkbox', checked: s.telegramTradeAlerts !== false, onchange: (e) => update('telegramTradeAlerts', e.target.checked) }),
            'Trade alerts (Open/Arm/TP1/Close)'),
          h('label', {}, 'Chat ID',
            h('input', {
              class: 'input',
              type: 'text',
              style: 'width:140px',
              placeholder: 'e.g. 123456789',
              value: String(s.telegramChatId || ''),
              onchange: async (e) => {
                const v = e.target.value.trim();
                if (v && !/^-?\d{5,20}$/.test(v)) { app.toast?.('Numeric Telegram Chat ID enter karein.', 'warn'); return; }
                await update('telegramChatId', v);
              },
            }),
          ),
          h('button', {
            class: 'btn sm',
            type: 'button',
            text: 'Test TG',
            onclick: async () => {
              const r = await srvAlertsTest(String(s.telegramChatId || '').trim());
              app.toast?.(r?.ok ? 'Telegram test message sent!' : (r?.error || 'Telegram test failed'), r?.ok ? 'ok' : 'error');
            },
          }),
          h('button', {
            class: 'btn sm',
            type: 'button',
            text: 'Check Alerts',
            onclick: async () => {
              const r = await srvAlertsCheck();
              app.toast?.(r?.ok ? `Checked ${r.checked} alert(s), ${r.fired} fired` : (r?.error || 'Alert check failed'), r?.fired ? 'ok' : 'info');
            },
          }),
        ) : null,
      );
    }

    function renderTabs() {
      const openCnt = state.trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL' || t.status === 'ARMED').length;
      const closedCnt = state.trades.filter((t) => t.status === 'CLOSED').length;
      const defs = [
        ['recs', 'Markets', state.recs.length],
        ['active', 'Active', openCnt],
        ['history', 'History', closedCnt],
        ['shots', 'Screenshots', state.shots.length],
        ['learn', 'Audit', null],
      ];
      put(tabsEl,
        h('div', { class: 'ad-tab-group' },
          defs.map(([id, lbl, cnt]) =>
            h('button', {
              class: `ad-tab ${tab === id ? 'on' : ''}`,
              onclick: () => {
                tab = id;
                if (tab === 'learn') {
                  if (mode === 'local' || !state.learned?.hasData) {
                    getLocalLearnCached(false).then((val) => {
                      if (val && !destroyed && tab === 'learn') { state.learned = val; renderBody(); }
                    });
                  }
                }
                render();
              },
            }, lbl, cnt != null ? h('span', { class: 'ad-tab-cnt', text: String(cnt) }) : null),
          ),
        ),
        h('span', { class: 'ad-clock-meta', id: 'ad-live-clock', text: fmtIstFull(Date.now()) }),
      );
    }

    function renderRecs() {
      const filters = [['all', 'All'], ['ready', 'Ready'], ['forex', 'FX'], ['india', 'India'], ['futures', 'Futures'], ['crypto', 'Crypto']];
      const tfFilters = [['all', 'All TFs'], ['5m', '5m'], ['15m', '15m'], ['1H', '1H']];
      const qLower = searchQuery.trim().toLowerCase();

      const searchInput = h('input', {
        class: 'ad-search',
        type: 'search',
        placeholder: 'Search pair…',
        value: searchQuery,
        oninput: (e) => { searchQuery = e.target.value; renderRecsListOnly(); },
      });

      const fBar = h('div', { class: 'ad-filters' },
        h('div', { class: 'ad-filter-row' }, [
          ...filters.map(([id, lbl]) => h('button', {
            class: `ad-chip ${filter === id ? 'on' : ''}`,
            text: lbl,
            onclick: () => { filter = id; renderBody(); },
          })),
          h('span', { class: 'ad-vsep' }),
          ...tfFilters.map(([id, lbl]) => h('button', {
            class: `ad-chip ${tfFilter === id ? 'on' : ''}`,
            text: lbl,
            onclick: () => { tfFilter = id; renderBody(); },
          })),
        ]),
        searchInput,
      );

      const listHost = h('div');

      function renderRecsListOnly() {
        const ql = searchQuery.trim().toLowerCase();
        const filtered = state.recs
          .filter((r) => {
            if (filter === 'ready' && !(r.statusLabel === 'LIVE READY' || r.statusLabel === 'ARM PLAN')) return false;
            if (filter !== 'all' && filter !== 'ready' && r.group !== filter) return false;
            if (tfFilter !== 'all' && r.tf !== tfFilter) return false;
            if (ql && !`${r.display} ${r.symbol} ${r.tag} ${r.statusLabel}`.toLowerCase().includes(ql)) return false;
            return true;
          })
          .sort((a, b) => {
            const ra = statusMeta(a).rank;
            const rb = statusMeta(b).rank;
            if (ra !== rb) return ra - rb;
            return (Number(b.score) || 0) - (Number(a.score) || 0);
          });

        if (!filtered.length) {
          put(listHost, h('div', { class: 'ad-note', text: state.recs.length ? 'No pairs match the current filter.' : 'No scan results yet. Click Scan Next 5 or wait for the next cron cycle.' }));
          return;
        }

        const header = h('div', { class: 'ad-row-head ad-cols-rec' },
          h('span', { text: 'Pair' }),
          h('span', { text: 'Bias' }),
          h('span', { class: 'ad-num', text: 'Score' }),
          h('span', { class: 'ad-num', text: 'Checklist' }),
          h('span', { class: 'ad-num', text: 'Price' }),
          h('span', { class: 'ad-num', text: 'Cost %' }),
          h('span', { text: 'Status' }),
          h('span', { class: 'ad-num', text: 'Action' }),
        );

        const rows = filtered.map((r) => {
          const st = statusMeta(r);
          const isClosed = r.statusLabel === 'MKT CLOSED' || r.canEnter === false;
          const isSizeBlocked = !isClosed && (r.statusLabel === 'SIZE BLOCK' || r.sizeOk === false);
          const isOpen = expandedRecs.has(r.recId);
          const costPct = r.costEst?.costPctOfRisk;
          const subLine = `${r.tf} · ${r.tag || r.group || ''}${r.htfBias ? ` · HTF ${r.htfBias}` : ''}${r.newsRisk ? ` · News ${r.newsRisk}` : ''}`;

          const wrap = h('div', { class: 'ad-row-wrap' });
          const toggle = () => {
            if (expandedRecs.has(r.recId)) expandedRecs.delete(r.recId);
            else expandedRecs.add(r.recId);
            renderRecsListOnly();
          };

          const rowEl = h('div', { class: `ad-row ad-cols-rec ${st.rowSig}${st.dim ? ' dim' : ''}${isOpen ? ' open' : ''}`, onclick: toggle },
            h('div', { class: 'ad-cell-pair' },
              h('div', { class: 'ad-pair-top' },
                h('span', { class: 'ad-chev', text: isOpen ? '▾' : '▸' }),
                h('span', { class: 'ad-pair-name', text: r.display }),
              ),
              h('span', { class: 'ad-pair-sub', text: subLine }),
            ),
            h('span', { class: `ad-cell ad-hide-sm ${r.side === 'LONG' ? 'ad-side-long' : 'ad-side-short'}`, text: r.side }),
            h('span', { class: 'ad-cell ad-num ad-hide-sm', text: `${r.score}/100` }),
            h('span', { class: 'ad-cell ad-num ad-hide-sm', text: `${r.checklistPassed}/${r.checklistTotal}` }),
            h('span', { class: 'ad-cell ad-num ad-hide-sm', text: priceFmt(r.price) }),
            h('span', { class: `ad-cell ad-num ad-hide-sm${r.costEst?.highCostWarn ? ' down' : ''}`, text: costPct != null ? `${costPct}%` : '—' }),
            h('span', { class: `ad-state ${st.cls}` },
              h('span', { class: `ad-dot ${st.cls}` }),
              h('span', { text: st.text }),
            ),
            h('div', { class: 'ad-row-acts', onclick: (e) => e.stopPropagation() }, [
              h('button', {
                class: 'btn sm ad-btn-ghost',
                text: 'Chart',
                onclick: () => { app.pinDemoChart?.({ kind: 'rec', ...r }); app.openSymbol?.(r.symbol, r.tf); },
              }),
              h('button', {
                class: `btn sm ${st.rank === 0 ? 'primary' : 'ad-btn-ghost'}`,
                disabled: isClosed || isSizeBlocked || r.statusLabel !== 'LIVE READY',
                text: r.statusLabel === 'LIVE READY' ? 'Trade' : 'Blocked',
                title: isClosed
                  ? (r.marketReason || '')
                  : isSizeBlocked
                    ? (r.sizeBlockReason || '')
                    : r.statusLabel !== 'LIVE READY'
                      ? `AI gate active (${r.statusLabel}): ${(r.gateBlockers || [])[0] || 'Not LIVE READY'}`
                      : 'Take AI-verified demo trade now',
                onclick: async () => {
                  const res = mode === 'server' ? await srvTakeRec(r.recId) : await manualTakeRec(r.recId);
                  app.toast?.(res.ok ? `Opened ${res.trade.side} ${r.display} ${res.trade.lotLabel || ''}` : res.reason, res.ok ? 'ok' : 'warn');
                  await refresh(true);
                },
              }),
            ]),
          );

          wrap.append(rowEl);

          if (isOpen) {
            const balLabel = Math.round(state.account?.startingBalance || 100000).toLocaleString('en-US');
            const drawer = h('div', { class: 'ad-drawer' },
              h('div', { class: 'ad-kv-grid' },
                makeKv('Price (LTP)', priceFmt(r.price)),
                makeKv('Entry', priceFmt(r.entry)),
                makeKv('Stop loss', priceFmt(r.sl), 'down'),
                makeKv('TP1', priceFmt(r.tp1), 'up'),
                makeKv('TP2', priceFmt(r.tp2), 'up'),
                makeKv('Lot / Qty', r.lotLabel || (isSizeBlocked ? 'Blocked' : '—')),
                makeKv('Margin', r.estMarginUsd != null ? `$${r.estMarginUsd.toFixed(2)}` : (r.minLotMarginUsd != null ? `Min $${r.minLotMarginUsd.toFixed(1)}` : '—')),
                makeKv('Worst SL net', r.projection ? usdFmt(r.projection.worstSlNetUsd) : '—', 'down'),
                makeKv('TP1 net', r.projection ? usdFmt(r.projection.tp1NetUsd) : '—', 'up'),
                makeKv('TP2 net', r.projection ? usdFmt(r.projection.tp2NetUsd) : '—', 'up'),
                makeKv('Expected EV', r.projection ? usdFmt(r.projection.evUsd) : '—', r.projection?.evUsd >= 0 ? 'up' : 'down'),
                makeKv('Bias / Score', `${r.side} · ${r.score}/100`, r.side === 'LONG' ? 'up' : 'down'),
              ),
              r.winProb ? buildWinProbBar(r.winProb) : null,
              r.costEst ? buildCostBar(r.costEst) : null,
              r.fivePillar?.pillars?.length
                ? h('div', { class: 'ad-drawer-line', style: 'font-size:11px;display:flex;flex-wrap:wrap;gap:6px 10px' },
                  h('span', { class: 'muted', text: 'Alignment:' }),
                  ...r.fivePillar.pillars.map((p) => h('span', {
                    class: p.status === 'ALIGNED' ? 'up' : p.status === 'CONFLICT' ? 'down' : 'muted',
                    title: p.note || '',
                    text: `${p.key} ${p.status === 'ALIGNED' ? '✓' : p.status === 'CONFLICT' ? '×' : '·'}`,
                  })),
                  h('span', { class: 'muted', text: `(${r.fivePillar.alignedCount}/5)` }),
                )
                : null,
              r.planReason ? h('div', { class: 'ad-drawer-line' }, h('span', { class: 'muted', text: 'Reason: ' }), r.planReason) : null,
              r.gateBlockers?.length && r.statusLabel !== 'LIVE READY' && !isClosed
                ? h('div', { class: 'ad-warn-line', text: `Gate: ${r.gateBlockers.join(' · ')}` })
                : null,
              isSizeBlocked && r.sizeBlockReason
                ? h('div', { class: 'ad-err-line', text: r.sizeBlockReason })
                : null,
              r.flexNote ? h('div', { class: 'ad-warn-line', text: `Note: ${r.flexNote}` }) : null,
              r.minSpecLabel
                ? h('div', { class: 'muted', style: 'font-size:11px', text: `Spec: ${r.minSpecLabel}${r.venue ? ` · ${r.venue}` : ''}${r.leverageUsed ? ` ${r.leverageUsed}x` : ''}${r.convictionGrade && r.convictionGrade !== 'NONE' ? ` · Grade ${r.convictionGrade} (${r.convictionPts}/100) · Risk $${Number(r.estRiskUsd ?? r.targetRiskUsd ?? 0).toFixed(2)}` : ''}` })
                : null,
              (r.pillars?.length || r.smcDetail || r.checklistSteps?.length || r.winProb?.factors?.length)
                ? h('details', { class: 'ad-det' },
                  h('summary', { text: `${engineShortLabel(r.engine)} · SMC, 9-step checklist & playbook` }),
                  h('div', { class: 'ad-det-b' },
                    r.pillars?.length ? buildPillarBars(r.pillars) : null,
                    r.smcDetail ? h('div', { text: `SMC: OB ${r.smcDetail.obs} · FVG ${r.smcDetail.fvgs} · IFVG ${r.smcDetail.ifvgs} · BPR ${r.smcDetail.bprs} · BRK ${r.smcDetail.breakers} · IDM ${r.smcDetail.idms} · MS ${r.smcDetail.bosChoch} · SMT ${r.smcDetail.smt} · KZ ${r.smcDetail.killzone} · Div ${r.smcDetail.rsiDiv} · BB ${r.smcDetail.bbState}` }) : null,
                    r.fundamentals ? h('div', { text: `Regime: ${r.fundamentals.regime} · 52W ${r.fundamentals.rangePos52}% · Vol ${r.fundamentals.volRatio}x · AnnVol ${r.fundamentals.annVolPct}%` }) : null,
                    r.checklistSteps?.length ? h('div', { text: `Checklist: ${r.checklistSteps.map((stItem) => `${stItem.ok ? '✓' : '×'} ${stItem.label}`).join(' · ')}` }) : null,
                    r.playbookRefs?.length ? h('div', { text: `Playbook: ${r.playbookRefs.map((p) => p.title).join(' · ')}` }) : null,
                    r.winProb?.factors?.length ? h('div', { text: `${r.winProb.sourceLabel}: ${r.winProb.factors.join(' · ')}` }) : null,
                  ),
                )
                : null,
              h('div', { class: 'ad-actions' }, [
                h('button', {
                  class: `btn sm ${r.statusLabel === 'LIVE READY' ? 'primary' : 'ad-btn-ghost'}`,
                  disabled: isClosed || isSizeBlocked,
                  text: isClosed ? 'Market closed' : isSizeBlocked ? `Exceeds $${balLabel} budget` : r.statusLabel === 'LIVE READY' ? 'Take demo now' : 'Force manual (bypass AI)',
                  onclick: async () => {
                    if (r.statusLabel !== 'LIVE READY') {
                      const why = (r.gateBlockers || []).slice(0, 3).join('\n• ') || r.statusLabel;
                      const ok = typeof window.confirm === 'function'
                        ? window.confirm(`${r.display} (${r.tf}) is NOT LIVE READY (${r.statusLabel}).\n\nBlockers:\n• ${why}\n\nManual bypass trade open karein?`)
                        : false;
                      if (!ok) return;
                    }
                    const res = mode === 'server' ? await srvTakeRec(r.recId) : await manualTakeRec(r.recId);
                    app.toast?.(res.ok ? `Opened ${res.trade.side} ${r.display}` : res.reason, res.ok ? 'ok' : 'warn');
                    await refresh(true);
                  },
                }),
                h('button', {
                  class: 'btn sm',
                  disabled: isClosed || isSizeBlocked,
                  text: 'Arm entry trigger',
                  onclick: async () => {
                    const res = mode === 'server' ? await srvArmRec(r.recId) : await manualArmRec(r.recId);
                    app.toast?.(res.ok ? `Armed ${r.side} ${r.display} @ ${priceFmt(r.entry)}` : res.reason, res.ok ? 'ok' : 'warn');
                    await refresh(true);
                  },
                }),
                h('button', { class: 'btn sm', text: 'Open chart', onclick: () => { app.pinDemoChart?.({ kind: 'rec', ...r }); app.openSymbol?.(r.symbol, r.tf); } }),
              ]),
            );
            wrap.append(drawer);
          }
          return wrap;
        });

        put(listHost, h('div', { class: 'ad-list' }, header, ...rows));
      }

      renderRecsListOnly();
      if (qLower) searchInput.value = searchQuery;

      put(bodyEl,
        h('div', { class: 'ad-rulebar' },
          h('span', { text: buildRulesSummary(state.account) }),
          h('span', { text: mode === 'server' ? 'Server cron mode · 1 min monitor' : 'Local browser mode' }),
        ),
        fBar,
        listHost,
      );
    }

    function renderActive() {
      const open = state.trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL');
      const armed = state.trades.filter((t) => t.status === 'ARMED');
      if (!open.length && !armed.length) {
        put(bodyEl, h('div', { class: 'ad-note', text: 'No open or armed demo trades right now.' }));
        return;
      }

      const header = h('div', { class: 'ad-row-head ad-cols-active' },
        h('span', { text: 'Pair' }),
        h('span', { text: 'State' }),
        h('span', { class: 'ad-num', text: 'Entry' }),
        h('span', { class: 'ad-num', text: 'LTP' }),
        h('span', { class: 'ad-num', text: 'Stop' }),
        h('span', { class: 'ad-num', text: 'Risk' }),
        h('span', { class: 'ad-num', text: 'Net P&L' }),
        h('span', { class: 'ad-num', text: 'Action' }),
      );

      const allRows = [...open, ...armed].map((t) => {
        const isArmed = t.status === 'ARMED';
        const px = (mode === 'server' && Number(t.lastPrice) > 0) ? t.lastPrice : (state.liveMap[t.symbol] ?? t.lastPrice ?? t.entry);
        const u = isArmed ? null : computeOpenUnrealized(t, px);
        const totNet = u ? u.totalNetIfClosedNow : 0;
        const rNow = t.riskUsd > 0 ? totNet / t.riskUsd : 0;
        const shot = t.openShotId ? state.shots.find((s) => s.shotId === t.openShotId) : null;
        const isOpen = expandedTrades.has(t.id);
        const wrap = h('div', { class: 'ad-row-wrap' });
        const toggle = () => {
          if (expandedTrades.has(t.id)) expandedTrades.delete(t.id);
          else expandedTrades.add(t.id);
          renderActive();
        };

        const rowEl = h('div', {
          class: `ad-row ad-cols-active ${isArmed ? 'sig-arm' : (t.side === 'LONG' ? 'sig-buy' : 'sig-sell')}${isOpen ? ' open' : ''}`,
          onclick: toggle,
        },
          h('div', { class: 'ad-cell-pair' },
            h('div', { class: 'ad-pair-top' },
              h('span', { class: 'ad-chev', text: isOpen ? '▾' : '▸' }),
              h('span', { class: 'ad-pair-name', text: t.display }),
            ),
            h('span', { class: 'ad-pair-sub' },
              `${t.tf} · ${t.side}${t.convictionGrade ? ` · Grade ${t.convictionGrade}` : ''}`,
              !isArmed ? ' · ' : '',
              !isArmed ? h('span', { 'data-live-dur': t.openedAt || '', text: fmtDuration(t.openedAt) }) : null,
            ),
          ),
          h('span', { class: `ad-state ad-hide-sm ${isArmed ? 'warn' : 'on'}` },
            h('span', { class: `ad-dot ${isArmed ? 'warn' : 'on'}` }),
            h('span', { text: isArmed ? 'Armed' : t.status === 'PARTIAL' ? 'TP1 hit' : 'Open' }),
          ),
          h('span', { class: 'ad-cell ad-num ad-hide-sm', text: priceFmt(t.entry) }),
          h('span', { class: 'ad-cell ad-num ad-hide-sm', text: isArmed ? '—' : priceFmt(px) }),
          h('span', { class: 'ad-cell ad-num ad-hide-sm down', text: priceFmt(isArmed ? t.sl : t.currentSl) }),
          h('span', { class: 'ad-cell ad-num ad-hide-sm', text: t.riskUsd ? `$${Number(t.riskUsd).toFixed(0)}` : '—' }),
          h('span', { class: `ad-cell ad-num ${isArmed ? 'muted' : (totNet >= 0 ? 'up' : 'down')}`, text: isArmed ? 'Pending' : `${usdFmt(totNet)} (${rNow >= 0 ? '+' : ''}${rNow.toFixed(1)}R)` }),
          h('div', { class: 'ad-row-acts', onclick: (e) => e.stopPropagation() }, [
            h('button', {
              class: 'btn sm ad-btn-ghost',
              text: 'Chart',
              onclick: () => { app.pinDemoChart?.({ kind: 'trade', ...t }); app.openSymbol?.(t.symbol, t.tf); },
            }),
            h('button', {
              class: 'btn sm ad-btn-ghost ad-btn-danger',
              text: isArmed ? 'Cancel' : 'Close',
              onclick: async () => {
                if (mode === 'server') {
                  const r = await srvCloseTrade(t.id);
                  if (!r?.ok) { app.toast?.(r?.error || r?.reason || 'Close failed', 'warn'); return; }
                } else await manualCloseTrade(t.id, isArmed ? undefined : px);
                await refresh(true);
              },
            }),
          ]),
        );

        wrap.append(rowEl);
        if (isOpen) {
          wrap.append(h('div', { class: 'ad-drawer' },
            h('div', { class: 'ad-kv-grid' },
              makeKv('Entry', priceFmt(t.entry)),
              makeKv('LTP', isArmed ? '—' : priceFmt(px)),
              makeKv(t.tp1Hit ? 'Stop (BE)' : 'Stop loss', priceFmt(isArmed ? t.sl : t.currentSl), 'down'),
              makeKv('TP1', priceFmt(t.tp1), 'up'),
              makeKv('TP2', priceFmt(t.tp2), 'up'),
              makeKv('Lot / Qty', t.lotLabel || String(t.initialUnits || '—')),
              makeKv('Risk', `$${Number(t.riskUsd || 0).toFixed(2)}`),
              u ? makeKv('Gross', usdFmt(u.grossUsd), u.grossUsd >= 0 ? 'up' : 'down') : makeKv('Score', `${t.entryMeta?.score ?? t.score ?? '—'}/100`),
            ),
            u ? h('div', { class: 'ad-costbar', text: `Unrealized gross ${usdFmt(u.grossUsd)} − est. exit cost $${u.estExitCostUsd.toFixed(2)} = net ${usdFmt(u.netUnrealizedUsd)}${t.tp1Hit ? ` · Booked $${u.alreadyBookedNet.toFixed(2)}` : ''}` }) : null,
            t.winProb ? buildWinProbBar(t.winProb) : null,
            t.costs ? buildCostBar(t.costs) : null,
            h('div', { class: 'muted', style: 'font-size:11px', text: `${isArmed ? 'Plan locked' : `Opened ${t.openedAtIst || fmtIstFull(t.openedAt)}`}${t.venue ? ` · ${t.venue}` : ''}${t.leverageUsed ? ` ${t.leverageUsed}x` : ''}${t.triggerNote ? ` · ${t.triggerNote}` : ''}` }),
            h('div', { class: 'ad-actions' }, [
              h('button', {
                class: 'btn sm',
                text: isArmed ? 'Cancel armed order' : 'Close now (+shot)',
                onclick: async () => {
                  if (mode === 'server') {
                    const r = await srvCloseTrade(t.id);
                    if (!r?.ok) { app.toast?.(r?.error || r?.reason || 'Close failed', 'warn'); return; }
                  } else await manualCloseTrade(t.id, isArmed ? undefined : px);
                  await refresh(true);
                },
              }),
              shot ? h('button', { class: 'btn sm', text: shot.synced ? 'View open shot' : 'View local shot', onclick: () => openShotModal(shot) }) : null,
              !isArmed ? h('button', { class: 'btn sm primary', text: 'Ask AI why', onclick: () => requestAiNote(t, 'entry') }) : null,
              h('button', { class: 'btn sm', text: 'Open chart', onclick: () => { app.pinDemoChart?.({ kind: 'trade', ...t }); app.openSymbol?.(t.symbol, t.tf); } }),
            ]),
          ));
        }
        return wrap;
      });

      put(bodyEl, h('div', { class: 'ad-list' }, header, ...allRows));
    }

    function renderHistory() {
      const closed = state.trades.filter((t) => t.status === 'CLOSED');
      if (!closed.length) {
        put(bodyEl, h('div', { class: 'ad-note', text: 'No closed trades yet. Completed trades show gross P&L, fees, net result, post-mortem, and chart snapshots here.' }));
        return;
      }

      const header = h('div', { class: 'ad-row-head ad-cols-hist' },
        h('span', { text: 'Pair' }),
        h('span', { text: 'Result' }),
        h('span', { class: 'ad-num', text: 'Entry' }),
        h('span', { class: 'ad-num', text: 'Exit' }),
        h('span', { class: 'ad-num', text: 'Fees' }),
        h('span', { class: 'ad-num', text: 'Net P&L' }),
        h('span', { text: 'Exit reason' }),
        h('span', { class: 'ad-num', text: 'Action' }),
      );

      const rows = closed.map((t) => {
        const pm = t.postMortem || {};
        const won = pm.outcome === 'WIN';
        const lost = pm.outcome === 'LOSS';
        const openShot = t.openShotId ? state.shots.find((s) => s.shotId === t.openShotId) : null;
        const closeShot = t.closeShotId ? state.shots.find((s) => s.shotId === t.closeShotId) : null;
        const costTot = t.costs?.commEntryChargedUsd != null
          ? (t.costs.commEntryChargedUsd || 0) + (t.costs.commExitChargedUsd || 0) + (t.costs.spreadChargedUsd || 0) + (t.costs.slippageChargedUsd || 0)
          : Number(t.costs?.totalCostUsd || 0);
        const isOpen = expandedTrades.has(t.id);
        const wrap = h('div', { class: 'ad-row-wrap' });
        const toggle = () => {
          if (expandedTrades.has(t.id)) expandedTrades.delete(t.id);
          else expandedTrades.add(t.id);
          renderHistory();
        };

        wrap.append(h('div', {
          class: `ad-row ad-cols-hist ${won ? 'sig-buy' : lost ? 'sig-sell' : ''}${isOpen ? ' open' : ''}`,
          onclick: toggle,
        },
          h('div', { class: 'ad-cell-pair' },
            h('div', { class: 'ad-pair-top' },
              h('span', { class: 'ad-chev', text: isOpen ? '▾' : '▸' }),
              h('span', { class: 'ad-pair-name', text: t.display }),
            ),
            h('span', { class: 'ad-pair-sub', text: `${t.tf} · ${t.side}${t.closedAtIst ? ` · ${t.closedAtIst}` : ''}` }),
          ),
          h('span', { class: `ad-state ad-hide-sm ${won ? 'on' : lost ? 'bad' : ''}` },
            h('span', { class: `ad-dot ${won ? 'on' : lost ? 'bad' : ''}` }),
            h('span', { text: pm.outcome || 'Closed' }),
          ),
          h('span', { class: 'ad-cell ad-num ad-hide-sm', text: priceFmt(t.entry) }),
          h('span', { class: 'ad-cell ad-num ad-hide-sm', text: priceFmt(t.exitPrice) }),
          h('span', { class: 'ad-cell ad-num ad-hide-sm muted', text: `$${costTot.toFixed(2)}` }),
          h('span', { class: `ad-cell ad-num ${won ? 'up' : lost ? 'down' : 'muted'}`, text: `${usdFmt(t.totalPnlUsd)} (${pm.rMultiple >= 0 ? '+' : ''}${pm.rMultiple || 0}R)` }),
          h('span', { class: 'ad-cell ad-hide-sm muted', text: t.exitReason || '—' }),
          h('div', { class: 'ad-row-acts', onclick: (e) => e.stopPropagation() }, [
            h('button', { class: 'btn sm ad-btn-ghost', text: 'Chart', onclick: () => { app.pinDemoChart?.({ kind: 'trade', ...t }); app.openSymbol?.(t.symbol, t.tf); } }),
          ]),
        ));

        if (isOpen) {
          wrap.append(h('div', { class: 'ad-drawer' },
            h('div', { class: 'ad-kv-grid' },
              makeKv('Entry', priceFmt(t.entry)),
              makeKv('Exit', priceFmt(t.exitPrice)),
              makeKv('Stop loss', priceFmt(t.sl), 'down'),
              makeKv('Lot / Qty', t.lotLabel || String(t.initialUnits || '—')),
              makeKv('Gross P&L', usdFmt(t.grossPnlUsd || 0), (t.grossPnlUsd || 0) >= 0 ? 'up' : 'down'),
              makeKv('Fees / Spread / Slip', `-$${costTot.toFixed(2)}`, 'down'),
              makeKv('Net P&L', usdFmt(t.totalPnlUsd), won ? 'up' : lost ? 'down' : ''),
              makeKv('Win prob / Score', `${t.winProb?.winProbPct ?? '—'}% · ${t.entryMeta?.score ?? t.score ?? '—'}`),
            ),
            (pm.summary || pm.lessonsLearned) ? h('div', { class: `ad-pm ${won ? 'win' : lost ? 'loss' : ''}` },
              pm.summary ? h('div', { text: pm.summary }) : null,
              pm.lessonsLearned ? h('div', { class: 'muted', style: 'margin-top:3px', text: pm.lessonsLearned }) : null,
            ) : null,
            t.aiPostMortem ? h('div', { class: 'ad-pm', style: 'white-space:pre-wrap' }, h('b', { text: 'AI post-mortem: ' }), t.aiPostMortem) : null,
            h('div', { class: 'ad-actions' }, [
              openShot ? h('button', { class: 'btn sm', text: 'Open shot', onclick: () => openShotModal(openShot) }) : null,
              closeShot ? h('button', { class: 'btn sm', text: 'Close shot', onclick: () => openShotModal(closeShot) }) : null,
              h('button', { class: 'btn sm primary', text: t.aiPostMortem ? 'Re-run AI audit' : 'AI post-mortem', onclick: () => requestAiNote(t, 'postmortem') }),
              h('button', { class: 'btn sm', text: 'Open chart', onclick: () => { app.pinDemoChart?.({ kind: 'trade', ...t }); app.openSymbol?.(t.symbol, t.tf); } }),
            ]),
          ));
        }
        return wrap;
      });

      put(bodyEl, h('div', { class: 'ad-list' }, header, ...rows));
    }

    function renderShots() {
      const syncedCnt = state.shots.filter((s) => s.synced).length;
      const bar = h('div', { class: 'ad-row-top' },
        h('span', { class: 'muted', style: 'font-size:11px', text: mode === 'server'
          ? `Cloudflare D1: ${state.shots.length} trade snapshot(s)`
          : `Local: ${state.shots.length} snapshot(s) · ${syncedCnt} synced · Cloud index: ${cloudShots.length}` }),
        h('div', { class: 'ad-actions' }, mode === 'server'
          ? [h('button', { class: 'btn sm', text: 'Refresh shots', onclick: () => refresh(true) })]
          : [
              h('button', { class: 'btn sm primary', text: 'Sync pending', onclick: () => syncPendingShots() }),
              h('button', {
                class: 'btn sm',
                text: 'Load cloud list',
                onclick: async () => {
                  const res = await loadCloudShotIndex();
                  if (res?.ok) {
                    cloudShots = res.items || [];
                    app.toast?.(`Loaded ${cloudShots.length} snapshot(s).`, 'ok');
                  } else {
                    app.toast?.(res?.reason || 'Sign in to load cloud snapshots.', 'warn');
                  }
                  renderBody();
                },
              }),
            ]),
      );

      const byId = new Map(state.shots.map((s) => [s.shotId, s]));
      for (const cs of cloudShots) {
        if (!byId.has(cs.shotId)) byId.set(cs.shotId, { ...cs, synced: true, dataUrl: '' });
      }
      const all = [...byId.values()].sort((a, b) => String(b.capturedAt || '').localeCompare(String(a.capturedAt || '')));

      const grid = all.length ? h('div', { class: 'ad-shots-grid' }, all.map((sh) => {
        let thumbEl;
        if (sh.dataUrl) {
          thumbEl = h('img', { class: 'ad-shot-img', src: sh.dataUrl, alt: `${sh.display} ${sh.phase}` });
        } else if (sh.isServerShot && sh.shotId) {
          thumbEl = h('img', { class: 'ad-shot-img', alt: `${sh.display} ${sh.phase}` });
          srvFetchShotBlobUrl(sh.shotId).then((blobUrl) => {
            if (blobUrl) thumbEl.src = blobUrl;
          });
        } else {
          thumbEl = h('div', { class: 'ad-shot-img', style: 'display:grid;place-items:center;color:#94a3b8;font-size:11px', text: 'Click to load' });
        }
        return h('div', { class: 'ad-shot-card', onclick: () => openShotModal(sh) },
          thumbEl,
          h('div', { class: 'ad-shot-meta' },
            h('div', { class: 'ad-row-top' },
              h('b', { text: `${sh.phase} · ${sh.display}` }),
              h('span', { class: `ad-state ${sh.synced ? 'on' : 'warn'}`, text: sh.synced ? 'Cloud' : 'Local' }),
            ),
            h('div', { class: 'muted', text: sh.capturedIst || fmtIstFull(sh.capturedAt) }),
            h('div', { text: `${sh.tf}${sh.side ? ` · ${sh.side}` : ''} · Fees $${Number(sh.costUsd || 0).toFixed(2)}${sh.pnlUsd != null ? ` · Net ${usdFmt(sh.pnlUsd)}` : ''}` }),
          ),
        );
      })) : h('div', { class: 'ad-note', text: 'No trade snapshots yet. Annotated charts save automatically when trades open, hit TP1, or close.' });

      put(bodyEl, bar, grid);
    }

    function renderLearn() {
      const acc = state.account || {};
      const closed = state.trades.filter((t) => t.status === 'CLOSED');
      const live = computeLiveEquity(acc, state.trades, new Map(Object.entries(state.liveMap)));
      const ana = computeDemoAnalytics(acc, state.trades);
      const ls = state.learned;

      const eqCard = h('div', { class: 'ad-section' },
        h('div', { class: 'ad-row-top' },
          h('b', { text: `Equity curve · $${Math.round(acc.startingBalance || 100000).toLocaleString('en-US')}` }),
          h('span', { class: 'muted', style: 'font-size:11px;font-variant-numeric:tabular-nums', text: `Gross ${usdFmt(acc.grossRealizedPnlUsd || 0)} − Comm $${Number(acc.totalFeesUsd || 0).toFixed(2)} − Spread $${Number(acc.totalSpreadUsd || 0).toFixed(2)} − Slip $${Number(acc.totalSlippageUsd || 0).toFixed(2)} = Net ${usdFmt(acc.realizedPnlUsd || 0)}` }),
        ),
        buildEquityCurveSvg(acc.startingBalance || 100000, closed, live.equityUsd),
      );

      const flowCard = h('div', { class: 'ad-section' },
        h('b', { text: 'Execution pipeline (V34 aligned)' }),
        h('div', { class: 'ad-flow' },
          ...['Scan FX (5m/15m/1H)', '→', '6-pillar + SMC + SMT', '→', 'News & 1% daily cap', '→', 'All-in lot sizing', '→', 'Win% vs BE & EV', '→', 'Open / Arm + shot', '→', 'TP1 (50% + SL→BE)', '→', 'Close + learn'].map((txt) =>
            txt === '→' ? h('span', { class: 'ad-arrow', text: '→' }) : h('span', { class: 'ad-step', text: txt })),
        ),
      );

      const mTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Mistake', 'Count', 'Loss $'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ana.mistakes.length
            ? ana.mistakes.map((m) => h('tr', {}, h('td', { text: m.tag }), h('td', { text: String(m.count) }), h('td', { class: 'down', text: usdFmt(m.lossUsd) })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'No mistakes logged.' }))]),
        ),
      );

      const mktTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Market', 'W / L', 'Net P&L'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ana.markets.length
            ? ana.markets.map((m) => h('tr', {}, h('td', { text: m.mkt }), h('td', { text: `${m.w}/${m.l}` }), h('td', { class: m.pnl >= 0 ? 'up' : 'down', text: usdFmt(m.pnl) })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'No closed trades yet.' }))]),
        ),
      );

      const featTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Self-learner feature', 'W / L', 'Win rate'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ls?.featureRows?.length
            ? ls.featureRows.map((f) => h('tr', {}, h('td', { text: f.name }), h('td', { text: `${f.wins}/${f.losses}` }), h('td', { class: f.wrPct >= 40 ? 'up' : 'down', text: `${f.wrPct}%` })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'Waiting for closed trades to populate.' }))]),
        ),
      );

      const logCard = h('div', { class: 'ad-section' },
        h('b', { text: `Recent events (${state.evLogs.length})${state.aiLogs.length ? ` · AI notes (${state.aiLogs.length})` : ''}` }),
        h('div', { class: 'ad-log-list' },
          ...state.aiLogs.slice(0, 6).map((l) => h('div', { class: 'ad-log-row' },
            h('span', { class: 'ad-log-ts', text: fmtIstFull(l.at) }),
            h('span', { text: `[${l.kind.toUpperCase()} ${l.symbol}] ${l.reply.slice(0, 220)}${l.reply.length > 220 ? '…' : ''}` }),
          )),
          ...state.evLogs.slice(0, 12).map((e) => h('div', { class: 'ad-log-row' },
            h('span', { class: 'ad-log-ts', text: fmtIstFull(e.at) }),
            h('span', { class: 'muted', text: e.message }),
          )),
          (!state.aiLogs.length && !state.evLogs.length) ? h('div', { class: 'muted', style: 'font-size:11px', text: 'No events logged yet.' }) : null,
        ),
      );

      put(bodyEl, eqCard, flowCard, h('div', { class: 'ad-audit-grid' }, mTbl, mktTbl, featTbl), logCard);
    }

    function renderBody() {
      if (mode === 'server' && !state.account && serverErr) {
        const tokInput = h('input', {
          class: 'input',
          type: 'password',
          style: 'width:min(320px,100%)',
          placeholder: 'Paste ADMIN_TOKEN…',
          value: getServerDemoToken(),
        });
        const btn = h('button', {
          class: 'btn sm primary',
          text: 'Unlock server demo',
          onclick: async () => { setServerDemoToken(tokInput.value); await refresh(true); },
        });
        tokInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
        put(bodyEl, h('div', { class: 'ad-lock' },
          h('h4', { text: '24×7 server demo locked' }),
          h('div', { class: 'muted', style: 'font-size:11.5px', text: `Sign in with the owner Google account for automatic unlock, or paste your ADMIN_TOKEN below (stored only in this tab's sessionStorage). Server response: ${serverErr}` }),
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, tokInput, btn,
            h('button', { class: 'btn sm ad-btn-ghost', text: 'Switch to local mode', onclick: () => { mode = 'local'; serverErr = ''; refresh(true); } }),
          ),
        ));
        return;
      }
      if (tab === 'recs') renderRecs();
      else if (tab === 'active') renderActive();
      else if (tab === 'history') renderHistory();
      else if (tab === 'shots') renderShots();
      else renderLearn();
    }

    function render() {
      const prevScroll = el.scrollTop;
      renderHead();
      renderKpis();
      renderCfg();
      renderTabs();
      renderBody();
      if (prevScroll > 0) el.scrollTop = prevScroll;
    }

    const clockTimer = setInterval(() => {
      if (!isPanelVisible()) return;
      updateClockNodes();
    }, 1000);

    const tickTimer = setInterval(async () => {
      if (busy || !isPanelVisible()) return;
      if (mode === 'server') {
        await refresh(false);
        return;
      }
      const prices = collectLiveTicks();
      if (!Object.keys(prices).length) return;
      const res = await checkLivePriceUpdates(prices).catch(() => null);
      if (res) {
        state.account = res.account;
        state.trades = res.trades;
        renderKpis();
        if (res.changed) await refresh(true);
      }
    }, SERVER_POLL_MS);

    const onWake = () => {
      if (isPanelVisible() && !busy) refresh(false);
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('online', onWake);

    const scanTimer = setInterval(() => {
      if (mode !== 'server' && isPanelVisible() && state.account?.settings?.autoTrade !== false) {
        runFullScan(false);
      }
    }, 60_000);

    refresh(true).then(() => {
      if (mode !== 'server' && !state.recs.length && isPanelVisible()) runFullScan(false);
    });

    return {
      show() { refresh(false); },
      hide() {},
      destroy() {
        destroyed = true;
        clearShotBlobCache();
        clearInterval(clockTimer);
        clearInterval(tickTimer);
        clearInterval(scanTimer);
        document.removeEventListener('visibilitychange', onWake);
        window.removeEventListener('focus', onWake);
        window.removeEventListener('pageshow', onWake);
        window.removeEventListener('online', onWake);
      },
    };
  },
};
