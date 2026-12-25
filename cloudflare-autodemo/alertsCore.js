// Pure, unit-testable 24x7 alerts evaluator, URL/chat-ID validator, and symbol resolver.
// Shared by cloudflare-autodemo/worker.js and node:test regression tests.

export const VALID_ALERT_KINDS = ['price', 'percent', 'volume', 'line', 'indicator', 'watchlist', 'portfolio'];
export const VALID_ALERT_STATUSES = ['active', 'paused', 'triggered'];
export const VALID_ALERT_OPS = ['cross', 'cross_up', 'cross_down', 'above', 'below'];
export const VALID_CHANNELS = ['app', 'browser', 'sound', 'telegram', 'webhook'];

const PRIVATE_HOST_RE = /^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.arpa|metadata\.google\.internal|169\.254\.\d+\.\d+|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+|0\.0\.0\.0|\[.*\])$/i;
const IPV4_LITERAL_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

export function isValidTelegramChatId(val) {
  return /^-?\d{5,20}$/.test(String(val || '').trim());
}

export function isSafeWebhookUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (s.length > 500) return false;
  let u;
  try { u = new URL(s); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  const host = (u.hostname || '').toLowerCase();
  if (!host || !host.includes('.')) return false;
  if (PRIVATE_HOST_RE.test(host) || IPV4_LITERAL_RE.test(host)) return false;
  if (u.port && u.port !== '443') return false;
  return true;
}

export function sanitizeChannels(raw) {
  const arr = Array.isArray(raw) ? raw : ['app', 'browser'];
  const clean = [...new Set(arr.map((x) => String(x || '').trim().toLowerCase()).filter((x) => VALID_CHANNELS.includes(x)))];
  if (!clean.includes('app')) clean.unshift('app');
  return clean;
}

