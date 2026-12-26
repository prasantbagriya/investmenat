// Exact MWS Charts dark-theme vector SVG generator matching public/mws-charts/js/core/chart.js
// and public/mws-charts/js/autodemo/demoChartOverlay.js pixel-for-pixel in palette, layout, and overlays.

const TH = {
  bg: '#0f0f0f',
  grid: 'rgba(242,242,242,0.06)',
  text: '#b2b5be',
  textStrong: '#dbdbdb',
  border: '#2a2e39',
  up: '#089981',
  down: '#f23645',
  volUp: 'rgba(8,153,129,0.35)',
  volDown: 'rgba(242,54,69,0.35)',
  watermark: 'rgba(178,181,190,0.06)',
  entryLong: '#2962ff',
  entryShort: '#f23645',
  entryArm: '#f59e0b',
  entryPlan: '#3b82f6',
  sl: '#f23645',
  tp: '#089981',
  pillBg: 'rgba(19,23,34,0.92)',
  chipBg: 'rgba(19,23,34,0.88)',
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decForPrice(px, symbol = '') {
  if (/JPY/i.test(String(symbol || ''))) return 3;
  const n = Math.abs(Number(px) || 0);
  if (n >= 1000) return 2;
  if (n >= 10) return 2;
  if (n >= 1) return 5;
  return 5;
}

function fmtPx(px, dec) {
  const n = Number(px);
  if (!Number.isFinite(n)) return '—';
  const d = dec ?? decForPrice(n);
  return n.toFixed(d);
}

function fmtVol(v) {
  const n = Number(v) || 0;
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
  return n.toFixed(n > 10 ? 0 : 2);
}

function fmtIstTick(rawTs, isDaily) {
  const t = Number(rawTs) || 0;
  if (t <= 0) return '';
  const ms = t > 1e11 ? t : t * 1000;
  try {
    if (isDaily) {
      return new Date(ms).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });
    }
    return new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '';
  }
}

function approxTextW(str, fontSize, bold = false) {
  let w = 0;
  for (const ch of String(str || '')) {
    if (' iIl1.,:;|·'.includes(ch)) w += fontSize * 0.29;
    else if ('MW%$@#'.includes(ch)) w += fontSize * 0.78;
    else w += fontSize * (bold ? 0.55 : 0.51);
  }
  return Math.ceil(w);
}

