// InvestMant Trading Intelligence System: combines Quant Technicals, Support/Resistance, Chart Patterns,
// Smart Money Concepts (SMC/ICT: Order Blocks, FVGs, Liquidity Sweeps, Premium/Discount), Cross-Asset SMT
// Divergence, live Forex Factory / BiQuote Economic Calendar & Market News, one-click Auto-Draw on chart,
// and Gemini AI synthesis.
import { h, put, sel, numIn, fmt, QI } from '../../quant/ui.js';
import { trend, supportResistance, divergences, breakouts, marketStructure, patternMatch, riskReward, chartPatterns, trendlines, routeQuestion, parseIndicatorReadme, findIndicators, ANALYZERS } from '../../quant/analysis.js';
import { fairValueGaps, orderBlocks, liquiditySweeps, dealingRange, correlatedPairFor, smtDivergence, relevantCurrencies, computeConfluence, inverseFvgAndBpr, breakerBlocks, inducementPoints, candlestickTrigger, sessionKillzone, dipprofitChecklist, indicatorSignals, solidVerdict } from '../../quant/smc.js?v=33';
import { retrievePlaybook, formatPlaybookContext } from '../../quant/knowledge.js?v=33';
import { saveBars, saveVerdict, evaluateOutcomes, saveAiQa, getTrainingStats, exportTrainingJsonl } from '../../quant/trainerStore.js';
import { trainOnBars, getCombinedLearningSummary, formatLearnedContext } from '../../quant/selfLearner.js?v=33';
import { runMtfBrain, analyzeSingleTf, computeMarketSentiment } from '../../quant/mtfBrain.js?v=33';
import { quickSizeSummary } from '../../quant/positionCalc.js';
import { runDeepRuleScan, computeFundamentalsFromBars, classifyTradeType, enrichTradePlan } from '../../quant/deepScanner.js?v=33';
import { getLastAnalysis, saveAnalysisSnapshot, saveLastAiReply, compareWithPrevious } from '../../quant/analysisHistory.js';
import { fetchLiveForexFactoryEvents, getAiWatchlist, isAiWatched, toggleAiWatch, saveAiWatchlist, notifyConfluenceSetup } from '../notifyEngine.js';
import { toF64Bars } from '../../quant/rules.js';
import { rowsToBars } from '../../quant/mtf.js';
import { sliceClosedBars, checkMtfAlignment, getAlignedThresholds, getHtfForTf } from '../../quant/alignedRules.js?v=38';

let README_ROWS = null;
async function readmeRows() {
  if (README_ROWS) return README_ROWS;
  const r = await fetch(new URL('../../indicators/README.md', import.meta.url));
  if (!r.ok) throw new Error(`README not available (HTTP ${r.status})`);
  README_ROWS = parseIndicatorReadme(await r.text());
  return README_ROWS;
}

// ---------- live macro calendar & market news cache (biquote.io open CORS + parent Forex Factory bridge)
let _macroCache = { ts: 0, events: [], news: [] };
async function fetchParentForexFactory() {
  if (!window.parent || window.parent === window) return [];
  return new Promise((resolve) => {
    const requestId = 'ff_' + Math.random().toString(36).slice(2, 9);
    const tm = setTimeout(() => { window.removeEventListener('message', onMsg); resolve([]); }, 3500);
    function onMsg(ev) {
      if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
      if (ev.data?.type === 'INVESTMANT_FF_CALENDAR_RES' && ev.data.requestId === requestId) {
        clearTimeout(tm);
        window.removeEventListener('message', onMsg);
        resolve(Array.isArray(ev.data.events) ? ev.data.events : []);
      }
    }
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type: 'INVESTMANT_FF_CALENDAR_REQ', requestId }, window.location.origin);
  });
}

async function fetchMacroIntel(force = false) {
  if (!force && Date.now() - _macroCache.ts < 5 * 60 * 1000 && (_macroCache.events.length || _macroCache.news.length)) {
    return _macroCache;
  }
  const events = [];
  let news = [];

  await Promise.all([
    // 1. Live Forex Factory Red-Folder JSON (via Cloudflare Worker) + BiQuote Calendar
    fetchLiveForexFactoryEvents()
      .then((arr) => {
        for (const e of arr) {
          if (events.some((x) => x.title.toLowerCase() === e.title.toLowerCase() && Math.abs(x.timeMs - e.timeMs) < 3600000)) continue;
          events.push(e);
        }
      })
      .catch(() => {}),
    // 2. Parent React Forex Factory calendar bridge (adds INR/FF events if cached/available)
    fetchParentForexFactory()
      .then((arr) => {
        for (const e of arr) {
          const timeMs = Date.parse(e.date || '');
          const title = e.title || '';
          if (!title) continue;
          if (events.some((x) => x.title.toLowerCase() === title.toLowerCase() && Math.abs(x.timeMs - timeMs) < 3600000)) continue;
          events.push({
            title,
            country: String(e.country || '').toUpperCase(),
            impact: String(e.impact || 'low'),
            timeMs: Number.isFinite(timeMs) ? timeMs : Date.now(),
            forecast: e.forecast || '',
            previous: e.previous || '',
            actual: e.actual || '',
            source: 'Forex Factory',
          });
        }
      })
      .catch(() => {}),
    // 3. Live multi-source market news headlines via Cloudflare Market Proxy
    fetch('https://investmant-market-proxy.prashantbagriya7877.workers.dev/api/news?region=forex&limit=15', { signal: AbortSignal.timeout(5500) })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const arr = Array.isArray(data) ? data : (Array.isArray(data?.articles) ? data.articles : []);
        news = arr.slice(0, 12).map((n) => ({
          title: n.title || n.headline || '',
          source: n.source || n.publisher || '',
          url: n.url || '',
          time: n.publishedAt || n.pubDate || n.date || '',
        })).filter((n) => n.title);
      })
      .catch(() => {}),
  ]);

  events.sort((a, b) => a.timeMs - b.timeMs);
  _macroCache = { ts: Date.now(), events, news };
  return _macroCache;
}

// ---------- safe Markdown -> DOM renderer (no raw ### / ** / LaTeX clutter)
function formatInline(text) {
  const cleaned = String(text || '')
    .replace(/\$\\ge\$/g, '≥')
    .replace(/\$\\le\$/g, '≤')
    .replace(/\$\\approx\$/g, '≈')
    .replace(/\$\\times\$/g, '×')
    .replace(/\$([^$]{1,24})\$/g, '$1');
  const frag = document.createDocumentFragment();
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(cleaned))) {
    if (m.index > last) frag.append(cleaned.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) frag.append(h('b', { text: tok.slice(2, -2) }));
    else if (tok.startsWith('`')) frag.append(h('code', { text: tok.slice(1, -1) }));
    else frag.append(h('i', { text: tok.slice(1, -1) }));
    last = m.index + tok.length;
  }
  if (last < cleaned.length) frag.append(cleaned.slice(last));
  return frag;
}

function renderMarkdown(md) {
  const wrap = h('div', { class: 'ai-md' });
  const lines = String(md || '').split(/\r?\n/);
  let listEl = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { listEl = null; continue; }
    if (/^[-*_]{3,}$/.test(line)) { listEl = null; wrap.append(h('hr', { class: 'ai-hr' })); continue; }
    const cleanedLine = line.replace(/^\*\*#+\s*/, '**').replace(/^#{1,6}\s+/, (m) => m);
    const heading = cleanedLine.match(/^#{1,6}\s+(.*)$/);
    if (heading) {
      listEl = null;
      const hText = heading[1].replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
      wrap.append(h('h4', {}, formatInline(hText)));
      continue;
    }
    const bullet = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+\.\s+(.*)$/);
    if (bullet) {
      if (!listEl) { listEl = h('ul'); wrap.append(listEl); }
      listEl.append(h('li', {}, formatInline(bullet[1])));
      continue;
    }
    listEl = null;
    wrap.append(h('p', {}, formatInline(line)));
  }
  return wrap;
}

const fmtIstTime = (ms) => {
  try {
    return new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
  } catch {
    return '';
  }
};

