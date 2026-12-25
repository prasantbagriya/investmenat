// Dedicated AI Demo ($100,000 · FX-Only · $100-$200 All-In Risk) Autonomous Paper Trading & Visual Audit Panel.
// Completely isolated inside /js/autodemo/ with its own IndexedDB ('investmant_autodemo_v1')
// plus owner-private Firebase Firestore screenshot & ledger sync.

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
  positionUnrealizedUsd,
  manualTakeRec,
  manualArmRec,
  manualCloseTrade,
  priceFmt,
  usdFmt,
} from './demoEngine.js?v=33';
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
} from './demoCharts.js';
import {
  SERVER_DEMO_URL,
  srvGetState,
  srvScanNext,
  srvTakeRec,
  srvArmRec,
  srvCloseTrade,
  srvUpdateSettings,
  srvReset,
  srvShotUrl,
  srvFetchShotBlobUrl,
  clearShotBlobCache,
  getServerDemoToken,
  setServerDemoToken,
  getNewAlertEvents,
} from './serverClient.js?v=33';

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
    const news = await fetch('https://biquote.io/api/news/market?limit=12', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => (Array.isArray(arr) ? arr.map((n) => ({ title: n.title || n.headline || '' })).filter((n) => n.title) : []))
      .catch(() => []);
    return { events, news };
  } catch {
    return { events: [], news: [] };
  }
}