function usdShort(v) {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 2)}`;
}

function buildOverlayLines(item, phase) {
  const out = [];
  const entry = Number(item.entry);
  const sl = Number(item.currentSl ?? item.sl);
  const tp1 = Number(item.tp1);
  const tp2 = Number(item.tp2);
  const exit = Number(item.exitPrice);
  const isClosed = phase === 'CLOSE' || item.status === 'CLOSED';
  const isArmed = phase === 'ARMED' || item.status === 'ARMED';
  const isPartial = phase === 'TP1' || item.status === 'PARTIAL';
  const isPlan = phase === 'TEST';
  const isLong = String(item.side || 'LONG').toUpperCase() === 'LONG';

  if (Number.isFinite(entry) && entry > 0) {
    const eCol = isArmed ? TH.entryArm : isPlan ? TH.entryPlan : (isLong ? TH.entryLong : TH.entryShort);
    const riskUsd = Number(item.riskUsd ?? item.estRiskUsd ?? 0);
    const riskTxt = riskUsd > 0 ? ` · Risk $${riskUsd.toFixed(0)}` : '';
    const lotShort = item.lotLabel ? ` · ${String(item.lotLabel).split(' ')[0]}L` : '';
    const lbl = isClosed
      ? `AI ENTRY ${item.side}`
      : isArmed
        ? `AI ARMED ${item.side}${riskTxt}`
        : isPlan
          ? `AI PLAN ${item.side} · ${item.score ?? '—'}/100${riskTxt}`
          : `AI ${isPartial ? 'TP1→BE' : 'OPEN'} ${item.side}${lotShort}${riskTxt}`;
    out.push({ price: entry, color: eCol, dash: isClosed || (!isArmed && !isPlan) ? '' : '6,3', width: isPlan ? 1.3 : 1.6, label: lbl, role: 'entry' });
  }
  if (Number.isFinite(sl) && sl > 0) {
    out.push({ price: sl, color: TH.sl, dash: '4,3', width: 1.3, label: item.tp1Hit || isPartial ? 'SL (BE)' : 'SL', role: 'sl' });
  }
  if (Number.isFinite(tp1) && tp1 > 0) {
    out.push({ price: tp1, color: TH.tp, dash: '4,3', width: 1.3, label: item.tp1Hit || isPartial ? 'TP1 HIT' : 'TP1', role: 'tp1' });
  }
  if (Number.isFinite(tp2) && tp2 > 0) {
    out.push({ price: tp2, color: TH.tp, dash: '2,3', width: 1.1, label: 'TP2', role: 'tp2' });
  }
  if (isClosed && Number.isFinite(exit) && exit > 0) {
    const won = Number(item.totalPnlUsd || 0) >= 0;
    out.push({ price: exit, color: won ? TH.tp : TH.sl, dash: '', width: 1.7, label: `EXIT · ${item.exitReason || 'CLOSED'} · ${usdShort(item.totalPnlUsd)}`, role: 'exit' });
  }
  return out;
}

export function buildMwsChartSvg(phase, trade = {}, bars = [], { istTime = '' } = {}) {
  const W = 1280;
  const H = 720;
  const AXIS_W = 84;
  const TIME_H = 30;
  const plotX0 = 0;
  const plotY0 = 0;
  const plotW = W - AXIS_W;
  const plotH = H - TIME_H;
  const padT = 62;
  const padB = 34;

  const slice = Array.isArray(bars) ? bars.slice(-90).filter((b) => Number.isFinite(Number(b?.c)) && Number(b.c) > 0) : [];
  const rightOffsetBars = 12; // matches chart.js rightOffset feel
  const totalSlots = Math.max(slice.length + rightOffsetBars, 24);
  const step = (plotW - 14) / totalSlots;
  const candleW = Math.max(3, Math.min(14, step * 0.72));

  const lastBar = slice.length ? slice[slice.length - 1] : null;
  const prevBar = slice.length >= 2 ? slice[slice.length - 2] : lastBar;
  const dec = decForPrice(trade.entry || lastBar?.c || 1, trade.display || trade.symbol || '');
  const tf = String(trade.tf || '15m');
  const display = String(trade.display || trade.symbol || 'CHART');
  const isDaily = /D|W|M/.test(tf) && !/^\d+m$/.test(tf);

  let lo = Infinity;
  let hi = -Infinity;
  let maxVol = 0;
  for (const b of slice) {
    lo = Math.min(lo, Number(b.l));
    hi = Math.max(hi, Number(b.h));
    maxVol = Math.max(maxVol, Number(b.v) || 0);
  }
  const lines = buildOverlayLines(trade, phase);
  for (const L of lines) {
    lo = Math.min(lo, L.price);
    hi = Math.max(hi, L.price);
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    const ref = Number(trade.entry || 100);
    lo = ref * 0.99;
    hi = ref * 1.01;
  }
  const mgn = (hi - lo) * 0.1;
  lo -= mgn;
  hi += mgn;
  const span = hi - lo || 1;
  const yOf = (p) => padT + (1 - (p - lo) / span) * (plotH - padT - padB);
  const xOf = (i) => plotX0 + 8 + i * step + step * 0.5;

  const parts = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Roboto, sans-serif">`);
  parts.push(`<rect width="${W}" height="${H}" fill="${TH.bg}"/>`);

  // Horizontal & vertical gridlines (exact rgba(242,242,242,0.06))
  const priceTicks = 7;
  for (let i = 0; i <= priceTicks; i++) {
    const pVal = lo + (span * i) / priceTicks;
    const y = Math.round(yOf(pVal)) + 0.5;
    if (y < 6 || y > plotH - 4) continue;
    parts.push(`<line x1="0" y1="${y}" x2="${plotW}" y2="${y}" stroke="${TH.grid}" stroke-width="1"/>`);
    parts.push(`<text x="${plotW + 8}" y="${y + 4}" fill="${TH.text}" font-size="11.5" font-weight="400">${esc(fmtPx(pVal, dec))}</text>`);
  }

  const timeTickStep = Math.max(1, Math.round(slice.length / 8));
  for (let i = 0; i < slice.length; i += timeTickStep) {
    const x = Math.round(xOf(i)) + 0.5;
    parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${plotH}" stroke="${TH.grid}" stroke-width="1"/>`);
    const lbl = fmtIstTick(slice[i].t, isDaily);
    if (lbl) parts.push(`<text x="${x}" y="${plotH + 19}" fill="${TH.text}" font-size="11" text-anchor="middle">${esc(lbl)}</text>`);
  }

  // Watermark (exact MWS Charts centered subtle watermark)
  parts.push(`<text x="${plotW / 2}" y="${plotH / 2 - 6}" fill="${TH.watermark}" font-size="72" font-weight="700" text-anchor="middle">${esc(display)}</text>`);
  parts.push(`<text x="${plotW / 2}" y="${plotH / 2 + 34}" fill="${TH.watermark}" font-size="28" font-weight="700" text-anchor="middle">${esc(tf)}</text>`);

  // Subtle R:R shaded zones on rightmost 28% (exact demoChartOverlay.js style)
  const entryL = lines.find((l) => l.role === 'entry');
  const slL = lines.find((l) => l.role === 'sl');
  const tp1L = lines.find((l) => l.role === 'tp1');
  const isClosed = phase === 'CLOSE' || trade.status === 'CLOSED';
  if (entryL && !isClosed && (slL || tp1L)) {
    const bandW = Math.min(340, Math.max(140, plotW * 0.28));
    const bandX = plotW - bandW;
    const yE = yOf(entryL.price);
    if (slL) {
      const yS = yOf(slL.price);
      const top = Math.max(0, Math.min(yE, yS));
      const bot = Math.min(plotH, Math.max(yE, yS));
      if (bot > top + 1) parts.push(`<rect x="${bandX}" y="${top.toFixed(1)}" width="${bandW}" height="${(bot - top).toFixed(1)}" fill="rgba(242,54,69,0.09)"/>`);
    }
    if (tp1L) {
      const yT = yOf(tp1L.price);
      const top = Math.max(0, Math.min(yE, yT));
      const bot = Math.min(plotH, Math.max(yE, yT));
      if (bot > top + 1) parts.push(`<rect x="${bandX}" y="${top.toFixed(1)}" width="${bandW}" height="${(bot - top).toFixed(1)}" fill="rgba(8,153,129,0.09)"/>`);
    }
  }

  // Volume histogram (bottom 18% of plot)
  if (maxVol > 0) {
    const vh = plotH * 0.17;
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      const v = Number(b.v) || 0;
      if (v <= 0) continue;
      const hBar = Math.max(1, (v / maxVol) * vh);
      const bull = Number(b.c) >= Number(b.o);
      const x = xOf(i) - candleW / 2;
      parts.push(`<rect x="${x.toFixed(1)}" y="${(plotH - hBar).toFixed(1)}" width="${candleW.toFixed(1)}" height="${hBar.toFixed(1)}" fill="${bull ? TH.volUp : TH.volDown}"/>`);
    }
  }

  // Candlesticks (#089981 up / #f23645 down)
  if (slice.length > 0) {
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      const o = Number(b.o), h = Number(b.h), l = Number(b.l), c = Number(b.c);
      const bull = c >= o;
      const col = bull ? TH.up : TH.down;
      const xc = xOf(i);
      const yH = yOf(h), yL = yOf(l);
      const yTop = Math.min(yOf(o), yOf(c));
      const yBot = Math.max(yOf(o), yOf(c));
      const bh = Math.max(1.5, yBot - yTop);
      parts.push(`<line x1="${xc.toFixed(1)}" y1="${yH.toFixed(1)}" x2="${xc.toFixed(1)}" y2="${yL.toFixed(1)}" stroke="${col}" stroke-width="1.2"/>`);
      parts.push(`<rect x="${(xc - candleW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${col}"/>`);
    }
  } else {
    parts.push(`<text x="${plotW / 2}" y="${plotH / 2}" fill="${TH.text}" font-size="16" text-anchor="middle">No candle feed available</text>`);
  }

  // Live price dashed line + right-axis tag
  const placedAxisY = [];
  if (lastBar) {
    const ltp = Number(lastBar.c);
    const ltpBull = ltp >= Number(lastBar.o);
    const ltpCol = ltpBull ? TH.up : TH.down;
    const ly = Math.round(yOf(ltp)) + 0.5;
    placedAxisY.push(ly);
    parts.push(`<line x1="0" y1="${ly}" x2="${plotW}" y2="${ly}" stroke="${ltpCol}" stroke-width="1" stroke-dasharray="2,2" opacity="0.85"/>`);
    parts.push(`<rect x="${plotW + 1}" y="${(ly - 10).toFixed(1)}" width="${AXIS_W - 4}" height="20" rx="2" fill="${ltpCol}"/>`);
    parts.push(`<text x="${plotW + 7}" y="${(ly + 4).toFixed(1)}" fill="#ffffff" font-size="11.5" font-weight="700">${esc(fmtPx(ltp, dec))}</text>`);
  }

  // AI Demo overlay lines + rounded pills + right-axis labels (exact demoChartOverlay.js!)
  const placedPillY = [];
  for (const L of lines) {
    const yRaw = yOf(L.price);
    if (!Number.isFinite(yRaw) || yRaw < 8 || yRaw > plotH - 8) continue;
    const y = Math.round(yRaw) + 0.5;
    const dashAttr = L.dash ? ` stroke-dasharray="${L.dash}"` : '';
    parts.push(`<line x1="0" y1="${y}" x2="${plotW}" y2="${y}" stroke="${L.color}" stroke-width="${L.width}"${dashAttr}/>`);

    let pillY = y;
    for (const py of placedPillY) {
      if (Math.abs(py - pillY) < 24) pillY = py - 24;
    }
    pillY = Math.max(46, Math.min(plotH - 42, pillY));
    placedPillY.push(pillY);

    const txt = `${L.label}   ${fmtPx(L.price, dec)}`;
    const pw = approxTextW(txt, 11.5, true) + 18;
    const ph = 21;
    const px = plotW - pw - 12;
    const pyTop = pillY - ph / 2;
    const txtCol = L.color === TH.tp ? '#10b981' : L.color;
    parts.push(`<rect x="${px.toFixed(1)}" y="${pyTop.toFixed(1)}" width="${pw}" height="${ph}" rx="3" fill="${TH.pillBg}" stroke="${L.color}" stroke-width="1.1"/>`);
    parts.push(`<text x="${(px + 9).toFixed(1)}" y="${(pillY + 4).toFixed(1)}" fill="${txtCol}" font-size="11.5" font-weight="700">${esc(txt)}</text>`);

    let axY = y;
    for (const ay of placedAxisY) {
      if (Math.abs(ay - axY) < 21) axY = ay - 21;
    }
    axY = Math.max(12, Math.min(plotH - 12, axY));
    placedAxisY.push(axY);
    parts.push(`<rect x="${plotW + 1}" y="${(axY - 10).toFixed(1)}" width="${AXIS_W - 4}" height="20" rx="2" fill="${L.color}"/>`);
    parts.push(`<text x="${plotW + 7}" y="${(axY + 4).toFixed(1)}" fill="#ffffff" font-size="11" font-weight="700">${esc(fmtPx(L.price, dec))}</text>`);
  }

  // Axis divider borders (#2a2e39)
  parts.push(`<line x1="${plotW + 0.5}" y1="0" x2="${plotW + 0.5}" y2="${H}" stroke="${TH.border}" stroke-width="1"/>`);
  parts.push(`<line x1="0" y1="${plotH + 0.5}" x2="${W}" y2="${plotH + 0.5}" stroke="${TH.border}" stroke-width="1"/>`);

  // Top-left MWS Charts OHLC Legend strip (NO boxy banner!)
  if (lastBar) {
    const o = Number(lastBar.o), h = Number(lastBar.h), l = Number(lastBar.l), c = Number(lastBar.c);
    const chg = prevBar ? c - Number(prevBar.c) : c - o;
    const chgPct = prevBar && Number(prevBar.c) > 0 ? (chg / Number(prevBar.c)) * 100 : 0;
    const chgCol = chg >= 0 ? TH.up : TH.down;
    const titleStr = `${display} · ${tf}`;
    const titleW = approxTextW(titleStr, 15.5, true);
    parts.push(`<text x="14" y="25" fill="${TH.textStrong}" font-size="15.5" font-weight="700">${esc(titleStr)}</text>`);
    parts.push(`<circle cx="${14 + titleW + 14}" cy="20" r="4" fill="${TH.up}"/>`);
    const ohlcX = 14 + titleW + 28;
    const ohlcTxt = `<tspan fill="${TH.text}">O </tspan><tspan fill="${chgCol}">${fmtPx(o, dec)}</tspan>`
      + `<tspan fill="${TH.text}">   H </tspan><tspan fill="${chgCol}">${fmtPx(h, dec)}</tspan>`
      + `<tspan fill="${TH.text}">   L </tspan><tspan fill="${chgCol}">${fmtPx(l, dec)}</tspan>`
      + `<tspan fill="${TH.text}">   C </tspan><tspan fill="${chgCol}">${fmtPx(c, dec)}</tspan>`
      + `<tspan fill="${chgCol}">   ${chg >= 0 ? '+' : ''}${chg.toFixed(dec)} (${chg >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</tspan>`;
    parts.push(`<text x="${ohlcX}" y="24" font-size="12.5" font-weight="400">${ohlcTxt}</text>`);
    parts.push(`<text x="14" y="44" font-size="12" fill="${TH.text}">Volume <tspan fill="${chgCol}">${esc(fmtVol(lastBar.v))}</tspan></text>`);
  } else {
    parts.push(`<text x="14" y="25" fill="${TH.textStrong}" font-size="15.5" font-weight="700">${esc(`${display} · ${tf}`)}</text>`);
  }
  if (istTime) {
    parts.push(`<text x="${plotW - 12}" y="23" fill="${TH.text}" font-size="11" text-anchor="end">${esc(istTime)}</text>`);
  }

  // Bottom-left AI Demo summary chip (exact demoChartOverlay.js lines 231-252!)
  const statusTxt = phase === 'CLOSE'
    ? (trade.postMortem?.outcome || 'CLOSED')
    : phase === 'ARMED' ? 'ARMED' : phase === 'TP1' ? 'TP1 HIT' : phase === 'TEST' ? 'PREVIEW' : (trade.status || 'OPEN');
  const chipParts = [
    'AI Demo',
    `${display} ${tf}`,
    trade.side || '',
    trade.score != null ? `${trade.score}/100` : '',
    trade.checklistPassed != null ? `${trade.checklistPassed}/9` : '',
    statusTxt,
  ].filter(Boolean);
  const chipTxt = chipParts.join(' · ');
  const chipW = approxTextW(chipTxt, 12, false) + 18;
  const chipY = plotH - 34;
  parts.push(`<rect x="12" y="${chipY}" width="${chipW}" height="24" rx="3" fill="${TH.chipBg}" stroke="${TH.border}" stroke-width="1"/>`);
  parts.push(`<text x="22" y="${chipY + 16}" fill="${TH.textStrong}" font-size="12" font-weight="400">${esc(chipTxt)}</text>`);

  // Subtle corner "IST" axis label
  parts.push(`<text x="${plotW + AXIS_W / 2}" y="${plotH + 19}" fill="${TH.text}" font-size="10.5" text-anchor="middle">IST</text>`);

  parts.push('</svg>');
  return parts.join('');
}

