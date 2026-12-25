// Zero-dependency pure-JS PNG candlestick chart screenshot renderer + full Telegram trade-plan formatter.
// Works identically in Cloudflare Workers and Node.js 18+ using native CompressionStream('deflate').

const FONT_5X7 = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  'B': ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  'C': ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  'D': ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  'G': ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  'I': ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  'J': ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  'L': ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  'Q': ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  'U': ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  'V': ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  'W': ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  'X': ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  'Y': ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  'Z': ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'],
  ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '>': ['10000', '01000', '00100', '00010', '00100', '01000', '10000'],
  '<': ['00001', '00010', '00100', '01000', '00100', '00010', '00001'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '?': ['01110', '10001', '00010', '00100', '00100', '00000', '00100'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '·': ['00000', '00000', '00000', '00100', '00000', '00000', '00000'],
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function u32be(n) {
  return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}
function makeChunk(type, data) {
  const t = new TextEncoder().encode(type);
  const body = new Uint8Array(4 + data.length);
  body.set(t, 0);
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  out.set(u32be(data.length), 0);
  out.set(body, 4);
  out.set(u32be(crc32(body)), 8 + data.length);
  return out;
}

function fmtPxLocal(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return '-';
  if (Math.abs(n) >= 1000) return n.toFixed(2);
  if (Math.abs(n) >= 10) return n.toFixed(3);
  return n.toFixed(5);
}

function createCanvas(W, H, bg) {
  const buf = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    buf[o] = bg[0]; buf[o + 1] = bg[1]; buf[o + 2] = bg[2]; buf[o + 3] = 255;
  }
  const setPx = (x, y, col, a = 1) => {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
    const o = (yi * W + xi) * 4;
    if (a >= 1) {
      buf[o] = col[0]; buf[o + 1] = col[1]; buf[o + 2] = col[2]; buf[o + 3] = 255;
    } else {
      buf[o] = Math.round(buf[o] * (1 - a) + col[0] * a);
      buf[o + 1] = Math.round(buf[o + 1] * (1 - a) + col[1] * a);
      buf[o + 2] = Math.round(buf[o + 2] * (1 - a) + col[2] * a);
      buf[o + 3] = 255;
    }
  };
  const fillRect = (x, y, w, h, col, a = 1) => {
    const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(W, Math.ceil(x + w)), y1 = Math.min(H, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) setPx(xx, yy, col, a);
  };
  const hLine = (x0, x1, y, col, dash = 0, gap = 0, thick = 1, a = 1) => {
    const yi = Math.round(y);
    const sx = Math.max(0, Math.floor(x0)), ex = Math.min(W - 1, Math.ceil(x1));
    for (let x = sx; x <= ex; x++) {
      if (dash > 0 && ((x - sx) % (dash + gap)) >= dash) continue;
      for (let t = 0; t < thick; t++) setPx(x, yi + t, col, a);
    }
  };
  const vLine = (x, y0, y1, col, thick = 1, a = 1) => {
    const xi = Math.round(x);
    const sy = Math.max(0, Math.floor(y0)), ey = Math.min(H - 1, Math.ceil(y1));
    for (let y = sy; y <= ey; y++) {
      for (let t = 0; t < thick; t++) setPx(xi + t, y, col, a);
    }
  };
  const fillCircle = (cx, cy, r, col) => {
    const r2 = r * r;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r2) setPx(Math.round(cx + dx), Math.round(cy + dy), col);
      }
    }
  };
  const drawText = (str, x, y, col, scale = 1, align = 'left') => {
    const clean = String(str || '').toUpperCase().replace(/[^\x20-\x7E·]/g, ' ');
    const adv = 6 * scale;
    const totalW = clean.length * adv - scale;
    let cx = align === 'right' ? Math.round(x - totalW) : align === 'center' ? Math.round(x - totalW / 2) : Math.round(x);
    const cy = Math.round(y);
    for (let i = 0; i < clean.length; i++) {
      const glyph = FONT_5X7[clean[i]] || FONT_5X7[' '];
      for (let row = 0; row < 7; row++) {
        const line = glyph[row];
        for (let cc = 0; cc < 5; cc++) {
          if (line[cc] === '1') fillRect(cx + cc * scale, cy + row * scale, scale, scale, col);
        }
      }
      cx += adv;
    }
  };
  return { buf, setPx, fillRect, hLine, vLine, fillCircle, drawText };
}

