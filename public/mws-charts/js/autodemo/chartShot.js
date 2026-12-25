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
  const headAccent = phase === 'OPEN' ? '#3b82f6' : phase === 'TP1' ? '#10b981' : isWin ? '#10b981' : isLoss ? '#ef4444' : '#f59e0b';

  // Background
  ctx.fillStyle = '#0c1322';
  ctx.fillRect(0, 0, W, H);

  // Subtle top bar
  ctx.fillStyle = '#111b2e';
  ctx.fillRect(0, 0, W, 46);
  ctx.strokeStyle = '#1f2d47';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 46);
  ctx.lineTo(W, 46);
  ctx.stroke();

  // Badge pill
  const phaseLabel = phase === 'OPEN' ? `OPEN ${trade.side}` : phase === 'TP1' ? 'TP1 HIT (50% + BE)' : `CLOSE ${isWin ? 'WIN' : isLoss ? 'LOSS' : 'BE'} · ${trade.exitReason || 'MANUAL'}`;
  ctx.fillStyle = headAccent;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(14, 11, 160, 24, 6);
  else ctx.rect(14, 11, 160, 24);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 11.5px system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(phaseLabel, 24, 23);

  // Symbol title & IST timestamp
  const capturedAt = new Date().toISOString();
  const capturedIst = fmtIstFull(capturedAt);
  ctx.fillStyle = '#f1f5f9';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText(`${trade.display || trade.symbol} · ${trade.tf || '1H'}`, 188, 23);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '11.5px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(capturedIst, W - 14, 23);
  ctx.textAlign = 'left';

  // Plot area
  const padL = 16, padR = 88, padT = 62, padB = 56;
  const pW = W - padL - padR;
  const pH = H - padT - padB;

  const totalBars = bars?.close?.length || 0;
  const count = Math.min(64, totalBars);
  const start = totalBars - count;

  const levels = [trade.entry, trade.currentSl ?? trade.sl, trade.tp1, trade.tp2, trade.exitPrice].filter((x) => Number.isFinite(Number(x)) && Number(x) > 0).map(Number);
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
    lo = e * 0.985;
    hi = e * 1.015;
  }
  const margin = (hi - lo) * 0.1;
  lo -= margin;
  hi += margin;
  const yOf = (px) => padT + ((hi - px) / (hi - lo)) * pH;

  // Grid lines
  ctx.strokeStyle = '#18243a';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const gy = padT + (pH * g) / 4;
    const gpx = hi - ((hi - lo) * g) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(W - padR, gy);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.font = '10px system-ui, monospace';
    ctx.fillText(fmtPx(gpx), W - padR + 6, gy);
  }

  // Candlesticks + EMA20
  if (count >= 2) {
    const step = pW / count;
    const cw = Math.max(2, Math.floor(step * 0.62));
    // Volume strip max
    let maxV = 0;
    for (let i = start; i < totalBars; i++) maxV = Math.max(maxV, bars.volume?.[i] || 0);

    for (let k = 0; k < count; k++) {
      const i = start + k;
      const o = bars.open[i], hiB = bars.high[i], loB = bars.low[i], c = bars.close[i];
      const cx = padL + k * step + step / 2;
      const up = c >= o;

      if (maxV > 0 && bars.volume?.[i]) {
        const vh = (bars.volume[i] / maxV) * 32;
        ctx.fillStyle = up ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.16)';
        ctx.fillRect(cx - cw / 2, padT + pH - vh, cw, vh);
      }

      ctx.strokeStyle = up ? '#10b981' : '#ef4444';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx, yOf(hiB));
      ctx.lineTo(cx, yOf(loB));
      ctx.stroke();

      const yTop = Math.min(yOf(o), yOf(c));
      const bh = Math.max(1.5, Math.abs(yOf(c) - yOf(o)));
      ctx.fillStyle = up ? '#10b981' : '#ef4444';
      ctx.fillRect(cx - cw / 2, yTop, cw, bh);
    }

    // EMA20
    const alpha = 2 / 21;
    let ema = bars.close[Math.max(0, start - 10)];
    for (let i = Math.max(0, start - 10); i < start; i++) ema = bars.close[i] * alpha + ema * (1 - alpha);
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let k = 0; k < count; k++) {
      ema = bars.close[start + k] * alpha + ema * (1 - alpha);
      const cx = padL + k * step + step / 2;
      const cy = yOf(ema);
      if (k === 0) ctx.moveTo(cx, cy);
      else ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = '#64748b';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('Price snapshot (no bars cached at capture time)', padL + 20, padT + pH / 2);
  }

  // Horizontal level lines
  const drawLvl = (price, label, color, dashed = true) => {
    const val = Number(price);
    if (!Number.isFinite(val) || val <= 0) return;
    const ly = yOf(val);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    if (dashed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(padL, ly);
    ctx.lineTo(W - padR, ly);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = color;
    ctx.fillRect(W - padR + 2, ly - 8, 82, 16);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9.5px system-ui, monospace';
    ctx.fillText(`${label} ${fmtPx(val)}`.slice(0, 14), W - padR + 5, ly);
  };

  drawLvl(trade.entry, 'EN', '#3b82f6', true);
  drawLvl(trade.currentSl ?? trade.sl, trade.tp1Hit ? 'BE' : 'SL', trade.tp1Hit ? '#f59e0b' : '#ef4444', true);
  drawLvl(trade.tp1, 'TP1', '#10b981', true);
  drawLvl(trade.tp2, 'TP2', '#059669', false);
  if (phase === 'CLOSE' && Number(trade.exitPrice) > 0) {
    const ey = yOf(Number(trade.exitPrice));
    ctx.fillStyle = isWin ? '#10b981' : isLoss ? '#ef4444' : '#f59e0b';
    ctx.beginPath();
    ctx.arc(W - padR - 14, ey, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Footer telemetry bar
  ctx.fillStyle = '#111b2e';
  ctx.fillRect(0, H - 44, W, 44);
  ctx.strokeStyle = '#1f2d47';
  ctx.beginPath();
  ctx.moveTo(0, H - 44);
  ctx.lineTo(W, H - 44);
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
