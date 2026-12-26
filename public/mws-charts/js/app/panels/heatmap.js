// Institutional Multi-Parameter Cross-Market Opportunity Heatmap.
// Scans Indian (NSE/BSE), Forex/Metals (MT5/BiQuote), and Crypto (Binance) live via /api/history
// across 8 quant parameters (Chg%, PA/SMC, EMA Trend, RSI 14, MACD Mom, BB Squeeze, Range Zone, ATR%)
// and highlights Top Opportunities ("Abhi Kis Me Kaam Karein?"). Works everywhere (Web, Amplify, APK).

import { iconBtn, textBtn, menu, TI } from '../../quant/ui.js';
import { rowsToBars } from '../../quant/mtf.js';
import { analyzeSingleTf } from '../../quant/mtfBrain.js';
import { indicatorSignals } from '../../quant/smc.js?v=32';
import { saveBars, evaluateOutcomes } from '../../quant/trainerStore.js';
import { getLastAnalysis } from '../../quant/analysisHistory.js';
import { notifyConfluenceSetup } from '../notifyEngine.js';

const ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="2" y="2" width="6" height="6"/><rect x="10" y="2" width="6" height="6"/><rect x="2" y="10" width="6" height="6"/><rect x="10" y="10" width="6" height="6"/></svg>';

const MARKET_UNIVERSE = [
  // India (NSE / BSE)
  { key: 'NSE:99926000', label: 'NIFTY', group: 'india', tag: 'IN' },
  { key: 'NSE:99926009', label: 'BANKNIFTY', group: 'india', tag: 'IN' },
  { key: 'BSE:99919000', label: 'SENSEX', group: 'india', tag: 'IN' },
  { key: 'NSE:RELIANCE', label: 'RELIANCE', group: 'india', tag: 'IN' },
  { key: 'NSE:HDFCBANK', label: 'HDFCBANK', group: 'india', tag: 'IN' },
  { key: 'NSE:ICICIBANK', label: 'ICICIBANK', group: 'india', tag: 'IN' },
  { key: 'NSE:INFY', label: 'INFY', group: 'india', tag: 'IN' },
  { key: 'NSE:TCS', label: 'TCS', group: 'india', tag: 'IN' },
  { key: 'NSE:SBIN', label: 'SBIN', group: 'india', tag: 'IN' },
  { key: 'NSE:BHARTIARTL', label: 'BHARTIARTL', group: 'india', tag: 'IN' },
  { key: 'NSE:LT', label: 'LT', group: 'india', tag: 'IN' },
  // Forex & Metals (MT5 / BiQuote)
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:GBPUSD', label: 'GBPUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:USDJPY', label: 'USDJPY', group: 'forex', tag: 'FX' },
  { key: 'MT5:GBPJPY', label: 'GBPJPY', group: 'forex', tag: 'FX' },
  { key: 'MT5:AUDUSD', label: 'AUDUSD', group: 'forex', tag: 'FX' },
  // Crypto (Binance)
  { key: 'BINANCE:BTCUSDT', label: 'BTCUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:ETHUSDT', label: 'ETHUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:SOLUSDT', label: 'SOLUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:BNBUSDT', label: 'BNBUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:XRPUSDT', label: 'XRPUSDT', group: 'crypto', tag: 'CR' },
  // Mudrex Perpetual Futures (Live 24/7)
  { key: 'MUDREX:BTCUSDT', label: 'BTCUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:ETHUSDT', label: 'ETHUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:SOLUSDT', label: 'SOLUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:XAUUSDT', label: 'XAUUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:XAGUSDT', label: 'XAGUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:NVDAUSDT', label: 'NVDA.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:TSLAUSDT', label: 'TSLA.P', group: 'futures', tag: 'FUT' },
];

const GROUPS = [
  ['all', 'All Markets'],
  ['india', 'India (NSE)'],
  ['forex', 'Forex / Gold'],
  ['futures', 'Mudrex Futures'],
  ['crypto', 'Crypto (Spot)'],
];
const TFS = ['1D', '1H', '15m', '1W'];
const SORTS = [
  ['conviction', 'Best Opportunity'],
  ['score_hi', 'Most Bullish'],
  ['score_lo', 'Most Bearish'],
  ['squeeze', 'BB Squeeze'],
  ['chg', 'Biggest Move %'],
  ['atr', 'Highest Volatility'],
  ['rsi', 'RSI Extreme'],
];

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (typeof v !== 'string' && k in e) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}

