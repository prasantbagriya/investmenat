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
 * Render an institutional 760x400 annotated JPEG trade screenshot from exact OHLCV bars.
 */
export function renderTradeScreenshot({ phase = 'OPEN', trade, bars = null, extraText = '' }) {
  if (typeof document === 'undefined') return null;
  const W = 760, H = 400;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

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

  // Symbol & IST timestamp header strip (no heavy navy banner)
  const capturedAt = new Date().toISOString();
  const capturedIst = fmtIstFull(capturedAt);
  ctx.fillStyle = '#0f0f0f';
  ctx.fillRect(0, 0, W, 38);
  ctx.strokeStyle = '#2a2e39';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 38.5);
  ctx.lineTo(W, 38.5);
  ctx.stroke();

  const phaseLabel = phase === 'OPEN' ? `OPEN ${trade.side}` : phase === 'TP1' ? 'TP1 HIT' : phase === 'ARMED' ? `ARMED ${trade.side}` : `CLOSE ${isWin ? 'WIN' : isLoss ? 'LOSS' : 'BE'}`;
  ctx.fillStyle = accent;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(14, 9, 108, 20, 4);
  else ctx.rect(14, 9, 108, 20);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10.5px Roboto, Inter, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(phaseLabel, 22, 19);

  ctx.fillStyle = '#dbdbdb';
  ctx.font = 'bold 13px Roboto, Inter, -apple-system, sans-serif';
  ctx.fillText(`${trade.display || trade.symbol} · ${trade.tf || '1H'}`, 132, 19);

  ctx.fillStyle = '#b2b5be';
  ctx.font = '10.5px Roboto, Inter, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(capturedIst, W - 14, 19);
  ctx.textAlign = 'left';

  // Plot area
  const padL = 12, padR = 88, padT = 50, padB = 54;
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

  // Right price-scale border
  ctx.strokeStyle = '#2a2e39';
  ctx.beginPath();
  ctx.moveTo(W - padR + 0.5, 38);
  ctx.lineTo(W - padR + 0.5, H - 44);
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
    if (ctx.roundRect) ctx.roundRect(W - padR + 3, ly - 8.5, 81, 17, 3);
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

  // Footer telemetry bar (matches #0f0f0f MWS Charts dark look)
  ctx.fillStyle = '#0f0f0f';
  ctx.fillRect(0, H - 44, W, 44);
  ctx.strokeStyle = '#2a2e39';
  ctx.beginPath();
  ctx.moveTo(0, H - 44.5);
  ctx.lineTo(W, H - 44.5);
  ctx.stroke();

  const costTot = trade.costs?.totalCostUsd ?? trade.costEst?.totalCostUsd ?? 0;
  const wp = trade.winProb?.winProbPct ?? '—';
  const net = Number(trade.totalPnlUsd || 0);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '11px system-ui, sans-serif';
  const line1 = `InvestMant AI Demo · Score ${trade.entryMeta?.score ?? '—'}/100 · SMC ${trade.entryMeta?.checklistPassed ?? '—'}/9 · WinProb ${wp}% · Fees/Spread $${Number(costTot).toFixed(2)}`;
  const line2 = extraText || (phase === 'CLOSE'
    ? `Gross $${Number(trade.grossPnlUsd ?? net).toFixed(2)} − Cost $${Number(costTot).toFixed(2)} = NET ${net >= 0 ? '+' : '-'}$${Math.abs(net).toFixed(2)} | ${trade.postMortem?.summary?.slice(0, 72) || ''}`
    : `Entry ${fmtPx(trade.entry)} · SL ${fmtPx(trade.currentSl ?? trade.sl)} · TP1 ${fmtPx(trade.tp1)} · Risk $${Number(trade.riskUsd || 0).toFixed(2)}`);
  ctx.fillText(line1, 14, H - 29);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '10.5px system-ui, sans-serif';
  ctx.fillText(line2.slice(0, 118), 14, H - 13);

  let dataUrl = '';
  try {
    dataUrl = canvas.toDataURL('image/jpeg', 0.72);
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
