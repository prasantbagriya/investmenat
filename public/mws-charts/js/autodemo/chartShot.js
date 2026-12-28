// Annotated Offscreen Canvas Screenshot Generator & Server Cloud-Sync Client
// Captures real candlestick + Entry/SL/TP1/TP2/Exit snapshots for ANY symbol (even in background)
// and syncs them via the parent React app to owner-private Firebase Firestore (users/{uid}/cloudSync).

export function fmtIstFull(msOrIso = Date.now()) {
  try {
    const d = new Date(msOrIso);
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }) + ' IST';
  } catch {
    return new Date().toISOString();
  }
}

function fmtPx(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (Math.abs(v) >= 10) return v.toFixed(2);
  return v.toFixed(5);
}

/**
 * Render a crisp 2x HiDPI (1520x856, exact 16:9) lossless PNG trade screenshot from exact OHLCV bars.
 */
export function renderTradeScreenshot({ phase = 'OPEN', trade, bars = null, extraText = '' }) {
  if (typeof document === 'undefined') return null;
  const W = 760, H = 428;
  const SCALE = 2; // 1520x856 crisp HiDPI output matching 16:9 server SVG
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(SCALE, SCALE);

  const isWin = phase === 'CLOSE' && (trade.totalPnlUsd || 0) > 0.005;
  const isLoss = phase === 'CLOSE' && (trade.totalPnlUsd || 0) < -0.005;
  const isLong = String(trade.side || 'LONG').toUpperCase() === 'LONG';
  const entryPx = Number(trade.entry);
  const slPx = Number(trade.currentSl ?? trade.sl);
  const tp1Px = Number(trade.tp1);
  const tp2Px = Number(trade.tp2);
  const accent = phase === 'CLOSE' ? (isWin ? '#089981' : isLoss ? '#f23645' : '#f59e0b') : phase === 'TP1' ? '#089981' : phase === 'ARMED' ? '#f59e0b' : (isLong ? '#2962ff' : '#f23645');

  // Exact MWS Charts / Telegram dark theme (#0f0f0f, #089981 up, #f23645 down, #2a2e39 grid/border)
  ctx.fillStyle = '#0f0f0f';
  ctx.fillRect(0, 0, W, H);

  // Clean MWS Charts OHLC Legend text (NO colored header box / banner!)
  const capturedAt = new Date().toISOString();
  const capturedIst = fmtIstFull(capturedAt);
  ctx.textBaseline = 'middle';
  const titleStr = `${trade.display || trade.symbol} · ${trade.tf || '1H'}`;
  ctx.fillStyle = '#dbdbdb';
  ctx.font = 'bold 13.5px Roboto, Inter, -apple-system, sans-serif';
  ctx.fillText(titleStr, 14, 18);
  const titleW = ctx.measureText(titleStr).width;
  ctx.fillStyle = '#089981';
  ctx.beginPath();
  ctx.arc(14 + titleW + 12, 18, 3.5, 0, Math.PI * 2);
  ctx.fill();

  const lastIdx = bars?.close?.length ? bars.close.length - 1 : -1;
  if (lastIdx >= 0) {
    const o = bars.open[lastIdx], hiB = bars.high[lastIdx], loB = bars.low[lastIdx], c = bars.close[lastIdx];
    const chgCol = c >= o ? '#089981' : '#f23645';
    ctx.font = '11px Roboto, monospace';
    ctx.fillStyle = '#b2b5be';
    ctx.fillText(`O `, 14 + titleW + 24, 18);
    ctx.fillStyle = chgCol;
    ctx.fillText(`${fmtPx(o)}  H ${fmtPx(hiB)}  L ${fmtPx(loB)}  C ${fmtPx(c)}`, 14 + titleW + 38, 18);
  }

  ctx.fillStyle = '#b2b5be';
  ctx.font = '10.5px Roboto, Inter, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(capturedIst, W - 94, 18);
  ctx.textAlign = 'left';

  // Plot area
  const padL = 10, padR = 88, padT = 36, padB = 28;
  const pW = W - padL - padR;
  const pH = H - padT - padB;

  const totalBars = bars?.close?.length || 0;
  const count = Math.min(72, totalBars);
  const start = totalBars - count;

  const levels = [entryPx, slPx, tp1Px, tp2Px, Number(trade.exitPrice)].filter((x) => Number.isFinite(x) && x > 0);
  let lo = Infinity, hi = -Infinity;
  for (let i = start; i < totalBars; i++) {
    if (bars.low[i] < lo) lo = bars.low[i];
    if (bars.high[i] > hi) hi = bars.high[i];
  }
  for (const lv of levels) {
    if (lv < lo) lo = lv;
    if (lv > hi) hi = lv;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) {
    const e = Number(trade.entry) || 100;
    lo = e * 0.99;
    hi = e * 1.01;
  }
  const margin = (hi - lo) * 0.1;
  lo -= margin;
  hi += margin;
  const yOf = (px) => padT + ((hi - px) / (hi - lo)) * pH;

  // R:R shaded zones matching Telegram chartSvg.js
  if (Number.isFinite(entryPx) && entryPx > 0 && Number.isFinite(slPx) && slPx > 0) {
    const ey = yOf(entryPx);
    const sy = yOf(slPx);
    ctx.fillStyle = 'rgba(242,54,69,0.12)';
    ctx.fillRect(padL, Math.min(ey, sy), pW, Math.abs(sy - ey));
  }
  const tpTarget = Number.isFinite(tp2Px) && tp2Px > 0 ? tp2Px : tp1Px;
  if (Number.isFinite(entryPx) && entryPx > 0 && Number.isFinite(tpTarget) && tpTarget > 0) {
    const ey = yOf(entryPx);
    const ty = yOf(tpTarget);
    ctx.fillStyle = 'rgba(8,153,129,0.12)';
    ctx.fillRect(padL, Math.min(ey, ty), pW, Math.abs(ty - ey));
  }

  // Exact rgba(242,242,242,0.06) gridlines
  ctx.strokeStyle = 'rgba(242,242,242,0.06)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 5; g++) {
    const gy = Math.round(padT + (pH * g) / 5) + 0.5;
    const gpx = hi - ((hi - lo) * g) / 5;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(W - padR, gy);
    ctx.stroke();
    ctx.fillStyle = '#b2b5be';
    ctx.font = '10px Roboto, monospace';
    ctx.fillText(fmtPx(gpx), W - padR + 8, gy);
  }

  // Candlesticks + Volume histogram (no mismatched blue EMA overlay)
  if (count >= 2) {
    const step = pW / count;
    const cw = Math.max(2, Math.floor(step * 0.68));
    let maxV = 0;
    for (let i = start; i < totalBars; i++) maxV = Math.max(maxV, bars.volume?.[i] || 0);

    for (let k = 0; k < count; k++) {
      const i = start + k;
      const o = bars.open[i], hiB = bars.high[i], loB = bars.low[i], c = bars.close[i];
      const cx = Math.floor(padL + k * step + step / 2) + 0.5;
      const up = c >= o;

      if (maxV > 0 && bars.volume?.[i]) {
        const vh = (bars.volume[i] / maxV) * 34;
        ctx.fillStyle = up ? 'rgba(8,153,129,0.35)' : 'rgba(242,54,69,0.35)';
        ctx.fillRect(cx - cw / 2, padT + pH - vh, cw, vh);
      }

      ctx.strokeStyle = up ? '#089981' : '#f23645';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(hiB));
      ctx.lineTo(cx, yOf(loB));
      ctx.stroke();

      const yTop = Math.min(yOf(o), yOf(c));
      const bh = Math.max(1.5, Math.abs(yOf(c) - yOf(o)));
      ctx.fillStyle = up ? '#089981' : '#f23645';
      ctx.fillRect(cx - cw / 2, yTop, cw, bh);
    }
  } else {
    ctx.fillStyle = '#b2b5be';
    ctx.font = '12.5px Roboto, sans-serif';
    ctx.fillText('Price snapshot (no bars cached at capture time)', padL + 20, padT + pH / 2);
  }

  // Right price-scale border & time-axis border (#2a2e39) — matches Telegram chartSvg.js
  ctx.strokeStyle = '#2a2e39';
  ctx.beginPath();
  ctx.moveTo(W - padR + 0.5, 0);
  ctx.lineTo(W - padR + 0.5, H);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, H - padB + 0.5);
  ctx.lineTo(W, H - padB + 0.5);
  ctx.stroke();

  // Horizontal level lines + crisp MWS pill tags
  const drawLvl = (price, label, color, dash = [4, 3]) => {
    const val = Number(price);
    if (!Number.isFinite(val) || val <= 0) return;
    const ly = Math.round(yOf(val)) + 0.5;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.3;
    if (dash.length) ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(padL, ly);
    ctx.lineTo(W - padR, ly);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(W - padR + 3, ly - 8.5, 81, 17, 2);
    else ctx.rect(W - padR + 3, ly - 8.5, 81, 17);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9.5px Roboto, monospace';
    ctx.fillText(`${label} ${fmtPx(val)}`.slice(0, 14), W - padR + 7, ly);
  };

  drawLvl(entryPx, 'EN', isLong ? '#2962ff' : '#f23645', phase === 'ARMED' ? [6, 3] : []);
  drawLvl(slPx, trade.tp1Hit ? 'BE' : 'SL', '#f23645', [4, 3]);
  drawLvl(tp1Px, 'TP1', '#089981', [4, 3]);
  drawLvl(tp2Px, 'TP2', '#089981', [2, 3]);
  if (phase === 'CLOSE' && Number(trade.exitPrice) > 0) {
    const ey = yOf(Number(trade.exitPrice));
    ctx.fillStyle = isWin ? '#089981' : isLoss ? '#f23645' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(W - padR - 14, ey, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Bottom-left compact AI Demo chip matching Telegram chartSvg.js (NO heavy bottom bar!)
  const costTot = trade.costs?.totalCostUsd ?? trade.costEst?.totalCostUsd ?? 0;
  const wp = trade.winProb?.winProbPct ?? '—';
  const net = Number(trade.totalPnlUsd || 0);
  const chipTxt = `AI Demo · ${trade.display || trade.symbol} ${trade.tf || '1H'} · ${trade.side || ''} · ${trade.entryMeta?.score ?? '—'}/100 · ${phase === 'CLOSE' ? (isWin ? 'WIN' : isLoss ? 'LOSS' : 'BE') : phase}`;
  ctx.font = '11px Roboto, Inter, sans-serif';
  const chipW = ctx.measureText(chipTxt).width + 18;
  const chipY = H - padB - 30;
  ctx.fillStyle = 'rgba(19,23,34,0.88)';
  ctx.strokeStyle = '#2a2e39';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(12, chipY, chipW, 22, 3);
  else ctx.rect(12, chipY, chipW, 22);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#dbdbdb';
  ctx.fillText(chipTxt, 21, chipY + 11);
  ctx.fillStyle = '#b2b5be';
  ctx.font = '10px Roboto, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('IST', W - padR / 2, H - padB / 2);
  ctx.textAlign = 'left';
  void wp;
  void extraText;

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > 400_000) dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    dataUrl = '';
  }

  return {
    shotId: `${trade.id}_${phase}_${Date.now()}`,
    tradeId: trade.id,
    symbol: trade.symbol,
    display: trade.display || trade.symbol,
    tf: trade.tf || '1H',
    side: trade.side,
    phase,
    capturedAt,
    capturedIst,
    entry: trade.entry,
    exitPrice: trade.exitPrice ?? null,
    sl: trade.currentSl ?? trade.sl,
    tp1: trade.tp1,
    pnlUsd: phase === 'CLOSE' ? Number(net.toFixed(2)) : null,
    costUsd: Number(Number(costTot).toFixed(3)),
    winProbPct: trade.winProb?.winProbPct ?? null,
    score: trade.entryMeta?.score ?? null,
    dataUrl,
    sizeBytes: dataUrl.length,
    synced: false,
    cloudPath: '',
    syncedAt: '',
  };
}

