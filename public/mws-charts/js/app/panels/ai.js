// InvestMant Trading Intelligence System: combines Quant Technicals, Support/Resistance, Chart Patterns,
// Smart Money Concepts (SMC/ICT: Order Blocks, FVGs, Liquidity Sweeps, Premium/Discount), Cross-Asset SMT
// Divergence, live Forex Factory / BiQuote Economic Calendar & Market News, one-click Auto-Draw on chart,
// and Gemini AI synthesis.
import { h, put, sel, numIn, fmt, QI } from '../../quant/ui.js';
import { trend, supportResistance, divergences, breakouts, marketStructure, patternMatch, riskReward, chartPatterns, trendlines, routeQuestion, parseIndicatorReadme, findIndicators, ANALYZERS } from '../../quant/analysis.js';
import { fairValueGaps, orderBlocks, liquiditySweeps, dealingRange, correlatedPairFor, smtDivergence, relevantCurrencies, computeConfluence, inverseFvgAndBpr, breakerBlocks, inducementPoints, candlestickTrigger, sessionKillzone, dipprofitChecklist, indicatorSignals, solidVerdict } from '../../quant/smc.js';
import { retrievePlaybook, formatPlaybookContext } from '../../quant/knowledge.js';
import { saveBars, saveVerdict, evaluateOutcomes, saveAiQa, getTrainingStats, exportTrainingJsonl } from '../../quant/trainerStore.js';
import { runMtfBrain, analyzeSingleTf } from '../../quant/mtfBrain.js';
import { quickSizeSummary } from '../../quant/positionCalc.js';
import { fetchLiveForexFactoryEvents, getAiWatchlist, isAiWatched, toggleAiWatch, saveAiWatchlist, notifyConfluenceSetup } from '../notifyEngine.js';
import { toF64Bars } from '../../quant/rules.js';
import { rowsToBars } from '../../quant/mtf.js';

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
      if (ev.data?.type === 'INVESTMANT_FF_CALENDAR_RES' && ev.data.requestId === requestId) {
        clearTimeout(tm);
        window.removeEventListener('message', onMsg);
        resolve(Array.isArray(ev.data.events) ? ev.data.events : []);
      }
    }
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type: 'INVESTMANT_FF_CALENDAR_REQ', requestId }, '*');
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
    // 3. Live market news headlines (open CORS)
    fetch('https://biquote.io/api/news/market?limit=15', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        if (Array.isArray(arr)) {
          news = arr.slice(0, 12).map((n) => ({
            title: n.title || n.headline || '',
            source: n.source || n.publisher || '',
            url: n.url || '',
            time: n.publishedAt || n.pubDate || n.date || '',
          })).filter((n) => n.title);
        }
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
    const head = h('div', { class: 'ai-head muted' });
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

    const dsStatus = h('div', { class: 'muted', style: 'font-size:10.5px;padding:2px 2px', text: 'Agent Data: loading…' });
    async function refreshDsStatus() {
      const st = await getTrainingStats();
      dsStatus.textContent = `Saved Agent Data: ${st.bars} bars · ${st.verdicts} scans · ${st.aiQa} AI Q&A${st.labeled ? ` · ${st.wins}W/${st.losses}L labeled` : ''}`;
    }

    const toolsDrawer = h('details', { class: 'ai-details' }, [
      h('summary', { text: 'More Tools (SMC · Indicators · Risk · Data)' }),
      h('div', { class: 'ai-details-body' }, [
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
    async function scanAiWatchlist(showToast = false) {
      if (wlBusy) return;
      const list = getAiWatchlist();
      if (!list.length) { renderAiWatchlist(); return; }
      wlBusy = true;
      let alertsFired = 0;
      for (const item of list) {
        try {
          const r = await app.api.get(`/api/history?key=${encodeURIComponent(item.key)}&tf=${encodeURIComponent(item.tf)}`);
          if (!r?.bars?.length) continue;
          const bars = rowsToBars(r.bars);
          const rep = analyzeSingleTf(item.tf, bars);
          if (!rep.available) continue;
          const score = Math.round(rep.pa.score * 0.55 + rep.emaRsi.score * 0.45);
          const aligned = rep.matchStatus === 'MATCH';
          const action = (score >= 64 && aligned) ? 'BUY' : (score <= 36 && aligned) ? 'SELL' : 'WAIT';
          if ((action === 'BUY' || action === 'SELL') && action !== item.lastAction) {
            notifyConfluenceSetup({
              symbol: item.key,
              label: item.display,
              tf: item.tf,
              action,
              score,
              why: `AI Watchlist trigger · PA ${rep.pa.label} + EMA/RSI ${rep.emaRsi.label}`,
            });
            alertsFired++;
          }
          item.lastAction = action;
          item.lastScore = score;
          item.checkedAt = new Date().toISOString();
        } catch {}
      }
      saveAiWatchlist(list);
      wlBusy = false;
      renderAiWatchlist();
      if (showToast) app.toast?.(alertsFired ? `${alertsFired} new trade alert(s)!` : `Scanned ${list.length} watched asset(s)`, 'ok');
    }

    function renderAiWatchlist() {
      const list = getAiWatchlist();
      const rows = list.map((it) => h('div', { class: 'ai-chk-row' },
        h('button', {
          class: 'ai-link',
          style: 'background:none;border:0;padding:0;cursor:pointer;text-align:left;font-weight:600;color:var(--text)',
          text: `${it.display} (${it.tf})`,
          onclick: () => app.openSymbol?.(it.key),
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
      ));
      wlWatchBox.replaceChildren(
        h('summary', { text: `AI Trade Watchlist Alerts (${list.length})` }),
        h('div', { class: 'ai-details-body' },
          h('div', { class: 'row', style: 'gap:6px;margin-bottom:4px' },
            h('button', { class: 'btn sm', text: 'Scan Now', onclick: () => scanAiWatchlist(true) }),
            h('span', { class: 'muted', style: 'font-size:10.5px', text: 'Auto-checks every 3 min for BUY/SELL' }),
          ),
          rows.length ? rows : h('div', { class: 'muted', style: 'font-size:11px', text: 'Click "+ Watch Trade" on any verdict card to get alerts.' }),
        ),
      );
    }
    renderAiWatchlist();
    const wlTimer = setInterval(() => { scanAiWatchlist(false).catch(() => {}); }, 3 * 60 * 1000);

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
      head.textContent = c ? `${c.ins?.display || c.ins?.symbol || ''} · ${c.tf} · ${n} bars` : 'No active chart';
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

      // 4. Entry / SL / TP1 ONLY when verdict is SOLID (never draw fake trades on WAIT)
      if (v.plan) {
        addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.sl }], { color: '#ef4444', width: 1.5, dash: 'solid' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.plan.sl }], { text: `SL ${fmt.px(v.plan.sl)}`, color: '#ef4444', fontSize: 10 });
        addAi(store, sym, 'hray', [{ t: lastT, p: v.plan.tp1 }], { color: '#22c55e', width: 1.5, dash: 'solid' });
        addAi(store, sym, 'text', [{ t: lastT, p: v.plan.tp1 }], { text: `TP1 ${fmt.px(v.plan.tp1)}`, color: '#22c55e', fontSize: 10 });
        drawn += 2;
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
      const tr = trend(b);
      const sr = supportResistance(b);
      const div = divergences(b).slice(0, 4);
      const bo = breakouts(b, { length: 20, volLength: 20, scan: 10 });
      const ms = marketStructure(b);
      const pat = chartPatterns(b);
      const tls = trendlines(b);
      const fvg = fairValueGaps(b);
      const ob = orderBlocks(b);
      const liq = liquiditySweeps(b);
      const rng = dealingRange(b);
      const ifvgData = inverseFvgAndBpr(b);
      const brkData = breakerBlocks(b);
      const idms = inducementPoints(b, ob.active || []);
      const candle = candlestickTrigger(b);
      const indSig = indicatorSignals(b);
      const kz = sessionKillzone(c.ins);

      // Correlated pair SMT divergence + live macro news in parallel
      const corr = correlatedPairFor(c.ins);
      const [corrRes, macro] = await Promise.all([
        corr
          ? app.api.get(`/api/history?key=${encodeURIComponent(corr.key)}&tf=${encodeURIComponent(c.tf)}`)
            .then((r) => (r?.bars?.length ? smtDivergence(b, rowsToBars(r.bars), corr.label) : { available: false, reason: `${corr.label} data unavailable`, signals: [] }))
            .catch(() => ({ available: false, reason: `${corr.label} feed offline`, signals: [] }))
          : Promise.resolve({ available: false, reason: 'No correlated SMT pair mapped', signals: [] }),
        fetchMacroIntel(),
      ]);

      const curSet = new Set(relevantCurrencies(c.ins));
      const relEvents = (macro.events || [])
        .filter((e) => !e.country || curSet.has(e.country) || /high/i.test(e.impact))
        .slice(0, 8);
      const news = (macro.news || []).slice(0, 6);

      const conf = computeConfluence({
        price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt: corrRes, events: relEvents,
      });
      const checklist = dipprofitChecklist({ tr, rng, liq, ms, fvg, ob, ifvgData, brkData, idms, candle, conf });
      const verdict = solidVerdict({ price, tr, sr, bo, ms, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, smt: corrRes, kz, checklist, conf });

      const snap = { ins: c.ins, tf: c.tf, barsCount: b.close.length, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, ifvgData, brkData, idms, candle, indSig, kz, checklist, smt: corrRes, events: relEvents, news, conf, verdict };
      lastSnapshot = snap;
      // Non-blocking auto-save for personal AI agent training + WIN/LOSS outcome labeling
      const symKey = c.ins?.key || c.ins?.symbol || c.ins?.display;
      const lastBarT = b.time[b.time.length - 1];
      Promise.allSettled([
        saveBars(symKey, c.tf, b, 300),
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
        h('div', { class: 'muted', style: 'font-size:11.5px;margin-bottom:6px', text: `${snap.ins?.display || snap.ins?.symbol} · ${snap.tf} — ${verdict.sub}` }),

        // 1. KYU? (Top 3 crisp reasons why)
        h('div', { class: 'ai-sub', text: 'Kyu ho sakta hai? (Top Reasons)' }),
        h('ul', { class: 'ai-list ai-why' }, (verdict.reasons.length ? verdict.reasons : ['No strong directional edge right now.']).map((r) => h('li', { text: r }))),

        // 2. Plan OR Wait trigger (ONE clear action — never ambiguous)
        verdict.plan
          ? (() => {
            const qsz = quickSizeSummary(snap.ins?.key || snap.ins?.symbol, verdict.plan);
            return [
              h('div', { class: 'ai-setup' }, [
                h('span', { class: 'muted', text: `${verdict.plan.side} Entry` }),
                h('b', { text: fmt.px(verdict.plan.entry) }),
                h('span', { class: 'down', text: `SL: ${fmt.px(verdict.plan.sl)}` }),
                h('span', { class: 'up', text: `TP1: ${fmt.px(verdict.plan.tp1)}` }),
                h('span', { text: `R:R 1:${verdict.plan.rr.toFixed(2)} (BE ${verdict.plan.beWr}%)` }),
                qsz ? h('span', { class: qsz.res.levAnalysis?.safety === 'DANGER' ? 'down' : 'up', style: 'grid-column:1 / -1;font-size:10.5px', text: qsz.text }) : (verdict.plan.qty1Pct ? h('span', { class: 'muted', text: `1%/100k ≈ ${verdict.plan.qty1Pct} qty` }) : null),
              ]),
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

        // 3. Trap / Blocker warning (1 concise block)
        (verdict.action === 'WAIT' && verdict.blockers.length)
          ? h('div', { class: 'ai-trap', text: `⚠ Hold reasons: ${verdict.blockers.slice(0, 2).join(' · ')}` })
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
        snap.verdict ? `RULE SOLID VERDICT: ${snap.verdict.action} (${snap.verdict.headline}) | Top Reasons: ${snap.verdict.reasons.join('; ')}${snap.verdict.blockers.length ? ` | Blockers: ${snap.verdict.blockers.join('; ')}` : ''}` : '',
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
        pat?.patterns?.length ? `CHART PATTERNS: ${pat.patterns.slice(0, 3).map((p) => `${p.type} (${p.status}${p.neckline ? `, neck ${fmt.px(p.neckline)}` : ''})`).join('; ')}` : '',
        tls?.lines?.length ? `TRENDLINES: ${tls.lines.slice(0, 3).map((l) => `${l.kind} ${l.touches}t @ ${fmt.px(l.nowPrice)}`).join('; ')}` : '',
        events?.length ? `UPCOMING FOREX FACTORY / MACRO EVENTS:\n${events.slice(0, 6).map((e) => `- [${e.country}/${e.impact}] ${e.title} @ ${fmtIstTime(e.timeMs)} IST${e.forecast ? ` (Fcst ${e.forecast}, Prev ${e.previous})` : ''}`).join('\n')}` : '',
        news?.length ? `MARKET NEWS HEADLINES:\n${news.slice(0, 5).map((n) => `- ${n.title}`).join('\n')}` : '',
        wlLines.length ? `LIVE WATCHLIST:\n${wlLines.join('\n')}` : '',
        recentBars.length ? `LAST 20 CANDLES:\n${recentBars.join('\n')}` : '',
      ].filter(Boolean).join('\n\n');
    }

    function askParentAi(question, context) {
      return new Promise((resolve, reject) => {
        if (!window.parent || window.parent === window) {
          return reject(new Error('Parent AI bridge not available in standalone view.'));
        }
        const requestId = 'ai_' + Math.random().toString(36).slice(2, 10);
        const timer = setTimeout(() => {
          window.removeEventListener('message', onMsg);
          reject(new Error('AI request timed out.'));
        }, 30000);
        function onMsg(ev) {
          const d = ev.data;
          if (!d || d.type !== 'INVESTMANT_AI_CHART_REPLY' || d.requestId !== requestId) return;
          clearTimeout(timer);
          window.removeEventListener('message', onMsg);
          if (d.error) reject(new Error(d.error));
          else resolve(d.reply || '');
        }
        window.addEventListener('message', onMsg);
        window.parent.postMessage({ type: 'INVESTMANT_AI_CHART_ASK', requestId, question, context }, '*');
      });
    }

    async function runFullScan(autoDraw = false) {
      renderHead();
      const c = cell(), b = barsOf(c);
      if (!b) { put(out, na('Chart data', 'no bars are loaded on the active chart.')); return; }
      const load = h('div', { class: 'card ai-card muted', text: 'Scanning Trend, S/R, SMC (OB/FVG/Sweeps), SMT Divergence, Chart Patterns & Forex Factory News…' });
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
      put(out, h('div', { class: 'ai-asked muted', text: `Q: ${text}` }), loadingCard);
      try {
        const snap = await collectFullSnapshot(c, b);
        const scoreCard = activeMode === 'brain' && lastBrain && lastBrain.ins?.key === snap.ins?.key ? renderBrainFunnel(lastBrain) : renderConfluenceCard(snap);
        const aiCard = h('div', { class: 'card ai-card' },
          h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }),
          h('div', { class: 'muted', text: 'Synthesizing all 6 pillars…' }),
        );
        put(out, h('div', { class: 'ai-asked muted', text: `Q: ${text}` }), scoreCard, aiCard);
        const aiCtx = buildAiChartContext(snap, text);
        const reply = await askParentAi(text, aiCtx);
        aiCard.replaceChildren(h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }), renderMarkdown(reply));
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
        loadingCard.replaceWith(na('AI Analysis', err?.message || String(err)));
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
        if (!r.patterns.length) return section('Chart patterns', ['No double top/bottom or triangle detected in the last 250 bars.'], null);
        return section('Chart patterns', r.patterns.slice(0, 5).map((p) => p.type.startsWith('double')
          ? h('span', {}, `${p.type}: ${fmt.px(p.p1.price)} / ${fmt.px(p.p2.price)}, neckline ${fmt.px(p.neckline)}, ${p.status}`)
          : h('span', {}, `${p.type}: upper ${fmt.px(p.upperNow)}, lower ${fmt.px(p.lowerNow)}, ${p.status}`)),
        'Patterns are mechanical approximations; confirm breakouts with volume & SMC.');
      },
      trendlines(c, b) {
        const r = trendlines(b);
        if (!r.available) return na('Trendlines', r.reason);
        if (!r.lines.length) return section('Trendlines', ['No line touches 3 or more confirmed pivots.'], null);
        const draw = h('button', { class: 'btn sm', text: 'Draw trendlines', onclick: () => drawLines(r.lines) });
        return section('Trendlines', r.lines.map((l) => `${l.kind}: ${l.touches}t @ ${fmt.px(l.nowPrice)} (${fmt.pct(l.distancePct)})`), null, draw);
      },
    };

    const offs = [app.on?.('symbol', () => renderHead()), app.on?.('active', () => renderHead())].filter(Boolean);
    renderHead();
    return {
      show() { renderHead(); if (!out.childElementCount && barsOf(cell())) runFullScan(false); },
      hide() {},
      destroy() { clearInterval(wlTimer); offs.forEach((f) => f()); },
    };
  },
};
