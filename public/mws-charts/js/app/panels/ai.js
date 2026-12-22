// InvestMant Trading Intelligence System: combines Quant Technicals, Support/Resistance, Chart Patterns,
// Smart Money Concepts (SMC/ICT: Order Blocks, FVGs, Liquidity Sweeps, Premium/Discount), Cross-Asset SMT
// Divergence, live Forex Factory / BiQuote Economic Calendar & Market News, one-click Auto-Draw on chart,
// and Gemini AI synthesis.
import { h, put, sel, numIn, fmt, QI } from '../../quant/ui.js';
import { trend, supportResistance, divergences, breakouts, marketStructure, patternMatch, riskReward, chartPatterns, trendlines, routeQuestion, parseIndicatorReadme, findIndicators, ANALYZERS } from '../../quant/analysis.js';
import { fairValueGaps, orderBlocks, liquiditySweeps, dealingRange, correlatedPairFor, smtDivergence, relevantCurrencies, computeConfluence } from '../../quant/smc.js';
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
    // 1. Live BiQuote economic calendar (Forex Factory equivalent, open CORS)
    fetch('https://biquote.io/api/calendar/upcoming?limit=40', { signal: AbortSignal.timeout(4500) })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        if (Array.isArray(arr)) {
          for (const e of arr) {
            const timeMs = Date.parse(e.time || e.date || '');
            events.push({
              title: e.name || e.title || 'Economic Event',
              country: String(e.currency || e.countryCode || '').toUpperCase(),
              impact: String(e.importance || e.impact || 'low'),
              timeMs: Number.isFinite(timeMs) ? timeMs : Date.now(),
              forecast: e.forecast ?? e.consensus ?? '',
              previous: e.previous ?? '',
              actual: e.actual ?? '',
              source: 'BiQuote Calendar',
            });
          }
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
    const heading = line.match(/^#{1,4}\s+(.*)$/);
    if (heading) {
      listEl = null;
      wrap.append(h('h4', {}, formatInline(heading[1].replace(/^\*\*|\*\*$/g, ''))));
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
      ['smt', 'SMT Div', () => runKeys(['smt'], 'SMT Divergence')],
      ['news', 'FF News', () => runKeys(['news'], 'Forex Factory & News')],
    ];
    const chips = h('div', { class: 'ai-chips' }, [
      ...sysChips.map(([, label, fn]) => h('button', { class: 'chip ai-chip', text: label, onclick: fn })),
      ...Object.entries(ANALYZERS).map(([k, a]) => h('button', { class: 'chip ai-chip', text: a.label, onclick: () => runKeys([k], a.label) })),
    ]);

    const actionBar = h('div', { class: 'ai-actions' }, [
      h('button', { class: 'btn primary sm', text: 'Full Scan + Draw', title: 'Scan S/R, SMC, SMT, Patterns & News + draw on chart', onclick: () => runFullScan(true) }),
      h('button', { class: 'btn sm', text: 'Draw All', title: 'Auto-draw S/R, Order Blocks, FVG, Trendlines & Setup', onclick: () => drawFullSystem() }),
      h('button', { class: 'btn sm', text: 'Clear AI', title: 'Remove only AI-drawn lines & zones', onclick: () => clearAiDrawings() }),
    ]);

    el.append(
      head,
      h('div', { class: 'row ai-ask' },
        q,
        h('button', { class: 'btn primary sm', text: 'Ask AI', onclick: () => askAi() }),
        h('button', { class: 'btn sm', text: 'Quant', title: 'Local rule-based math only', onclick: () => ask() }),
      ),
      actionBar,
      chips,
      h('div', { class: 'ai-note muted', text: '6-Pillar System: Trend · S/R · Patterns · SMC (OB/FVG/Sweeps) · SMT Divergence · Forex Factory News + Gemini AI. Educational analysis only, not guaranteed advice.' }),
      out,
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

      const snap = { ins: c.ins, tf: c.tf, barsCount: b.close.length, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt: corrRes, events: relEvents, news, conf };
      lastSnapshot = snap;
      return snap;
    }

    function renderConfluenceCard(snap) {
      const { conf, rng, fvg, ob, liq, smt, events } = snap;
      const cls = conf.score >= 57 ? 'bull' : conf.score <= 43 ? 'bear' : '';
      const setupEl = conf.setup
        ? h('div', { class: 'ai-setup' }, [
          h('span', { class: 'muted', text: `Setup: ${conf.setup.side}` }),
          h('b', { class: conf.setup.side === 'LONG' ? 'up' : 'down', text: `R:R 1:${conf.setup.rr.toFixed(2)}` }),
          h('span', { text: `Entry: ${fmt.px(conf.setup.entry)}` }),
          h('span', { class: 'down', text: `SL: ${fmt.px(conf.setup.sl)}` }),
          h('span', { class: 'up', text: `TP1: ${fmt.px(conf.setup.tp1)}` }),
          h('span', { class: 'up', text: `TP2: ${fmt.px(conf.setup.tp2)}` }),
        ])
        : h('div', { class: 'muted', style: 'margin-top:4px', text: 'Mixed confluence — rule-based setup: WAIT / NO-TRADE.' });

      return h('div', { class: `card ai-card ai-score-card ${cls}` },
        h('div', { class: 'ai-title', text: `${snap.ins?.display || snap.ins?.symbol} · ${snap.tf} Confluence Report` }),
        h('div', { class: 'ai-score-row' },
          h('span', { class: 'ai-score-num', text: `${conf.score}/100` }),
          h('span', { class: `ai-bias ${cls}`, text: conf.bias }),
        ),
        h('div', { class: 'ai-bar' }, h('i', { class: cls, style: `width:${conf.score}%` })),
        h('div', { class: 'ai-pillars' }, conf.pillars.map((p) => h('div', { class: `ai-pillar ${p.bias}` },
          h('b', { text: p.name }),
          h('span', { text: p.note }),
        ))),
        h('div', { class: 'ai-list', style: 'padding-left:0;list-style:none;font-size:11px;margin-top:4px' }, [
          rng?.available ? h('div', { text: `Range: ${rng.zone} (${rng.pct.toFixed(0)}%) · EQ 50%: ${fmt.px(rng.eq)} · OTE Bull: ${fmt.px(rng.oteBull.bot)}-${fmt.px(rng.oteBull.top)}` }) : null,
          h('div', { text: `SMC: ${ob.active.length} active OB · ${fvg.active.length} active FVG · ${liq.sweeps.length} sweep(s) · ${smt.signals?.length ? smt.signals[0].label : (smt.available ? 'No SMT div' : smt.reason)}` }),
          conf.newsRisk === 'HIGH' ? h('div', { class: 'down', text: `⚠ News Risk HIGH: ${events.find((e) => /high/i.test(e.impact))?.title || 'High-impact event soon'}` }) : null,
        ]),
        setupEl,
        h('div', { class: 'row', style: 'gap:6px;margin-top:8px;flex-wrap:wrap' }, [
          h('button', { class: 'btn primary sm', style: 'margin-top:0', text: 'Send to Gemini AI', onclick: () => askAi('Give me the complete institutional verdict, key levels, SMC/SMT confluence, news risk, and trade plan.') }),
          h('button', { class: 'btn sm', style: 'margin-top:0', text: 'Draw Levels', onclick: () => drawFullSystem(snap) }),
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

    function buildAiChartContext(snap) {
      const { ins, tf, barsCount, price, tr, sr, div, bo, ms, pat, tls, fvg, ob, liq, rng, smt, events, news, conf } = snap;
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
        `CONFLUENCE SCORE: ${conf.score}/100 | Overall Rule Bias: ${conf.bias} | News Risk: ${conf.newsRisk}`,
        `PILLARS:\n${conf.pillars.map((p) => `- ${p.name}: ${p.note} (score ${p.score})`).join('\n')}`,
        conf.setup ? `RULE SETUP: ${conf.setup.side} Entry=${fmt.px(conf.setup.entry)} SL=${fmt.px(conf.setup.sl)} TP1=${fmt.px(conf.setup.tp1)} TP2=${fmt.px(conf.setup.tp2)} R:R=1:${conf.setup.rr.toFixed(2)}` : 'RULE SETUP: Neutral / Wait',
        tr?.available ? `TREND: ${tr.bias} (score ${tr.score}), EMA20=${fmt.px(tr.ema20)}, EMA50=${fmt.px(tr.ema50)}, EMA200=${Number.isFinite(tr.ema200) ? fmt.px(tr.ema200) : 'n/a'}, ADX14=${fmt.num(tr.adx, 1)} (${tr.strength})` : '',
        sr?.available && sr.levels?.length ? `S/R LEVELS: ${sr.levels.slice(0, 6).map((l) => `${l.type} ${fmt.px(l.level)} (${l.touches}t, ${fmt.pct(l.distancePct)})`).join(' | ')}${sr.poc ? ` | VP POC ${fmt.px(sr.poc.price)}` : ''}` : '',
        div?.length ? `RSI DIVERGENCE: ${div.map((d) => `${d.type} (${d.barsAgo}b ago)`).join('; ')}` : '',
        bo?.length ? `BREAKOUTS: ${bo.slice(0, 3).map((x) => `${x.dir} ${fmt.px(x.level)}`).join('; ')}` : '',
        `SMC STRUCTURE: ${ms.bias} | Events: ${ms.events.slice(-3).map((e) => `${e.kind} ${e.dir} ${fmt.px(e.level)}`).join(', ') || 'none'}`,
        ob?.active?.length ? `ACTIVE ORDER BLOCKS: ${ob.active.map((x) => `${x.type.toUpperCase()} OB ${fmt.px(x.bot)}-${fmt.px(x.top)}${x.tested ? ' (tested)' : ' (fresh)'}`).join(' | ')}` : '',
        fvg?.active?.length ? `ACTIVE FVGs: ${fvg.active.map((g) => `${g.type.toUpperCase()} FVG ${fmt.px(g.bot)}-${fmt.px(g.top)}`).join(' | ')}` : '',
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
      put(out, renderConfluenceCard(snap), renderNewsCard(snap.events, snap.news, relevantCurrencies(c.ins)));
      if (autoDraw) await drawFullSystem(snap);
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
        const scoreCard = renderConfluenceCard(snap);
        const aiCard = h('div', { class: 'card ai-card' },
          h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }),
          h('div', { class: 'muted', text: 'Synthesizing all 6 pillars…' }),
        );
        put(out, h('div', { class: 'ai-asked muted', text: `Q: ${text}` }), scoreCard, aiCard);
        const reply = await askParentAi(text, buildAiChartContext(snap));
        aiCard.replaceChildren(h('div', { class: 'ai-title', text: 'AI Master Synthesis (Gemini)' }), renderMarkdown(reply));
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
      destroy() { offs.forEach((f) => f()); },
    };
  },
};