export function resolveDynamicAlertPair(keyId, pairMap = {}) {
  const raw = String(keyId || '').trim().toUpperCase();
  if (!raw || raw === 'PORTFOLIO' || raw === 'WATCHLIST') return null;
  if (pairMap[raw]) return pairMap[raw];
  const m = raw.match(/^([A-Z0-9_]+):([A-Z0-9._^-]{1,24})$/);
  if (!m) return null;
  const [, exch, sym] = m;
  if (exch === 'BINANCE') {
    if (!/^[A-Z0-9]{4,20}$/.test(sym)) return null;
    const base = sym.replace(/USDT$|USD$|BUSD$/, '');
    return { key: raw, label: sym, group: 'crypto', tag: 'CR', binance: sym, yahoo: base ? `${base}-USD` : '' };
  }
  if (exch === 'MUDREX') {
    const clean = sym.replace(/[^A-Z0-9]/g, '');
    if (!clean) return null;
    const base = clean.replace(/USDT$|USD$/, '');
    return { key: raw, label: `${clean}.P`, group: 'futures', tag: 'FUT', yahoo: base ? `${base}-USD` : '' };
  }
  if (exch === 'MT5' || exch === 'FX') {
    if (sym === 'XAUUSD' || sym === 'GOLD') return { key: raw, label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F' };
    if (sym === 'XAGUSD' || sym === 'SILVER') return { key: raw, label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F' };
    if (/^[A-Z]{6}$/.test(sym)) return { key: raw, label: sym, group: 'forex', tag: 'FX', yahoo: `${sym}=X` };
    return null;
  }
  if (exch === 'NSE') {
    const idxMap = { '99926000': '^NSEI', '99926009': '^NSEBANK', '99926037': '^CNXFIN', '99926017': '^INDIAVIX' };
    if (idxMap[sym]) return { key: raw, label: sym, group: 'india', tag: 'IN', yahoo: idxMap[sym] };
    if (!/^[A-Z0-9&_-]{1,20}$/.test(sym)) return null;
    return { key: raw, label: sym, group: 'india', tag: 'IN', yahoo: `${sym}.NS` };
  }
  if (exch === 'BSE') {
    if (sym === '99919000') return { key: raw, label: 'SENSEX', group: 'india', tag: 'IN', yahoo: '^BSESN' };
    if (!/^[A-Z0-9&_-]{1,20}$/.test(sym)) return null;
    return { key: raw, label: sym, group: 'india', tag: 'IN', yahoo: `${sym}.BO` };
  }
  return null;
}

export function computeLinePriceAt(params, nowSec) {
  const t1 = Number(params?.t1);
  const t2 = Number(params?.t2);
  const p1 = Number(params?.p1);
  const p2 = Number(params?.p2);
  if (![t1, t2, p1, p2, nowSec].every(Number.isFinite) || t2 === t1) return null;
  const lo = Math.min(t1, t2);
  const hi = Math.max(t1, t2);
  if (nowSec < lo && !params?.extend_left) return null;
  if (nowSec > hi && !params?.extend_right) return null;
  const slope = (p2 - p1) / (t2 - t1);
  return p1 + slope * (nowSec - t1);
}

function calcSma(values, len) {
  if (values.length < len || len < 1) return null;
  let sum = 0;
  for (let i = values.length - len; i < values.length; i++) sum += values[i];
  return sum / len;
}

function calcEma(values, len) {
  if (values.length < len || len < 1) return null;
  const k = 2 / (len + 1);
  let ema = 0;
  for (let i = 0; i < len; i++) ema += values[i];
  ema /= len;
  for (let i = len; i < values.length; i++) ema = values[i] * k + ema * (1 - k);
  return ema;
}

function calcRsi(values, len = 14) {
  if (values.length <= len || len < 1) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= len; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gains += d;
    else losses += -d;
  }
  let avgGain = gains / len;
  let avgLoss = losses / len;
  for (let i = len + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    avgGain = (avgGain * (len - 1) + (d > 0 ? d : 0)) / len;
    avgLoss = (avgLoss * (len - 1) + (d < 0 ? -d : 0)) / len;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

export function computeIndicatorNode(node, closes) {
  if (typeof node === 'number') return Number.isFinite(node) ? node : null;
  if (!node || typeof node !== 'object') return null;
  const id = String(node.ind || '').toLowerCase();
  const len = Math.max(1, Math.min(200, Number(node.params?.length) || 14));
  if (id === 'close') return closes.length ? closes[closes.length - 1] : null;
  if (id === 'sma') return calcSma(closes, len);
  if (id === 'ema') return calcEma(closes, len);
  if (id === 'rsi') return calcRsi(closes, len);
  return null;
}

function evalRuleCross(rule, closedNow, closedPrev) {
  if (!rule || typeof rule !== 'object') return { hit: false, val: null };
  if (Array.isArray(rule.any)) {
    for (const sub of rule.any) {
      const r = evalRuleCross(sub, closedNow, closedPrev);
      if (r.hit) return r;
    }
    const first = rule.any[0];
    return { hit: false, val: first ? computeIndicatorNode(first.left, closedNow) : null };
  }
  const lNow = computeIndicatorNode(rule.left, closedNow);
  const rNow = computeIndicatorNode(rule.right, closedNow);
  const lPrev = computeIndicatorNode(rule.left, closedPrev);
  const rPrev = computeIndicatorNode(rule.right, closedPrev);
  if (lNow == null || rNow == null) return { hit: false, val: lNow };
  const op = String(rule.op || '');
  if (op === '>' || op === 'above') return { hit: lNow > rNow, val: lNow };
  if (op === '<' || op === 'below') return { hit: lNow < rNow, val: lNow };
  if (lPrev == null || rPrev == null) return { hit: false, val: lNow };
  if (op === 'crosses_above' || op === 'cross_up') return { hit: lPrev <= rPrev && lNow > rNow, val: lNow };
  if (op === 'crosses_below' || op === 'cross_down') return { hit: lPrev >= rPrev && lNow < rNow, val: lNow };
  return { hit: false, val: lNow };
}

function checkThresholdCross(op, prevVal, currVal, target, barLow = null, barHigh = null, useWick = false) {
  if (!Number.isFinite(currVal) || !Number.isFinite(target)) return false;
  if (op === 'above') return currVal > target;
  if (op === 'below') return currVal < target;
  const hasPrev = Number.isFinite(prevVal);
  if (!hasPrev) return false;
  if (op === 'cross_up') {
    if (prevVal < target && currVal >= target) return true;
    return Boolean(useWick && Number.isFinite(barHigh) && prevVal < target && barHigh >= target);
  }
  if (op === 'cross_down') {
    if (prevVal > target && currVal <= target) return true;
    return Boolean(useWick && Number.isFinite(barLow) && prevVal > target && barLow <= target);
  }
  if (op === 'cross') {
    if ((prevVal < target && currVal >= target) || (prevVal > target && currVal <= target)) return true;
    return Boolean(useWick && Number.isFinite(barLow) && Number.isFinite(barHigh) && barLow <= target && barHigh >= target);
  }
  return false;
}

export function evaluateAlertCondition(alert, ctx = {}) {
  const nowMs = Number(ctx.nowMs) || Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (alert.status !== 'active') return { skip: true };
  if (alert.expires_at && nowSec >= Number(alert.expires_at)) {
    return { expired: true, nextStatus: 'paused', nextValue: alert.last_value ?? null, reason: 'Alert expired' };
  }

  let params = {};
  try { params = typeof alert.params_json === 'string' ? JSON.parse(alert.params_json || '{}') : (alert.params || {}); } catch {}
  const prevVal = alert.last_value != null && Number.isFinite(Number(alert.last_value)) ? Number(alert.last_value) : null;
  const bars = Array.isArray(ctx.bars) ? ctx.bars : [];
  const lastBar = bars.length ? bars[bars.length - 1] : null;
  const currPrice = Number.isFinite(Number(ctx.currPrice)) ? Number(ctx.currPrice) : (lastBar ? Number(lastBar.c) : NaN);

  const coolSec = Math.max(0, Number(alert.cooldown_sec) || 60);
  const inCooldown = alert.repeat_mode === 'every' && alert.last_trigger_ts && (nowMs - Number(alert.last_trigger_ts)) < coolSec * 1000;
  const rawBarTs = Number(lastBar?.t) || 0;
  const barMs = rawBarTs > 1e11 ? rawBarTs : rawBarTs * 1000;
  const refMs = Math.max(Number(alert.created_at) || 0, Number(alert.last_trigger_ts) || 0);
  const useWick = Boolean(lastBar && barMs > 0 && barMs >= refMs);

  let hit = false;
  let value = currPrice;
  let reason = '';

  if (alert.kind === 'price') {
    const target = Number(params.value);
    const op = VALID_ALERT_OPS.includes(params.op) ? params.op : 'cross';
    if (!Number.isFinite(currPrice) || !Number.isFinite(target)) return { skip: true };
    hit = checkThresholdCross(op, prevVal, currPrice, target, Number(lastBar?.l), Number(lastBar?.h), useWick);
    reason = `${alert.display || alert.symbol} price ${op.replace('_', ' ')} ${target} (now ${currPrice})`;
  } else if (alert.kind === 'percent') {
    const prevClose = Number(ctx.prevClose);
    const target = Number(params.value);
    if (!Number.isFinite(currPrice) || !Number.isFinite(prevClose) || prevClose <= 0 || !Number.isFinite(target)) return { skip: true };
    value = Number((((currPrice - prevClose) / prevClose) * 100).toFixed(2));
    const op = params.op === 'below' ? 'below' : 'above';
    hit = checkThresholdCross(op, prevVal, value, target);
    reason = `${alert.display || alert.symbol} change ${value}% ${op} ${target}%`;
  } else if (alert.kind === 'volume') {
    const vol = Number(lastBar?.v);
    const target = Number(params.value);
    if (!Number.isFinite(vol) || !Number.isFinite(target)) return { skip: true };
    value = vol;
    const op = params.op === 'below' ? 'below' : 'above';
    hit = checkThresholdCross(op, prevVal, vol, target);
    reason = `${alert.display || alert.symbol} volume ${Math.round(vol)} ${op} ${target}`;
  } else if (alert.kind === 'line') {
    const linePx = computeLinePriceAt(params, nowSec);
    if (!Number.isFinite(linePx) || !Number.isFinite(currPrice)) return { skip: true };
    const op = ['cross_up', 'cross_down'].includes(params.op) ? params.op : 'cross';
    hit = checkThresholdCross(op, prevVal, currPrice, linePx, Number(lastBar?.l), Number(lastBar?.h), useWick);
    reason = `${alert.display || alert.symbol} ${op.replace('_', ' ')} trend line @ ${linePx.toFixed(5)} (now ${currPrice})`;
  } else if (alert.kind === 'portfolio') {
    const u = Number(ctx.portfolioUnrealized);
    const target = Number(params.value);
    if (!Number.isFinite(u) || !Number.isFinite(target)) return { skip: true };
    value = u;
    const op = params.op === 'below' ? 'below' : 'above';
    hit = checkThresholdCross(op, prevVal, u, target);
    reason = `AI Demo unrealized P&L $${u.toFixed(2)} ${op} $${target}`;
  } else if (alert.kind === 'indicator') {
    if (bars.length < 30) return { skip: true };
    const closed = bars.slice(0, -1).map((b) => Number(b.c)).filter(Number.isFinite);
    const closedPrev = closed.slice(0, -1);
    const res = evalRuleCross(params.rule, closed, closedPrev);
    if (res.val == null) return { skip: true };
    value = Number(Number(res.val).toFixed(4));
    hit = Boolean(res.hit);
    reason = `${alert.display || alert.symbol} indicator condition met (${params.tf || '1H'}, val ${value})`;
  } else {
    return { skip: true };
  }

  if (!hit || inCooldown) {
    return { triggered: false, nextValue: Number.isFinite(value) ? value : prevVal, nextStatus: 'active' };
  }
  const nextStatus = alert.repeat_mode === 'every' ? 'active' : 'triggered';
  return {
    triggered: true,
    nextValue: Number.isFinite(value) ? value : prevVal,
    nextStatus,
    value,
    reason,
  };
}

export function rowToClientAlert(row) {
  let params = {};
  let channels = ['app', 'browser'];
  try { params = JSON.parse(row.params_json || '{}'); } catch {}
  try { channels = JSON.parse(row.channels_json || '["app","browser"]'); } catch {}
  return {
    id: row.id,
    key: row.key_id,
    symbol: row.symbol,
    display: row.display || row.symbol,
    kind: row.kind,
    status: row.status,
    repeat: row.repeat_mode || 'once',
    cooldown: Number(row.cooldown_sec) || 60,
    expires: row.expires_at ? Number(row.expires_at) : null,
    message: row.message || '',
    params,
    channels,
    webhook: row.webhook || null,
    telegram_chat: row.telegram_chat || null,
    last_value: row.last_value != null ? Number(row.last_value) : null,
    last_trigger: row.last_trigger_ts ? Math.floor(Number(row.last_trigger_ts) / 1000) : null,
    created: row.created_at ? Math.floor(Number(row.created_at) / 1000) : null,
  };
}

export function rowToClientAlertEvent(row) {
  return {
    id: row.id,
    alert_id: row.alert_id,
    symbol: row.symbol || '',
    message: row.message || '',
    price: row.price != null ? Number(row.price) : null,
    delivered: row.delivered_json || '{}',
    ts: row.ts ? Math.floor(Number(row.ts) / 1000) : 0,
  };
}