async function encodePng(W, H, rgba) {
  const rowLen = W * 4 + 1;
  const raw = new Uint8Array(rowLen * H);
  for (let y = 0; y < H; y++) {
    raw[y * rowLen] = 0; // filter type None
    raw.set(rgba.subarray(y * W * 4, (y + 1) * W * 4), y * rowLen + 1);
  }
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  writer.write(raw);
  writer.close();
  const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());

  const ihdr = new Uint8Array(13);
  ihdr.set(u32be(W), 0);
  ihdr.set(u32be(H), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIHDR = makeChunk('IHDR', ihdr);
  const cIDAT = makeChunk('IDAT', compressed);
  const cIEND = makeChunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + cIHDR.length + cIDAT.length + cIEND.length);
  let off = 0;
  for (const part of [sig, cIHDR, cIDAT, cIEND]) { out.set(part, off); off += part.length; }
  return out;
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
    `Entry: ${fmtPxLocal(entry)} | SL: ${fmtPxLocal(sl)}${trade.tp1Hit ? ' (BE)' : ''}`,
    `TP1: ${fmtPxLocal(tp1)} (1:${rr1}) | TP2: ${fmtPxLocal(tp2)} (1:${rr2})`,
    `Lot: ${trade.lotLabel || '—'} | Risk: $${risk.toFixed(2)} | Cost: $${cost.toFixed(2)} (${costPct.toFixed(1)}%)`,
  ];
  if (wp.winProbPct != null) {
    lines.push(`Win%: ${wp.winProbPct}% vs BE ${wp.beWrPct ?? '—'}% | EV: ${wp.evUsd != null ? `$${Number(wp.evUsd).toFixed(2)}` : '—'}`);
  }
  if (phase === 'ARMED' && trade.expiresAt) {
    lines.push(`Status: Waiting entry trigger | News: ${trade.newsRisk || 'LOW'}`);
  }
  if (phase === 'CLOSE') {
    lines.push(`Exit: ${fmtPxLocal(trade.exitPrice)} (${trade.exitReason || 'CLOSE'}) | NET: ${(trade.totalPnlUsd || 0) >= 0 ? '+' : '-'}$${Math.abs(trade.totalPnlUsd || 0).toFixed(2)}`);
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

export async function renderTradeChartPng(phase, trade = {}, bars = [], { istTime = '' } = {}) {
  const W = 840;
  const H = 460;
  const padL = 16;
  const padR = 116;
  const padT = 56;
  const padB = 64;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const BG = [11, 18, 32];
  const BAR_BG = [17, 27, 46];
  const GRID = [30, 41, 59];
  const TEXT = [241, 245, 249];
  const MUTED = [148, 163, 184];
  const GREEN = [16, 185, 129];
  const GREEN2 = [5, 150, 105];
  const RED = [239, 68, 68];
  const BLUE = [59, 130, 246];
  const AMBER = [245, 158, 11];
  const WHITE = [255, 255, 255];

  const isWin = phase === 'CLOSE' ? (Number(trade.totalPnlUsd || 0) >= 0) : phase === 'TP1';
  const accent = phase === 'CLOSE' ? (isWin ? GREEN : RED) : phase === 'TP1' ? GREEN : phase === 'ARMED' ? AMBER : (trade.side === 'LONG' ? GREEN : RED);

  const c = createCanvas(W, H, BG);
  c.fillRect(0, 0, W, 46, BAR_BG);
  c.hLine(0, W, 46, GRID, 0, 0, 1);

  const badgeTxt = phase === 'CLOSE'
    ? (isWin ? 'CLOSE WIN' : 'CLOSE LOSS')
    : phase === 'ARMED' ? `ARMED ${trade.side || ''}`
      : phase === 'TP1' ? 'TP1 HIT BE'
        : phase === 'TEST' ? 'SAMPLE PLAN'
          : `OPEN ${trade.side || ''}`;
  const badgeW = Math.max(136, badgeTxt.length * 12 + 24);
  c.fillRect(14, 10, badgeW, 26, accent);
  c.drawText(badgeTxt, 14 + badgeW / 2, 16, WHITE, 2, 'center');

  const tf = String(trade.tf || '1H');
  const title = `${trade.display || trade.symbol || 'CHART'} · ${tf}${isShortTimeframe(tf) ? ' SHORT' : ''}`;
  c.drawText(title, 26 + badgeW, 16, TEXT, 2, 'left');
  if (istTime) c.drawText(istTime, W - 14, 19, MUTED, 1, 'right');

  const slice = Array.isArray(bars) ? bars.slice(-72).filter((b) => Number.isFinite(Number(b?.c)) && Number(b.c) > 0) : [];
  let minP = Infinity;
  let maxP = -Infinity;
  for (const b of slice) {
    minP = Math.min(minP, Number(b.l));
    maxP = Math.max(maxP, Number(b.h));
  }
  const levels = [trade.entry, trade.currentSl ?? trade.sl, trade.tp1, trade.tp2, phase === 'CLOSE' ? trade.exitPrice : null]
    .map(Number)
    .filter((x) => Number.isFinite(x) && x > 0);
  for (const lv of levels) { minP = Math.min(minP, lv); maxP = Math.max(maxP, lv); }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
    const ref = Number(trade.entry || 100);
    minP = ref * 0.99;
    maxP = ref * 1.01;
  }
  const padVal = (maxP - minP) * 0.1;
  minP -= padVal;
  maxP += padVal;
  const span = maxP - minP || 1;
  const yOf = (p) => Math.round(padT + (1 - (p - minP) / span) * chartH);

  // Subtle horizontal grid + right price axis ticks
  for (let i = 0; i <= 4; i++) {
    const pxVal = minP + (span * i) / 4;
    const yy = yOf(pxVal);
    c.hLine(padL, W - padR, yy, GRID, 4, 4, 1, 0.9);
    c.drawText(fmtPxLocal(pxVal), W - padR + 8, yy - 3, MUTED, 1, 'left');
  }
  c.vLine(W - padR, padT, H - padB, GRID, 1);

  // Candles
  if (slice.length > 0) {
    const step = chartW / Math.max(slice.length, 1);
    const bodyW = Math.max(2, Math.floor(step * 0.62));
    for (let i = 0; i < slice.length; i++) {
      const b = slice[i];
      const o = Number(b.o), h = Number(b.h), l = Number(b.l), cl = Number(b.c);
      const bull = cl >= o;
      const col = bull ? GREEN : RED;
      const xCenter = Math.round(padL + i * step + step * 0.5);
      const yH = yOf(h), yL = yOf(l);
      c.vLine(xCenter, yH, yL, col, 1);
      const yTop = Math.min(yOf(o), yOf(cl));
      const yBot = Math.max(yOf(o), yOf(cl));
      const bh = Math.max(2, yBot - yTop);
      c.fillRect(xCenter - Math.floor(bodyW / 2), yTop, bodyW, bh, col);
    }
  } else {
    c.drawText('NO CANDLE FEED AVAILABLE', padL + chartW / 2, padT + chartH / 2, MUTED, 2, 'center');
  }

  // Trade level lines + non-overlapping right-axis tags
  const rawTags = [
    { px: Number(trade.entry), lbl: 'ENT', col: BLUE, dash: 6, gap: 4 },
    { px: Number(trade.currentSl ?? trade.sl), lbl: trade.tp1Hit ? 'BE' : 'SL', col: RED, dash: 7, gap: 4 },
    { px: Number(trade.tp1), lbl: 'TP1', col: GREEN, dash: 4, gap: 3 },
    { px: Number(trade.tp2), lbl: 'TP2', col: GREEN2, dash: 0, gap: 0 },
  ].filter((t) => Number.isFinite(t.px) && t.px > 0);
  rawTags.forEach((t) => { t.y = yOf(t.px); });
  rawTags.sort((a, b) => a.y - b.y);
  let lastTagY = padT - 20;
  for (const t of rawTags) {
    c.hLine(padL, W - padR, t.y, t.col, t.dash, t.gap, 2);
    const ty = Math.max(padT + 2, Math.max(lastTagY + 18, Math.min(H - padB - 16, t.y - 8)));
    lastTagY = ty;
    c.fillRect(W - padR + 2, ty, 110, 16, t.col);
    c.drawText(`${t.lbl} ${fmtPxLocal(t.px)}`.slice(0, 16), W - padR + 6, ty + 4, WHITE, 1, 'left');
  }

  if (phase === 'CLOSE' && Number.isFinite(Number(trade.exitPrice))) {
    const exY = yOf(Number(trade.exitPrice));
    c.fillCircle(W - padR - 14, exY, 7, WHITE);
    c.fillCircle(W - padR - 14, exY, 5, accent);
  }

  // Footer
  c.fillRect(0, H - 54, W, 54, BAR_BG);
  c.hLine(0, W, H - 54, GRID, 0, 0, 1);
  const risk = Number(trade.riskUsd || 0).toFixed(2);
  const cost = Number(trade.costs?.totalCostUsd || 0).toFixed(2);
  const wp = trade.winProb?.winProbPct != null ? `${trade.winProb.winProbPct}%` : '-';
  const f1 = `ENT ${fmtPxLocal(trade.entry)} | SL ${fmtPxLocal(trade.currentSl ?? trade.sl)} | TP1 ${fmtPxLocal(trade.tp1)} | TP2 ${fmtPxLocal(trade.tp2)} | RISK $${risk}`;
  const f2 = phase === 'CLOSE'
    ? `EXIT ${fmtPxLocal(trade.exitPrice)} (${trade.exitReason || 'CLOSE'}) | NET ${(trade.totalPnlUsd || 0) >= 0 ? '+' : '-'}$${Math.abs(trade.totalPnlUsd || 0).toFixed(2)} | COST $${cost}`
    : `TF ${tf} | HTF ${trade.htfBias || '-'} | SMC ${trade.checklistPassed ?? '-'}/9 | SCORE ${trade.score ?? '-'}/100 | WIN ${wp} | COST $${cost}`;
  c.drawText(f1.slice(0, 130), 14, H - 40, TEXT, 1, 'left');
  c.drawText(f2.slice(0, 130), 14, H - 22, MUTED, 1, 'left');

  return await encodePng(W, H, c.buf);
}