export default {
  id: 'ai',
  title: 'Chart assistant',
  area: 'right',
  icon: QI.ai,
  mount(el, app) {
    el.classList.add('ai-root');
    const headMeta = h('span', { class: 'ai-head-meta muted' });
    const headTitle = h('span', { class: 'ai-head-title', text: 'Chart assistant' });
    const brokerBtn = h('button', {
      type: 'button',
      class: 'icon-btn ai-broker-btn',
      title: 'Link broker account',
      'aria-label': 'Link broker account',
      onclick: () => app.openRight?.('brokers'),
    });
    brokerBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 10.5l3-3"/><path d="M6.2 12.8l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l2.2-2.2a2.6 2.6 0 0 1 3.7 0"/><path d="M11.8 5.2l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-2.2 2.2a2.6 2.6 0 0 1-3.7 0"/></svg>';
    const closeBtn = h('button', {
      type: 'button',
      class: 'icon-btn ai-close-btn',
      title: 'Close',
      'aria-label': 'Close Chart assistant',
      onclick: () => app.openRight?.(null),
    });
    closeBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9"/></svg>';
    const head = h(
      'div',
      { class: 'ai-head' },
      h('div', { class: 'ai-head-left' }, headTitle, headMeta),
      h('div', { class: 'ai-head-actions' }, brokerBtn, closeBtn),
    );
    const q = h('input', {
      class: 'input ai-q',
      placeholder: 'Ask AI: "overall setup?", "SMC + SMT + news?"',
      onkeydown: (e) => { if (e.key === 'Enter') askAi(); },
    });
    const out = h('div', { class: 'ai-out' });

    const sysChips = [
      ['full', 'Full System', () => runFullScan(false)],
      ['smc', 'SMC / ICT', () => runKeys(['smc'], 'SMC / ICT')],
      ['ifvg', 'IFVG / BPR', () => runKeys(['ifvg'], 'IFVG, BPR & Breakers')],
      ['ind', 'BB / MACD / ATR', () => runKeys(['indicators'], 'Bollinger, MACD & ATR')],
      ['riskmath', 'Risk / Kelly', () => runKeys(['riskmath'], 'ATR Sizing & Risk Math')],
      ['fa', 'Deep FA (Tickertape)', () => runKeys(['fundamentals'], 'Fundamental Analysis (Tickertape)')],
      ['smt', 'SMT Div', () => runKeys(['smt'], 'SMT Divergence')],
      ['news', 'FF News', () => runKeys(['news'], 'Forex Factory & News')],
    ];
    const chips = h('div', { class: 'ai-chips' }, [
      ...sysChips.map(([, label, fn]) => h('button', { class: 'chip ai-chip', text: label, onclick: fn })),
      ...Object.entries(ANALYZERS).map(([k, a]) => h('button', { class: 'chip ai-chip', text: a.label, onclick: () => runKeys([k], a.label) })),
    ]);

    const actionBar = h('div', { class: 'ai-actions' }, [
      h('button', { class: 'btn primary sm', text: 'Scan + Draw Solid', title: 'Only show solid setup & max 5 clean levels', onclick: () => runFullScan(true) }),
      h('button', { class: 'btn sm', text: 'Draw Solid', title: 'Clean chart: 1 Sup, 1 Res, 1 Best Zone & Plan', onclick: () => drawSolidLevels() }),
      h('button', { class: 'btn sm', text: 'Clear', title: 'Remove AI-drawn lines & zones', onclick: () => clearAiDrawings() }),
    ]);

    const dsStatus = h('div', { class: 'muted', style: 'font-size:11px;padding:2px 2px', text: 'Agent Data: loading…' });
    const learnBox = h('div', { class: 'ai-learn' });
    let learnedSummary = null;

    function renderLearnBox() {
      const s = learnedSummary;
      const runTrain = () => {
        const c = cell(), b = barsOf(c);
        if (!b || b.close.length < 120) {
          app.toast?.(`Need >=120 loaded bars to train (got ${b?.close?.length || 0}).`, 'warn');
          return;
        }
        const r = trainOnBars(c.ins?.key || c.ins?.symbol || 'ASSET', c.tf, b);
        if (!r.ok) { app.toast?.(r.reason, 'warn'); return; }
        app.toast?.(`Trained on ${c.ins?.display || c.ins?.symbol} (${c.tf}): ${r.stats.lastRun.wrPct}% WR (${r.stats.lastRun.wins}W/${r.stats.lastRun.losses}L)`, 'ok');
        refreshDsStatus();
      };

      const body = s?.hasData
        ? [
          h('div', { class: 'ai-learn-kpis' }, [
            h('div', { class: 'ai-learn-kpi' }, h('small', { text: 'Win Rate' }), h('b', { class: s.wrPct >= 40 ? 'up' : 'down', text: `${s.wrPct}%` })),
            h('div', { class: 'ai-learn-kpi' }, h('small', { text: 'W / L' }), h('b', { text: `${s.wins}/${s.losses}` })),
            h('div', { class: 'ai-learn-kpi' }, h('small', { text: 'Exp (1:2R)' }), h('b', { class: s.expectancyR >= 0 ? 'up' : 'down', text: `${s.expectancyR >= 0 ? '+' : ''}${s.expectancyR}R` })),
          ]),
          s.bestFeature ? h('div', { class: 'muted', style: 'font-size:11px', text: `Best: ${s.bestFeature.name} (${s.bestFeature.wrPct}%, n=${s.bestFeature.total})${s.worstFeature ? ` · Weak: ${s.worstFeature.name} (${s.worstFeature.wrPct}%)` : ''}` }) : null,
          h('div', { class: 'muted', style: 'font-size:10.5px', text: `Walk-forward no-lookahead (${s.runs} run${s.runs === 1 ? '' : 's'}) · feeds live Gemini AI confidence.` }),
        ].filter(Boolean)
        : [h('div', { class: 'muted', style: 'font-size:11px', text: 'Replay saved OHLCV bars (no lookahead, 1:2 R:R) to learn real win-rates per feature & calibrate Gemini AI.' })];

      learnBox.replaceChildren(
        h('div', { class: 'ai-learn-top' },
          h('b', { text: 'Self-Learning Edge' }),
          h('button', { class: 'btn sm primary', style: 'margin-top:0;height:26px;font-size:11px;padding:0 10px', text: 'Train On History', onclick: runTrain }),
        ),
        ...body,
      );
    }

    async function refreshDsStatus() {
      const [st, ls] = await Promise.all([
        getTrainingStats(),
        getCombinedLearningSummary().catch(() => null),
      ]);
      learnedSummary = ls;
      dsStatus.textContent = `Saved Agent Data: ${st.bars} bars · ${st.verdicts} scans · ${st.aiQa} AI Q&A${st.labeled ? ` · ${st.wins}W/${st.losses}L labeled` : ''}`;
      renderLearnBox();
    }

    const toolsDrawer = h('details', { class: 'ai-details' }, [
      h('summary', { text: 'More Tools (SMC · Self-Learning · Risk · Data)' }),
      h('div', { class: 'ai-details-body' }, [
        learnBox,
        h('div', { class: 'ai-actions' }, [
          h('button', { class: 'btn sm', text: 'Show All 19 Zones', title: 'Draw every OB/FVG/IFVG/BPR/Breaker/Trendline', onclick: () => drawFullSystem() }),
          h('button', { class: 'btn sm', text: 'Quant Only', title: 'Local rule-based math only', onclick: () => ask() }),
          h('button', { class: 'btn sm', text: 'Export Dataset', title: 'Download saved bars, labeled scans & AI Q&A as JSONL', onclick: async () => {
            try {
              const r = await exportTrainingJsonl();
              app.toast?.(`Exported ${r.lines} records (${r.bars} bars, ${r.verdicts} scans, ${r.qas} AI Q&A)`, 'ok');
            } catch (e) {
              app.toast?.(`Export failed: ${e?.message || e}`, 'warn');
            }
          } }),
        ]),
        dsStatus,
        chips,
      ]),
    ]);
    renderLearnBox();
    refreshDsStatus();

    const modeTabs = h('div', { class: 'mb-tabs' }, [
      h('button', { class: 'mb-tab on', text: 'Quick Solid', onclick: () => setMode('solid') }),
      h('button', { class: 'mb-tab', text: 'Brain (MTF Funnel)', onclick: () => setMode('brain') }),
    ]);

    let activeMode = 'solid';
    let lastBrain = null;
    function setMode(m) {
      activeMode = m;
      const kids = [...modeTabs.children];
      kids[0].classList.toggle('on', m === 'solid');
      kids[1].classList.toggle('on', m === 'brain');
      if (m === 'brain') runBrainScan();
      else runFullScan(false);
    }

    const wlWatchBox = h('details', { class: 'ai-details' });
    let wlBusy = false;
    let wlLastScanAt = null;
    let wlNextScanAt = Date.now() + 3 * 60 * 1000;

    async function scanAiWatchlist(showToast = false) {
      if (wlBusy) return;
      const list = getAiWatchlist();
      if (!list.length) { renderAiWatchlist(); return; }
      wlBusy = true;
      renderAiWatchlist();
      let alertsFired = 0;
      const macro = await fetchMacroIntel().catch(() => ({ events: [], news: [] }));

      for (const item of list) {
        try {
          const htfTf = getHtfForTf(item.tf);
          const [rCur, rD] = await Promise.all([
            app.api.get(`/api/history?key=${encodeURIComponent(item.key)}&tf=${encodeURIComponent(item.tf)}`),
            !htfTf
              ? Promise.resolve(null)
              : app.api.get(`/api/history?key=${encodeURIComponent(item.key)}&tf=${encodeURIComponent(htfTf)}`).catch(() => null),
          ]);
          if (!rCur?.bars?.length || rCur.bars.length < 30) continue;
          const bars = rowsToBars(rCur.bars);
          const htfBars = rD?.bars?.length >= 25 ? rowsToBars(rD.bars) : null;
          const corr = correlatedPairFor({ key: item.key, symbol: item.display });
          const corrBars = corr
            ? await app.api.get(`/api/history?key=${encodeURIComponent(corr.key)}&tf=${encodeURIComponent(item.tf)}`).then((x) => (x?.bars?.length ? rowsToBars(x.bars) : null)).catch(() => null)
            : null;
          const curSet = new Set(relevantCurrencies({ key: item.key, symbol: item.display }));
          const relEvents = (macro.events || []).filter((e) => !e.country || curSet.has(e.country) || /high/i.test(e.impact)).slice(0, 8);

          const res = await runDeepRuleScan({
            ins: { key: item.key, symbol: item.display, display: item.display },
            tf: item.tf,
            bars,
            htfBars,
            smtBars: corrBars,
            smtLabel: corr?.label || '',
            events: relEvents,
            news: (macro.news || []).slice(0, 6),
            persist: true,
          });
          const { record, delta } = res;
          const prevAct = item.lastAction || 'WAIT';
          const currAct = record.action;

          if ((currAct === 'BUY' || currAct === 'SELL') && currAct !== prevAct) {
            notifyConfluenceSetup({
              symbol: item.key, label: item.display, tf: item.tf,
              action: currAct, score: record.score,
              why: `${record.tradeType} · SMC ${record.checklistPassed}/${record.checklistTotal} · HTF ${record.htfBias} · News ${record.newsRisk}`,
            });
            alertsFired++;
          } else if (delta.status === 'UPGRADED') {
            notifyConfluenceSetup({
              symbol: item.key, label: item.display, tf: item.tf,
              action: 'UPGRADED', score: record.score, dedupeTag: `${record.score}`,
              why: delta.summary,
            });
            alertsFired++;
          } else if (delta.status === 'INVALIDATED') {
            notifyConfluenceSetup({
              symbol: item.key, label: item.display, tf: item.tf,
              action: 'INVALIDATED', score: record.score, dedupeTag: prevAct,
              why: delta.summary,
            });
            alertsFired++;
          }

          item.lastAction = currAct;
          item.lastScore = record.score;
          item.lastChecklist = `${record.checklistPassed}/${record.checklistTotal}`;
          item.lastTradeType = record.tradeType;
          item.lastNewsRisk = record.newsRisk;
          item.lastHtf = record.htfBias;
          item.lastDelta = delta.badge;
          item.lastDeltaStatus = delta.status;
          item.checkedAt = new Date().toISOString();
        } catch {}
      }
      saveAiWatchlist(list);
      wlBusy = false;
      wlLastScanAt = new Date();
      wlNextScanAt = Date.now() + 3 * 60 * 1000;
      renderAiWatchlist();
      if (showToast) app.toast?.(alertsFired ? `${alertsFired} deep alert(s) triggered!` : `Deep-scanned ${list.length} watched asset(s) (all rules checked)`, 'ok');
    }

    function renderAiWatchlist() {
      const list = getAiWatchlist();
      const rows = list.map((it) => {
        const dCls = it.lastDeltaStatus === 'UPGRADED' || it.lastDeltaStatus === 'STILL_VALID' ? 'up' : it.lastDeltaStatus === 'INVALIDATED' || it.lastDeltaStatus === 'DEGRADED' ? 'down' : 'muted';
        return h('div', { class: 'ai-wl-item' },
          h('div', { class: 'ai-chk-row', style: 'border:0;padding:0' },
            h('button', {
              class: 'ai-link',
              style: 'background:none;border:0;padding:0;cursor:pointer;text-align:left;font-weight:700;color:var(--text)',
              text: `${it.display} (${it.tf})`,
              onclick: () => app.openSymbol?.(it.key, it.tf),
            }),
            h('span', { class: 'row', style: 'gap:6px' },
              h('span', { class: it.lastAction === 'BUY' ? 'up' : it.lastAction === 'SELL' ? 'down' : 'muted', style: 'font-weight:700;font-size:10.5px', text: `${it.lastAction || 'WAIT'} ${it.lastScore ?? ''}` }),
              h('button', {
                class: 'icon-btn',
                style: 'width:18px;height:18px;font-size:12px',
                text: '×',
                title: 'Remove from AI Watchlist',
                onclick: () => { toggleAiWatch(it); renderAiWatchlist(); },
              }),
            ),
          ),
          h('div', { class: 'ai-wl-meta muted' },
            h('span', { text: `SMC ${it.lastChecklist || '—'} · HTF ${it.lastHtf || '—'} · News ${it.lastNewsRisk || '—'}` }),
            it.lastDelta ? h('span', { class: dCls, style: 'font-weight:600', text: it.lastDelta }) : null,
          ),
          it.lastTradeType ? h('div', { class: 'muted', style: 'font-size:9.5px', text: it.lastTradeType }) : null,
        );
      });
      const lastTxt = wlLastScanAt ? `Last: ${wlLastScanAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : 'Not scanned yet';
      wlWatchBox.replaceChildren(
        h('summary', { text: `AI Deep Watchlist (${list.length}) ${wlBusy ? '· Scanning…' : ''}` }),
        h('div', { class: 'ai-details-body' },
          h('div', { class: 'muted', style: 'font-size:10px;line-height:1.35', text: 'Scan Now checks ALL rules: 9-Step SMC, HTF Bias, EMA/RSI, BB/MACD, SMT, News Risk, Fundamentals, Trade Type & Risk vs Last Scan. Auto-runs every 3 min while open.' }),
          h('div', { class: 'row', style: 'gap:6px;margin:2px 0;justify-content:space-between' },
            h('button', { class: 'btn sm primary', disabled: wlBusy, text: wlBusy ? 'Scanning…' : 'Scan Now (All Rules)', onclick: () => scanAiWatchlist(true) }),
            h('span', { class: 'muted', style: 'font-size:10px', text: lastTxt }),
          ),
          rows.length ? rows : h('div', { class: 'muted', style: 'font-size:11px', text: 'Click "+ Watch Trade" on any verdict card to monitor all rules & get mobile alerts.' }),
        ),
      );
    }
    renderAiWatchlist();
    const wlTimer = setInterval(() => {
      if (!document.hidden) scanAiWatchlist(false).catch(() => {});
    }, 3 * 60 * 1000);

    el.append(
      head,
      modeTabs,
      h('div', { class: 'row ai-ask' },
        q,
        h('button', { class: 'btn primary sm', text: 'Ask AI', onclick: () => askAi() }),
      ),
      actionBar,
      out,
      wlWatchBox,
      toolsDrawer,
      h('div', { class: 'ai-note muted', text: 'Solid + MTF Brain: har TF alg report + EMA/RSI verify + Sentiment/SMT/News -> 1 Final Conclusion.' }),
    );

    let lastSnapshot = null;
    const cell = () => app.active();
    const barsOf = (c) => (c?.feed?.bars?.time?.length ? toF64Bars(c.feed.bars) : null);
    const goto = (t) => app.active()?.chart?.goToTime?.(t);

    function renderHead() {
      const c = cell();
      const n = c?.feed?.bars?.time?.length || 0;
      headMeta.textContent = c ? `${c.ins?.display || c.ins?.symbol || ''} · ${c.tf} · ${n} bars` : 'No active chart';
    }

    function section(title, calculated, interpretation, extra) {
      return h('div', { class: 'card ai-card' },
        h('div', { class: 'ai-title', text: title }),
        h('div', { class: 'ai-sub', text: 'Calculated' }),
        h('ul', { class: 'ai-list' }, calculated.map((x) => h('li', {}, x))),
        interpretation ? [h('div', { class: 'ai-sub', text: 'Interpretation (probabilistic, not advice)' }), h('div', { class: 'ai-interp', text: interpretation })] : null,
        extra || null);
    }
    const na = (title, why) => h('div', { class: 'card ai-card' }, h('div', { class: 'ai-title', text: title }), h('div', { class: 'muted', text: `Not available: ${why}` }));
    const timeLink = (t, label) => h('a', { class: 'ai-link', href: '#', text: label || fmt.dt(t), onclick: (e) => { e.preventDefault(); goto(t); } });

    // ---------- drawing helpers (all AI drawings use id prefix 'ai_' so Clear AI keeps user drawings safe)
    function getStore() {
      const c = cell();
      const store = c?.chart?.drawings?.store || c?.drawings?.store;
      if (!store) { app.toast?.('Drawings are not available on this chart', 'warn'); return null; }
      return { c, store };
    }

    function clearAiDrawings(silent = false) {
      const ctx = getStore();
      if (!ctx) return 0;
      const { c, store } = ctx;
      const sym = c.ins.key;
      const toRemove = store.list.filter((d) => d.symbol === sym && String(d.id || '').startsWith('ai'));
      for (const d of toRemove) store.remove(d.id);
      if (toRemove.length) {
        c.drawings?.emit?.('commit');
        c.chart?.invalidate?.();
      }
      if (!silent) app.toast?.(`Cleared ${toRemove.length} AI drawing(s)`, 'ok');
      return toRemove.length;
    }

    function addAi(store, sym, tool, pts, style) {
      store.add({
        id: 'ai_sys_' + Math.random().toString(36).slice(2, 9),
        tool,
        symbol: sym,
        pts,
        style: { locked: false, ...style },
        locked: false,
        hidden: false,
      });
    }

    function drawLines(lines) {
      const ctx = getStore();
      if (!ctx) return;
      const { c, store } = ctx;
      for (const l of lines) {
        addAi(store, c.ins.key, 'trend', l.pts.map((p) => ({ t: p.t, p: p.p })), {
          color: l.kind === 'support' ? '#089981' : '#f23645',
          width: 1.5,
          dash: 'solid',
          extendR: true,
        });
      }
      c.drawings?.emit?.('commit');
      c.chart?.invalidate?.();
      app.toast?.(`${lines.length} trendline(s) drawn`, 'ok');
    }

    // ---------- clean SOLID chart drawing (max 5-6 high-signal items, zero clutter)
    async function drawSolidLevels(snapArg = null) {
      const ctx = getStore();
      if (!ctx) return;
      const { c, store } = ctx;
      const b = barsOf(c);
      if (!b) return app.toast?.('No chart bars loaded', 'warn');

      const snap = snapArg || await collectFullSnapshot(c, b);
      const v = snap.verdict;
      clearAiDrawings(true);

      const sym = c.ins.key;
      const lastT = b.time[b.time.length - 1];
      let drawn = 0;

      // 1. Single nearest Support + single nearest Resistance
      if (v.nearSup) {
        addAi(store, sym, 'hline', [{ t: lastT, p: v.nearSup.level }], { color: '#089981', width: 1.5, dash: 'dashed' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.nearSup.level }], { text: `SUP ${fmt.px(v.nearSup.level)}`, color: '#089981', fontSize: 10 });
        drawn++;
      }
      if (v.nearRes) {
        addAi(store, sym, 'hline', [{ t: lastT, p: v.nearRes.level }], { color: '#f23645', width: 1.5, dash: 'dashed' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.nearRes.level }], { text: `RES ${fmt.px(v.nearRes.level)}`, color: '#f23645', fontSize: 10 });
        drawn++;
      }

      // 2. ONE Best Solid Zone (OB / IFVG / BPR / FVG)
      if (v.bestZone) {
        const col = v.bestZone.type === 'bull' ? '#089981' : v.bestZone.type === 'bear' ? '#f23645' : '#06b6d4';
        addAi(store, sym, 'rect', [{ t: v.bestZone.time, p: v.bestZone.top }, { t: lastT, p: v.bestZone.bot }], {
          color: col, fill: col, fillOpacity: 0.14, width: 1.2, extendR: true,
        });
        addAi(store, sym, 'text', [{ t: v.bestZone.time, p: v.bestZone.top }], { text: v.bestZone.label, color: col, fontSize: 10 });
        drawn++;
      }

      // 3. Unswept IDM trap line (only if active)
      if (v.keyIdm) {
        addAi(store, sym, 'hray', [{ t: v.keyIdm.time, p: v.keyIdm.level }], { color: '#eab308', width: 1, dash: 'dotted' });
        addAi(store, sym, 'text', [{ t: v.keyIdm.time, p: v.keyIdm.level }], { text: 'IDM Trap', color: '#eab308', fontSize: 10 });
        drawn++;
      }

      // 4. ALWAYS draw Entry / SL / TP1 / TP2 Trade Plan (solid when LIVE, dashed when CONDITIONAL!)
      if (v.plan) {
        const isCond = v.plan.status === 'CONDITIONAL';
        const pTag = isCond ? 'PLAN ' : '';
        addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.entry }], { color: isCond ? '#38bdf8' : '#2962ff', width: 1.5, dash: isCond ? 'dashed' : 'solid' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.plan.entry }], { text: `${pTag}${v.plan.side} @ ${fmt.px(v.plan.entry)}`, color: isCond ? '#38bdf8' : '#2962ff', fontSize: 10 });
        addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.sl }], { color: '#ef4444', width: 1.5, dash: isCond ? 'dashed' : 'solid' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.plan.sl }], { text: `SL ${fmt.px(v.plan.sl)}`, color: '#ef4444', fontSize: 10 });
        addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.tp1 }], { color: '#22c55e', width: 1.5, dash: isCond ? 'dashed' : 'solid' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.plan.tp1 }], { text: `TP1 ${fmt.px(v.plan.tp1)}`, color: '#22c55e', fontSize: 10 });
        if (v.plan.tp2) {
          addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.tp2 }], { color: '#10b981', width: 1, dash: 'dotted' });
          addAi(store, sym, 'text', [{ t: lastT, p: v.plan.tp2 }], { text: `TP2 ${fmt.px(v.plan.tp2)}`, color: '#10b981', fontSize: 10 });
        }
        drawn += v.plan.tp2 ? 4 : 3;
      }

      c.drawings?.emit?.('commit');
      c.chart?.invalidate?.();
      app.toast?.(`Drew ${drawn} clean solid level(s) (${v.action})`, 'ok');
    }

    async function drawFullSystem(snapArg = null) {
      const ctx = getStore();
      if (!ctx) return;
      const { c, store } = ctx;
      const b = barsOf(c);
      if (!b) return app.toast?.('No chart bars loaded', 'warn');

      const snap = snapArg || await collectFullSnapshot(c, b);
      clearAiDrawings(true);

      const sym = c.ins.key;
      const lastT = b.time[b.time.length - 1];
      let drawn = 0;

      // 1. Top S/R horizontal lines (max 4 nearest levels)
      const nearSr = (snap.sr?.levels || [])
        .slice()
        .sort((a, z) => Math.abs(a.distancePct) - Math.abs(z.distancePct))
        .slice(0, 4);
      for (const lv of nearSr) {
        const isSup = lv.type === 'support';
        addAi(store, sym, 'hline', [{ t: lastT, p: lv.level }], {
          color: isSup ? '#089981' : '#f23645',
          width: 1,
          dash: 'dashed',
        });
        drawn++;
      }

      // 2. Active Order Blocks (shaded demand/supply rectangles extended right)
      for (const ob of (snap.ob?.active || []).slice(0, 3)) {
        const col = ob.type === 'bull' ? '#089981' : '#f23645';
        addAi(store, sym, 'rect', [{ t: ob.time, p: ob.top }, { t: lastT, p: ob.bot }], {
          color: col,
          fill: col,
          fillOpacity: 0.14,
          width: 1,
          extendR: true,
        });
        addAi(store, sym, 'text', [{ t: ob.time, p: ob.type === 'bull' ? ob.bot : ob.top }], {
          text: ob.type === 'bull' ? 'Bull OB' : 'Bear OB',
          color: col,
          fontSize: 10,
        });
        drawn++;
      }

      // 3. Active Fair Value Gaps (FVG rectangles)
      for (const g of (snap.fvg?.active || []).slice(0, 2)) {
        const col = g.type === 'bull' ? '#2962ff' : '#f59e0b';
        addAi(store, sym, 'rect', [{ t: g.startTime, p: g.top }, { t: lastT, p: g.bot }], {
          color: col,
          fill: col,
          fillOpacity: 0.11,
          width: 1,
          dash: 'dotted',
          extendR: true,
        });
        addAi(store, sym, 'text', [{ t: g.startTime, p: g.mid }], {
          text: g.type === 'bull' ? 'Bull FVG' : 'Bear FVG',
          color: col,
          fontSize: 10,
        });
        drawn++;
      }

      // 3b. Inverse Fair Value Gaps (IFVG — candle-close flipped FVG, violet)
      for (const ig of (snap.ifvgData?.ifvgs || []).slice(0, 2)) {
        const col = '#a855f7';
        addAi(store, sym, 'rect', [{ t: ig.flipTime || ig.startTime, p: ig.top }, { t: lastT, p: ig.bot }], {
          color: col,
          fill: col,
          fillOpacity: 0.13,
          width: 1,
          dash: 'dashed',
          extendR: true,
        });
        addAi(store, sym, 'text', [{ t: ig.flipTime || ig.startTime, p: ig.mid }], {
          text: ig.label,
          color: col,
          fontSize: 10,
        });
        drawn++;
      }

      // 3c. Balanced Price Range (BPR — cyan) & Breaker Blocks (orange)
      for (const bp of (snap.ifvgData?.bprs || []).slice(0, 1)) {
        addAi(store, sym, 'rect', [{ t: bp.startTime, p: bp.top }, { t: lastT, p: bp.bot }], {
          color: '#06b6d4',
          fill: '#06b6d4',
          fillOpacity: 0.14,
          width: 1,
          extendR: true,
        });
        addAi(store, sym, 'text', [{ t: bp.startTime, p: bp.mid }], { text: 'BPR', color: '#06b6d4', fontSize: 10 });
        drawn++;
      }
      for (const bk of (snap.brkData?.blocks || []).slice(0, 2)) {
        addAi(store, sym, 'rect', [{ t: bk.breakTime || bk.time, p: bk.top }, { t: lastT, p: bk.bot }], {
          color: '#f97316',
          fill: '#f97316',
          fillOpacity: 0.12,
          width: 1,
          dash: 'dashed',
          extendR: true,
        });
        addAi(store, sym, 'text', [{ t: bk.breakTime || bk.time, p: bk.mid }], { text: bk.label, color: '#f97316', fontSize: 10 });
        drawn++;
      }

      // 3d. Inducement (IDM) dotted level
      for (const idm of (snap.idms || []).slice(0, 1)) {
        addAi(store, sym, 'hray', [{ t: idm.time, p: idm.level }], { color: '#eab308', width: 1, dash: 'dotted' });
        addAi(store, sym, 'text', [{ t: idm.time, p: idm.level }], { text: idm.swept ? 'IDM ✓' : 'IDM', color: '#eab308', fontSize: 10 });
        drawn++;
      }

      // 4. Equilibrium 50% line
      if (snap.rng?.available) {
        addAi(store, sym, 'hline', [{ t: lastT, p: snap.rng.eq }], {
          color: '#a855f7',
          width: 1,
          dash: 'dotted',
        });
        drawn++;
      }

      // 5. Trendlines (top 2)
      for (const tl of (snap.tls?.lines || []).slice(0, 2)) {
        addAi(store, sym, 'trend', tl.pts.map((p) => ({ t: p.t, p: p.p })), {
          color: tl.kind === 'support' ? '#1fbf8f' : '#f0485b',
          width: 1.5,
          dash: 'solid',
          extendR: true,
        });
        drawn++;
      }

      // 6. Chart pattern neckline
      const pat0 = snap.pat?.patterns?.[0];
      if (pat0?.neckline) {
        addAi(store, sym, 'hray', [{ t: b.time[pat0.p1?.i ?? Math.max(0, b.time.length - 30)], p: pat0.neckline }], {
          color: '#38bdf8',
          width: 1.5,
          dash: 'dashed',
        });
        drawn++;
      }

      // 7. Rule-based Trade Setup rays (SL / TP1 / TP2)
      if (snap.conf?.setup) {
        const s = snap.conf.setup;
        addAi(store, sym, 'hray', [{ t: lastT, p: s.sl }], { color: '#ef4444', width: 1.5, dash: 'dashed' });
        addAi(store, sym, 'text', [{ t: lastT, p: s.sl }], { text: `SL ${fmt.px(s.sl)}`, color: '#ef4444', fontSize: 10 });
        addAi(store, sym, 'hray', [{ t: lastT, p: s.tp1 }], { color: '#22c55e', width: 1.5, dash: 'dashed' });
        addAi(store, sym, 'text', [{ t: lastT, p: s.tp1 }], { text: `TP1 ${fmt.px(s.tp1)}`, color: '#22c55e', fontSize: 10 });
        drawn++;
      }

      c.drawings?.emit?.('commit');
      c.chart?.invalidate?.();
      app.toast?.(`Drew ${drawn} AI levels/SMC zones on chart`, 'ok');
    }

    // ---------- data snapshot across all 6 pillars
    async function collectFullSnapshot(c, b) {
      const price = b.close[b.close.length - 1];
      const evalB = sliceClosedBars(b);
      const tr = trend(evalB);
      const sr = supportResistance(evalB);
      const div = divergences(evalB).slice(0, 4);
      const bo = breakouts(evalB, { length: 20, volLength: 20, scan: 10 });
      const ms = marketStructure(evalB);
      const pat = chartPatterns(evalB);
      const tls = trendlines(evalB);
      const fvg = fairValueGaps(evalB);
      const ob = orderBlocks(evalB);
      const liq = liquiditySweeps(evalB);
      const rng = dealingRange(evalB);
      const ifvgData = inverseFvgAndBpr(evalB);
      const brkData = breakerBlocks(evalB);
      const idms = inducementPoints(evalB, ob.active || []);
      const candle = candlestickTrigger(evalB);
      const indSig = indicatorSignals(evalB);
      const kz = sessionKillzone(c.ins);

      // Correlated pair SMT divergence + aligned HTF (1H for 5m/15m, 1D for 1H/4H, 1W for 1D) + live macro news in parallel
      const corr = correlatedPairFor(c.ins);
      const htfTf = getHtfForTf(c.tf);
      const [corrRes, macro, dRes] = await Promise.all([
        corr
          ? app.api.get(`/api/history?key=${encodeURIComponent(corr.key)}&tf=${encodeURIComponent(c.tf)}`)
            .then((r) => (r?.bars?.length ? smtDivergence(evalB, sliceClosedBars(rowsToBars(r.bars)), corr.label) : { available: false, reason: `${corr.label} data unavailable`, signals: [] }))
            .catch(() => ({ available: false, reason: `${corr.label} feed offline`, signals: [] }))
          : Promise.resolve({ available: false, reason: 'No correlated SMT pair mapped', signals: [] }),
        fetchMacroIntel(),
        !htfTf
          ? Promise.resolve(null)
          : app.api.get(`/api/history?key=${encodeURIComponent(c.ins.key)}&tf=${encodeURIComponent(htfTf)}`).catch(() => null),
      ]);

      const curSet = new Set(relevantCurrencies(c.ins));
      const nowMsEv = Date.now();
      const relEvents = (macro.events || [])
        .filter((e) => (!e.country || curSet.has(String(e.country).toUpperCase())) && Number.isFinite(e?.timeMs) && e.timeMs >= nowMsEv - 30 * 60_000)
        .sort((a, bEv) => (Number(a.timeMs) || Infinity) - (Number(bEv.timeMs) || Infinity))
        .slice(0, 8);
      const news = (macro.news || []).slice(0, 6);
      const htfBarsRaw = dRes?.bars?.length >= 25 ? rowsToBars(dRes.bars) : null;
      const evalHtfBars = htfBarsRaw ? sliceClosedBars(htfBarsRaw) : null;
      const fundamentals = computeFundamentalsFromBars(evalHtfBars || evalB);
      if (fundamentals?.available && !evalHtfBars && c.tf !== '1D') fundamentals.isIntradayApprox = true;

      const th = getAlignedThresholds({}, c.tf);
      const conf = computeConfluence({
        price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt: corrRes, events: relEvents,
      });
      const wantSideChk = conf?.setup?.side || (conf.score >= 52 ? 'LONG' : conf.score <= 48 ? 'SHORT' : null);
      const checklist = dipprofitChecklist({
        price, atr: indSig?.atrPlan?.atr || 0, side: wantSideChk,
        tr, rng, liq, ms, fvg, ob, ifvgData, brkData, idms, candle, conf,
      });
      const verdict = solidVerdict({
        price, tr, sr, bo, ms, pat, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, smt: corrRes, kz, checklist, conf,
        minScoreBuy: th.minScoreBuy, maxScoreSell: th.maxScoreSell, minChecklist: th.minChecklist,
      });

      const symKey = c.ins?.key || c.ins?.symbol || c.ins?.display;
      const tradeType = classifyTradeType({ ins: c.ins, tf: c.tf, price, tr, bo, ms, pat, liq, ob, fvg, ifvgData, brkData, indSig, verdict });
      const enrichedPlan = enrichTradePlan({ ins: c.ins, tf: c.tf, indSig, verdict });
      // Cross-check MTF Brain + Sentiment (SINGLE SOURCE OF TRUTH across Chart AI, Demo, Worker, and MT5 Hub!)
      const curReport = analyzeSingleTf(c.tf, evalB);
      const htfReport = evalHtfBars && htfTf ? analyzeSingleTf(htfTf, evalHtfBars) : null;
      const sentiment = computeMarketSentiment({ tfReports: [curReport, htfReport].filter((r) => r?.available), news, smt: corrRes });
      const pSide = enrichedPlan?.side || (conf.score >= 50 ? 'LONG' : 'SHORT');
      const mtfAlign = checkMtfAlignment({ side: pSide, curReport, htfReport, sentiment, smt: corrRes });
      const checklistMap = {};
      for (const s of checklist?.steps || []) checklistMap[s.label] = !!s.ok;
      const prevRec = getLastAnalysis(symKey, c.tf);
      const currRec = {
        symbol: symKey,
        display: c.ins?.display || c.ins?.symbol || symKey,
        tf: c.tf,
        price,
        action: verdict.action,
        score: conf.score,
        tradeType,
        checklistPassed: checklist?.passed ?? 0,
        checklistTotal: checklist?.total ?? 9,
        checklistMap,
        newsRisk: conf.newsRisk || 'LOW',
        regime: fundamentals?.available ? fundamentals.regime : '—',
        plan: enrichedPlan,
      };
      const delta = compareWithPrevious(prevRec, currRec);
      saveAnalysisSnapshot(currRec);

      const snap = { ins: c.ins, tf: c.tf, barsCount: b.close.length, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, kz, checklist, smt: corrRes, events: relEvents, news, conf, verdict, fundamentals, tradeType, enrichedPlan, mtfAlign, delta };
      lastSnapshot = snap;
      if (enrichedPlan && c?.ins?.key) {
        app.setAiChartPlan?.({
          kind: 'ai',
          symbol: c.ins.key,
          display: c.ins.display || c.ins.symbol || c.ins.key,
          tf: c.tf,
          side: enrichedPlan.side,
          entry: enrichedPlan.entry,
          sl: enrichedPlan.sl,
          tp1: enrichedPlan.tp1,
          tp2: enrichedPlan.tp2,
          score: conf?.score,
          checklistPassed: checklist?.passed,
          checklistTotal: checklist?.total ?? 9,
          statusLabel: verdict?.action === 'BUY' || verdict?.action === 'SELL' ? `AI ${verdict.action}` : 'AI WAIT',
        });
      }
      // Non-blocking auto-save for personal AI agent training + WIN/LOSS outcome labeling
      const lastBarT = b.time[b.time.length - 1];
      Promise.allSettled([
        saveBars(symKey, c.tf, b, 0),
        evaluateOutcomes(symKey, c.tf, b),
        saveVerdict(snap, lastBarT),
      ]).then(() => refreshDsStatus()).catch(() => {});
      return snap;
    }

    function renderConfluenceCard(snap) {
      const { conf, rng, fvg, ob, liq, smt, events, ifvgData, brkData, idms, candle, kz, checklist, verdict } = snap;
      const vCls = verdict.action === 'BUY' ? 'buy' : verdict.action === 'SELL' ? 'sell' : 'wait';

      const detailBody = h('div', { class: 'ai-details-body' }, [
        kz ? h('div', { class: `ai-kz ${kz.active ? '' : 'off'}`, text: `● ${kz.name} — ${kz.note}` }) : null,
        h('div', { class: 'ai-pillars' }, conf.pillars.map((p) => h('div', { class: `ai-pillar ${p.bias}` },
          h('b', { text: p.name }),
          h('span', { text: p.note }),
        ))),
        h('div', { class: 'ai-list', style: 'padding-left:0;list-style:none;font-size:11px;margin-top:4px' }, [
          rng?.available ? h('div', { text: `Range: ${rng.zone} (${rng.pct.toFixed(0)}%) · EQ 50%: ${fmt.px(rng.eq)}` }) : null,
          h('div', { text: `SMC: ${ob.active.length} OB · ${fvg.active.length} FVG · ${ifvgData?.ifvgs?.length || 0} IFVG · ${ifvgData?.bprs?.length || 0} BPR · ${brkData?.blocks?.length || 0} Breaker · ${idms?.length || 0} IDM` }),
          h('div', { text: `Trigger: ${candle?.signal || 'None'} · Sweep: ${liq.sweeps.length} · ${smt.signals?.length ? smt.signals[0].label : (smt.available ? 'No SMT div' : smt.reason)}` }),
          snap.indSig?.available ? h('div', { text: `BB: ${snap.indSig.bb ? (snap.indSig.bb.squeeze ? `SQUEEZE (${snap.indSig.bb.bwPercentile}p)` : snap.indSig.bb.bandWalk !== 'none' ? `Walk-${snap.indSig.bb.bandWalk}` : `${snap.indSig.bb.pctB.toFixed(0)}%B`) : 'n/a'} · MACD: ${snap.indSig.macd ? `${snap.indSig.macd.histMomentum.replace('_', ' ')}${snap.indSig.macd.cross !== 'none' ? ` (${snap.indSig.macd.cross.toUpperCase()} X)` : ''}` : 'n/a'} · ATR14: ${fmt.px(snap.indSig.atrPlan.atr)}` }) : null,
        ]),
        checklist
          ? h('div', { class: 'ai-chk' }, [
            h('div', { class: 'ai-sub', text: `9-Step SMC Checklist (${checklist.passed}/${checklist.total})` }),
            ...checklist.steps.map((s) => h('div', { class: `ai-chk-row ${s.ok ? 'ok' : ''}` },
              h('span', {}, h('b', { text: `${s.ok ? '✓' : '○'} ` }), s.label),
              h('span', { class: 'st', text: s.val }),
            )),
          ])
          : null,
        h('div', { class: 'row', style: 'gap:6px;margin-top:6px;flex-wrap:wrap' }, [
          h('button', { class: 'btn sm', text: 'Draw All 19 Zones', onclick: () => drawFullSystem(snap) }),
        ]),
      ]);

      return h('div', { class: `card ai-card ai-verdict ${vCls}` },
        h('div', { class: 'ai-verdict-top' },
          h('span', { class: `ai-verdict-pill ${vCls}`, text: verdict.headline }),
          h('span', { class: 'ai-score-mini', text: `${conf.score}/100` }),
        ),
        // Visual 0-100 Gauge Graphic (Bear <- Neutral -> Bull)
        h('div', { class: 'ai-gauge' },
          h('div', { class: 'ai-gauge-track' }, h('div', { class: 'ai-gauge-pin', style: `left:${Math.max(4, Math.min(96, conf.score))}%` })),
          h('div', { class: 'ai-gauge-lbls' }, h('span', { text: '0 Bear' }), h('span', { text: '50 Wait' }), h('span', { text: '100 Bull' })),
        ),
        h('div', { class: 'muted', style: 'font-size:11.5px;margin-bottom:4px', text: `${snap.ins?.display || snap.ins?.symbol} · ${snap.tf} — ${verdict.sub}` }),
        snap.tradeType ? h('div', { class: 'ai-ttype', text: `Trade Type: ${snap.tradeType}` }) : null,
        snap.delta ? (() => {
          const d = snap.delta;
          const dc = d.status === 'UPGRADED' || d.status === 'STILL_VALID' || d.status === 'IMPROVING' ? 'ok' : d.status === 'INVALIDATED' || d.status === 'DEGRADED' ? 'bad' : '';
          return h('div', { class: `ai-delta ${dc}` },
            h('div', { class: 'row', style: 'justify-content:space-between;gap:6px' },
              h('b', { text: d.badge }),
              d.hasPrev ? h('span', { class: 'muted', style: 'font-size:10px', text: `Δscore ${d.scoreDelta >= 0 ? '+' : ''}${d.scoreDelta} · ΔSMC ${d.checklistDelta >= 0 ? '+' : ''}${d.checklistDelta}` }) : null,
            ),
            h('div', { style: 'font-size:10.5px;margin-top:2px', text: d.summary }),
            d.newlyPassed?.length ? h('div', { class: 'up', style: 'font-size:10px;margin-top:2px', text: `✓ Newly passed: ${d.newlyPassed.join(', ')}` }) : null,
            d.newlyBroken?.length ? h('div', { class: 'down', style: 'font-size:10px;margin-top:2px', text: `✗ Newly broke: ${d.newlyBroken.join(', ')}` }) : null,
            d.prevAiReply ? h('div', { class: 'muted', style: 'font-size:10px;margin-top:3px;border-top:1px dashed var(--border);padding-top:3px', text: `Last AI said: "${d.prevAiReply.slice(0, 140)}${d.prevAiReply.length > 140 ? '…' : ''}"` }) : null,
          );
        })() : null,
        snap.fundamentals?.available ? h('div', { class: 'ai-fund muted', text: `Fund/Regime: ${snap.fundamentals.regime} · 52W ${snap.fundamentals.rangePos52.toFixed(0)}% · Vol ${snap.fundamentals.volRatio.toFixed(1)}x · AnnVol ${snap.fundamentals.annVolPct.toFixed(0)}%${snap.fundamentals.r1m != null ? ` · 1M ${snap.fundamentals.r1m >= 0 ? '+' : ''}${snap.fundamentals.r1m.toFixed(1)}%` : ''}` }) : null,
        snap.mtfAlign ? h('div', {
          class: snap.mtfAlign.aligned ? 'ai-learn-pill' : 'ai-trap',
          style: 'margin-top:4px',
          text: snap.mtfAlign.aligned
            ? `✓ Account-Aligned (Worker/Demo Match): HTF ${snap.mtfAlign.htfPa} · PA/EMA+RSI ${snap.mtfAlign.curMatch} · Sent ${snap.mtfAlign.sentimentScore}/100`
            : `⚠ Worker/Demo Gate Conflict: ${snap.mtfAlign.conflicts.slice(0, 2).join(' · ')}`,
        }) : null,
        learnedSummary?.hasData ? h('div', { class: 'ai-learn-pill', text: `Learned Edge: ${learnedSummary.wrPct}% WR (${learnedSummary.wins}W/${learnedSummary.losses}L · ${learnedSummary.expectancyR >= 0 ? '+' : ''}${learnedSummary.expectancyR}R)${learnedSummary.bestFeature ? ` · Best: ${learnedSummary.bestFeature.name} ${learnedSummary.bestFeature.wrPct}%` : ''}` }) : null,

        // 1. KYU? (Top 3 crisp reasons why)
        h('div', { class: 'ai-sub', text: 'Kyu ho sakta hai? (Top Reasons)' }),
        h('ul', { class: 'ai-list ai-why' }, (verdict.reasons.length ? verdict.reasons : ['No strong directional edge right now.']).map((r) => h('li', { text: r }))),

        // 2. Always show exact Trade Plan (LIVE or CONDITIONAL pending trigger!)
        verdict.plan
          ? (() => {
            const isCond = verdict.plan.status === 'CONDITIONAL';
            const qsz = quickSizeSummary(snap.ins?.key || snap.ins?.symbol, verdict.plan);
            return [
              h('div', { class: 'ai-ttype', style: isCond ? 'border-color:color-mix(in srgb,var(--warn,#f59e0b) 55%,var(--border));color:var(--warn,#f59e0b)' : 'border-color:color-mix(in srgb,var(--up) 55%,var(--border));color:var(--up)', text: isCond ? `CONDITIONAL ${verdict.plan.side} PLAN (Wait Trigger)` : `LIVE ${verdict.plan.side} ENTRY READY` }),
              h('div', { class: 'ai-setup' }, [
                h('span', { class: 'muted', text: `${isCond ? 'Plan ' : ''}${verdict.plan.side} Entry` }),
                h('b', { text: fmt.px(verdict.plan.entry) }),
                h('span', { class: 'down', text: `SL: ${fmt.px(verdict.plan.sl)}` }),
                h('span', { class: 'up', text: `TP1: ${fmt.px(verdict.plan.tp1)}${snap.enrichedPlan?.tp2 ? ` · TP2: ${fmt.px(snap.enrichedPlan.tp2)}` : ''}` }),
                h('span', { text: `R:R 1:${verdict.plan.rr.toFixed(2)} (BE ${verdict.plan.beWr}%)${snap.enrichedPlan?.tp3 ? ` · TP3 ${fmt.px(snap.enrichedPlan.tp3)}` : ''}` }),
                qsz ? h('span', { class: qsz.res.levAnalysis?.safety === 'DANGER' ? 'down' : 'up', style: 'grid-column:1 / -1;font-size:10.5px', text: qsz.text }) : (verdict.plan.qty1Pct ? h('span', { class: 'muted', text: `1%/100k ≈ ${verdict.plan.qty1Pct} qty` }) : null),
              ]),
              verdict.plan.trigger ? h('div', { class: 'ai-waitbox', style: 'margin-top:4px' }, h('b', { text: 'Trigger: ' }), verdict.plan.trigger) : null,
              h('div', { class: 'ai-rrbar' },
                h('div', { class: 'ai-rrbar-track' },
                  h('div', { class: 'ai-rrbar-risk', style: `width:${Math.round(100 / (1 + verdict.plan.rr))}%` }),
                  h('div', { class: 'ai-rrbar-rew', style: `width:${Math.round((verdict.plan.rr * 100) / (1 + verdict.plan.rr))}%` }),
                ),
                h('div', { class: 'ai-rrbar-lbls' },
                  h('span', { class: 'down', text: `Risk 1` }),
                  h('span', { text: `BE ${verdict.plan.beWr}%` }),
                  h('span', { class: 'up', text: `Reward ${verdict.plan.rr.toFixed(2)}` }),
                ),
              ),
            ];
          })()
          : h('div', { class: 'ai-waitbox' },
            h('b', { text: 'Kya Wait Karein? ' }),
            verdict.waitFor,
          ),

        // 3. Trap / Blocker warning (1 concise block, skip repeating blockers[0] already shown in sub)
        (verdict.action === 'WAIT' && verdict.blockers.length > 1)
          ? h('div', { class: 'ai-trap', text: `⚠ Hold reasons: ${verdict.blockers.slice(1, 3).join(' · ')}` })
          : verdict.trap
            ? h('div', { class: 'ai-trap', text: `⚠ Watch trap: ${verdict.trap}` })
            : null,
        conf.newsRisk === 'HIGH'
          ? h('div', { class: 'ai-trap', text: `⚠ News Risk HIGH: ${events.find((e) => /high/i.test(e.impact))?.title || 'Event soon'}` })
          : null,

        h('div', { class: 'row', style: 'gap:6px;margin-top:8px;flex-wrap:wrap' }, [
          h('button', { class: 'btn primary sm', style: 'margin-top:0', text: 'Why? (Ask AI)', onclick: () => askAi('Short, clear Hinglish verdict: BUY, SELL ya WAIT? Sirf Top 3 solid reasons (kyu ho sakta hai), 1 trap warning, aur exact entry/SL/TP ya wait trigger batao. Confusion mat karo.') }),
          h('button', { class: 'btn sm', style: 'margin-top:0', text: 'Draw Solid', onclick: () => drawSolidLevels(snap) }),
          h('button', {
            class: 'btn sm',
            style: 'margin-top:0',
            text: 'Calc Size',
            title: 'Open multi-asset Position Size & Safe Leverage calculator',
            onclick: () => app.openCalculator?.({
              key: snap.ins?.key || snap.ins?.symbol,
              side: verdict.plan?.side || (conf.score >= 50 ? 'LONG' : 'SHORT'),
              entry: verdict.plan?.entry || snap.price,
              sl: verdict.plan?.sl || (snap.indSig?.atrPlan ? (conf.score >= 50 ? snap.price - snap.indSig.atrPlan.atr * 1.5 : snap.price + snap.indSig.atrPlan.atr * 1.5) : 0),
              tp1: verdict.plan?.tp1 || (snap.indSig?.atrPlan ? (conf.score >= 50 ? snap.price + snap.indSig.atrPlan.atr * 3 : snap.price - snap.indSig.atrPlan.atr * 3) : 0),
            }),
          }),
          h('button', {
            class: `btn sm${isAiWatched(snap.ins?.key || snap.ins?.symbol, snap.tf) ? ' primary' : ''}`,
            style: 'margin-top:0',
            text: isAiWatched(snap.ins?.key || snap.ins?.symbol, snap.tf) ? '✓ Watching' : '+ Watch Trade',
            onclick: (ev) => {
              const nowW = toggleAiWatch({ key: snap.ins?.key || snap.ins?.symbol, display: snap.ins?.display || snap.ins?.symbol, tf: snap.tf, action: verdict.action, score: conf.score });
              ev.currentTarget.textContent = nowW ? '✓ Watching' : '+ Watch Trade';
              ev.currentTarget.classList.toggle('primary', nowW);
              renderAiWatchlist();
            },
          }),
        ]),

        h('details', { class: 'ai-details inner' }, [
          h('summary', { text: 'See Detailed Proof (Pillars · Checklist · SMC)' }),
          detailBody,
        ]),
      );
    }

    function renderNewsCard(events, news, curList) {
      const evEls = events.slice(0, 6).map((e) => {
        const imp = /high/i.test(e.impact) ? 'high' : /med/i.test(e.impact) ? 'medium' : 'low';
        return h('div', { class: 'ai-ev' },
          h('span', { class: `ai-dot ${imp}` }),
          h('div', {},
            h('div', {}, h('b', { text: `[${e.country || 'GLB'}] ` }), e.title),
            h('div', { class: 'muted', style: 'font-size:10.5px', text: `${fmtIstTime(e.timeMs)} IST · ${String(e.impact).toUpperCase()}${e.forecast ? ` · Fcst ${e.forecast}` : ''}${e.previous ? ` · Prev ${e.previous}` : ''}` }),
          ),
        );
      });
      const newsEls = news.slice(0, 4).map((n) => h('div', { class: 'ai-ev' },
        h('span', { class: 'ai-dot' }),
        n.url
          ? h('a', { class: 'ai-link', href: n.url, target: '_blank', rel: 'noopener noreferrer', text: n.title })
          : h('span', { text: n.title }),
      ));
      return h('div', { class: 'card ai-card' },
        h('div', { class: 'ai-title', text: `Forex Factory Calendar & News (${curList.join(', ')})` }),
        evEls.length ? evEls : h('div', { class: 'muted', text: 'No upcoming economic events fetched.' }),
        newsEls.length ? [h('div', { class: 'ai-sub', text: 'Live Market Headlines' }), ...newsEls] : null,
      );
    }

    function renderBrainFunnel(brain) {
      const cCls = brain.conclusion.action === 'BUY' ? 'buy' : brain.conclusion.action === 'SELL' ? 'sell' : 'wait';
      const brList = Object.values(brain.branches);

      const step1 = h('div', { class: 'mb-step' },
        h('div', { class: 'mb-sh', text: '1 · Independent TF Reports (PA / SMC)' }),
        h('div', { class: 'muted mb-note', text: brain.whyDiff }),
        h('div', { class: 'mb-scroll' },
          h('table', { class: 'mb-tbl' },
            h('thead', {}, h('tr', {}, ['TF', 'Role', 'PA/SMC', 'Score', 'Key Why'].map((t) => h('th', { text: t })))),
            h('tbody', {}, brain.tfReports.map((r) => r.available
              ? h('tr', {},
                h('td', {}, h('b', { text: r.tf })),
                h('td', { class: 'muted', text: r.role }),
                h('td', { class: r.pa.bias === 'bull' ? 'up' : r.pa.bias === 'bear' ? 'down' : 'muted', text: r.pa.label }),
                h('td', { text: `${r.pa.score}` }),
                h('td', { class: 'mb-why-cell', text: r.pa.why }),
              )
              : h('tr', {}, h('td', {}, h('b', { text: r.tf })), h('td', { colspan: 4, class: 'muted', text: r.reason })),
            )),
          ),
        ),
      );

      const step2 = h('div', { class: 'mb-step' },
        h('div', { class: 'mb-sh', text: '2 · Separate EMA + RSI Verification (Per TF)' }),
        h('div', { class: 'mb-scroll' },
          h('table', { class: 'mb-tbl' },
            h('thead', {}, h('tr', {}, ['TF', 'EMA+RSI', 'RSI', 'Div', 'vs PA'].map((t) => h('th', { text: t })))),
            h('tbody', {}, brain.tfReports.map((r) => r.available
              ? h('tr', {},
                h('td', {}, h('b', { text: r.tf })),
                h('td', { class: r.emaRsi.bias === 'bull' ? 'up' : r.emaRsi.bias === 'bear' ? 'down' : 'muted', text: `${r.emaRsi.label} (${r.emaRsi.score})` }),
                h('td', { text: Number.isFinite(r.emaRsi.rsi) ? `${r.emaRsi.rsi.toFixed(0)} ${r.emaRsi.rsiZone}` : 'n/a' }),
                h('td', { class: 'muted', text: r.emaRsi.div ? String(r.emaRsi.div).replace('regular', 'reg') : '-' }),
                h('td', { class: r.matchStatus === 'MATCH' ? 'up' : r.matchStatus === 'CONFLICT' ? 'down' : 'warn', text: r.matchStatus === 'MATCH' ? '✓ Match' : r.matchStatus === 'CONFLICT' ? '✗ Split' : '~ Mix' }),
              )
              : h('tr', {}, h('td', {}, h('b', { text: r.tf })), h('td', { colspan: 4, class: 'muted', text: 'n/a' })),
            )),
          ),
        ),
      );

      const step3 = h('div', { class: 'mb-step' },
        h('div', { class: 'mb-sh', text: '3 · Parallel Brain Branches (Visual Chart)' }),
        h('div', { class: 'mb-grid' }, brList.map((br) => h('div', { class: `mb-br ${br.bias}` },
          h('b', { text: br.name }),
          h('span', { class: 'mb-br-v', text: `${br.label} · ${br.score}` }),
          h('small', { class: 'muted', text: br.note }),
        ))),
        h('div', { class: 'mb-hbars' }, brList.filter((b) => b.name !== 'Macro / Finance').map((br) => {
          const d = Math.max(-50, Math.min(50, br.score - 50));
          const left = d >= 0 ? 50 : 50 + d;
          const width = Math.max(2, Math.abs(d));
          const cls = d > 6 ? 'bull' : d < -6 ? 'bear' : 'neutral';
          return h('div', { class: 'mb-hbar' },
            h('span', { class: 'muted', text: br.name.replace(' Divergence', '').replace(' (MTF)', '') }),
            h('div', { class: 'mb-hbar-track' },
              h('div', { class: 'mb-hbar-mid' }),
              h('div', { class: `mb-hbar-fill ${cls}`, style: `left:${left}%;width:${width}%` }),
            ),
            h('b', { style: 'text-align:right;font-variant-numeric:tabular-nums', text: `${br.score}` }),
          );
        })),
        h('div', { class: 'muted mb-note', style: 'margin-top:4px', text: `Sentiment breakdown: ${brain.sentiment.tfBreadth} · Watchlist: ${brain.sentiment.wlBreadth} · News: ${brain.sentiment.newsTone}` }),
      );

      const step4 = h('div', { class: 'mb-step mb-gate' },
        h('div', { class: 'mb-sh', text: `4 · Cross-Check Gate (${brain.crossCheck.agreementPct}% align)` }),
        h('div', { class: 'mb-gate-row' },
          h('span', { text: `PA/SMC vs EMA+RSI: ` }),
          h('b', { class: brain.crossCheck.paVsEmaRsi === 'MATCH' ? 'up' : brain.crossCheck.paVsEmaRsi === 'CONFLICT' ? 'down' : 'warn', text: brain.crossCheck.paVsEmaRsi }),
          h('span', { text: ' · HTF vs LTF: ' }),
          h('b', { class: brain.crossCheck.htfVsLtf === 'MATCH' ? 'up' : brain.crossCheck.htfVsLtf === 'CONFLICT' ? 'down' : 'warn', text: brain.crossCheck.htfVsLtf }),
        ),
        brain.crossCheck.conflicts.length
          ? h('ul', { class: 'ai-list ai-why', style: 'margin-top:4px;color:var(--warn)' }, brain.crossCheck.conflicts.map((x) => h('li', { text: x })))
          : h('div', { class: 'up', style: 'font-size:11px;margin-top:3px', text: '✓ Zero major conflicts across branches.' }),
      );

      const step5 = h('div', { class: `card ai-card ai-verdict ${cCls}` },
        h('div', { class: 'ai-verdict-top' },
          h('span', { class: `ai-verdict-pill ${cCls}`, text: `FINAL: ${brain.conclusion.headline}` }),
          h('span', { class: 'ai-score-mini', text: `${brain.conclusion.finalScore}/100` }),
        ),
        h('div', { class: 'ai-sub', text: 'Top-Down Conclusion (3 Reasons)' }),
        h('ul', { class: 'ai-list ai-why' }, brain.conclusion.topReasons.map((r) => h('li', { text: r }))),
        brain.conclusion.plan
          ? (() => {
            const qsz = quickSizeSummary(brain.ins?.key || brain.ins?.symbol, brain.conclusion.plan);
            return h('div', { class: 'ai-setup' }, [
              h('span', { class: 'muted', text: `${brain.conclusion.plan.side} Entry` }),
              h('b', { text: fmt.px(brain.conclusion.plan.entry) }),
              h('span', { class: 'down', text: `SL: ${fmt.px(brain.conclusion.plan.sl)}` }),
              h('span', { class: 'up', text: `TP1: ${fmt.px(brain.conclusion.plan.tp1)}` }),
              h('span', { text: `R:R 1:${brain.conclusion.plan.rr.toFixed(2)} (BE ${brain.conclusion.plan.beWr}%)` }),
              qsz ? h('span', { class: qsz.res.levAnalysis?.safety === 'DANGER' ? 'down' : 'up', style: 'grid-column:1 / -1;font-size:10.5px', text: qsz.text }) : null,
            ]);
          })()
          : h('div', { class: 'ai-waitbox' }, h('b', { text: 'Action: ' }), brain.conclusion.waitFor || 'WAIT for confirmation.'),
        h('div', { class: 'row', style: 'gap:6px;margin-top:8px;flex-wrap:wrap' }, [
          h('button', { class: 'btn primary sm', style: 'margin-top:0', text: 'Ask AI (Funnel Verdict)', onclick: () => askAi('Use the full Multi-TF PA/SMC + EMA/RSI + SMT + Sentiment + News Brain Funnel reports above. Cross-check conflicts and give ONE crystal-clear Hinglish final decision (BUY/SELL/WAIT), top 3 reasons, 1 trap, and exact action.') }),
          h('button', { class: 'btn sm', style: 'margin-top:0', text: 'Draw Solid', onclick: () => drawSolidLevels(lastSnapshot) }),
          h('button', {
            class: 'btn sm',
            style: 'margin-top:0',
            text: 'Calc Size',
            title: 'Open multi-asset Position Size & Safe Leverage calculator',
            onclick: () => app.openCalculator?.({
              key: brain.ins?.key || brain.ins?.symbol,
              side: brain.conclusion.plan?.side || (brain.conclusion.finalScore >= 50 ? 'LONG' : 'SHORT'),
              entry: brain.conclusion.plan?.entry || lastSnapshot?.price || 0,
              sl: brain.conclusion.plan?.sl || 0,
              tp1: brain.conclusion.plan?.tp1 || 0,
            }),
          }),
          h('button', {
            class: `btn sm${isAiWatched(brain.ins?.key || brain.ins?.symbol, '1D') ? ' primary' : ''}`,
            style: 'margin-top:0',
            text: isAiWatched(brain.ins?.key || brain.ins?.symbol, '1D') ? '✓ Watching' : '+ Watch Trade',
            onclick: (ev) => {
              const nowW = toggleAiWatch({ key: brain.ins?.key || brain.ins?.symbol, display: brain.ins?.display || brain.ins?.symbol, tf: '1D', action: brain.conclusion.action, score: brain.conclusion.finalScore });
              ev.currentTarget.textContent = nowW ? '✓ Watching' : '+ Watch Trade';
              ev.currentTarget.classList.toggle('primary', nowW);
              renderAiWatchlist();
            },
          }),
        ]),
      );

      return h('div', { class: 'mb-flow' },
        step1, h('div', { class: 'mb-arrow', text: '▼' }),
        step2, h('div', { class: 'mb-arrow', text: '▼' }),
        step3, h('div', { class: 'mb-arrow', text: '▼' }),
        step4, h('div', { class: 'mb-arrow', text: '▼' }),
        step5,
      );
    }

    function formatBrainContext(brain) {
      if (!brain) return '';
      const tfLines = brain.tfReports.map((r) => r.available
        ? `- ${r.tf} (${r.role}): PA/SMC=${r.pa.label}(${r.pa.score}) [${r.pa.why}] | EMA+RSI=${r.emaRsi.label}(${r.emaRsi.score}) RSI=${Number.isFinite(r.emaRsi.rsi) ? r.emaRsi.rsi.toFixed(1) : 'n/a'}(${r.emaRsi.rsiZone})${r.emaRsi.div ? ' ' + r.emaRsi.div : ''} | vsPA=${r.matchStatus}`
        : `- ${r.tf}: unavailable (${r.reason})`).join('\n');
      const brLines = Object.values(brain.branches).map((br) => `- ${br.name}: ${br.label} (${br.score}) — ${br.note}`).join('\n');
      return [
        `MULTI-TIMEFRAME FUNNEL BRAIN (SCALE: 0=Max Bearish, 50=Neutral, 100=Max Bullish):`,
        `TF REPORTS (independent):\n${tfLines}`,
        `PARALLEL BRANCHES:\n${brLines}`,
        `CROSS-CHECK: PA/SMC vs EMA+RSI = ${brain.crossCheck.paVsEmaRsi} | HTF vs LTF = ${brain.crossCheck.htfVsLtf} | Agreement = ${brain.crossCheck.agreementPct}% | Conflicts = ${brain.crossCheck.conflicts.join('; ') || 'None'}`,
        `BRAIN FINAL CONCLUSION: ${brain.conclusion.headline} (Score ${brain.conclusion.finalScore}/100)`,
      ].join('\n\n');
    }

    async function runBrainScan() {
      renderHead();
      const c = cell(), b = barsOf(c);
      if (!b) { put(out, na('Chart data', 'no bars are loaded on the active chart.')); return; }
      put(out, h('div', { class: 'card ai-card muted', text: 'Running Top-Down Brain Funnel: fetching 1W, 1D, 1H, 15m · EMA+RSI verify · SMT · Sentiment · News…' }));
      const baseSnap = await collectFullSnapshot(c, b);
      const wlKeys = app.watchlistKeys ? app.watchlistKeys().slice(0, 20) : [];
      const watchlistTicks = wlKeys.map((k) => app.live?.ticks?.get?.(k)).filter(Boolean);
      const brain = await runMtfBrain({
        ins: c.ins,
        currentTf: c.tf,
        currentBars: b,
        fetchBarsFn: async (tf) => {
          const r = await app.api.get(`/api/history?key=${encodeURIComponent(c.ins.key)}&tf=${encodeURIComponent(tf)}`);
          return r?.bars?.length ? rowsToBars(r.bars) : null;
        },
        smt: baseSnap.smt,
        events: baseSnap.events,
        news: baseSnap.news,
        watchlistTicks,
        baseSnap,
      });
      lastBrain = brain;
      put(out, renderBrainFunnel(brain));
      // Save MTF brain verdict into IndexedDB training store
      saveVerdict({
        ...baseSnap,
        tf: `BRAIN_${c.tf}`,
        verdict: {
          action: brain.conclusion.action,
          score: brain.conclusion.finalScore,
          reasons: brain.conclusion.topReasons,
          blockers: brain.conclusion.conflicts,
          trap: brain.conclusion.conflicts[0] || null,
          plan: brain.conclusion.plan,
        },
      }, b.time[b.time.length - 1]).then(() => refreshDsStatus()).catch(() => {});
    }

    function buildAiChartContext(snap, question = '') {
      const { ins, tf, barsCount, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt, events, news, conf } = snap;
      const playbookMods = retrievePlaybook(question, snap, 4);
      const playbookText = formatPlaybookContext(playbookMods);
      const learnedText = formatLearnedContext(learnedSummary);
      const brainText = activeMode === 'brain' && lastBrain && lastBrain.ins?.key === ins?.key ? formatBrainContext(lastBrain) : '';
      const b = barsOf(cell());
      const recentBars = [];
      if (b) {
        const start = Math.max(0, b.close.length - 20);
        for (let i = start; i < b.close.length; i++) {
          recentBars.push(`${fmt.dt(b.time[i])}: O=${fmt.px(b.open[i])} H=${fmt.px(b.high[i])} L=${fmt.px(b.low[i])} C=${fmt.px(b.close[i])} V=${b.volume[i] || 0}`);
        }
      }
      const wlKeys = app.watchlistKeys ? app.watchlistKeys().slice(0, 12) : [];
      const wlLines = wlKeys.map((k) => {
        const tk = app.live?.ticks?.get?.(k);
        return tk ? `${k}: LTP=${tk.ltp} (chg=${tk.chgp != null ? tk.chgp.toFixed(2) + '%' : 'n/a'})` : null;
      }).filter(Boolean);

      return [
        `ASSET: ${ins?.display || ins?.symbol || ins?.key} (${ins?.exch || ''}) | TF: ${tf} | Bars: ${barsCount} | Price: ${fmt.px(price)}`,
        `CONFLUENCE SCORE: ${conf.score}/100 (SCALE: 0=Max Bearish, 50=Neutral, 100=Max Bullish — so <=36 is STRONG BEARISH, >=64 is STRONG BULLISH!) | Overall Rule Bias: ${conf.bias} | News Risk: ${conf.newsRisk}`,
        snap.verdict ? `RULE SOLID VERDICT: ${snap.verdict.action} (${snap.verdict.headline}) | Trade Type: ${snap.tradeType || '—'} | Top Reasons: ${snap.verdict.reasons.join('; ')}${snap.verdict.blockers.length ? ` | Blockers: ${snap.verdict.blockers.join('; ')}` : ''}` : '',
        snap.fundamentals?.available ? `FUNDAMENTALS & VOLATILITY REGIME: ${snap.fundamentals.regime} | 52W Position=${snap.fundamentals.rangePos52.toFixed(0)}% (Lo=${fmt.px(snap.fundamentals.lo52)}, Hi=${fmt.px(snap.fundamentals.hi52)}) | VolRatio=${snap.fundamentals.volRatio.toFixed(2)}x | AnnVol=${snap.fundamentals.annVolPct.toFixed(1)}% | 1M=${snap.fundamentals.r1m?.toFixed(2) ?? 'n/a'}% | 3M=${snap.fundamentals.r3m?.toFixed(2) ?? 'n/a'}% | 1Y=${snap.fundamentals.r1y?.toFixed(2) ?? 'n/a'}%` : '',
        snap.enrichedPlan ? `RISK & EXECUTION PLAN: ${snap.enrichedPlan.side} Entry=${fmt.px(snap.enrichedPlan.entry)} SL=${fmt.px(snap.enrichedPlan.sl)} (${snap.enrichedPlan.slAtrMult.toFixed(2)}x ATR) TP1=${fmt.px(snap.enrichedPlan.tp1)} TP2=${fmt.px(snap.enrichedPlan.tp2)} TP3=${fmt.px(snap.enrichedPlan.tp3)} | Invalidation: ${snap.enrichedPlan.invalidation} | Sizing: ${snap.enrichedPlan.sizeText || 'calc manually'} | Safety=${snap.enrichedPlan.sizeSafety}` : '',
        snap.delta?.hasPrev ? `MEMORY / DELTA VS LAST ANALYSIS: Status=${snap.delta.status} (${snap.delta.badge}) | Score ${snap.delta.prevScore}->${conf.score} (${snap.delta.scoreDelta >= 0 ? '+' : ''}${snap.delta.scoreDelta}) | SMC ${snap.delta.prevChecklist}->${snap.checklist?.passed ?? 0}/${snap.checklist?.total ?? 9} | Price Move=${snap.delta.priceMovePct >= 0 ? '+' : ''}${snap.delta.priceMovePct.toFixed(2)}% | Newly Passed=[${snap.delta.newlyPassed.join(', ') || 'none'}] | Newly Broken=[${snap.delta.newlyBroken.join(', ') || 'none'}]${snap.delta.prevAiReply ? ` | PREVIOUS AI REPLY SUMMARY: "${snap.delta.prevAiReply}"` : ''}` : '',
        `PILLARS:\n${conf.pillars.map((p) => `- ${p.name}: ${p.note} (score ${p.score})`).join('\n')}`,
        conf.setup ? `RULE SETUP: ${conf.setup.side} Entry=${fmt.px(conf.setup.entry)} SL=${fmt.px(conf.setup.sl)} TP1=${fmt.px(conf.setup.tp1)} TP2=${fmt.px(conf.setup.tp2)} R:R=1:${conf.setup.rr.toFixed(2)}` : 'RULE SETUP: Neutral / Wait',
        tr?.available ? `TREND: ${tr.bias} (score ${tr.score}), EMA20=${fmt.px(tr.ema20)}, EMA50=${fmt.px(tr.ema50)}, EMA200=${Number.isFinite(tr.ema200) ? fmt.px(tr.ema200) : 'n/a'}, ADX14=${fmt.num(tr.adx, 1)} (${tr.strength})` : '',
        sr?.available && sr.levels?.length ? `S/R LEVELS: ${sr.levels.slice(0, 6).map((l) => `${l.type} ${fmt.px(l.level)} (${l.touches}t, ${fmt.pct(l.distancePct)})`).join(' | ')}${sr.poc ? ` | VP POC ${fmt.px(sr.poc.price)}` : ''}` : '',
        div?.length ? `RSI DIVERGENCE: ${div.map((d) => `${d.type} (${d.barsAgo}b ago)`).join('; ')}` : '',
        bo?.length ? `BREAKOUTS: ${bo.slice(0, 3).map((x) => `${x.dir} ${fmt.px(x.level)}`).join('; ')}` : '',
        `SMC STRUCTURE: ${ms.bias} | Events: ${ms.events.slice(-3).map((e) => `${e.kind} ${e.dir} ${fmt.px(e.level)}`).join(', ') || 'none'}`,
        snap.kz ? `SESSION / KILLZONE: ${snap.kz.name} (${snap.kz.active ? 'ACTIVE' : 'OFF'}) — ${snap.kz.note}` : '',
        snap.candle ? `CANDLESTICK TRIGGER: ${snap.candle.signal} (${snap.candle.bias})` : '',
        snap.indSig?.available ? `VOLATILITY & MOMENTUM: ${snap.indSig.bb ? `BB(20,2) bw=${snap.indSig.bb.bandwidthPct.toFixed(2)}% (${snap.indSig.bb.bwPercentile}th pct)${snap.indSig.bb.squeeze ? ' [SQUEEZE]' : ''} %B=${snap.indSig.bb.pctB.toFixed(0)} walk=${snap.indSig.bb.bandWalk}` : ''} | ${snap.indSig.macd ? `MACD hist=${snap.indSig.macd.hist.toFixed(3)} (${snap.indSig.macd.histMomentum}, ${snap.indSig.macd.zeroSide} zero, cross=${snap.indSig.macd.cross})` : ''} | ATR14=${fmt.px(snap.indSig.atrPlan.atr)} (${snap.indSig.atrPlan.atrPct.toFixed(2)}%) ChandelierLong=${fmt.px(snap.indSig.atrPlan.chandelierLong)} ChandelierShort=${fmt.px(snap.indSig.atrPlan.chandelierShort)} SL1.5xLong=${fmt.px(snap.indSig.atrPlan.slLong15)} SL2xLong=${fmt.px(snap.indSig.atrPlan.slLong20)}` : '',
        snap.checklist ? `DIPPROFIT 9-STEP CHECKLIST (${snap.checklist.passed}/${snap.checklist.total}): ${snap.checklist.steps.map((s) => `${s.ok ? '[PASS]' : '[MISS]'} ${s.label}: ${s.val}`).join(' | ')}` : '',
        brainText,
        playbookText,
        learnedText,
        ob?.active?.length ? `ACTIVE ORDER BLOCKS: ${ob.active.map((x) => `${x.type.toUpperCase()} OB ${fmt.px(x.bot)}-${fmt.px(x.top)}${x.tested ? ' (tested)' : ' (fresh)'}`).join(' | ')}` : '',
        fvg?.active?.length ? `ACTIVE FVGs: ${fvg.active.map((g) => `${g.type.toUpperCase()} FVG ${fmt.px(g.bot)}-${fmt.px(g.top)}`).join(' | ')}` : '',
        snap.ifvgData?.ifvgs?.length ? `INVERSE FVGs (IFVG - candle-close flipped): ${snap.ifvgData.ifvgs.map((g) => `${g.label} ${fmt.px(g.bot)}-${fmt.px(g.top)}${g.retested ? ' (retested)' : ' (fresh flip)'}`).join(' | ')}` : '',
        snap.ifvgData?.bprs?.length ? `BALANCED PRICE RANGE (BPR): ${snap.ifvgData.bprs.map((bp) => `${fmt.px(bp.bot)}-${fmt.px(bp.top)}`).join(' | ')}` : '',
        snap.ifvgData?.volImbalances?.length ? `VOLUME IMBALANCES: ${snap.ifvgData.volImbalances.map((v) => `${v.type.toUpperCase()} VI ${fmt.px(v.bot)}-${fmt.px(v.top)}`).join(' | ')}` : '',
        snap.brkData?.blocks?.length ? `BREAKER / MITIGATION BLOCKS: ${snap.brkData.blocks.map((bk) => `${bk.label} ${fmt.px(bk.bot)}-${fmt.px(bk.top)}`).join(' | ')}` : '',
        snap.idms?.length ? `INDUCEMENT (IDM): ${snap.idms.map((x) => `${x.label} @ ${fmt.px(x.level)} (${x.swept ? 'SWEPT' : 'NOT YET SWEPT'})`).join(' | ')}` : '',
        liq?.sweeps?.length ? `LIQUIDITY SWEEPS: ${liq.sweeps.map((s) => `${s.label} @ ${fmt.px(s.level)} (${s.barsAgo}b ago)`).join(' | ')}` : '',
        liq?.pools?.length ? `LIQUIDITY POOLS: ${liq.pools.map((p) => `${p.kind} ${fmt.px(p.level)}`).join(' | ')}` : '',
        rng?.available ? `DEALING RANGE: ${rng.zone} (${rng.pct.toFixed(0)}%) | High=${fmt.px(rng.high)} Low=${fmt.px(rng.low)} EQ50=${fmt.px(rng.eq)} OTE_Bull=${fmt.px(rng.oteBull.bot)}-${fmt.px(rng.oteBull.top)}` : '',
        `SMT DIVERGENCE: ${smt?.available ? (smt.signals?.length ? smt.signals.map((s) => `${s.label}: ${s.detail}`).join('; ') : `No divergence vs ${smt.corrLabel}`) : smt?.reason}`,
        pat?.patterns?.length ? `CHART PATTERNS (HowToTrade specs): ${pat.patterns.slice(0, 3).map((p) => `${p.type} [${p.family}/${p.bias}/${p.state}, conf=${p.confidence ?? '-'}%] (${p.status}${p.neckline ? `, neck ${fmt.px(p.neckline)}` : ''}${Number.isFinite(p.targetPrice) ? `, MM-TP ${fmt.px(p.targetPrice)}` : ''}${Number.isFinite(p.invalidationSl) ? `, SL ${fmt.px(p.invalidationSl)}` : ''})`).join('; ')}` : '',
        tls?.lines?.length ? `TRENDLINES: ${tls.lines.slice(0, 3).map((l) => `${l.kind} ${l.touches}t @ ${fmt.px(l.nowPrice)}`).join('; ')}` : '',
        events?.length ? `UPCOMING FOREX FACTORY / MACRO EVENTS:\n${events.slice(0, 6).map((e) => `- [${e.country}/${e.impact}] ${e.title} @ ${fmtIstTime(e.timeMs)} IST${e.forecast ? ` (Fcst ${e.forecast}, Prev ${e.previous})` : ''}`).join('\n')}` : '',
        news?.length ? `MARKET NEWS HEADLINES:\n${news.slice(0, 5).map((n) => `- ${n.title}`).join('\n')}` : '',
        wlLines.length ? `LIVE WATCHLIST:\n${wlLines.join('\n')}` : '',
        recentBars.length ? `LAST 20 CANDLES:\n${recentBars.join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
    }

    async function askStandaloneGemini(question, context) {
      let key = '';
      let adminTok = '';
      try { key = (localStorage.getItem('custom_gemini_api_key') || '').trim(); } catch (_) {}
      try { adminTok = (sessionStorage.getItem('investmant_autodemo_admin_token') || localStorage.getItem('investmant_autodemo_admin_token') || '').trim(); } catch (_) {}
      const prompt = `Decisive chart analysis (BUY / SELL / WAIT, Top 3 reasons, Risk/Trap, Exact Action). Simple Hinglish if asked in Hinglish, short bullets.\n\n${context}\n\nUser Question: ${question}`;
      const payload = { contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2 } };
      if (!key) {
        if (!adminTok) throw new Error('App (investstment.web.app) mein Google login karke Chart AI open karein, ya AI Demo unlock / Settings ➔ Gemini AI mein key add karein.');
        const pr = await fetch('https://investmant-autodemo-cron.prashantbagriya7877.workers.dev/api/ai/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminTok}` },
          signal: AbortSignal.timeout(22000),
          body: JSON.stringify(payload),
        });
        const pd = await pr.json().catch(() => null);
        if (pr.ok && pd?.ok && pd?.text) return pd.text;
        throw new Error(pd?.error || `Worker AI proxy failed (HTTP ${pr.status})`);
      }
      let lastErr = '';
      for (const m of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
        try {
          const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            signal: AbortSignal.timeout(15000),
            body: JSON.stringify(payload),
          });
          if (!r.ok) {
            const ej = await r.json().catch(() => null);
            lastErr = ej?.error?.message || `HTTP ${r.status}`;
            if (r.status === 401 || r.status === 403) break;
            continue;
          }
          const d = await r.json();
          const txt = (d?.candidates?.[0]?.content?.parts || []).filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
          if (txt) return txt;
        } catch (e) { lastErr = e?.message || String(e); }
      }
      throw new Error(`Gemini API failed: ${lastErr || 'empty response'}`);
    }

    function askParentAi(question, context) {
      if (!window.parent || window.parent === window) {
        return askStandaloneGemini(question, context);
      }
      return new Promise((resolve, reject) => {
        const requestId = 'ai_' + Math.random().toString(36).slice(2, 10);
        const timer = setTimeout(() => {
          window.removeEventListener('message', onMsg);
          reject(new Error('AI request timed out (22s). Dubara try karein ya Settings ➔ Gemini AI key check karein.'));
        }, 22000);
        function onMsg(ev) {
          if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
          const d = ev.data;
          if (!d || d.type !== 'INVESTMANT_AI_CHART_REPLY' || d.requestId !== requestId) return;
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          if (d.error) reject(new Error(d.error));
          else resolve(d.reply || '');
        }
        window.addEventListener('message', onMsg);
        window.parent.postMessage({ type: 'INVESTMANT_AI_CHART_ASK', requestId, question, context }, window.location.origin);
      });
    }

    async function runFullScan(autoDraw = true) {
      renderHead();
      const c = cell(), b = barsOf(c);
      if (!b) { put(out, na('Chart data', 'no bars are loaded on the active chart.')); return; }
      const load = h('div', { class: 'card ai-card muted', text: 'Scanning Trend, S/R, SMC, SMT, News & Building Trade Plan…' });
      put(out, load);
      const snap = await collectFullSnapshot(c, b);
      put(out, renderConfluenceCard(snap));
      if (autoDraw) await drawSolidLevels(snap);
    }

    async function askAi(presetQ = null) {
      renderHead();
      const text = (presetQ || q.value.trim() || 'Analyze this chart using S/R, Chart Patterns, SMC/ICT, SMT divergence, and Forex Factory news to give an overall trade view.');
      const c = cell(), b = barsOf(c);
      if (!b) { put(out, na('Chart data', 'no bars are loaded on the active chart.')); return; }
      const loadingCard = h('div', { class: 'card ai-card' },
        h('div', { class: 'ai-title', text: 'Deep 6-Pillar AI Analysis (Gemini)' }),
        h('div', { class: 'muted', text: `Collecting S/R, SMC, SMT, Patterns & Forex Factory News for ${c.ins?.display || c.ins?.symbol} (${c.tf})…` }),
      );
      let aiCard = null;
      put(out, h('div', { class: 'ai-asked muted', text: `Q: ${text}` }), loadingCard);
      try {
        const snap = await collectFullSnapshot(c, b);
        const scoreCard = activeMode === 'brain' && lastBrain && lastBrain.ins?.key === snap.ins?.key ? renderBrainFunnel(lastBrain) : renderConfluenceCard(snap);
        aiCard = h('div', { class: 'card ai-card' },
          h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }),
          h('div', { class: 'muted', text: 'Synthesizing all 6 pillars…' }),
        );
        put(out, h('div', { class: 'ai-asked muted', text: `Q: ${text}` }), scoreCard, aiCard);
        const aiCtx = buildAiChartContext(snap, text);
        const reply = await askParentAi(text, aiCtx);
        aiCard.replaceChildren(h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }), renderMarkdown(reply));
        saveLastAiReply(c.ins?.key || c.ins?.symbol || '', c.tf, reply, text);
        saveAiQa({
          symbol: c.ins?.key || c.ins?.symbol || '',
          tf: c.tf,
          question: text,
          verdictAction: snap.verdict?.action || '',
          score: snap.conf?.score ?? null,
          context: aiCtx,
          reply,
        }).then(() => refreshDsStatus()).catch(() => {});
      } catch (err) {
        const errCard = h('div', { class: 'card ai-card' },
          h('div', { class: 'ai-title', text: 'AI Reply Unavailable' }),
          h('div', { class: 'down', style: 'font-size:11.5px;line-height:1.45', text: err?.message || String(err) }),
          h('div', { class: 'ai-actions', style: 'margin-top:6px' },
            h('button', { class: 'btn sm primary', text: 'Retry AI', onclick: () => askAi(text) }),
          ),
        );
        if (aiCard?.isConnected) aiCard.replaceWith(errCard);
        else if (loadingCard.isConnected) loadingCard.replaceWith(errCard);
        else out.append(errCard);
      }
    }

    function ask() {
      const text = q.value.trim();
      if (!text) return;
      runKeys(routeQuestion(text), text);
    }

    async function runKeys(keys, label) {
      renderHead();
      const c = cell(), b = barsOf(c);
      put(out, h('div', { class: 'ai-asked muted', text: `Q: ${label} -> ${keys.map((k) => ANALYZERS[k]?.label || k).join(', ')}` }));
      if (!b) { out.append(na('Chart data', 'no bars are loaded on the active chart.')); return; }
      for (const k of keys) {
        try { out.append(await analyzers[k](c, b, label)); } catch (e) { out.append(na(ANALYZERS[k]?.label || k, e.message || String(e))); }
      }
    }

    // ---------------------------------------------------------------- individual analyzers -> DOM
    const analyzers = {
      indicators(c, b) {
        const s = indicatorSignals(b);
        const cd = candlestickTrigger(b);
        if (!s.available) return na('Indicators', s.reason);
        const list = [
          `Candlestick Trigger: ${cd.signal} (${cd.bias})`,
          s.bb ? `Bollinger Bands (20,2): ${fmt.px(s.bb.lower)} | Mid ${fmt.px(s.bb.mid)} | ${fmt.px(s.bb.upper)} · BW ${s.bb.bandwidthPct.toFixed(2)}% (${s.bb.bwPercentile}th pct) · ${s.bb.squeeze ? 'SQUEEZE ACTIVE' : s.bb.bandWalk !== 'none' ? `Band-Walk ${s.bb.bandWalk.toUpperCase()}` : `${s.bb.pctB.toFixed(0)}%B`}` : 'BB n/a',
          s.macd ? `MACD (12,26,9): ${s.macd.macd.toFixed(3)} / Sig ${s.macd.signal.toFixed(3)} / Hist ${s.macd.hist.toFixed(3)} · ${s.macd.histMomentum.replace('_', ' ')} (${s.macd.zeroSide} 0)${s.macd.cross !== 'none' ? ` · ${s.macd.cross.toUpperCase()} CROSS` : ''}` : 'MACD n/a',
          `ATR (14): ${fmt.px(s.atrPlan.atr)} (${s.atrPlan.atrPct.toFixed(2)}%)`,
          `Chandelier Exit (22, 3x ATR): Long ${fmt.px(s.atrPlan.chandelierLong)} · Short ${fmt.px(s.atrPlan.chandelierShort)}`,
        ];
        return section('Bollinger, MACD, ATR & Candle Trigger', list,
          'Band touch is NOT a reversal signal — price can walk the band. BB Squeeze signals volatility compression, not direction; wait for close outside band + MACD histogram & SMC alignment.');
      },
      riskmath(c, b) {
        const s = indicatorSignals(b);
        if (!s.available) return na('Risk Math', s.reason);
        const a = s.atrPlan;
        const list = [
          `1.5x ATR Stop (Intraday): Long SL ${fmt.px(a.slLong15)} · Short SL ${fmt.px(a.slShort15)} (1% risk per 100k ≈ ${a.qty1PctPer100k15} units)`,
          `2.0x ATR Stop (Swing): Long SL ${fmt.px(a.slLong20)} · Short SL ${fmt.px(a.slShort20)} (1% risk per 100k ≈ ${a.qty1PctPer100k20} units)`,
          `Chandelier Trailing Exit: Long ${fmt.px(a.chandelierLong)} · Short ${fmt.px(a.chandelierShort)}`,
          `Breakeven Win Rate: 1:1 = 50% · 1:1.5 = 40% · 1:2 = 33.3% · 1:3 = 25%`,
          `Half Kelly Cap: f* = (b*p - q)/b; use <= 0.5x f* (or cap at 1% equity/trade). Daily loss limit: 2%-3%.`,
          `Drawdown Recovery: -10% needs +11.1% · -25% needs +33.3% · -50% needs +100%`,
        ];
        return section('ATR Sizing, Breakeven WR & Half Kelly (Dipprofit PDF)', list,
          'Never place tight stops inside noise or force Full Kelly sizing. Anchor SL outside OB/IFVG + ATR buffer, then shrink quantity to hold risk constant.');
      },
      ifvg(c, b) {
        const ig = inverseFvgAndBpr(b), bk = breakerBlocks(b), idms = inducementPoints(b, orderBlocks(b).active || []);
        const list = [
          ...ig.ifvgs.map((x) => `${x.label} (close-flipped): ${fmt.px(x.bot)} - ${fmt.px(x.top)} · ${x.retested ? 'retested' : 'fresh flip'} (${x.flipAgo}b ago)`),
          ...ig.bprs.map((bp) => `BPR (overlapping FVGs): ${fmt.px(bp.bot)} - ${fmt.px(bp.top)}`),
          ...ig.volImbalances.map((v) => `Volume Imbalance (${v.type}): ${fmt.px(v.bot)} - ${fmt.px(v.top)}`),
          ...bk.blocks.map((x) => `${x.label}: ${fmt.px(x.bot)} - ${fmt.px(x.top)}`),
          ...idms.map((x) => `${x.label}: ${fmt.px(x.level)} (${x.swept ? 'SWEPT' : 'unswept'})`),
        ];
        const drawBtn = h('button', { class: 'btn sm', text: 'Draw IFVG/BPR/Breakers', onclick: () => drawFullSystem() });
        return section('IFVG, BPR, Breakers & Inducement (Dipprofit)', list.length ? list : ['No active IFVG, BPR, Breaker, or IDM found.'],
          'IFVG requires a full candle CLOSE through a prior FVG (never wick alone). Place stops strictly OUTSIDE the zone; watch unswept IDM traps before entering Order Blocks.', drawBtn);
      },
      smc(c, b) {
        const fvg = fairValueGaps(b), ob = orderBlocks(b), liq = liquiditySweeps(b), rng = dealingRange(b);
        const list = [
          rng.available ? `Dealing Range: ${rng.zone} (${rng.pct.toFixed(0)}%) · EQ 50%: ${fmt.px(rng.eq)} · Low ${fmt.px(rng.low)} / High ${fmt.px(rng.high)}` : 'Range n/a',
          ...ob.active.map((x) => `${x.type === 'bull' ? 'Bullish OB (Demand)' : 'Bearish OB (Supply)'}: ${fmt.px(x.bot)} - ${fmt.px(x.top)}${x.tested ? ' (tested)' : ' (fresh)'}`),
          ...fvg.active.map((g) => `${g.type === 'bull' ? 'Bullish FVG' : 'Bearish FVG'}: ${fmt.px(g.bot)} - ${fmt.px(g.top)}`),
          ...liq.sweeps.map((s) => `${s.label} @ ${fmt.px(s.level)} (${s.barsAgo}b ago)`),
          ...liq.pools.map((p) => `Pool ${p.kind} @ ${fmt.px(p.level)}`),
        ];
        const drawBtn = h('button', { class: 'btn sm', text: 'Draw SMC & S/R on chart', onclick: () => drawFullSystem() });
        return section('Smart Money Concepts (SMC / ICT)', list.length ? list : ['No active OB/FVG/sweeps found.'],
          'Discount (<45%) favors demand/long setups; Premium (>55%) favors supply/short setups. Unmitigated OBs and FVGs often act as reaction magnets.', drawBtn);
      },
      async smt(c, b) {
        const corr = correlatedPairFor(c.ins);
        if (!corr) return na('SMT Divergence', 'No correlated partner mapped for this symbol.');
        const r = await app.api.get(`/api/history?key=${encodeURIComponent(corr.key)}&tf=${encodeURIComponent(c.tf)}`);
        const res = smtDivergence(b, rowsToBars(r?.bars || []), corr.label);
        if (!res.available) return na('SMT Divergence', res.reason);
        return section(`SMT Divergence vs ${corr.label}`,
          res.signals.length ? res.signals.map((s) => `${s.label}: ${s.detail}`) : [`No swing divergence between ${c.ins.display || c.ins.symbol} and ${corr.label} on ${c.tf}.`],
          'SMT divergence highlights smart-money accumulation or distribution when two correlated instruments fail to confirm each other at a swing high/low.');
      },
      async news(c) {
        const macro = await fetchMacroIntel(true);
        const curList = relevantCurrencies(c.ins);
        const curSet = new Set(curList);
        const relEvents = macro.events.filter((e) => !e.country || curSet.has(e.country) || /high/i.test(e.impact));
        return renderNewsCard(relEvents, macro.news, curList);
      },
      async fundamentals(c, b) {
        const f = computeFundamentalsFromBars(b);
        const sym = `${c.ins?.key || ''} ${c.ins?.symbol || ''} ${c.ins?.exch || ''}`.toUpperCase();
        const isCrypto = /BINANCE|MUDREX|BTC|ETH|SOL|USDT|XRP|DOGE|BNB/.test(sym);
        const isFx = /MT5|FX|OANDA|XAU|XAG|GOLD|EUR|GBP|JPY|AUD|CAD|CHF/.test(sym);
        const liveItems = f.available ? [
          `Regime: ${f.regime} · 52W Position: ${f.rangePos52.toFixed(0)}% (${fmt.px(f.lo52)} – ${fmt.px(f.hi52)})`,
          `Volume vs 20D Avg: ${f.volRatio.toFixed(2)}x · Ann. Volatility: ${f.annVolPct.toFixed(1)}%`,
          `Returns: 1M ${f.r1m != null ? fmt.pct(f.r1m) : 'n/a'} · 3M ${f.r3m != null ? fmt.pct(f.r3m) : 'n/a'} · 6M ${f.r6m != null ? fmt.pct(f.r6m) : 'n/a'} · 1Y ${f.r1y != null ? fmt.pct(f.r1y) : 'n/a'}`,
        ] : [`Live chart regime: ${f.reason}`];

        const checklist = isCrypto
          ? [
            'Tokenomics: Market Cap vs FDV (check upcoming unlock dilution!) & Circulating supply %',
            'On-Chain & Revenue: Active addresses, TVL, protocol fees vs incentives',
            'Derivatives: Open Interest + Price matrix, Funding Rate crowding, Mark-Price Liq safety',
            'Macro & Flows: Spot ETF / stablecoin inflows, DXY & US rate expectations',
          ]
          : isFx
            ? [
              'Central Bank Rates: Policy rate differential (Fed / RBI / ECB / BoE / BoJ)',
              'Macro Releases: CPI / PCE / NFP / GDP surprise trend (watch Forex Factory Red-Folder)',
              'Safe-Haven & Yields: Real US Yields vs Gold (XAU) & DXY inverse correlation',
              'Positioning: Trade balance, geopolitics & rollover/swap carry cost',
            ]
            : [
              '1. Macro & Economy: GDP, Inflation, RBI/Fed rates & sector policy tailwinds',
              '2. Industry (Porter 5 Forces + PEST): Competition, moat, supplier/buyer power',
              '3. Qualitative: Business model, management integrity, Annual Report & Investor Deck',
              '4. Financial Statements (3-5Y): P&L growth, Balance Sheet solvency, OCF >= Net Profit',
              '5. Core Ratios: ROE (check debt trap!), ROCE, Debt/Equity, P/E vs peers, P/B',
              '6. Red Flags & SWOT: Promoter Pledging, falling FII/DII/promoter stake, auditor notes',
              '7. Intrinsic Value vs Price: Margin of safety BEFORE timing entry via SMC/EMA200',
            ];

        const askBtn = h('button', {
          class: 'btn primary sm',
          text: 'Ask AI Deep FA Report',
          onclick: () => askAi(`Run a full deep ${isCrypto ? 'Crypto Tokenomics + On-Chain + Macro' : isFx ? 'Forex/Gold Macro + Central-Bank + Yield' : 'Tickertape 7-Step Equity Fundamental'} analysis for ${c.ins?.display || c.ins?.symbol} using the live metrics, news, and chart plan above. Clearly flag which financial filing ratios need live exchange/Screener/Tickertape verification (never invent fake P/E or ROE numbers!).`),
        });
        return section(
          isCrypto ? 'Crypto Fundamental & Tokenomics Checklist' : isFx ? 'FX / Gold Macro Fundamental Checklist' : 'Equity Fundamental Scorecard (Tickertape 7-Step)',
          [...liveItems, ...checklist],
          'Note: Live price/52W/volume/returns come from market bars. Company filing ratios (P/E, ROE, ROCE, D/E, Promoter Pledging, OCF) require Screener/Tickertape filings or a paid fundamentals API — never rely on guessed ratios.',
          askBtn,
        );
      },
      trend(c, b) {
        const t = trend(b);
        if (!t.available) return na('Trend', t.reason);
        return section('Trend', [
          `Close ${fmt.px(t.close)}; EMA 20 ${fmt.px(t.ema20)}, EMA 50 ${fmt.px(t.ema50)}, EMA 200 ${Number.isFinite(t.ema200) ? fmt.px(t.ema200) : 'n/a (<200 bars)'}`,
          `EMA alignment: ${t.alignment}`,
          `ADX(14) ${fmt.num(t.adx, 1)} (${t.strength}); +DI ${fmt.num(t.plusDI, 1)}, -DI ${fmt.num(t.minusDI, 1)}`,
          `Confirmed swings (5/5): ${t.swingHighs}, ${t.swingLows}`,
        ], `Rule-based bias: ${t.bias} (score ${t.score}). Describes the last ${t.bars} bars only.`);
      },
      sr(c, b) {
        const r = supportResistance(b);
        if (!r.available) return na('Support and resistance', r.reason);
        const lv = r.levels.map((l) => h('span', {}, `${l.type} ${fmt.px(l.level)} · ${l.touches} touch${l.touches > 1 ? 'es' : ''} · ${fmt.pct(l.distancePct)} · last `, timeLink(l.lastTime)));
        const calc = [...lv, r.poc ? `Volume profile POC ${fmt.px(r.poc.price)} (VA ${fmt.px(r.poc.val)} - ${fmt.px(r.poc.vah)})` : r.pocNote];
        const drawBtn = h('button', { class: 'btn sm', text: 'Draw S/R on chart', onclick: () => drawFullSystem() });
        return section('Support & Resistance', calc.length ? calc : ['No confirmed pivots found'], null, drawBtn);
      },
      divergence(c, b) {
        const d = divergences(b).slice(0, 5);
        if (!d.length) return section('RSI divergence', ['No divergence between the last confirmed swing pairs (RSI 14, pivots 5/5).'], null);
        return section('RSI divergence', d.map((x) => h('span', {}, `${x.type}: price ${fmt.px(x.price1)} -> ${fmt.px(x.price2)}, RSI ${fmt.num(x.rsi1, 1)} -> ${fmt.num(x.rsi2, 1)} · `, timeLink(x.t1), ' / ', timeLink(x.t2), ` (${x.barsAgo}b ago)`)),
          'Momentum divergence lags pivot confirmation by 5 bars and can fail in strong trends.');
      },
      breakout(c, b) {
        const x = breakouts(b, { length: 20, volLength: 20, scan: 10 });
        if (!x.length) return section('Breakout candidates', ['No close beyond the prior 20-bar high/low in the last 10 bars.'], null);
        return section('Breakout candidates', x.map((v) => h('span', {}, `${v.dir === 'up' ? 'Close above' : 'Close below'} ${fmt.px(v.level)} at `, timeLink(v.time), ` (close ${fmt.px(v.close)})`)),
          'Many breakouts fail and return inside the range; confirm with volume and SMC retest.');
      },
      structure(c, b) {
        const m = marketStructure(b);
        const ev = m.events.slice(-6).reverse();
        return section('Market structure', [
          `Current structure bias: ${m.bias}`,
          m.lastSwingHigh ? `Swing high ${fmt.px(m.lastSwingHigh.price)}${m.lastSwingHigh.broken ? ' (broken)' : ''}` : 'No confirmed swing high',
          m.lastSwingLow ? `Swing low ${fmt.px(m.lastSwingLow.price)}${m.lastSwingLow.broken ? ' (broken)' : ''}` : 'No confirmed swing low',
          ...ev.map((e) => h('span', {}, `${e.kind} ${e.dir} through ${fmt.px(e.level)} at `, timeLink(e.time))),
        ], 'BOS = continuation break; CHoCH = first break against prior structure.');
      },
      async mtf(c) {
        const tfs = [...new Set(['1D', '1H', c.tf])].filter((t) => !/s$/.test(t));
        const rows = [];
        for (const tf of tfs) {
          try {
            const bars = tf === c.tf ? toF64Bars(c.feed.bars) : rowsToBars((await app.api.get(`/api/history?key=${encodeURIComponent(c.ins.key)}&tf=${tf}`)).bars || []);
            const t = trend(bars);
            rows.push(t.available ? `${tf}: ${t.bias} · EMA ${t.alignment} · ADX ${fmt.num(t.adx, 1)}` : `${tf}: ${t.reason}`);
          } catch (e) { rows.push(`${tf}: not available (${e.message || e})`); }
        }
        return section('Multi-timeframe comparison', rows, 'Aligned timeframes offer stronger trend continuation.');
      },
      async explain(c, b, text) {
        const rows = await readmeRows();
        const hits = findIndicators(rows, text || '');
        if (!hits.length) return section('Indicator explanations', [`Available: ${rows.map((r) => r.id).join(', ')}`], null);
        return section('Indicator explanations', hits.slice(0, 4).map((r) => h('span', {}, h('b', { text: `${r.name} (${r.id}): ` }), r.formula)), null);
      },
      analogues(c, b) {
        const r = patternMatch(b, { window: 30, horizon: 10, top: 5, pool: 30 });
        if (!r.available) return na('Historical pattern matching', r.reason);
        const d = r.distribution;
        return section('Historical pattern matching', [
          ...r.top.map((m) => h('span', {}, `corr ${fmt.num(m.corr, 3)} · `, timeLink(m.endTime), ` · next ${r.horizon}b: `, h('span', { class: m.forwardReturnPct >= 0 ? 'up' : 'down', text: fmt.pct(m.forwardReturnPct) }))),
          `Median ${fmt.pct(d.median)}, ${fmt.num(d.pctPositive, 0)}% positive`,
        ], r.note);
      },
      rr(c, b) {
        const px = b.close[b.close.length - 1];
        const entry = numIn(px.toFixed(2)), stop = numIn((px * 0.98).toFixed(2)), target = numIn((px * 1.04).toFixed(2)), qty = numIn(c.ins?.lot && c.ins.type !== 'EQ' ? c.ins.lot : 1);
        const seg = sel([['EQ_INTRADAY', 'Equity intraday'], ['EQ_DELIVERY', 'Equity delivery'], ['FUT', 'Futures'], ['OPT', 'Options']], c.ins?.type === 'FUT' ? 'FUT' : c.ins?.type === 'OPT' ? 'OPT' : 'EQ_INTRADAY');
        const res = h('div', { class: 'ai-rr-out' });
        const calc = () => {
          const r = riskReward({ entry: entry.value, stop: stop.value, target: target.value, qty: qty.value, segment: seg.value });
          if (!r.ok) return put(res, h('div', { class: 'down', text: r.error }));
          put(res, h('ul', { class: 'ai-list' },
            h('li', { text: `${r.side}: risk ${fmt.px(r.riskPerUnit)} (${fmt.num(r.riskPct, 2)}%), reward ${fmt.px(r.rewardPerUnit)} (${fmt.num(r.rewardPct, 2)}%), R:R ${fmt.num(r.rMultiple, 2)}` }),
            h('li', { text: `Break-even win rate: ${fmt.num(r.breakevenWinRatePct, 1)}%` })));
        };
        for (const i of [entry, stop, target, qty, seg]) i.addEventListener('input', calc);
        const lab = (t, i) => h('label', { class: 'ai-field' }, h('span', { class: 'muted', text: t }), i);
        calc();
        return section('Risk / reward calculator', [`Prefilled with ${fmt.px(px)}`], null, h('div', {}, h('div', { class: 'ai-rr' }, lab('Entry', entry), lab('Stop', stop), lab('Target', target), lab('Qty', qty), lab('Segment', seg)), res));
      },
      patterns(c, b) {
        const r = chartPatterns(b);
        if (!r.available) return na('Chart patterns', r.reason);
        if (!r.patterns.length) return section('Chart patterns', ['No active reversal, continuation, triangle, wedge, flag, cup, or harmonic pattern in last 250 bars.'], null);
        return section('Chart patterns', r.patterns.slice(0, 6).map((p) => {
          const lv = p.neckline != null ? `neck ${fmt.px(p.neckline)}` : p.upperNow != null ? `U ${fmt.px(p.upperNow)} / L ${fmt.px(p.lowerNow)}` : p.breakoutLevel != null ? `lvl ${fmt.px(p.breakoutLevel)}` : '';
          const mm = Number.isFinite(p.targetPrice) ? ` · TP ${fmt.px(p.targetPrice)}` : '';
          const sl = Number.isFinite(p.invalidationSl) ? ` · SL ${fmt.px(p.invalidationSl)}` : '';
          return h('span', {}, `${p.type} [${p.family}/${p.bias}/${p.state} ${p.confidence ?? ''}%]: ${lv}${mm}${sl} — ${p.status}${p.entryRule ? ` | Rule: ${p.entryRule}` : ''}`);
        }),
        'HowToTrade 60-page rulebook: confirm breakouts on candle close/retest with volume & SMC.');
      },
      trendlines(c, b) {
        const r = trendlines(b);
        if (!r.available) return na('Trendlines', r.reason);
        if (!r.lines.length) return section('Trendlines', ['No line touches 3 or more confirmed pivots.'], null);
        const draw = h('button', { class: 'btn sm', text: 'Draw trendlines', onclick: () => drawLines(r.lines) });
        return section('Trendlines', r.lines.map((l) => `${l.kind}: ${l.touches}t @ ${fmt.px(l.nowPrice)} (${fmt.pct(l.distancePct)})`), null, draw);
      },
    };

    let autoTimer = null;
    let autoBusy = false;
    let lastAutoKey = '';
    const isAiVisible = () => !document.hidden && el.isConnected && !el.classList.contains('hidden');
    const scheduleAutoAnalyze = (force = false) => {
      if (!isAiVisible()) return;
      clearTimeout(autoTimer);
      autoTimer = setTimeout(async () => {
        if (autoBusy || !isAiVisible()) return;
        const c = cell();
        const b = barsOf(c);
        if (!c?.ins?.key || !b?.time?.length || b.time.length < 25) return;
        const closedTs = b.time.length >= 2 ? b.time[b.time.length - 2] : b.time[b.time.length - 1];
        const key = `${c.ins.key}|${c.tf}|${closedTs}|${activeMode}`;
        if (!force && key === lastAutoKey) return;
        lastAutoKey = key;
        autoBusy = true;
        try {
          if (activeMode === 'brain') await runBrainScan();
          else await runFullScan(false);
        } catch (_) {
          // ignore transient auto-scan errors
        } finally {
          autoBusy = false;
        }
      }, 450);
    };

    const offs = [
      app.on?.('symbol', () => { renderHead(); scheduleAutoAnalyze(false); }),
      app.on?.('active', () => { renderHead(); scheduleAutoAnalyze(false); }),
      app.on?.('bars', (c) => { if (c === cell()) scheduleAutoAnalyze(false); }),
      app.on?.('bar', (c) => { if (c === cell()) scheduleAutoAnalyze(false); }),
    ].filter(Boolean);
    renderHead();
    return {
      show() { renderHead(); scheduleAutoAnalyze(!out.childElementCount); },
      hide() { clearTimeout(autoTimer); },
      destroy() { clearTimeout(autoTimer); clearInterval(wlTimer); offs.forEach((f) => f()); },
    };
  },
};