export function isShortTimeframe(tf) {
  return ['1m', '3m', '5m', '10m', '15m'].includes(String(tf || '').trim());
}

export function formatFullTradePlanCaption(phase, trade = {}, { istTime = '' } = {}) {
  const tf = String(trade.tf || '1H');
  const shortTag = isShortTimeframe(tf) ? ' [SHORT TF]' : '';
  const sym = String(trade.display || trade.symbol || '—');
  const side = String(trade.side || '—');
  const grade = trade.convictionGrade ? ` [${trade.convictionGrade}]` : '';
  const head = {
    OPEN: `OPEN${grade} · ${side} · ${sym} · ${tf}${shortTag}`,
    ARMED: `ARMED PLAN${grade} · ${side} · ${sym} · ${tf}${shortTag}`,
    TP1: `TP1 HIT (SL->BE) · ${side} · ${sym} · ${tf}${shortTag}`,
    CLOSE: `${trade.postMortem?.outcome === 'WIN' ? 'CLOSED WIN' : 'CLOSED LOSS'} · ${side} · ${sym} · ${tf}${shortTag}`,
    TEST: `SAMPLE CHART PLAN · ${side} · ${sym} · ${tf}${shortTag}`,
  }[phase] || `${phase} · ${sym} · ${tf}`;

  const entry = Number(trade.entry);
  const sl = Number(trade.currentSl ?? trade.sl);
  const tp1 = Number(trade.tp1);
  const tp2 = Number(trade.tp2);
  const rDist = Number.isFinite(entry) && Number.isFinite(sl) ? Math.abs(entry - sl) : 0;
  const rr1 = rDist > 0 && Number.isFinite(tp1) ? (Math.abs(tp1 - entry) / rDist).toFixed(2) : '—';
  const rr2 = rDist > 0 && Number.isFinite(tp2) ? (Math.abs(tp2 - entry) / rDist).toFixed(2) : '—';
  const risk = Number(trade.riskUsd || 0);
  const cost = Number(trade.costs?.totalCostUsd || 0);
  const costPct = Number(trade.costs?.costPctOfRisk || (risk > 0 ? (cost / risk) * 100 : 0));
  const wp = trade.winProb || {};
  const htf = trade.htfBias || trade.entryMeta?.htfBias || '—';
  const smc = trade.checklistPassed != null ? `${trade.checklistPassed}/9` : '—';
  const score = trade.score != null ? `${trade.score}/100` : '—';

  const lines = [
    `[${head}]`,
    `Setup: ${trade.tradeType || 'Quant Plan'} | Score: ${score} | SMC: ${smc} | HTF: ${htf}`,
    `Entry: ${fmtPx(entry)} | SL: ${fmtPx(sl)}${trade.tp1Hit ? ' (BE)' : ''}`,
    `TP1: ${fmtPx(tp1)} (1:${rr1}) | TP2: ${fmtPx(tp2)} (1:${rr2})`,
    `Lot: ${trade.lotLabel || '—'} | Risk: $${risk.toFixed(2)} | Cost: $${cost.toFixed(2)} (${costPct.toFixed(1)}%)`,
  ];
  if (wp.winProbPct != null) {
    lines.push(`Win%: ${wp.winProbPct}% vs BE ${wp.beWrPct ?? '—'}% | EV: ${wp.evUsd != null ? `$${Number(wp.evUsd).toFixed(2)}` : '—'}`);
  }
  if (phase === 'ARMED' && trade.expiresAt) {
    lines.push(`Status: Waiting entry trigger | News: ${trade.newsRisk || 'LOW'}`);
  }
  if (phase === 'CLOSE') {
    lines.push(`Exit: ${fmtPx(trade.exitPrice)} (${trade.exitReason || 'CLOSE'}) | NET: ${(trade.totalPnlUsd || 0) >= 0 ? '+' : '-'}$${Math.abs(trade.totalPnlUsd || 0).toFixed(2)}`);
    if (trade.postMortem?.summary) lines.push(String(trade.postMortem.summary).slice(0, 180));
  } else if (trade.planReason) {
    lines.push(`Reason: ${String(trade.planReason).slice(0, 220)}`);
  }
  if (isShortTimeframe(tf) && trade.entryMeta?.mtfAlign?.summary) {
    lines.push(`MTF: ${String(trade.entryMeta.mtfAlign.summary).slice(0, 120)}`);
  } else if (trade.triggerNote) {
    lines.push(`Trigger: ${String(trade.triggerNote).slice(0, 100)}`);
  }
  if (istTime) lines.push(`Time: ${istTime}`);
  return lines.join('\n').slice(0, 1000);
}
