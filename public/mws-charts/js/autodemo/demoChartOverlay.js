// On-chart AI Demo trade analysis overlay.
// Draws Entry / SL / TP1 / TP2 / Exit lines, subtle Risk/Reward bands, right-axis price tags,
// and a compact status strip directly on the main chart pane without interfering with drawings or paper trading.
import { fmtPrice, decimalsFor } from '../core/util.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';
const COL = {
  entryLong: '#2962ff',
  entryShort: '#f23645',
  entryArm: '#f59e0b',
  entryPlan: '#3b82f6',
  sl: '#f23645',
  tp: '#089981',
  exitWin: '#089981',
  exitLoss: '#f23645',
};

function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function normKey(k) {
  return String(k || '').toUpperCase().replace(/\s+/g, '');
}

function matchesSymbol(itemKey, cellIns) {
  if (!itemKey || !cellIns) return false;
  const a = normKey(itemKey);
  const ck = normKey(cellIns.key);
  if (a === ck) return true;
  const as = a.includes(':') ? a.split(':')[1] : a;
  const cs = normKey(cellIns.symbol || (ck.includes(':') ? ck.split(':')[1] : ck));
  return !!as && as === cs;
}

function usdShort(v) {
  const n = Number(v) || 0;
  return `${n >= 0 ? '+' : '-'}$${Math.abs(n).toFixed(Math.abs(n) >= 100 ? 0 : 2)}`;
}

export class DemoChartOverlay {
  constructor(chart, cell, app) {
    this.chart = chart;
    this.cell = cell;
    this.app = app;
    this._lines = [];
    chart.demoOverlay = this;
  }

  get dec() {
    return this.chart.priceDec ?? decimalsFor(this.cell.ins?.tick || 0.05);
  }