function postParentReq(type, payload, resType, timeoutMs = 10000) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) {
      return resolve({ ok: false, reason: 'Standalone tab (open inside InvestMant app for Firebase server sync)' });
    }
    const requestId = 'dcs_' + Math.random().toString(36).slice(2, 9);
    const tm = setTimeout(() => {
      window.removeEventListener('message', onMsg);
      resolve({ ok: false, reason: 'Server sync timeout' });
    }, timeoutMs);
    function onMsg(ev) {
      if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
      const d = ev.data;
      if (!d || d.type !== resType || d.requestId !== requestId) return;
      clearTimeout(tm);
      window.removeEventListener('message', onMsg);
      resolve(d);
    }
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type, requestId, ...payload }, window.location.origin);
  });
}

export async function syncShotToCloud(shot) {
  return postParentReq('INVESTMANT_DEMO_SAVE_SHOT', { shot }, 'INVESTMANT_DEMO_SAVE_SHOT_RES', 12000);
}

export async function syncLedgerToCloud(account, trades) {
  const compactTrades = (trades || []).slice(0, 60).map((t) => ({
    id: t.id, symbol: t.symbol, display: t.display, tf: t.tf, side: t.side, status: t.status,
    entry: t.entry, sl: t.sl, tp1: t.tp1, tp2: t.tp2, exitPrice: t.exitPrice, exitReason: t.exitReason,
    grossPnlUsd: t.grossPnlUsd ?? 0, totalPnlUsd: t.totalPnlUsd ?? 0, costs: t.costs || null,
    winProb: t.winProb || null, openedAt: t.openedAt, closedAt: t.closedAt,
    outcome: t.postMortem?.outcome || '', mistakes: t.postMortem?.mistakeTags || [],
  }));
  return postParentReq('INVESTMANT_DEMO_SAVE_LEDGER', { account, trades: compactTrades }, 'INVESTMANT_DEMO_SAVE_LEDGER_RES', 10000);
}

export async function loadCloudShotIndex() {
  return postParentReq('INVESTMANT_DEMO_LIST_SHOTS', {}, 'INVESTMANT_DEMO_LIST_SHOTS_RES', 10000);
}

export async function fetchCloudShotImage(shotId) {
  return postParentReq('INVESTMANT_DEMO_GET_SHOT', { shotId }, 'INVESTMANT_DEMO_GET_SHOT_RES', 10000);
}