const pctTxt = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
const fin = (x) => Number.isFinite(x);

function heatBg(val, maxAbs = 3) {
  if (!fin(val) || Math.abs(val) < 0.01) return 'transparent';
  const ratio = Math.min(1, Math.abs(val) / maxAbs);
  const pct = Math.round(12 + ratio * 38);
  return `color-mix(in srgb, var(${val > 0 ? '--up' : '--down'}) ${pct}%, transparent)`;
}

function scoreBg(score) {
  if (!fin(score)) return 'transparent';
  const diff = score - 50;
  if (Math.abs(diff) < 8) return 'var(--bg3)';
  const pct = Math.round(15 + Math.min(1, Math.abs(diff) / 40) * 40);
  return `color-mix(in srgb, var(${diff > 0 ? '--up' : '--down'}) ${pct}%, transparent)`;
}

function analyzeRow(item, tf, bars) {
  const n = bars?.close?.length || 0;
  if (n < 25) return { ...item, ok: false, error: `Low bars (${n})` };
  const close = bars.close[n - 1];
  const prev = bars.close[n - 2] || close;
  const chgp = prev > 0 ? ((close - prev) / prev) * 100 : 0;
  const r = analyzeSingleTf(tf, bars);
  if (!r.available) return { ...item, ok: false, error: r.reason };
  const ind = indicatorSignals(bars);
  const bb = ind.available ? ind.bb : null;
  const macd = ind.available ? ind.macd : null;
  const atrPct = ind.available ? ind.atrPlan.atrPct : 0;

  // Composite Multi-Parameter Opportunity Score (0..100, 0=Max Bear, 50=Neutral, 100=Max Bull)
  const macdAdj = macd ? (macd.histMomentum === 'expanding_bull' ? 8 : macd.histMomentum === 'expanding_bear' ? -8 : 0) : 0;
  const chgAdj = Math.max(-8, Math.min(8, chgp * 2));
  const score = Math.max(0, Math.min(100, Math.round(r.pa.score * 0.45 + r.emaRsi.score * 0.45 + 50 * 0.1 + macdAdj + chgAdj * 0.5)));

  // Conviction measures HOW tradable it is ("kis me kaam karein"): alignment + distance from 50 + volatility + squeeze readiness
  const dist = Math.abs(score - 50);
  const aligned = r.matchStatus === 'MATCH';
  const sqz = !!bb?.squeeze;
  const volBonus = atrPct >= 0.4 && atrPct <= 6 ? 12 : atrPct > 6 ? 6 : 0;
  const conviction = Math.round(dist * 1.4 + (aligned ? 18 : 0) + volBonus + (sqz ? 10 : 0));

  let action = 'WAIT';
  let actCls = 'wait';
  if (score >= 66 && aligned) { action = 'BUY'; actCls = 'buy'; }
  else if (score <= 34 && aligned) { action = 'SELL'; actCls = 'sell'; }
  else if (sqz) { action = 'SQUEEZE'; actCls = 'sqz'; }
  else if (score >= 62 || score <= 38) { action = 'WATCH'; actCls = 'watch'; }

  const why = action === 'BUY'
    ? `PA+EMA Bull · RSI ${fin(r.emaRsi.rsi) ? r.emaRsi.rsi.toFixed(0) : '-'} · ${r.pa.why}`
    : action === 'SELL'
      ? `PA+EMA Bear · RSI ${fin(r.emaRsi.rsi) ? r.emaRsi.rsi.toFixed(0) : '-'} · ${r.pa.why}`
      : sqz
        ? `BB Squeeze (${bb.bwPercentile}p) — breakout loading`
        : `${r.matchStatus === 'CONFLICT' ? 'PA vs EMA Split' : 'Mixed'} · ${r.pa.why}`;

  const prevScan = getLastAnalysis(item.key, tf);
  const deltaScore = prevScan ? (score - (prevScan.score ?? 50)) : null;

  return {
    ...item,
    ok: true,
    price: close,
    chgp,
    paLabel: r.pa.label,
    paBias: r.pa.bias,
    paScore: r.pa.score,
    emaLabel: r.emaRsi.emaBias === 'bull' ? 'BULL' : r.emaRsi.emaBias === 'bear' ? 'BEAR' : 'MIX',
    emaBias: r.emaRsi.emaBias,
    rsi: r.emaRsi.rsi,
    rsiZone: r.emaRsi.rsiZone,
    macdMom: macd ? (macd.histMomentum === 'expanding_bull' ? 'EXP↑' : macd.histMomentum === 'fading_bull' ? 'FAD↑' : macd.histMomentum === 'expanding_bear' ? 'EXP↓' : 'FAD↓') : '—',
    macdBias: macd ? (macd.histMomentum.includes('bull') ? 'bull' : 'bear') : 'neutral',
    bbSqz: sqz,
    bbBwPct: bb?.bwPercentile ?? null,
    bbPctB: bb?.pctB ?? null,
    zone: r.pa.zone,
    zoneBias: r.pa.zone.startsWith('Discount') ? 'bull' : r.pa.zone.startsWith('Premium') ? 'bear' : 'neutral',
    atrPct,
    score,
    prevScore: prevScan?.score ?? null,
    deltaScore,
    conviction,
    aligned,
    action,
    actCls,
    why,
  };
}

