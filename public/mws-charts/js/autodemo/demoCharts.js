// Lightweight Pure-DOM SVG Charts for AI Demo Visual Audit
// Zero external libraries, crisp in Dark & Light themes, mobile responsive.

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, kids = []) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of kids) if (c) el.appendChild(c);
  return el;
}

function fmtCompactUsd(val) {
  const n = Number(val) || 0;
  if (Math.abs(n) >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  return `$${n.toFixed(0)}`;
}

/**
 * Render Equity Curve SVG from closed trades chronology + live equity.
 */
export function buildEquityCurveSvg(startingBalance = 100000, closedTrades = [], liveEquity = 100000) {
  const startBal = Number(startingBalance) || 100000;
  const pts = [{ label: 'Start', eq: startBal }];
  const sorted = [...closedTrades].sort((a, b) => String(a.closedAt || '').localeCompare(String(b.closedAt || '')));
  let running = startBal;
  for (const t of sorted) {
    running += Number(t.totalPnlUsd || 0);
    pts.push({ label: t.display || 'Trade', eq: Number(running.toFixed(2)) });
  }
  pts.push({ label: 'Now', eq: Number(liveEquity) || running });

  const W = 480, H = 120, padL = 56, padR = 12, padT = 14, padB = 22;
  const vals = pts.map((p) => p.eq);
  const pad = Math.max(1, startBal * 0.001);
  let lo = Math.min(...vals, startBal - pad);
  let hi = Math.max(...vals, startBal + pad);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const xOf = (i) => padL + ((W - padL - padR) * i) / Math.max(1, pts.length - 1);
  const yOf = (v) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.eq).toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${xOf(pts.length - 1).toFixed(1)},${(H - padB).toFixed(1)} L${padL},${(H - padB).toFixed(1)} Z`;
  const baseY = yOf(startBal);
  const up = liveEquity >= startBal;
  const col = up ? 'var(--up, #10b981)' : 'var(--down, #ef4444)';

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ad-svg', preserveAspectRatio: 'none' }, [
    s('line', { x1: padL, y1: baseY, x2: W - padR, y2: baseY, stroke: 'var(--muted, #94a3b8)', 'stroke-dasharray': '3,3', 'stroke-width': 1, opacity: 0.5 }),
    s('path', { d: areaD, fill: col, opacity: 0.1 }),
    s('path', { d: lineD, fill: 'none', stroke: col, 'stroke-width': 2, 'stroke-linejoin': 'round' }),
    ...pts.map((p, i) => (i === 0 || i === pts.length - 1 || pts.length <= 16)
      ? s('circle', { cx: xOf(i), cy: yOf(p.eq), r: i === pts.length - 1 ? 3.2 : 2, fill: col })
      : null),
    s('text', { x: 6, y: padT + 4, fill: 'var(--muted, #94a3b8)', 'font-size': 9.5 }, [document.createTextNode(fmtCompactUsd(hi))]),
    s('text', { x: 6, y: H - padB, fill: 'var(--muted, #94a3b8)', 'font-size': 9.5 }, [document.createTextNode(fmtCompactUsd(lo))]),
    s('text', { x: padL, y: H - 6, fill: 'var(--muted, #94a3b8)', 'font-size': 9 }, [document.createTextNode(`Start ${fmtCompactUsd(startBal)}`)]),
    s('text', { x: W - padR, y: H - 6, fill: col, 'font-size': 9.5, 'font-weight': 600, 'text-anchor': 'end' }, [document.createTextNode(`Now $${Number(liveEquity).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)]),
  ]);
  return svg;
}

/**
 * Render horizontal multi-bar Pillar Breakdown (Trend, SMC, Ind, S/R, SMT, News).
 */
export function buildPillarBars(pillars = []) {
  const wrap = document.createElement('div');
  wrap.className = 'ad-pbars';
  for (const p of pillars) {
    const val = Math.max(0, Math.min(100, Number(p.score) || 50));
    const cls = val >= 60 ? 'up' : val <= 40 ? 'down' : 'mid';
    const row = document.createElement('div');
    row.className = 'ad-pbar';
    const lbl = document.createElement('span');
    lbl.textContent = String(p.name || '').slice(0, 14);
    const track = document.createElement('div');
    track.className = 'ad-pbar-t';
    const fill = document.createElement('i');
    fill.className = cls;
    fill.style.width = `${val}%`;
    track.append(fill);
    const num = document.createElement('b');
    num.className = cls;
    num.textContent = `${val}`;
    row.append(lbl, track, num);
    wrap.append(row);
  }
  return wrap;
}

/**
 * Render clean Win Probability vs Break-Even bar.
 */
export function buildWinProbBar(winProb) {
  const wrap = document.createElement('div');
  if (!winProb) return wrap;
  wrap.className = 'ad-wp';
  const good = Number(winProb.evUsd) >= 0;
  const top = document.createElement('div');
  top.className = 'ad-wp-top';
  const l = document.createElement('span');
  l.textContent = `Win prob ${winProb.winProbPct}% vs break-even ${winProb.beWrPct}%`;
  const r = document.createElement('b');
  r.className = good ? 'up' : 'down';
  const ev = Number(winProb.evUsd) || 0;
  r.textContent = `EV ${ev >= 0 ? '+' : '-'}$${Math.abs(ev).toFixed(2)} (${winProb.edgeStatus || '—'})`;
  top.append(l, r);

  const track = document.createElement('div');
  track.className = 'ad-wp-track';
  const fill = document.createElement('div');
  fill.className = `ad-wp-fill ${good ? 'up' : 'down'}`;
  fill.style.width = `${Math.max(4, Math.min(100, Number(winProb.winProbPct) || 0))}%`;
  const beMark = document.createElement('div');
  beMark.className = 'ad-wp-be';
  beMark.style.left = `${Math.max(4, Math.min(96, Number(winProb.beWrPct) || 50))}%`;
  beMark.title = `Break-even ${winProb.beWrPct}%`;
  track.append(fill, beMark);

  wrap.append(top, track);
  return wrap;
}

/**
 * Render concise Commission + Spread + Slippage breakdown line.
 */
export function buildCostBar(costObj) {
  const wrap = document.createElement('div');
  if (!costObj) return wrap;
  wrap.className = `ad-costbar ${costObj.highCostWarn ? 'warn' : ''}`;
  wrap.textContent = `Est. cost $${Number(costObj.totalCostUsd || 0).toFixed(2)} (${costObj.costPctOfRisk ?? 0}% of risk) — Comm $${Number(costObj.commTotalUsd || 0).toFixed(2)} · Spread $${Number(costObj.spreadUsd || 0).toFixed(2)} · Slip $${Number(costObj.slippageUsd || 0).toFixed(2)}`;
  return wrap;
}
