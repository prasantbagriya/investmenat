// Lightweight Pure-DOM SVG Charts for AI Demo ($100) Visual Audit
// Zero external libraries, crisp in Dark & Light themes, mobile responsive.

const NS = 'http://www.w3.org/2000/svg';
function s(tag, attrs = {}, kids = []) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, String(v));
  for (const c of kids) if (c) el.appendChild(c);
  return el;
}

/**
 * Render $100 Equity Curve SVG from closed trades chronology + live equity.
 */
export function buildEquityCurveSvg(startingBalance = 100, closedTrades = [], liveEquity = 100) {
  const pts = [{ label: 'Start', eq: Number(startingBalance) || 100 }];
  const sorted = [...closedTrades].sort((a, b) => String(a.closedAt || '').localeCompare(String(b.closedAt || '')));
  let running = Number(startingBalance) || 100;
  for (const t of sorted) {
    running += Number(t.totalPnlUsd || 0);
    pts.push({ label: t.display || 'Trade', eq: Number(running.toFixed(2)) });
  }
  pts.push({ label: 'Now', eq: Number(liveEquity) || running });

  const W = 420, H = 120, padL = 42, padR = 12, padT = 14, padB = 22;
  const vals = pts.map((p) => p.eq);
  let lo = Math.min(...vals, startingBalance - 1);
  let hi = Math.max(...vals, startingBalance + 1);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const xOf = (i) => padL + ((W - padL - padR) * i) / Math.max(1, pts.length - 1);
  const yOf = (v) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);

  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${xOf(i).toFixed(1)},${yOf(p.eq).toFixed(1)}`).join(' ');
  const areaD = `${lineD} L${xOf(pts.length - 1).toFixed(1)},${(H - padB).toFixed(1)} L${padL},${(H - padB).toFixed(1)} Z`;
  const baseY = yOf(startingBalance);
  const up = liveEquity >= startingBalance;
  const col = up ? 'var(--up, #10b981)' : 'var(--down, #ef4444)';

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ad-svg', preserveAspectRatio: 'none' }, [
    s('line', { x1: padL, y1: baseY, x2: W - padR, y2: baseY, stroke: 'var(--muted, #94a3b8)', 'stroke-dasharray': '3,3', 'stroke-width': 1, opacity: 0.6 }),
    s('path', { d: areaD, fill: col, opacity: 0.12 }),
    s('path', { d: lineD, fill: 'none', stroke: col, 'stroke-width': 2.2, 'stroke-linejoin': 'round' }),
    ...pts.map((p, i) => (i === 0 || i === pts.length - 1 || pts.length <= 16)
      ? s('circle', { cx: xOf(i), cy: yOf(p.eq), r: i === pts.length - 1 ? 3.5 : 2.3, fill: col })
      : null),
    s('text', { x: 4, y: padT + 4, fill: 'var(--muted, #94a3b8)', 'font-size': 9.5 }, [document.createTextNode(`$${hi.toFixed(1)}`)]),
    s('text', { x: 4, y: H - padB, fill: 'var(--muted, #94a3b8)', 'font-size': 9.5 }, [document.createTextNode(`$${lo.toFixed(1)}`)]),
    s('text', { x: padL, y: H - 6, fill: 'var(--muted, #94a3b8)', 'font-size': 9 }, [document.createTextNode('Start $100')]),
    s('text', { x: W - padR, y: H - 6, fill: col, 'font-size': 9.5, 'font-weight': 700, 'text-anchor': 'end' }, [document.createTextNode(`Now $${Number(liveEquity).toFixed(2)}`)]),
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
    lbl.textContent = String(p.name || '').slice(0, 12);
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
 * Render visual Win Probability vs Break-Even bar.
 */
export function buildWinProbBar(winProb) {
  const wrap = document.createElement('div');
  if (!winProb) return wrap;
  wrap.className = 'ad-wp';
  const good = winProb.evUsd >= 0;
  wrap.innerHTML = '';
  const top = document.createElement('div');
  top.className = 'ad-wp-top';
  const l = document.createElement('span');
  l.textContent = `Win Prob: ${winProb.winProbPct}% vs BE ${winProb.beWrPct}%`;
  const r = document.createElement('b');
  r.className = good ? 'up' : 'down';
  r.textContent = `EV ${winProb.evUsd >= 0 ? '+' : '-'}$${Math.abs(winProb.evUsd).toFixed(2)} (${winProb.edgeStatus})`;
  top.append(l, r);

  const track = document.createElement('div');
  track.className = 'ad-wp-track';
  const fill = document.createElement('div');
  fill.className = `ad-wp-fill ${good ? 'up' : 'down'}`;
  fill.style.width = `${Math.max(4, Math.min(100, winProb.winProbPct))}%`;
  const beMark = document.createElement('div');
  beMark.className = 'ad-wp-be';
  beMark.style.left = `${Math.max(4, Math.min(96, winProb.beWrPct))}%`;
  beMark.title = `Break-even WR ${winProb.beWrPct}%`;
  track.append(fill, beMark);

  wrap.append(top, track);
  return wrap;
}

/**
 * Render Gross → Commission + Spread + Slippage → NET mini breakdown bar.
 */
export function buildCostBar(costObj) {
  const wrap = document.createElement('div');
  if (!costObj) return wrap;
  wrap.className = `ad-costbar ${costObj.highCostWarn ? 'warn' : ''}`;
  wrap.textContent = `Fees: Comm $${Number(costObj.commTotalUsd || 0).toFixed(3)} · Spread $${Number(costObj.spreadUsd || 0).toFixed(3)} · Slip $${Number(costObj.slippageUsd || 0).toFixed(3)} = Total $${Number(costObj.totalCostUsd || 0).toFixed(3)} (${costObj.costPctOfRisk ?? 0}% of Risk)`;
  return wrap;
}