export default {
  id: 'heatmap',
  title: 'Heatmap',
  area: 'bottom',
  icon: ICON,
  mount(el, app) {
    el.classList.add('heatmap', 'tvp');
    const st = { group: 'all', tf: '1D', view: 'matrix', sort: 'conviction', rows: [], loading: false, visible: false, runId: 0, baselineTfs: new Set(), prevActions: new Map() };

    const grpBtn = textBtn('All Markets', () => menu(grpBtn, GROUPS.map(([id, lbl]) => ({
      label: lbl, checked: st.group === id,
      onclick: () => { st.group = id; grpBtn.setLabel(lbl); load(); },
    }))), { caret: true, title: 'Filter market universe' });

    const tfBtn = textBtn(st.tf, () => menu(tfBtn, TFS.map((t) => ({
      label: t, checked: st.tf === t,
      onclick: () => { st.tf = t; tfBtn.setLabel(t); load(); },
    }))), { caret: true, title: 'Timeframe' });

    const sortBtn = textBtn('Best Opportunity', () => menu(sortBtn, SORTS.map(([id, lbl]) => ({
      label: lbl, checked: st.sort === id,
      onclick: () => { st.sort = id; sortBtn.setLabel(lbl); render(); },
    }))), { caret: true, title: 'Sort assets' });

    const viewBtn = textBtn('Matrix', () => menu(viewBtn, [
      { label: 'Matrix Heatmap (8 params)', checked: st.view === 'matrix', onclick: () => { st.view = 'matrix'; viewBtn.setLabel('Matrix'); render(); } },
      { label: 'Tile Map (Quick Visual)', checked: st.view === 'tiles', onclick: () => { st.view = 'tiles'; viewBtn.setLabel('Tiles'); render(); } },
    ]), { caret: true, title: 'Switch view' });

    const refresh = iconBtn(TI.refresh, 'Refresh multi-market scan', () => load(true));
    const titleBtn = h('button', { class: 'tvp-title static', type: 'button' }, h('span', { class: 'tvp-title-text', text: 'Heatmap' }));
    const controlsRow = h('div', { class: 'hm-ctrl-row' }, titleBtn, grpBtn, tfBtn, sortBtn, viewBtn, refresh);
    const stats = h('div', { class: 'row heatmap-stats' });
    const head = h('div', { class: 'hm-head' }, controlsRow, stats);

    const picksBar = h('div', { class: 'hm-picks' });
    const body = h('div', { class: 'hm-body' });
    const foot = h('div', { class: 'hm-foot muted', text: 'Click any symbol to open chart. Scores combine PA/SMC + EMA/RSI + MACD + Volatility (0=Strong Bear, 50=Neutral, 100=Strong Bull).' });
    el.append(head, picksBar, body, foot);

    function targetList() {
      return st.group === 'all' ? MARKET_UNIVERSE : MARKET_UNIVERSE.filter((x) => x.group === st.group);
    }

    function sortedRows() {
      const ok = st.rows.filter((r) => r.ok);
      const bad = st.rows.filter((r) => !r.ok);
      const fn = st.sort === 'conviction' ? (a, b) => b.conviction - a.conviction
        : st.sort === 'score_hi' ? (a, b) => b.score - a.score
          : st.sort === 'score_lo' ? (a, b) => a.score - b.score
            : st.sort === 'squeeze' ? (a, b) => (Number(b.bbSqz) - Number(a.bbSqz)) || ((a.bbBwPct ?? 99) - (b.bbBwPct ?? 99))
              : st.sort === 'chg' ? (a, b) => Math.abs(b.chgp) - Math.abs(a.chgp)
                : st.sort === 'atr' ? (a, b) => b.atrPct - a.atrPct
                  : (a, b) => Math.abs((b.rsi ?? 50) - 50) - Math.abs((a.rsi ?? 50) - 50);
      return [...ok.sort(fn), ...bad];
    }

    async function load() {
      const myRun = ++st.runId;
      st.loading = true;
      refresh.disabled = true;
      st.rows = [];
      const list = targetList();
      stats.replaceChildren(h('span', { class: 'muted', text: `Scanning 0/${list.length} (${st.tf})…` }));
      picksBar.replaceChildren(h('span', { class: 'muted', style: 'font-size:11px', text: 'Scanning live markets across 8 quant parameters…' }));
      body.replaceChildren(h('div', { class: 'empty', text: `Loading ${list.length} assets on ${st.tf}…` }));

      const batchSize = 4;
      let done = 0;
      for (let i = 0; i < list.length; i += batchSize) {
        if (myRun !== st.runId) return;
        const batch = list.slice(i, i + batchSize);
        const res = await Promise.allSettled(batch.map(async (item) => {
          const r = await app.api.get(`/api/history?key=${encodeURIComponent(item.key)}&tf=${encodeURIComponent(st.tf)}`);
          const bars = r?.bars?.length ? rowsToBars(r.bars) : null;
          if (bars) {
            // Auto-save Gold, Silver, Forex, Crypto & Indian bars + evaluate past WIN/LOSS outcomes
            Promise.allSettled([
              saveBars(item.key, st.tf, bars, 0),
              evaluateOutcomes(item.key, st.tf, bars),
            ]).catch(() => {});
          }
          const row = analyzeRow(item, st.tf, bars);
          if (row.ok) {
            const pKey = `${item.key}|${st.tf}`;
            const prev = st.prevActions.get(pKey);
            const isBaselineScan = !st.baselineTfs.has(st.tf);
            st.prevActions.set(pKey, row.action);
            // Never spam notifications on initial page load / TF switch — only notify on a fresh transition
            if (!isBaselineScan && prev !== undefined && prev !== row.action && (row.action === 'BUY' || row.action === 'SELL')) {
              notifyConfluenceSetup({ symbol: item.key, label: item.label, tf: st.tf, action: row.action, score: row.score, why: row.why });
            }
          }
          return row;
        }));
        if (myRun !== st.runId) return;
        for (let k = 0; k < res.length; k++) {
          if (res[k].status === 'fulfilled') st.rows.push(res[k].value);
          else st.rows.push({ ...batch[k], ok: false, error: res[k].reason?.message || 'feed unavailable' });
        }
        done += batch.length;
        stats.replaceChildren(h('span', { class: 'muted', text: `${done}/${list.length} · ${st.tf}` }));
        render();
      }
      st.baselineTfs.add(st.tf);
      st.loading = false;
      refresh.disabled = false;
      const ok = st.rows.filter((x) => x.ok);
      const buyN = ok.filter((x) => x.action === 'BUY').length;
      const sellN = ok.filter((x) => x.action === 'SELL').length;
      const sqzN = ok.filter((x) => x.bbSqz).length;
      stats.replaceChildren(
        h('span', { class: 'up', text: `${buyN} BUY` }),
        h('span', { class: 'down', text: `${sellN} SELL` }),
        h('span', { class: 'warn', text: `${sqzN} SQZ` }),
        h('span', { class: 'muted', text: `${ok.length}/${list.length} live` }),
      );
    }

    function openSym(key) {
      if (document.body.classList.contains('panel-only') && window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'INVESTMANT_OPEN_CHART_SYMBOL', key, tf: st.tf }, window.location.origin);
        return;
      }
      app.openSymbol?.(key);
      if (window.innerWidth <= 760) app.openBottom?.(null);
    }

    function renderPicks(rows) {
      const pickFor = (grp, label) => {
        const best = rows.filter((r) => r.ok && r.group === grp && (r.action === 'BUY' || r.action === 'SELL' || r.action === 'SQUEEZE')).sort((a, b) => b.conviction - a.conviction)[0];
        if (!best) return null;
        return h('button', { class: `hm-pick ${best.actCls}`, onclick: () => openSym(best.key), title: `${label}: ${best.why}` },
          h('span', { class: 'n', text: label }),
          h('b', { text: best.label }),
          h('span', { class: `hm-badge ${best.actCls}`, text: best.action }),
          h('span', { class: 'sc', text: `${best.score}${best.deltaScore != null && best.deltaScore !== 0 ? (best.deltaScore > 0 ? ` ↑${best.deltaScore}` : ` ↓${Math.abs(best.deltaScore)}`) : ''}` }),
        );
      };
      if (st.group === 'all') {
        const cards = [
          pickFor('india', 'IN'),
          pickFor('forex', 'FX'),
          pickFor('futures', 'FUT'),
          pickFor('crypto', 'CR'),
        ].filter(Boolean);
        picksBar.replaceChildren(
          h('b', { class: 'hm-pk-lbl', text: 'Top pick per market' }),
          ...(cards.length ? cards : [h('span', { class: 'muted', style: 'font-size:11px', text: 'No strong setup yet — waiting for clearer alignment.' })]),
        );
        return;
      }
      const top = rows.filter((r) => r.ok && (r.action === 'BUY' || r.action === 'SELL' || r.action === 'SQUEEZE')).sort((a, b) => b.conviction - a.conviction).slice(0, 3);
      if (!top.length) {
        picksBar.replaceChildren(
          h('b', { class: 'hm-pk-lbl', text: 'Best picks' }),
          h('span', { class: 'muted', style: 'font-size:11px', text: 'No strong setup yet — waiting for clearer alignment.' }),
        );
        return;
      }
      picksBar.replaceChildren(
        h('b', { class: 'hm-pk-lbl', text: 'Top setups' }),
        ...top.map((r, i) => h('button', { class: `hm-pick ${r.actCls}`, onclick: () => openSym(r.key), title: r.why },
          h('span', { class: 'n', text: `#${i + 1}` }),
          h('b', { text: r.label }),
          h('span', { class: `hm-badge ${r.actCls}`, text: r.action }),
          h('span', { class: 'sc', text: `${r.score}${r.deltaScore != null && r.deltaScore !== 0 ? (r.deltaScore > 0 ? ` ↑${r.deltaScore}` : ` ↓${Math.abs(r.deltaScore)}`) : ''}` }),
        )),
      );
    }

    function render() {
      const rows = sortedRows();
      renderPicks(rows);
      if (!rows.length) return;

      if (st.view === 'tiles') {
        const tiles = rows.filter((r) => r.ok).map((r) => h('button', {
          class: `hm-tile ${r.actCls}`,
          style: `background:${scoreBg(r.score)}`,
          title: `${r.label} (${r.tag}) · ${r.action} · Score ${r.score}/100\n${r.why}\nRSI ${fin(r.rsi) ? r.rsi.toFixed(1) : '-'} · ATR ${r.atrPct.toFixed(2)}%${r.bbSqz ? ` · BB SQZ ${r.bbBwPct}p` : ''}`,
          onclick: () => openSym(r.key),
        },
          h('div', { class: 'hm-t-top' }, h('b', { text: r.label }), h('small', { text: r.tag })),
          h('div', { class: 'hm-t-sc', text: `${r.score}` }),
          h('div', { class: 'hm-t-sub', text: `${r.action} · ${pctTxt(r.chgp)}` }),
          r.bbSqz ? h('span', { class: 'hm-t-sqz', text: `SQZ ${r.bbBwPct}p` }) : h('span', { class: 'hm-t-meta', text: `RSI ${fin(r.rsi) ? r.rsi.toFixed(0) : '-'} · ATR ${r.atrPct.toFixed(1)}%` }),
        ));
        body.replaceChildren(h('div', { class: 'hm-tiles' }, tiles));
        return;
      }

      const tbl = h('table', { class: 'hm-tbl' },
        h('thead', {}, h('tr', {},
          ['Symbol', 'Chg %', 'PA/SMC', 'EMA', 'RSI', 'MACD', 'BB', 'Zone', 'ATR%', 'Score', 'Δ Last', 'Action'].map((c) => h('th', { text: c })),
        )),
        h('tbody', {}, rows.map((r) => {
          if (!r.ok) {
            return h('tr', { class: 'hm-na' },
              h('td', {}, h('b', { text: r.label })),
              h('td', { colspan: 11, class: 'muted', text: r.error || 'Unavailable' }),
            );
          }
          const dTxt = r.deltaScore == null ? '—' : r.deltaScore === 0 ? '=' : (r.deltaScore > 0 ? `↑+${r.deltaScore}` : `↓${r.deltaScore}`);
          const dCls = r.deltaScore > 0 ? 'up' : r.deltaScore < 0 ? 'down' : 'muted';
          return h('tr', { class: 'hm-row', onclick: () => openSym(r.key), title: `${r.label} (${st.tf}): ${r.why}` },
            h('td', { class: 'hm-sym' }, h('b', { text: r.label }), h('small', { class: 'hm-tag', text: r.tag })),
            h('td', { style: `background:${heatBg(r.chgp, 3)}`, class: r.chgp >= 0 ? 'up' : 'down', text: pctTxt(r.chgp) }),
            h('td', { style: `background:${scoreBg(r.paScore)}`, class: r.paBias === 'bull' ? 'up' : r.paBias === 'bear' ? 'down' : 'muted', text: r.paLabel }),
            h('td', { style: `background:${heatBg(r.emaBias === 'bull' ? 2 : r.emaBias === 'bear' ? -2 : 0, 2.5)}`, class: r.emaBias === 'bull' ? 'up' : r.emaBias === 'bear' ? 'down' : 'muted', text: r.emaLabel }),
            h('td', { style: `background:${heatBg(fin(r.rsi) ? (r.rsi - 50) / 10 : 0, 2.5)}`, text: fin(r.rsi) ? r.rsi.toFixed(0) : '—' }),
            h('td', { style: `background:${heatBg(r.macdBias === 'bull' ? 1.5 : r.macdBias === 'bear' ? -1.5 : 0, 2.5)}`, class: r.macdBias === 'bull' ? 'up' : r.macdBias === 'bear' ? 'down' : 'muted', text: r.macdMom }),
            h('td', { class: r.bbSqz ? 'hm-sqz' : 'muted', text: r.bbSqz ? `SQZ ${r.bbBwPct}p` : (fin(r.bbPctB) ? `${r.bbPctB.toFixed(0)}%B` : '—') }),
            h('td', { class: r.zoneBias === 'bull' ? 'up' : r.zoneBias === 'bear' ? 'down' : 'muted', text: r.zone.startsWith('Discount') ? 'DISC' : r.zone.startsWith('Premium') ? 'PREM' : 'EQ' }),
            h('td', { class: 'muted', text: `${r.atrPct.toFixed(2)}%` }),
            h('td', { style: `background:${scoreBg(r.score)};font-weight:700`, text: `${r.score}` }),
            h('td', { class: dCls, style: 'font-size:10.5px;font-weight:700', text: dTxt }),
            h('td', {}, h('span', { class: `hm-badge ${r.actCls}`, text: r.action })),
          );
        })),
      );
      body.replaceChildren(h('div', { class: 'hm-scroll' }, tbl));
    }

    return {
      show() { st.visible = true; if (!st.rows.length) load(); },
      hide() { st.visible = false; },
      destroy() { st.visible = false; st.runId++; el.replaceChildren(); },
    };
  },
};