function fmtDuration(startIso) {
  if (!startIso) return '0s';
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(startIso)) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${m}m ${s}s` : m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export default {
  id: 'autodemo',
  title: 'AI Demo ($100K FX)',
  area: 'bottom',
  icon: QI.ai,
  mount(el, app) {
    el.classList.add('ad-root');
    setDemoApiGet((path) => app.api.get(path));

    let mode = 'server'; // Default: 24x7 Cloudflare Worker + D1 Cron Backend
    let tab = 'recs';
    let filter = 'all';
    let tfFilter = 'all';
    let busy = false;
    let showCfg = false;
    let progressText = '';
    let nextScanAt = Date.now() + 10000;
    let lastSyncMs = 0;
    let refreshing = false;
    let destroyed = false;
    let cloudShots = [];
    let serverErr = '';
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

    function openShotModal(shot) {
      const back = h('div', { class: 'ad-modal-back', onclick: (e) => { if (e.target === back) back.remove(); } });
      const imgEl = h('img', { src: shot.dataUrl || '', alt: `${shot.display} ${shot.phase}` });
      const modal = h('div', { class: 'ad-modal' },
        h('div', { class: 'ad-row-top' },
          h('b', { text: `${shot.phase} · ${shot.display} (${shot.tf}) · ${shot.side}` }),
          h('button', { class: 'btn sm', text: 'Close', onclick: () => back.remove() }),
        ),
        imgEl,
        h('div', { class: 'ad-note', text: `Captured: ${shot.capturedIst || fmtIstFull(shot.capturedAt)} · Entry: ${priceFmt(shot.entry)}${shot.exitPrice ? ` · Exit: ${priceFmt(shot.exitPrice)}` : ''} · SL: ${priceFmt(shot.sl)} · TP1: ${priceFmt(shot.tp1)} · Fees: $${Number(shot.costUsd || 0).toFixed(3)} · ${shot.synced ? `Synced to Server (${shot.cloudPath})` : 'Saved Locally (IndexedDB)'}` }),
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

    async function refresh() {
      if (refreshing || destroyed) return;
      refreshing = true;
      try {
      if (mode === 'server') {
        try {
          const [res, learned] = await Promise.all([
            srvGetState(),
            getCombinedLearningSummary().catch(() => null),
          ]);
          if (destroyed) return;
          if (res?.ok) {
            serverErr = '';
            lastSyncMs = Date.now();
            nextScanAt = Date.now() + 10000;
            const shots = (res.shots || []).map((s) => ({
              shotId: s.shot_id,
              tradeId: s.trade_id,
              symbol: s.symbol,
              display: s.display,
              tf: '1H',
              side: '',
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
                  m.fireNotification?.(`24×7 AI Demo (${fe.kind.toUpperCase()})`, fe.message, fe.kind === 'loss' ? 'sell' : 'buy');
                }
              }).catch(() => {});
            }
            const liveMap = {};
            for (const r of res.recommendations || []) liveMap[r.symbol] = r.price;
            // Always prefer fresh trade.lastPrice (updated every 1 min by server cron) over stale rec.price (5 min batch)
            for (const t of res.trades || []) {
              if ((t.status === 'OPEN' || t.status === 'PARTIAL') && Number(t.lastPrice) > 0) {
                liveMap[t.symbol] = t.lastPrice;
              }
            }
            state = {
              account: res.account,
              serverLive: res.live || null,
              recs: res.recommendations || [],
              trades: res.trades || [],
              aiLogs: [],
              evLogs: evs,
              shots,
              learned: res.learned?.hasData ? res.learned : (learned || res.learned || null),
              liveMap,
            };
          } else {
            serverErr = res?.error || res?.reason || 'Could not reach 24x7 server';
            if (/unauthorized|401/i.test(serverErr)) showCfg = true;
          }
        } catch (e) {
          serverErr = e?.message || 'Server unreachable';
        }
        render();
        return;
      }
      const [account, recs, trades, aiLogs, evLogs, shots, learned] = await Promise.all([
        getAccount(),
        getRecommendations(),
        getTrades(),
        getAiLogs(50),
        getEventLogs(50),
        getScreenshots(100),
        getCombinedLearningSummary().catch(() => null),
      ]);
      if (destroyed) return;
      collectLiveTicks();
      state = { ...state, account, serverLive: null, recs, trades, aiLogs, evLogs, shots, learned };
      render();
      } finally {
        refreshing = false;
      }
    }

    async function syncPendingShots() {
      const pending = state.shots.filter((s) => !s.synced && s.dataUrl);
      if (!pending.length) {
        app.toast?.('All screenshots already synced!', 'ok');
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
      app.toast?.(okCnt ? `Synced ${okCnt}/${pending.length} screenshot(s) to Firebase server!` : `Sync note: ${lastErr}`, okCnt ? 'ok' : 'warn');
      await refresh();
    }

    async function runFullScan(notifyToast = false) {
      if (busy) return;
      busy = true;
      nextScanAt = Date.now() + (mode === 'server' ? 20000 : 60000);
      progressText = mode === 'server' ? 'batch' : `0/${ACTIVE_PAIRS.length}`;
      renderHead();
      try {
        if (mode === 'server') {
          const r = await srvScanNext();
          if (notifyToast) app.toast?.(r.ok ? `Server scanned ${r.scanned} pairs: ${(r.batch || []).join(', ')}` : (r.reason || 'Server scan failed'), r.ok ? 'ok' : 'warn');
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
            app.toast?.(`Scanned ${res.recommendations.length} pairs · ${liveCnt} LIVE · ${armCnt} ARM`, 'ok');
          }
        }
      } catch (e) {
        app.toast?.(`AI Demo scan error: ${e?.message || e}`, 'warn');
      } finally {
        busy = false;
        nextScanAt = Date.now() + (mode === 'server' ? 20000 : 60000);
        progressText = '';
        await refresh();
      }
    }

    async function requestAiNote(trade, kind) {
      try {
        app.toast?.(`Asking Gemini AI (${kind}) for ${trade.display}…`, 'ok');
        const q = kind === 'postmortem'
          ? `Analyze this CLOSED $${Math.round(state.account?.startingBalance || 100000).toLocaleString('en-US')} AI Demo paper trade in short Hinglish. Explain WHY it ${trade.postMortem?.outcome === 'WIN' ? 'won' : 'lost'}, check costs (spread/commission/slippage) & win probability vs result, and give 1 concrete rule tweak.`
          : `Review this ${trade.status} ${trade.side} ${trade.display} AI Demo trade in short Hinglish: entry justification, win probability vs break-even, fees/spread drag, and risk trap.`;
        const ctx = JSON.stringify({
          symbol: trade.symbol, display: trade.display, tf: trade.tf, side: trade.side,
          status: trade.status, entry: trade.entry, sl: trade.sl, tp1: trade.tp1, tp2: trade.tp2,
          exitPrice: trade.exitPrice, exitReason: trade.exitReason,
          grossPnlUsd: trade.grossPnlUsd, netPnlUsd: trade.totalPnlUsd, costs: trade.costs,
          winProb: trade.winProb, meta: trade.entryMeta, autoPostMortem: trade.postMortem,
        }, null, 2);
        const reply = await askParentGemini(q, ctx);
        if (kind === 'postmortem') trade.aiPostMortem = reply;
        else trade.aiEntryNote = `${trade.aiEntryNote}\n\nGemini: ${reply}`;
        await saveTrade(trade);
        await addAiLog({ symbol: trade.symbol, tf: trade.tf, tradeId: trade.id, kind, prompt: q, reply });
        app.toast?.('AI response saved!', 'ok');
        await refresh();
      } catch (e) {
        app.toast?.(`AI failed: ${e?.message || e}`, 'warn');
      }
    }

    function renderHead() {
      const acc = state.account;
      const autoOn = acc?.settings?.autoTrade !== false;
      const secLeft = Math.max(0, Math.ceil((nextScanAt - Date.now()) / 1000));
      const clockTxt = fmtIstFull(Date.now());
      put(headEl,
        h('div', { class: 'ad-title' },
          h('span', { text: `AI Demo ($${Number(acc?.startingBalance || 100000).toLocaleString('en-US', { maximumFractionDigits: 0 })})` }),
          h('span', { class: 'ad-pill on', text: (Array.isArray(acc?.settings?.allowedMarkets) ? acc.settings.allowedMarkets : ['forex']).map((m) => m.toUpperCase()).join('+') + ' ONLY' }),
          h('button', {
            class: `ad-pill ${mode === 'server' ? 'on' : 'warn'}`,
            style: 'cursor:pointer',
            title: 'Toggle between 24x7 Cloudflare Server Cron and Local Browser mode',
            text: mode === 'server' ? `24×7 SERVER · Cron #${acc?.cronRuns ?? 0}` : 'LOCAL BROWSER',
            onclick: () => { mode = mode === 'server' ? 'local' : 'server'; refresh(); },
          }),
          h('span', { class: `ad-pill ${autoOn ? 'on' : 'warn'}`, text: autoOn ? (mode === 'server' ? `SYNC · ${secLeft}s` : `AUTO ON · ${secLeft}s`) : 'AUTO PAUSED' }),
          h('span', { class: 'ad-pill', id: 'ad-live-clock', text: clockTxt }),
          mode === 'server' && lastSyncMs ? h('span', { class: 'ad-pill', id: 'ad-last-sync', text: `Synced ${Math.max(0, Math.round((Date.now() - lastSyncMs) / 1000))}s ago` }) : null,
          serverErr && mode === 'server' ? h('span', { class: 'ad-pill bad', text: `Sync err` }) : null,
          busy ? h('span', { class: 'ad-pill warn', text: `Scanning ${progressText}…` }) : null,
        ),
        h('div', { class: 'ad-ctrls' }, [
          h('button', {
            class: `btn sm ${autoOn ? '' : 'primary'}`,
            text: autoOn ? 'Pause Auto' : 'Resume Auto',
            onclick: async () => {
              if (mode === 'server') await srvUpdateSettings({ autoTrade: !autoOn });
              else { acc.settings.autoTrade = !autoOn; await saveAccount(acc); }
              await refresh();
            },
          }),
          h('button', {
            class: 'btn sm primary',
            disabled: busy,
            text: busy ? 'Scanning…' : (mode === 'server' ? 'Scan Next 5' : 'Scan FX'),
            onclick: () => runFullScan(true),
          }),
          h('button', {
            class: `btn sm ${showCfg ? 'primary' : ''}`,
            text: showCfg ? 'Hide Settings' : 'Settings',
            onclick: () => { showCfg = !showCfg; renderHead(); renderCfg(); },
          }),
          h('button', {
            class: 'btn sm',
            text: 'Export JSON',
            onclick: async () => {
              if (mode === 'server') {
                const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), server: SERVER_DEMO_URL, ...state }, null, 2)], { type: 'application/json' });
                const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `investmant-24x7-server-demo-${new Date().toISOString().slice(0, 10)}.json`;
                document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
              } else {
                await exportDemoJson();
              }
              app.toast?.('Exported AI Demo audit JSON!', 'ok');
            },
          }),
          h('button', {
            class: 'btn sm',
            text: 'Reset $100,000',
            onclick: async () => {
              if (!window.confirm(`Reset ${mode === 'server' ? '24×7 SERVER' : 'LOCAL'} AI Demo back to $100,000.00 Forex-Only ($100–$200 risk; clears all trades & learned data)?`)) return;
              if (mode === 'server') await srvReset(100000);
              else await resetDemoAccount(100000);
              app.toast?.('AI Demo reset to $100,000.00 (FX Only)', 'ok');
              await refresh();
            },
          }),
        ]),
      );
    }

    function renderKpis() {
      const acc = state.account;
      if (!acc) return;
      const pm = new Map(Object.entries(state.liveMap));
      for (const t of state.trades) {
        if ((t.status === 'OPEN' || t.status === 'PARTIAL') && Number(t.lastPrice) > 0) {
          pm.set(t.symbol, t.lastPrice);
        } else if (!pm.has(t.symbol) && t.lastPrice) {
          pm.set(t.symbol, t.lastPrice);
        }
      }
      const live = (mode === 'server' && state.serverLive) ? state.serverLive : computeLiveEquity(acc, state.trades, pm);
      const ana = computeDemoAnalytics(acc, state.trades);
      const retPct = ((live.equityUsd - acc.startingBalance) / acc.startingBalance) * 100;
      const wlDecided = ana.wins + ana.losses;
      const totalDrag = (acc.totalFeesUsd || 0) + (acc.totalSpreadUsd || 0) + (acc.totalSlippageUsd || 0);

      const card = (lbl, val, cls = '') => h('div', { class: 'ad-kpi' }, h('small', { text: lbl }), h('b', { class: cls, text: val }));
      const dailyCapUsd = ((acc.startingBalance || 100000) * ((Number(acc.settings?.dailyLossCapPct) || 1) / 100));
      put(kpiEl,
        card('Equity (Net)', `$${live.equityUsd.toFixed(2)}`, retPct >= 0 ? 'up' : 'down'),
        card('Unrealized Net', `${usdFmt(live.unrealizedUsd)} (Gr ${usdFmt(live.unrealizedGrossUsd)})`, live.unrealizedUsd >= 0 ? 'up' : 'down'),
        card('Free Cash', `$${live.freeMarginUsd.toFixed(2)}`),
        card('Margin Used', `$${(acc.lockedMarginUsd || 0).toFixed(2)}`),
        card('Net Realized', usdFmt(acc.realizedPnlUsd || 0), (acc.realizedPnlUsd || 0) >= 0 ? 'up' : 'down'),
        card('Fees+Spread', `-$${totalDrag.toFixed(2)}`, totalDrag > 0 ? 'down' : ''),
        card('Open Risk/Cap', `$${(live.openRiskUsd || 0).toFixed(2)} / $${dailyCapUsd.toFixed(0)}`),
        card('Open / Armed', `${live.openCount} / ${live.armedCount}`),
        card('Win Rate', wlDecided ? `${ana.wrPct}% (${ana.wins}W/${ana.losses}L)` : (ana.breakevens ? `— (${ana.breakevens} BE)` : '—'), wlDecided ? (ana.wrPct >= 40 ? 'up' : 'down') : ''),
      );
    }

    function renderCfg() {
      const acc = state.account;
      cfgEl.hidden = !showCfg;
      if (!showCfg) return;
      if (!acc) {
        if (mode === 'server') {
          const tokInput = h('input', {
            class: 'input',
            type: 'password',
            style: 'width:260px',
            placeholder: 'Paste ADMIN_TOKEN here…',
            value: getServerDemoToken(),
          });
          const saveBtn = h('button', {
            class: 'btn sm primary',
            text: 'Unlock 24×7 Server',
            onclick: async () => { setServerDemoToken(tokInput.value); await refresh(); },
          });
          tokInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') saveBtn.click(); });
          put(cfgEl,
            h('label', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
              h('b', { text: 'Admin Token:' }),
              tokInput,
              saveBtn,
              h('span', { class: 'muted', style: 'font-size:11px', text: serverErr ? `(${serverErr})` : 'Saved in browser sessionStorage' }),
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
        await refresh();
      };
      const balNum = Number(acc.startingBalance || 100000);
      const allowedMkts = Array.isArray(s.allowedMarkets) && s.allowedMarkets.length ? s.allowedMarkets : ['forex'];
      const toggleMkt = (mktId, on) => {
        const cur = new Set(allowedMkts);
        if (on) cur.add(mktId);
        else cur.delete(mktId);
        if (!cur.size) { app.toast?.('At least 1 market must stay enabled', 'warn'); return; }
        update('allowedMarkets', [...cur]);
      };
      put(cfgEl,
        h('label', {}, 'TF', h('select', { class: 'select', onchange: (e) => update('tf', e.target.value) },
          ['15m', '1H', '1D'].map((t) => h('option', { value: t, selected: s.tf === t, text: t })))),
        ...[['forex', 'FX'], ['india', 'IN'], ['futures', 'FUT'], ['crypto', 'CR']].map(([id, lbl]) =>
          h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: allowedMkts.includes(id), onchange: (e) => toggleMkt(id, e.target.checked) }), lbl)),
        h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: s.dynamicRisk !== false, onchange: (e) => update('dynamicRisk', e.target.checked) }), `Dyn $${Number(s.minRiskUsd ?? 100).toLocaleString('en-US')}–$${Number(s.maxRiskUsd ?? 200).toLocaleString('en-US')}`),
        h('label', {}, 'Min $', h('input', { class: 'input', type: 'number', step: '10', min: '1', max: String(Math.max(1000, Math.round(balNum * 0.01))), value: String(s.minRiskUsd ?? 100), onchange: (e) => update('minRiskUsd', Math.max(1, Math.min(Math.round(balNum * 0.01), Number(e.target.value) || 100))) })),
        h('label', {}, 'Max $', h('input', { class: 'input', type: 'number', step: '10', min: '5', max: String(Math.max(1000, Math.round(balNum * 0.01))), value: String(s.maxRiskUsd ?? 200), onchange: (e) => update('maxRiskUsd', Math.max(5, Math.min(Math.round(balNum * 0.01), Number(e.target.value) || 200))) })),
        h('label', {}, 'Daily Cap%', h('input', { class: 'input', type: 'number', step: '0.5', min: '0.5', max: '10', value: String(s.dailyLossCapPct ?? 1), onchange: (e) => update('dailyLossCapPct', Math.max(0.5, Math.min(10, Number(e.target.value) || 1))) })),
        h('label', {}, 'Max Open', h('input', { class: 'input', type: 'number', min: '1', max: '10', value: String(s.maxOpen ?? 5), onchange: (e) => update('maxOpen', Number(e.target.value) || 5) })),
        h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: s.strictChartAi !== false, onchange: (e) => update('strictChartAi', e.target.checked) }), 'Strict Chart AI'),
        h('label', {}, 'Max Open/Sym', h('input', { class: 'input', type: 'number', min: '1', max: '2', value: String(s.maxOpenPerSymbol ?? 1), onchange: (e) => update('maxOpenPerSymbol', Math.max(1, Math.min(2, Number(e.target.value) || 1))) })),
        h('label', {}, 'Max Cost%', h('input', { class: 'input', type: 'number', min: '8', max: '35', value: String(s.maxCostPctOfRisk ?? 18), onchange: (e) => update('maxCostPctOfRisk', Math.max(8, Math.min(35, Number(e.target.value) || 18))) })),
        h('label', {}, 'Cooldown(m)', h('input', { class: 'input', type: 'number', min: '0', max: '240', step: '15', value: String(s.reentryCooldownMin ?? 60), onchange: (e) => update('reentryCooldownMin', Math.max(0, Math.min(240, Number(e.target.value) || 0))) })),
        h('label', {}, 'Max/Sym Arm', h('input', { class: 'input', type: 'number', min: '1', max: '3', value: String(s.maxPerSymbol ?? 2), onchange: (e) => update('maxPerSymbol', Math.max(1, Math.min(3, Number(e.target.value) || 2))) })),
        h('label', {}, 'Spot Cap $', h('input', { class: 'input', type: 'number', step: '25', min: '25', max: '500', value: String(s.spotMaxMarginUsd ?? 150), onchange: (e) => update('spotMaxMarginUsd', Math.max(25, Math.min(500, Number(e.target.value) || 150))) })),
        h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: s.multiTf !== false, onchange: (e) => update('multiTf', e.target.checked) }), 'Multi-TF (5m/15m/1H)'),
        h('label', {}, 'Perp Lev', h('input', { class: 'input', type: 'number', min: '1', max: '25', value: String(s.maxLev), onchange: (e) => update('maxLev', Number(e.target.value) || 20) })),
        h('label', {}, 'FX Lev', h('select', { class: 'select', style: 'width:76px', onchange: (e) => update('fxMaxLev', Number(e.target.value) || 100) }, [
          [20, '20x'], [50, '50x'], [100, '100x'], [200, '200x'],
        ].map(([v, lbl]) => h('option', { value: String(v), selected: (Number(s.fxMaxLev) || 100) === v, text: lbl })))),
        h('label', {}, 'FX Fee', h('select', { class: 'select', style: 'width:88px', onchange: (e) => update('fxCommissionMode', e.target.value) }, [
          h('option', { value: 'standard', selected: s.fxCommissionMode !== 'ecn', text: 'Std ($0)' }),
          h('option', { value: 'ecn', selected: s.fxCommissionMode === 'ecn', text: 'ECN ($7)' }),
        ])),
        h('label', { style: 'cursor:pointer' }, h('input', { type: 'checkbox', checked: !!s.allowConditionalArm, onchange: (e) => update('allowConditionalArm', e.target.checked) }), 'Auto-Arm'),
        mode === 'server' ? h('label', { style: 'display:flex;align-items:center;gap:4px' }, 'Admin Token',
          h('input', {
            class: 'input',
            type: 'password',
            style: 'width:150px',
            placeholder: 'ADMIN_TOKEN',
            value: getServerDemoToken(),
            onchange: async (e) => { setServerDemoToken(e.target.value); await refresh(); },
          }),
        ) : null,
      );
    }

    function renderTabs() {
      const openCnt = state.trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL' || t.status === 'ARMED').length;
      const closedCnt = state.trades.filter((t) => t.status === 'CLOSED').length;
      const defs = [
        ['recs', `Recommendations (${state.recs.length})`],
        ['active', `Open & Armed (${openCnt})`],
        ['history', `History (${closedCnt})`],
        ['shots', `Screenshots (${state.shots.length})`],
        ['learn', 'Audit & Training'],
      ];
      put(tabsEl, defs.map(([id, lbl]) => h('button', { class: `ad-tab ${tab === id ? 'on' : ''}`, text: lbl, onclick: () => { tab = id; render(); } })));
    }

    function renderRecs() {
      const filters = [['all', 'All'], ['ready', 'LIVE / ARM'], ['india', 'IN'], ['forex', 'FX'], ['futures', 'FUT'], ['crypto', 'CR']];
      const tfFilters = [['all', 'All TFs'], ['5m', '5m'], ['15m', '15m'], ['1H', '1H']];
      const fBar = h('div', { class: 'ad-scroll-x' }, [
        ...filters.map(([id, lbl]) => h('button', {
          class: `ad-tab ${filter === id ? 'on' : ''}`,
          style: 'padding:3px 9px;font-size:10.5px',
          text: lbl,
          onclick: () => { filter = id; renderBody(); },
        })),
        ...tfFilters.map(([id, lbl]) => h('button', {
          class: `ad-tab ${tfFilter === id ? 'on' : ''}`,
          style: 'padding:3px 8px;font-size:10px;opacity:.9',
          text: lbl,
          onclick: () => { tfFilter = id; renderBody(); },
        })),
      ]);

      const list = state.recs.filter((r) => {
        if (filter === 'ready' && !(r.statusLabel === 'LIVE READY' || r.statusLabel === 'ARM PLAN')) return false;
        if (filter !== 'all' && filter !== 'ready' && r.group !== filter) return false;
        if (tfFilter !== 'all' && r.tf !== tfFilter) return false;
        return true;
      });

      const cards = list.length ? list.map((r) => {
        const isClosed = r.statusLabel === 'MKT CLOSED' || r.canEnter === false;
        const isSizeBlocked = !isClosed && (r.statusLabel === 'SIZE BLOCK' || r.sizeOk === false);
        const cls = (isClosed || isSizeBlocked) ? '' : r.statusLabel === 'LIVE READY' ? (r.side === 'LONG' ? 'buy' : 'sell') : r.statusLabel === 'ARM PLAN' ? 'arm' : '';
        const badgeCls = r.statusLabel === 'LIVE READY' ? 'on' : r.statusLabel === 'ARM PLAN' ? 'warn' : (r.statusLabel === 'NEWS BLOCK' || r.statusLabel === 'COST BLOCK' || isClosed || isSizeBlocked) ? 'bad' : '';
        return h('div', { class: `ad-card ${cls}`, style: (isClosed || isSizeBlocked) ? 'opacity:.76' : '' },
          h('div', { class: 'ad-row-top' },
            h('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
              h('b', { text: r.display }),
              h('span', { class: 'ad-pill', text: `${r.tag} · ${r.tf}` }),
              r.venue ? h('span', { class: 'ad-pill', text: `${r.venue}${r.leverageUsed ? ` · ${r.leverageUsed}x` : ''}` }) : null,
              h('span', { class: `ad-pill ${badgeCls}`, text: isClosed ? (r.marketLabel || 'MKT CLOSED') : r.statusLabel }),
              h('span', { class: r.side === 'LONG' ? 'up' : 'down', style: 'font-weight:700;font-size:11.5px', text: `${r.side} · ${r.score}/100` }),
            ),
            h('span', { class: 'muted', style: 'font-size:10.5px', text: `SMC ${r.checklistPassed}/${r.checklistTotal} · HTF ${r.htfBias} · News ${r.newsRisk}` }),
          ),
          // Real broker lot / contract spec banner + Conviction Grade ($1-$10)
          r.minSpecLabel ? h('div', { class: 'muted', style: 'font-size:10.5px', text: `Spec: ${r.minSpecLabel}${r.lotLabel ? ` · Order: ${r.lotLabel}` : ''}${r.convictionGrade && r.convictionGrade !== 'NONE' ? ` · Grade ${r.convictionGrade} (${r.convictionPts}/100) · Risk $${Number(r.estRiskUsd ?? r.targetRiskUsd ?? 0).toFixed(2)}` : (r.convictionSummary ? ` · ${r.convictionSummary}` : '')}` }) : null,
          r.flexNote ? h('div', { class: 'muted', style: 'font-size:10px;color:#fbbf24', text: `Flex: ${r.flexNote}` }) : null,
          isSizeBlocked && r.sizeBlockReason ? h('div', { class: 'ad-pm loss', style: 'font-size:11px;margin:2px 0', text: r.sizeBlockReason }) : null,
          r.gateBlockers?.length && r.statusLabel !== 'LIVE READY' && !isClosed ? h('div', { class: 'muted', style: 'font-size:10px;color:#fbbf24;margin:2px 0', text: `Gate: ${r.gateBlockers.join(' · ')}` }) : null,
          // Why planned
          h('div', { style: 'font-size:11.5px;line-height:1.4' }, h('b', { text: 'Kyu Plan Kiya: ' }), r.planReason || r.tradeType),
          // Visual Win Probability vs Break-Even bar
          r.winProb ? buildWinProbBar(r.winProb) : null,
          // Exact Net Projections
          r.projection ? h('div', { class: 'ad-proj' },
            h('div', { class: 'ad-proj-box' }, h('small', { text: 'Worst SL Net' }), h('b', { class: 'down', text: usdFmt(r.projection.worstSlNetUsd) })),
            h('div', { class: 'ad-proj-box' }, h('small', { text: 'TP1 Net' }), h('b', { class: 'up', text: usdFmt(r.projection.tp1NetUsd) })),
            h('div', { class: 'ad-proj-box' }, h('small', { text: 'TP2 Net' }), h('b', { class: 'up', text: usdFmt(r.projection.tp2NetUsd) })),
            h('div', { class: 'ad-proj-box' }, h('small', { text: 'Expected EV' }), h('b', { class: r.projection.evUsd >= 0 ? 'up' : 'down', text: usdFmt(r.projection.evUsd) })),
          ) : null,
          // Exact Price Grid
          h('div', { class: 'ad-grid' },
            h('span', {}, 'LTP: ', h('b', { text: priceFmt(r.price) })),
            h('span', {}, 'Entry: ', h('b', { text: priceFmt(r.entry) })),
            h('span', { class: 'down' }, 'SL: ', h('b', { text: priceFmt(r.sl) })),
            h('span', { class: 'up' }, 'TP1: ', h('b', { text: priceFmt(r.tp1) })),
            h('span', { class: 'up' }, 'TP2: ', h('b', { text: priceFmt(r.tp2) })),
            h('span', {}, 'Lot/Qty: ', h('b', { text: r.lotLabel || (isSizeBlocked ? 'Blocked' : '—') })),
            h('span', {}, 'Margin: ', h('b', { text: r.estMarginUsd != null ? `$${r.estMarginUsd.toFixed(2)}` : (r.minLotMarginUsd != null ? `Min $${r.minLotMarginUsd.toFixed(1)}` : '—') })),
          ),
          // Real Fees, Spread & Slippage Bar
          r.costEst ? buildCostBar(r.costEst) : null,
          // Collapsible Full Quant Analysis (Pillars, SMC/IFVG/BPR/Breaker/SMT, 9-Step Checklist & DipProfit Playbook)
          (r.pillars?.length || r.winProb?.factors?.length || r.smcDetail || r.playbookRefs?.length) ? h('details', { class: 'ad-det' },
            h('summary', { text: `${String(r.engine || '').startsWith('QUANT_FULL_V2') ? `Full Quant Brain (${r.engine === 'QUANT_FULL_V28' ? 'v28 · $1K' : r.engine === 'QUANT_FULL_V27' ? 'v27 Strict' : 'v26'})` : '6-Pillar Analysis'} · SMC, SMT, 9-Step & Playbook` }),
            h('div', { class: 'ad-det-b' },
              r.pillars?.length ? buildPillarBars(r.pillars) : null,
              r.smcDetail ? h('div', { class: 'muted', style: 'font-size:10.5px;margin-top:6px;line-height:1.45', text: `SMC: OB ${r.smcDetail.obs} · FVG ${r.smcDetail.fvgs} · IFVG ${r.smcDetail.ifvgs} · BPR ${r.smcDetail.bprs} · BRK ${r.smcDetail.breakers} · IDM ${r.smcDetail.idms} · MS: ${r.smcDetail.bosChoch} · SMT: ${r.smcDetail.smt} · KZ: ${r.smcDetail.killzone} · Div: ${r.smcDetail.rsiDiv} · Pat: ${r.smcDetail.pattern} · Candle: ${r.smcDetail.candle} · BB: ${r.smcDetail.bbState}` }) : null,
              r.fundamentals ? h('div', { class: 'muted', style: 'font-size:10.5px;margin-top:4px', text: `Fundamentals: ${r.fundamentals.regime} · 52W Pos ${r.fundamentals.rangePos52}% · Vol ${r.fundamentals.volRatio}x · AnnVol ${r.fundamentals.annVolPct}%` }) : null,
              r.checklistSteps?.length ? h('div', { class: 'muted', style: 'font-size:10px;margin-top:4px;line-height:1.4', text: `9-Step: ${r.checklistSteps.map((st) => `${st.ok ? '✓' : '×'} ${st.label}`).join(' · ')}` }) : null,
              r.playbookRefs?.length ? h('div', { class: 'muted', style: 'font-size:10px;margin-top:4px;color:#93c5fd', text: `Playbook: ${r.playbookRefs.map((p) => p.title).join(' · ')}` }) : null,
              r.winProb?.factors?.length ? h('div', { class: 'muted', style: 'font-size:10.5px;margin-top:6px', text: `${r.winProb.sourceLabel}: ${r.winProb.factors.join(' · ')}` }) : null,
            ),
          ) : null,
          h('div', { class: 'ad-actions' }, [
            h('button', {
              class: 'btn sm primary',
              disabled: isClosed || isSizeBlocked,
              title: isClosed ? (r.marketReason || '') : (r.sizeBlockReason || ''),
              text: isClosed ? 'Market Closed' : isSizeBlocked ? `Size > $${Math.round(state.account?.startingBalance || 1000)} Budget` : 'Take Demo Now',
              onclick: async () => {
                const res = mode === 'server' ? await srvTakeRec(r.recId) : await manualTakeRec(r.recId);
                app.toast?.(res.ok ? `Opened ${res.trade.side} ${r.display} ${res.trade.lotLabel || ''} + OPEN screenshot saved!` : res.reason, res.ok ? 'ok' : 'warn');
                await refresh();
              },
            }),
            h('button', {
              class: 'btn sm',
              disabled: isClosed || isSizeBlocked,
              title: isClosed ? (r.marketReason || '') : (r.sizeBlockReason || ''),
              text: 'Arm Entry Trigger',
              onclick: async () => {
                const res = mode === 'server' ? await srvArmRec(r.recId) : await manualArmRec(r.recId);
                app.toast?.(res.ok ? `Armed ${r.side} ${r.display} @ ${priceFmt(r.entry)}` : res.reason, res.ok ? 'ok' : 'warn');
                await refresh();
              },
            }),
            h('button', { class: 'btn sm', text: 'Open Chart', onclick: () => app.openSymbol?.(r.symbol, r.tf) }),
          ]),
        );
      }) : [h('div', { class: 'ad-note', text: 'Abhi koi scan data nahi hai — Scan All 30 dabao ya auto-monitor start hone do.' })];

      put(bodyEl,
        h('div', { class: 'ad-note', text: mode === 'server'
          ? `24×7 SERVER STRICT QUANT v30 ($${Math.round(state.account?.startingBalance || 100000).toLocaleString('en-US')} · ${(Array.isArray(state.account?.settings?.allowedMarkets) ? state.account.settings.allowedMarkets : ['forex']).map((m) => m.toUpperCase()).join('+')} ONLY): Chart AI (>=64/<=36, >=6/9, no BB Squeeze), B+/A (5m A/A+), Cost <=18% (5m <=15%), Max Risk $${Number(state.account?.settings?.maxRiskUsd ?? 1000).toLocaleString('en-US')} (0.25%–1.0%), ${Number(state.account?.settings?.dailyLossCapPct ?? 3)}% Daily Cap, 1 Open/Sym, 60m Cooldown & D1 Self-Learner.`
          : 'Local Browser Mode: Har trade mein real Commission + Spread + Slippage charge hota hai. Signed-in hone par JPEG screenshots Firebase Firestore mein sync hote hain.' }),
        fBar,
        ...cards,
      );
    }

    function renderActive() {
      const open = state.trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL');
      const armed = state.trades.filter((t) => t.status === 'ARMED');
      if (!open.length && !armed.length) {
        put(bodyEl, h('div', { class: 'ad-note', text: 'Koi open ya armed demo trade nahi hai.' }));
        return;
      }

      const openCards = open.map((t) => {
        const px = (mode === 'server' && Number(t.lastPrice) > 0) ? t.lastPrice : (state.liveMap[t.symbol] ?? t.lastPrice ?? t.entry);
        const u = computeOpenUnrealized(t, px);
        const totNet = u.totalNetIfClosedNow;
        const rNow = t.riskUsd > 0 ? totNet / t.riskUsd : 0;
        const shot = t.openShotId ? state.shots.find((s) => s.shotId === t.openShotId) : null;
        return h('div', { class: `ad-card ${t.side === 'LONG' ? 'buy' : 'sell'}` },
          h('div', { class: 'ad-row-top' },
            h('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
              h('b', { text: `${t.display} (${t.tf})` }),
              h('span', { class: `ad-pill ${t.side === 'LONG' ? 'on' : 'bad'}`, text: t.status === 'PARTIAL' ? `${t.side} · TP1 (SL=BE)` : `${t.side} OPEN` }),
              h('span', { class: 'ad-pill on', title: 'Locked plan: chart score noise will NOT close this trade early — only SL/TP/Pre-Close/Manual', text: `PLAN LOCKED${t.convictionGrade ? ` · ${t.convictionGrade}` : ''}` }),
              h('span', { class: 'ad-pill', 'data-live-dur': t.openedAt || '', text: `Live ${fmtDuration(t.openedAt)}` }),
            ),
            h('b', { class: totNet >= 0 ? 'up' : 'down', text: `NET ${usdFmt(totNet)} (${rNow >= 0 ? '+' : ''}${rNow.toFixed(2)}R)` }),
          ),
          h('div', { class: 'ad-costbar', text: `Unrealized Gross ${usdFmt(u.grossUsd)} − Est. Exit Cost $${u.estExitCostUsd.toFixed(3)} = NET ${usdFmt(u.netUnrealizedUsd)}${t.tp1Hit ? ` · Booked $${u.alreadyBookedNet.toFixed(2)}` : ''}${t.flexNote ? ` · ${t.flexNote}` : ''}` }),
          h('div', { class: 'muted', style: 'font-size:10.5px', text: `Opened: ${t.openedAtIst || fmtIstFull(t.openedAt)} · ${t.venue || ''}${t.leverageUsed ? ` ${t.leverageUsed}x` : ''}${t.canPartialClose === false ? ' · min lot (TP1→BE)' : ''} · ${t.triggerNote || ''}` }),
          h('div', { class: 'ad-grid' },
            h('span', {}, 'Entry: ', h('b', { text: priceFmt(t.entry) })),
            h('span', {}, 'LTP: ', h('b', { text: priceFmt(px) })),
            h('span', { class: 'down' }, t.tp1Hit ? 'SL (BE): ' : 'SL: ', h('b', { text: priceFmt(t.currentSl) })),
            h('span', { class: 'up' }, 'TP1: ', h('b', { text: priceFmt(t.tp1) })),
            h('span', { class: 'up' }, 'TP2: ', h('b', { text: priceFmt(t.tp2) })),
            h('span', {}, 'Lot/Qty: ', h('b', { text: t.lotLabel || String(t.initialUnits || '—') })),
            h('span', {}, 'Risk $: ', h('b', { text: `$${(t.riskUsd || 0).toFixed(2)}` })),
          ),
          t.winProb ? buildWinProbBar(t.winProb) : null,
          t.costs ? buildCostBar(t.costs) : null,
          h('div', { class: 'ad-actions' }, [
            h('button', { class: 'btn sm', text: 'Close Now (+Shot)', onclick: async () => {
              if (mode === 'server') await srvCloseTrade(t.id);
              else await manualCloseTrade(t.id, px);
              await refresh();
            } }),
            shot ? h('button', { class: 'btn sm', text: shot.synced ? 'OPEN Shot (Synced ✓)' : 'OPEN Shot (Local)', onclick: () => openShotModal(shot) }) : null,
            h('button', { class: 'btn sm primary', text: 'Ask AI Why', onclick: () => requestAiNote(t, 'entry') }),
            h('button', { class: 'btn sm', text: 'Chart', onclick: () => app.openSymbol?.(t.symbol, t.tf) }),
          ]),
        );
      });

      const armedCards = armed.map((t) => h('div', { class: 'ad-card arm' },
        h('div', { class: 'ad-row-top' },
          h('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
            h('b', { text: `${t.display} (${t.tf}) · ARMED ${t.side}` }),
            h('span', { class: 'ad-pill warn', text: `PLAN LOCKED${t.convictionGrade ? ` · ${t.convictionGrade}` : ''}` }),
          ),
          h('span', { class: 'muted', style: 'font-size:10.5px', text: `Score ${t.entryMeta?.score ?? t.score ?? '—'}/100 · SMC ${t.entryMeta?.checklistPassed ?? t.checklistPassed ?? '—'}/9${t.riskUsd ? ` · Risk $${Number(t.riskUsd).toFixed(2)}` : ''}` }),
        ),
        h('div', { class: 'ad-grid' },
          h('span', {}, 'Trigger Entry: ', h('b', { text: priceFmt(t.entry) })),
          h('span', { class: 'down' }, 'SL: ', h('b', { text: priceFmt(t.sl) })),
          h('span', { class: 'up' }, 'TP1: ', h('b', { text: priceFmt(t.tp1) })),
          h('span', { class: 'up' }, 'TP2: ', h('b', { text: priceFmt(t.tp2) })),
        ),
        h('div', { class: 'ad-actions' }, [
          h('button', { class: 'btn sm', text: 'Cancel Arm', onclick: async () => {
            if (mode === 'server') await srvCloseTrade(t.id);
            else await manualCloseTrade(t.id);
            await refresh();
          } }),
          h('button', { class: 'btn sm', text: 'Chart', onclick: () => app.openSymbol?.(t.symbol, t.tf) }),
        ]),
      ));

      put(bodyEl, ...openCards, ...armedCards);
    }

    function renderHistory() {
      const closed = state.trades.filter((t) => t.status === 'CLOSED');
      if (!closed.length) {
        put(bodyEl, h('div', { class: 'ad-note', text: 'Abhi koi closed trade nahi hai. Har close par Gross vs Fees vs Net PnL, Post-Mortem aur CLOSE screenshot yahan save hoga.' }));
        return;
      }
      put(bodyEl, closed.map((t) => {
        const pm = t.postMortem || {};
        const won = pm.outcome === 'WIN';
        const lost = pm.outcome === 'LOSS';
        const openShot = t.openShotId ? state.shots.find((s) => s.shotId === t.openShotId) : null;
        const closeShot = t.closeShotId ? state.shots.find((s) => s.shotId === t.closeShotId) : null;
        const costTot = (t.costs?.commEntryChargedUsd != null)
          ? (t.costs.commEntryChargedUsd || 0) + (t.costs.commExitChargedUsd || 0) + (t.costs.spreadChargedUsd || 0) + (t.costs.slippageChargedUsd || 0)
          : Number(t.costs?.totalCostUsd || 0);
        return h('div', { class: `ad-card ${won ? 'buy' : lost ? 'sell' : ''}` },
          h('div', { class: 'ad-row-top' },
            h('div', { style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' },
              h('b', { text: `${t.display} (${t.tf}) · ${t.side}` }),
              h('span', { class: `ad-pill ${won ? 'on' : lost ? 'bad' : ''}`, text: `${pm.outcome || 'CLOSED'} · ${t.exitReason}` }),
              h('span', { class: 'muted', style: 'font-size:10px', text: `${t.closedAtIst || ''}` }),
            ),
            h('b', { class: won ? 'up' : lost ? 'down' : 'muted', text: `NET ${usdFmt(t.totalPnlUsd)} (${pm.rMultiple >= 0 ? '+' : ''}${pm.rMultiple || 0}R)` }),
          ),
          h('div', { class: 'ad-costbar', text: `Gross ${usdFmt(t.grossPnlUsd || 0)} − Total Fees/Spread/Slip $${costTot.toFixed(3)} = NET ${usdFmt(t.totalPnlUsd)} · WinProb was ${t.winProb?.winProbPct ?? '—'}%` }),
          h('div', { class: 'ad-grid' },
            h('span', {}, 'Entry: ', h('b', { text: priceFmt(t.entry) })),
            h('span', {}, 'Exit: ', h('b', { text: priceFmt(t.exitPrice) })),
            h('span', {}, 'SL: ', h('b', { text: priceFmt(t.sl) })),
            h('span', {}, 'Lot/Qty: ', h('b', { text: t.lotLabel || String(t.initialUnits || '—') })),
            h('span', {}, 'Risk $: ', h('b', { text: `$${(t.riskUsd || 0).toFixed(2)}` })),
            h('span', {}, 'Score: ', h('b', { text: `${t.entryMeta?.score ?? t.score ?? '—'}/100` })),
            h('span', {}, 'SMC: ', h('b', { text: `${t.entryMeta?.checklistPassed ?? t.checklistPassed ?? '—'}/9` })),
          ),
          h('div', { class: `ad-pm ${won ? 'win' : lost ? 'loss' : ''}` },
            h('div', { text: pm.summary || '' }),
            pm.lessonsLearned ? h('div', { class: 'muted', style: 'margin-top:3px', text: pm.lessonsLearned }) : null,
          ),
          t.aiPostMortem ? h('div', { class: 'ad-pm', style: 'white-space:pre-wrap' }, h('b', { text: 'Gemini Post-Mortem: ' }), t.aiPostMortem) : null,
          h('div', { class: 'ad-actions' }, [
            openShot ? h('button', { class: 'btn sm', text: openShot.synced ? 'OPEN Shot ✓' : 'OPEN Shot (Local)', onclick: () => openShotModal(openShot) }) : null,
            closeShot ? h('button', { class: 'btn sm', text: closeShot.synced ? 'CLOSE Shot ✓' : 'CLOSE Shot (Local)', onclick: () => openShotModal(closeShot) }) : null,
            h('button', { class: 'btn sm primary', text: t.aiPostMortem ? 'Re-Run Gemini Audit' : 'AI Post-Mortem', onclick: () => requestAiNote(t, 'postmortem') }),
            h('button', { class: 'btn sm', text: 'Chart', onclick: () => app.openSymbol?.(t.symbol, t.tf) }),
          ]),
        );
      }));
    }

    function renderShots() {
      const syncedCnt = state.shots.filter((s) => s.synced).length;
      const bar = mode === 'server'
        ? h('div', { class: 'ad-row-top' },
          h('span', { class: 'muted', style: 'font-size:11px', text: `24×7 Cloudflare D1 Server: ${state.shots.length} SVG candlestick screenshot(s) saved permanently.` }),
          h('div', { class: 'ad-actions' }, [
            h('button', { class: 'btn sm primary', text: 'Refresh Server Shots', onclick: () => refresh() }),
          ]),
        )
        : h('div', { class: 'ad-row-top' },
          h('span', { class: 'muted', style: 'font-size:11px', text: `Local: ${state.shots.length} shots (${syncedCnt} synced to Firebase server) · Cloud index: ${cloudShots.length}` }),
          h('div', { class: 'ad-actions' }, [
            h('button', { class: 'btn sm primary', text: 'Sync Pending to Server', onclick: () => syncPendingShots() }),
            h('button', {
              class: 'btn sm',
              text: 'Load Server List',
              onclick: async () => {
                const res = await loadCloudShotIndex();
                if (res?.ok) {
                  cloudShots = res.items || [];
                  app.toast?.(`Loaded ${cloudShots.length} screenshot(s) from Firebase server!`, 'ok');
                } else {
                  app.toast?.(res?.reason || 'Sign in to load server screenshots.', 'warn');
                }
                renderBody();
              },
            }),
          ]),
        );

      // Merge local shots + any remote-only shots from server index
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
          thumbEl = h('div', { class: 'ad-shot-img', style: 'display:grid;place-items:center;color:#94a3b8;font-size:11px', text: 'Click to load from server' });
        }
        return h('div', { class: 'ad-shot-card', onclick: () => openShotModal(sh) },
          thumbEl,
          h('div', { class: 'ad-shot-meta' },
            h('div', { class: 'ad-row-top' },
              h('b', { text: `${sh.phase} · ${sh.display} (${sh.tf})` }),
              h('span', { class: `ad-pill ${sh.synced ? 'on' : 'warn'}`, text: sh.synced ? 'Server ✓' : 'Local' }),
            ),
            h('div', { class: 'muted', text: sh.capturedIst || fmtIstFull(sh.capturedAt) }),
            h('div', { text: `Side ${sh.side} · Fees $${Number(sh.costUsd || 0).toFixed(2)}${sh.pnlUsd != null ? ` · NET ${usdFmt(sh.pnlUsd)}` : ''}` }),
          ),
        );
      })) : h('div', { class: 'ad-note', text: 'Abhi koi trade screenshot nahi hai. Jab koi Demo trade OPEN, TP1 ya CLOSE hoga, annotated chart screenshot automatically yahan aur Firebase server (users/{uid}/cloudSync) mein save ho jayega!' });

      put(bodyEl, bar, grid);
    }

    function renderLearn() {
      const acc = state.account || {};
      const closed = state.trades.filter((t) => t.status === 'CLOSED');
      const live = computeLiveEquity(acc, state.trades, new Map(Object.entries(state.liveMap)));
      const ana = computeDemoAnalytics(acc, state.trades);
      const ls = state.learned;

      const eqCard = h('div', { class: 'ad-card' },
        h('div', { class: 'ad-row-top' },
          h('b', { text: `$${Math.round(acc.startingBalance || 100000).toLocaleString('en-US')} Equity Curve & Cost Impact` }),
          h('span', { class: 'muted', style: 'font-size:10.5px', text: `Gross ${usdFmt(acc.grossRealizedPnlUsd || 0)} − Comm $${Number(acc.totalFeesUsd || 0).toFixed(2)} − Spread $${Number(acc.totalSpreadUsd || 0).toFixed(2)} − Slip $${Number(acc.totalSlippageUsd || 0).toFixed(2)} = NET ${usdFmt(acc.realizedPnlUsd || 0)}` }),
        ),
        buildEquityCurveSvg(acc.startingBalance || 100000, closed, live.equityUsd),
      );

      const flowCard = h('div', { class: 'ad-card' },
        h('b', { text: `Agent Kaise Kaam Karta Hai & $${Math.round(acc.startingBalance || 100000).toLocaleString('en-US')} Fund Kaise Save Karta Hai` }),
        h('div', { class: 'ad-flow' },
          ...['1. Scan FX/Metals (5m/15m/1H)', '→', '2. 6-Layer Score + SMC + SMT', '→', '3. High-News & 1% Daily Cap Block', '→', '4. $100–$200 All-In Lot Size', '→', '5. Win% vs BE + EV Projection', '→', '6. Auto OPEN / ARM + Screenshot', '→', '7. TP1 (50% Book + SL→BE)', '→', '8. CLOSE + Shot + Self-Learn'].map((txt) =>
            txt === '→' ? h('span', { class: 'ad-arrow', text: '→' }) : h('span', { class: 'ad-step', text: txt })),
        ),
      );

      const mTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Mistake Tag', 'Count', 'Total Loss $'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ana.mistakes.length
            ? ana.mistakes.map((m) => h('tr', {}, h('td', { text: m.tag }), h('td', { text: String(m.count) }), h('td', { class: 'down', text: usdFmt(m.lossUsd) })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'No mistakes logged yet.' }))]),
        ),
      );

      const mktTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Market', 'W / L', 'Net PnL $'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ana.markets.length
            ? ana.markets.map((m) => h('tr', {}, h('td', { text: m.mkt }), h('td', { text: `${m.w}/${m.l}` }), h('td', { class: m.pnl >= 0 ? 'up' : 'down', text: usdFmt(m.pnl) })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'No closed trades by market yet.' }))]),
        ),
      );

      const featTbl = h('div', { class: 'ad-table-wrap' },
        h('table', { class: 'ad-tbl' },
          h('thead', {}, h('tr', {}, ['Feature (Self-Learner)', 'W / L', 'WR %'].map((x) => h('th', { text: x })))),
          h('tbody', {}, ls?.featureRows?.length
            ? ls.featureRows.map((f) => h('tr', {}, h('td', { text: f.name }), h('td', { text: `${f.wins}/${f.losses}` }), h('td', { class: f.wrPct >= 40 ? 'up' : 'down', text: `${f.wrPct}%` })))
            : [h('tr', {}, h('td', { colspan: 3, class: 'muted', text: 'Run Train On History or finish demo trades to populate.' }))]),
        ),
      );

      const logCard = h('div', { class: 'ad-card' },
        h('b', { text: `Saved AI Logs & Server Events (${state.aiLogs.length} AI · ${state.evLogs.length} events)` }),
        ...state.aiLogs.slice(0, 6).map((l) => h('div', { class: 'ad-pm', style: 'font-size:11px' },
          h('b', { text: `[${l.kind.toUpperCase()}] ${l.symbol} · ${fmtIstFull(l.at)} ` }),
          h('div', { text: l.reply.slice(0, 260) + (l.reply.length > 260 ? '…' : '') }),
        )),
        ...state.evLogs.slice(0, 10).map((e) => h('div', { class: 'muted', style: 'font-size:10.5px', text: `${fmtIstFull(e.at)} · ${e.message}` })),
      );

      put(bodyEl, eqCard, flowCard, mTbl, mktTbl, featTbl, logCard);
    }

    function renderBody() {
      if (mode === 'server' && !state.account && serverErr) {
        const tokInput = h('input', {
          class: 'input',
          type: 'password',
          style: 'width:min(360px,100%)',
          placeholder: 'Paste ADMIN_TOKEN from C:\\Users\\1\\.investmant_autodemo_admin.token',
          value: getServerDemoToken(),
        });
        const btn = h('button', {
          class: 'btn sm primary',
          text: 'Unlock 24×7 Server Demo',
          onclick: async () => { setServerDemoToken(tokInput.value); await refresh(); },
        });
        tokInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
        put(bodyEl, h('div', { class: 'ad-card', style: 'display:flex;flex-direction:column;gap:8px' },
          h('b', { text: '🔒 24×7 Server Demo Locked (ADMIN_TOKEN Required)' }),
          h('div', { class: 'muted', style: 'font-size:11.5px', text: `Server response: ${serverErr}. Paste your ADMIN_TOKEN below (stored only in this browser's sessionStorage, never in public code).` }),
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, tokInput, btn,
            h('button', { class: 'btn sm', text: 'Switch to Local Browser', onclick: () => { mode = 'local'; refresh(); } }),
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
      renderHead();
      renderKpis();
      renderCfg();
      renderTabs();
      renderBody();
    }

    // 1-second live clock & open trade duration updater (non-destructive)
    const clockTimer = setInterval(() => {
      const elClock = headEl.querySelector('#ad-live-clock');
      if (elClock) elClock.textContent = fmtIstFull(Date.now());
      const elSync = headEl.querySelector('#ad-last-sync');
      if (elSync && lastSyncMs) elSync.textContent = `Synced ${Math.max(0, Math.round((Date.now() - lastSyncMs) / 1000))}s ago`;
      const autoPill = headEl.querySelectorAll('.ad-pill')[mode === 'server' ? 2 : 1];
      if (autoPill && state.account?.settings?.autoTrade !== false && !busy) {
        const left = Math.max(0, Math.ceil((nextScanAt - Date.now()) / 1000));
        autoPill.textContent = mode === 'server' ? `SYNC · ${left}s` : `AUTO ON · ${left}s`;
      }
      if (tab === 'active') {
        bodyEl.querySelectorAll('[data-live-dur]').forEach((node) => {
          const started = node.getAttribute('data-live-dur');
          if (started) node.textContent = `Live ${fmtDuration(started)}`;
        });
      }
    }, 1000);

    // Server mode: read-only GET /api/state every 10s while visible (never punches trades/scans!)
    const tickTimer = setInterval(async () => {
      if (busy || document.hidden) return;
      if (mode === 'server') {
        await refresh();
        return;
      }
      const prices = collectLiveTicks();
      if (!Object.keys(prices).length) return;
      const res = await checkLivePriceUpdates(prices).catch(() => null);
      if (res) {
        state.account = res.account;
        state.trades = res.trades;
        renderKpis();
        if (res.changed) await refresh();
      }
    }, 10000);

    // Instant refresh on mobile unlock / tab resume / reconnect
    const onWake = () => {
      if (!document.hidden && !busy) refresh();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);
    window.addEventListener('online', onWake);

    const scanTimer = setInterval(() => {
      if (mode !== 'server' && state.account?.settings?.autoTrade !== false) runFullScan(false);
    }, 60000);

    refresh().then(() => {
      if (mode !== 'server' && !state.recs.length) runFullScan(false);
    });

    return {
      show() { refresh(); },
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