  _pickItem() {
    const app = this.app;
    if (!app || app.demoOverlayOn === false || this.chart.replayCut != null) return null;
    const ins = this.cell.ins;
    if (!ins) return null;

    // 1. Explicitly pinned item (clicked "Chart" from AI Demo row / History trade)
    const pin = app.demoPinned;
    if (pin && matchesSymbol(pin.symbol, ins)) {
      return pin;
    }

    const data = app.demoData;
    if (!data) return null;
    const trades = Array.isArray(data.trades) ? data.trades : [];
    const recs = Array.isArray(data.recs) ? data.recs : [];

    // 2. Active OPEN / PARTIAL trade
    const open = trades.find((t) => (t.status === 'OPEN' || t.status === 'PARTIAL') && matchesSymbol(t.symbol, ins));
    if (open) return { kind: 'trade', ...open };

    // 3. ARMED trade
    const armed = trades.find((t) => t.status === 'ARMED' && matchesSymbol(t.symbol, ins));
    if (armed) return { kind: 'trade', ...armed };

    // 4. Latest AI Demo recommendation (prefer matching timeframe)
    const symRecs = recs.filter((r) => matchesSymbol(r.symbol, ins));
    if (symRecs.length) {
      const exactTf = symRecs.find((r) => r.tf === this.cell.tf);
      const best = exactTf || [...symRecs].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))[0];
      return { kind: 'rec', ...best };
    }

    // 5. Fallback: live Chart AI analysis plan for ANY symbol (BTC, NIFTY, RELIANCE, FX, etc.)
    const aiPlan = app.aiChartPlan;
    if (aiPlan && matchesSymbol(aiPlan.symbol, ins) && aiPlan.tf === this.cell.tf) {
      return aiPlan;
    }
    return null;
  }

  _buildLines(item) {
    const out = [];
    const entry = Number(item.entry);
    const sl = Number(item.currentSl ?? item.sl);
    const tp1 = Number(item.tp1);
    const tp2 = Number(item.tp2);
    const exit = Number(item.exitPrice);
    const isTrade = item.kind === 'trade' || item.status === 'OPEN' || item.status === 'PARTIAL' || item.status === 'ARMED' || item.status === 'CLOSED';
    const isClosed = item.status === 'CLOSED';
    const isArmed = item.status === 'ARMED';
    const isLong = String(item.side || 'LONG').toUpperCase() === 'LONG';

    if (entry > 0) {
      const eCol = isArmed ? COL.entryArm : isTrade ? (isLong ? COL.entryLong : COL.entryShort) : COL.entryPlan;
      const riskTxt = Number(item.riskUsd ?? item.estRiskUsd ?? 0) > 0 ? ` · Risk $${Number(item.riskUsd ?? item.estRiskUsd).toFixed(0)}` : '';
      const lbl = isClosed
        ? `AI ENTRY ${item.side}`
        : isArmed
          ? `AI ARMED ${item.side}${riskTxt}`
          : isTrade
            ? `AI ${item.status === 'PARTIAL' ? 'TP1→BE' : 'OPEN'} ${item.side}${item.lotLabel ? ` · ${item.lotLabel.split(' ')[0]}L` : ''}${riskTxt}`
            : `AI PLAN ${item.side} · ${item.score ?? '—'}/100${riskTxt}`;
      out.push({ price: entry, color: eCol, dash: isTrade && !isArmed ? [] : [6, 3], width: isTrade ? 1.5 : 1.2, label: lbl, role: 'entry' });
    }
    if (sl > 0) {
      const lbl = item.tp1Hit ? 'SL (BE)' : 'SL';
      out.push({ price: sl, color: COL.sl, dash: [4, 3], width: 1.2, label: lbl, role: 'sl' });
    }
    if (tp1 > 0) {
      out.push({ price: tp1, color: COL.tp, dash: [4, 3], width: 1.2, label: item.tp1Hit ? 'TP1 HIT' : 'TP1', role: 'tp1' });
    }
    if (tp2 > 0) {
      out.push({ price: tp2, color: COL.tp, dash: [2, 3], width: 1.0, label: 'TP2', role: 'tp2' });
    }
    if (isClosed && exit > 0) {
      const won = Number(item.totalPnlUsd || 0) >= 0;
      out.push({ price: exit, color: won ? COL.exitWin : COL.exitLoss, dash: [], width: 1.6, label: `EXIT · ${item.exitReason || 'CLOSED'} · ${usdShort(item.totalPnlUsd)}`, role: 'exit' });
    }
    return out;
  }

  render(c, p) {
    this._lines = [];
    const item = this._pickItem();
    if (!item || !this.chart.n) return;

    const ch = this.chart;
    const x0 = ch.plotX0;
    const w = ch.plotW;
    const lines = this._buildLines(item);
    if (!lines.length) return;
    this._lines = lines;

    const entryLine = lines.find((l) => l.role === 'entry');
    const slLine = lines.find((l) => l.role === 'sl');
    const tp1Line = lines.find((l) => l.role === 'tp1');

    c.save();
    // Subtle TradingView-style Risk/Reward shaded zones on rightmost 28% of plot
    if (entryLine && (slLine || tp1Line)) {
      const bandW = Math.min(260, Math.max(90, w * 0.28));
      const bandX = x0 + w - bandW;
      const yE = ch.yOf(p, entryLine.price);
      if (slLine && item.status !== 'CLOSED') {
        const yS = ch.yOf(p, slLine.price);
        const top = Math.max(p.top, Math.min(yE, yS));
        const bot = Math.min(p.top + p.height, Math.max(yE, yS));
        if (bot > top + 1) {
          c.fillStyle = 'rgba(242, 54, 69, 0.08)';
          c.fillRect(bandX, top, bandW, bot - top);
        }
      }
      if (tp1Line && item.status !== 'CLOSED') {
        const yT = ch.yOf(p, tp1Line.price);
        const top = Math.max(p.top, Math.min(yE, yT));
        const bot = Math.min(p.top + p.height, Math.max(yE, yT));
        if (bot > top + 1) {
          c.fillStyle = 'rgba(8, 153, 129, 0.08)';
          c.fillRect(bandX, top, bandW, bot - top);
        }
      }
    }

    c.font = `600 10.5px ${FONT}`;
    c.textBaseline = 'middle';
    const th = ch.theme;
    const isDark = ch.settings.theme !== 'light';
    const placedY = [];

    for (const L of lines) {
      const yRaw = ch.yOf(p, L.price);
      if (!Number.isFinite(yRaw) || yRaw < p.top - 4 || yRaw > p.top + p.height + 4) continue;
      const y = Math.round(yRaw) + 0.5;
      c.strokeStyle = L.color;
      c.lineWidth = L.width;
      c.setLineDash(L.dash);
      c.beginPath();
      c.moveTo(x0, y);
      c.lineTo(x0 + w, y);
      c.stroke();
      c.setLineDash([]);

      let labelY = y;
      for (const py of placedY) {
        if (Math.abs(py - labelY) < 18) labelY = py - 18;
      }
      labelY = Math.max(p.top + 11, Math.min(p.top + p.height - 11, labelY));
      placedY.push(labelY);

      const txt = `${L.label}  ${fmtPrice(L.price, this.dec)}`;
      const tw = Math.ceil(c.measureText(txt).width);
      const pillW = tw + 12;
      const pillH = 17;
      const px = x0 + w - pillW - 8;
      const pyTop = Math.round(labelY - pillH / 2) + 0.5;

      c.fillStyle = isDark ? 'rgba(19, 23, 34, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      rr(c, px, pyTop, pillW, pillH, 3);
      c.fill();
      c.strokeStyle = L.color;
      c.lineWidth = 1;
      c.stroke();
      c.fillStyle = L.color === COL.tp || L.color === COL.exitWin ? '#10b981' : L.color;
      c.textAlign = 'left';
      c.fillText(txt, px + 6, labelY + 0.5);
    }

    // Compact corner summary chip showing AI Demo status for this symbol
    const statusTxt = item.status
      ? item.status
      : (item.canEnter === false ? (item.marketLabel || 'Closed') : (item.statusLabel || 'Hold'));
    const parts = [
      `AI Demo`,
      `${item.display || this.cell.ins?.display} ${item.tf || ''}`.trim(),
      item.side || '',
      item.score != null ? `${item.score}/100` : '',
      item.checklistPassed != null ? `${item.checklistPassed}/${item.checklistTotal || 9}` : '',
      statusTxt,
    ].filter(Boolean);
    const chipTxt = parts.join(' · ');
    c.font = `500 10.5px ${FONT}`;
    const cw = Math.ceil(c.measureText(chipTxt).width) + 14;
    const cx = x0 + 8;
    const cy = p.top + p.height - 26;
    c.fillStyle = isDark ? 'rgba(19, 23, 34, 0.88)' : 'rgba(248, 250, 252, 0.92)';
    rr(c, cx, cy, cw, 19, 3);
    c.fill();
    c.strokeStyle = th.border;
    c.lineWidth = 1;
    c.stroke();
    c.fillStyle = th.textStrong;
    c.textAlign = 'left';
    c.fillText(chipTxt, cx + 7, cy + 10);

    c.restore();
  }

  renderAxisLabels(c, p, x) {
    if (!this._lines.length) return;
    const ch = this.chart;
    c.save();
    c.font = `600 10.5px ${FONT}`;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    for (const L of this._lines) {
      const y = ch.yOf(p, L.price);
      if (!Number.isFinite(y) || y < p.top || y > p.top + p.height) continue;
      const txt = fmtPrice(L.price, this.dec);
      c.fillStyle = L.color;
      rr(c, x + 1, y - 8, 66, 16, 2);
      c.fill();
      c.fillStyle = '#fff';
      c.fillText(txt, x + 5, y + 0.5);
    }
    c.restore();
  }
}
