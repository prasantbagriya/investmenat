// InvestMant 24x7 Autonomous AI Demo ($100,000 · $100-$200 All-In Risk · Forex-Only · Aligned V32) Paper Trader Backend — v32
// Runs every 1 minute via Cloudflare Workers Cron Trigger — even when phone & PC are OFF.
// Imports the EXACT same Quant / SMC / MTF / Playbook / Conviction / LotSpecs / MarketHours
// modules as Chart AI & Local Browser Mode via ./quantEngine.js (bundled with esbuild).
// Persists account ledger, recommendations, trades, learned edge, post-mortems, events,
// and annotated SVG candlestick screenshots inside Cloudflare D1 ('investmant-autodemo-db').

import {
  correlatedPairFor,
  relevantCurrencies,
  getMarketStatus,
  isBarFeedFresh,
  sizePositionForAsset,
  estimateMarketCosts,
  analyzePairFullQuant,
  checkPortfolioGuard,
  ALIGNED_ENGINE_VERSION,
  ALIGNED_DEFAULTS,
  getAlignedThresholds,
  getHtfForTf,
  checkSetupQuality,
  checkEntryChase,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  checkLiveExecutionGate,
} from './quantEngine.js';
import {
  VALID_ALERT_KINDS,
  VALID_ALERT_STATUSES,
  isValidTelegramChatId,
  isSafeWebhookUrl,
  sanitizeChannels,
  resolveDynamicAlertPair,
  evaluateAlertCondition,
  rowToClientAlert,
  rowToClientAlertEvent,
} from './alertsCore.js';
import {
  renderTradeChartPng,
  formatFullTradePlanCaption,
} from './chartPng.js';
import { buildMwsChartSvg } from './chartSvg.js';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://investstment.web.app',
  'https://investstment.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
];
function buildCors(request, env) {
  const origin = request?.headers?.get('Origin') || '';
  const extra = String(env?.ALLOWED_ORIGINS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Token',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (origin && allowed.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
async function timingSafeEqualStr(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}
const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let _fbJwksCache = { ts: 0, keys: [] };

function b64UrlToBytes(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const b64 = (str + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function decodeJwtPart(str) {
  return JSON.parse(new TextDecoder().decode(b64UrlToBytes(str)));
}
async function getFirebaseJwks(force = false) {
  if (!force && _fbJwksCache.keys.length && Date.now() - _fbJwksCache.ts < 3600_000) {
    return _fbJwksCache.keys;
  }
  const res = await fetch(FIREBASE_JWKS_URL, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) return _fbJwksCache.keys;
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  if (keys.length) _fbJwksCache = { ts: Date.now(), keys };
  return keys;
}
async function verifyAnyFirebaseJwt(token, env) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  let header, payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    return null;
  }
  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string') return null;
  const projectId = String(env?.FIREBASE_PROJECT_ID || 'investstment').trim();
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload?.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (payload?.aud !== projectId) return null;
  if (typeof payload?.sub !== 'string' || !payload.sub) return null;
  if (!Number.isFinite(payload?.exp) || payload.exp <= nowSec) return null;
  if (!Number.isFinite(payload?.iat) || payload.iat > nowSec + 300) return null;
  // Block anonymous/guest Firebase sessions completely
  if (payload?.firebase?.sign_in_provider === 'anonymous') return null;
  if (payload?.email_verified !== true) return null;
  const email = String(payload?.email || '').trim().toLowerCase();
  if (!email) return null;

  let keys = await getFirebaseJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getFirebaseJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return null;
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const dataBytes = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sigBytes = b64UrlToBytes(parts[2]);
    const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sigBytes, dataBytes);
    if (!valid) return null;
    const ownerList = String(env?.OWNER_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
    return { uid: payload.sub, email, isOwner: ownerList.includes(email) };
  } catch {
    return null;
  }
}
async function verifyOwnerFirebaseJwt(token, env) {
  const verified = await verifyAnyFirebaseJwt(token, env);
  return Boolean(verified && verified.isOwner);
}
async function checkVaultAuth(request, env) {
  const expected = String(env?.ADMIN_TOKEN || '').trim();
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const provided = bearer || (request.headers.get('X-Admin-Token') || '').trim();
  if (!provided) return { ok: false, status: 401, error: 'Unauthorized' };
  if (expected && (await timingSafeEqualStr(provided, expected))) {
    return { ok: true, mode: 'admin_token', uid: 'owner_legacy', email: '', isOwner: true };
  }
  if (provided.split('.').length === 3) {
    const verified = await verifyAnyFirebaseJwt(provided, env);
    if (verified) return { ok: true, mode: 'firebase_jwt', ...verified };
  }
  return { ok: false, status: 401, error: 'Unauthorized' };
}
async function checkAdminAuth(request, env) {
  const expected = String(env?.ADMIN_TOKEN || '').trim();
  const hasOwners = !!String(env?.OWNER_EMAILS || '').trim();
  if (!expected && !hasOwners) {
    return { ok: false, status: 503, error: 'Auth secrets (ADMIN_TOKEN / OWNER_EMAILS) not configured on worker' };
  }
  const auth = request.headers.get('Authorization') || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const provided = bearer || (request.headers.get('X-Admin-Token') || '').trim();
  if (!provided) return { ok: false, status: 401, error: 'Unauthorized' };
  if (expected && (await timingSafeEqualStr(provided, expected))) {
    return { ok: true, mode: 'admin_token' };
  }
  if (hasOwners && provided.split('.').length === 3 && (await verifyOwnerFirebaseJwt(provided, env))) {
    return { ok: true, mode: 'firebase_jwt' };
  }
  return { ok: false, status: 401, error: 'Unauthorized' };
}
function isValidSettingValue(k, v) {
  if (['autoTrade', 'allowConditionalArm', 'strictChartAi', 'multiTf', 'dynamicRisk', 'telegramTradeAlerts'].includes(k)) return typeof v === 'boolean';
  if (k === 'telegramChatId') return v === '' || v == null || isValidTelegramChatId(v);
  if (k === 'allowedMarkets') return Array.isArray(v) && v.length <= 4;
  if (k === 'tf') return ['5m', '15m', '1H', '4H', '1D'].includes(String(v));
  if (k === 'fxCommissionMode') return ['standard', 'zero', 'raw', 'ecn'].includes(String(v));
  const n = Number(v);
  if (!Number.isFinite(n)) return false;
  const ranges = {
    maxOpenPerSymbol: [1, 2], maxPerSymbol: [1, 3], maxCostPctOfRisk: [5, 35],
    reentryCooldownMin: [0, 240], minScoreBuy: [55, 95], maxScoreSell: [5, 45],
    minChecklist: [3, 9], spotMaxMarginUsd: [50, 50000], minRiskUsd: [5, 10000],
    maxRiskUsd: [5, 10000], riskPct: [0.05, 5], dailyLossCapPct: [0.25, 10],
    maxOpen: [1, 20], maxLev: [1, 100], fxMaxLev: [1, 200], usdInr: [10, 500],
  };
  const r = ranges[k];
  return r ? (n >= r[0] && n <= r[1]) : false;
}
function jsonResCors(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const ACTIVE_PAIRS = [
  // India (NSE / BSE)
  { key: 'NSE:99926000', label: 'NIFTY', group: 'india', tag: 'IN', yahoo: '^NSEI', cur: ['INR'] },
  { key: 'NSE:99926009', label: 'BANKNIFTY', group: 'india', tag: 'IN', yahoo: '^NSEBANK', cur: ['INR'] },
  { key: 'BSE:99919000', label: 'SENSEX', group: 'india', tag: 'IN', yahoo: '^BSESN', cur: ['INR'] },
  { key: 'NSE:RELIANCE', label: 'RELIANCE', group: 'india', tag: 'IN', yahoo: 'RELIANCE.NS', cur: ['INR'] },
  { key: 'NSE:HDFCBANK', label: 'HDFCBANK', group: 'india', tag: 'IN', yahoo: 'HDFCBANK.NS', cur: ['INR'] },
  { key: 'NSE:ICICIBANK', label: 'ICICIBANK', group: 'india', tag: 'IN', yahoo: 'ICICIBANK.NS', cur: ['INR'] },
  { key: 'NSE:INFY', label: 'INFY', group: 'india', tag: 'IN', yahoo: 'INFY.NS', cur: ['INR'] },
  { key: 'NSE:TCS', label: 'TCS', group: 'india', tag: 'IN', yahoo: 'TCS.NS', cur: ['INR'] },
  { key: 'NSE:SBIN', label: 'SBIN', group: 'india', tag: 'IN', yahoo: 'SBIN.NS', cur: ['INR'] },
  { key: 'NSE:BHARTIARTL', label: 'BHARTIARTL', group: 'india', tag: 'IN', yahoo: 'BHARTIARTL.NS', cur: ['INR'] },
  { key: 'NSE:LT', label: 'LT', group: 'india', tag: 'IN', yahoo: 'LT.NS', cur: ['INR'] },
  // Forex & Metals
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F', cur: ['USD'] },
  { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F', cur: ['USD'] },
  { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex', tag: 'FX', yahoo: 'EURUSD=X', cur: ['EUR', 'USD'] },
  { key: 'MT5:GBPUSD', label: 'GBPUSD', group: 'forex', tag: 'FX', yahoo: 'GBPUSD=X', cur: ['GBP', 'USD'] },
  { key: 'MT5:USDJPY', label: 'USDJPY', group: 'forex', tag: 'FX', yahoo: 'USDJPY=X', cur: ['USD', 'JPY'] },
  { key: 'MT5:GBPJPY', label: 'GBPJPY', group: 'forex', tag: 'FX', yahoo: 'GBPJPY=X', cur: ['GBP', 'JPY'] },
  { key: 'MT5:AUDUSD', label: 'AUDUSD', group: 'forex', tag: 'FX', yahoo: 'AUDUSD=X', cur: ['AUD', 'USD'] },
  // Crypto Spot (Binance + Yahoo fallback)
  { key: 'BINANCE:BTCUSDT', label: 'BTCUSDT', group: 'crypto', tag: 'CR', binance: 'BTCUSDT', yahoo: 'BTC-USD', cur: ['USD'] },
  { key: 'BINANCE:ETHUSDT', label: 'ETHUSDT', group: 'crypto', tag: 'CR', binance: 'ETHUSDT', yahoo: 'ETH-USD', cur: ['USD'] },
  { key: 'BINANCE:SOLUSDT', label: 'SOLUSDT', group: 'crypto', tag: 'CR', binance: 'SOLUSDT', yahoo: 'SOL-USD', cur: ['USD'] },
  { key: 'BINANCE:BNBUSDT', label: 'BNBUSDT', group: 'crypto', tag: 'CR', binance: 'BNBUSDT', yahoo: 'BNB-USD', cur: ['USD'] },
  { key: 'BINANCE:XRPUSDT', label: 'XRPUSDT', group: 'crypto', tag: 'CR', binance: 'XRPUSDT', yahoo: 'XRP-USD', cur: ['USD'] },
  // Mudrex Perpetual Futures (24/7 + Yahoo fallback)
  { key: 'MUDREX:BTCUSDT', label: 'BTCUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'BTC/USDT', yahoo: 'BTC-USD', cur: ['USD'] },
  { key: 'MUDREX:ETHUSDT', label: 'ETHUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'ETH/USDT', yahoo: 'ETH-USD', cur: ['USD'] },
  { key: 'MUDREX:SOLUSDT', label: 'SOLUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'SOL/USDT', yahoo: 'SOL-USD', cur: ['USD'] },
  { key: 'MUDREX:XAUUSDT', label: 'XAUUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAU/USDT', yahoo: 'GC=F', cur: ['USD'] },
  { key: 'MUDREX:XAGUSDT', label: 'XAGUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAG/USDT', yahoo: 'SI=F', cur: ['USD'] },
  { key: 'MUDREX:NVDAUSDT', label: 'NVDA.P', group: 'futures', tag: 'FUT', mudrex: 'NVDA/USDT', yahoo: 'NVDA', cur: ['USD'] },
  { key: 'MUDREX:TSLAUSDT', label: 'TSLA.P', group: 'futures', tag: 'FUT', mudrex: 'TSLA/USDT', yahoo: 'TSLA', cur: ['USD'] },
];
const PAIR_MAP = Object.fromEntries(ACTIVE_PAIRS.map((p) => [p.key, p]));

const VALID_MARKETS = ['forex', 'india', 'crypto', 'futures'];
function normalizeAllowedMarkets(val) {
  if (!Array.isArray(val) || !val.length) return ['forex'];
  const clean = [...new Set(val.map((x) => String(x || '').toLowerCase()).filter((x) => VALID_MARKETS.includes(x)))];
  return clean.length ? clean : ['forex'];
}
function isMarketAllowed(group, settings = {}) {
  const allowed = normalizeAllowedMarkets(settings.allowedMarkets);
  return allowed.includes(String(group || '').toLowerCase());
}

const DEFAULT_SETTINGS = {
  autoTrade: true,
  allowConditionalArm: true,
  strictChartAi: ALIGNED_DEFAULTS.strictChartAi,
  multiTf: true,
  allowedMarkets: ['forex'],
  maxOpenPerSymbol: ALIGNED_DEFAULTS.maxOpenPerSymbol,
  maxPerSymbol: 2,
  maxCostPctOfRisk: ALIGNED_DEFAULTS.maxCostPctOfRisk,
  reentryCooldownMin: ALIGNED_DEFAULTS.reentryCooldownMin,
  spotMaxMarginUsd: 1500.0,
  dynamicRisk: true,
  minRiskUsd: ALIGNED_DEFAULTS.minRiskUsd,
  maxRiskUsd: ALIGNED_DEFAULTS.maxRiskUsd,
  riskPct: ALIGNED_DEFAULTS.riskPct,
  dailyLossCapPct: ALIGNED_DEFAULTS.dailyLossCapPct,
  maxOpen: 5,
  maxLev: 20,
  fxMaxLev: 100,
  usdInr: 85.0,
  usdJpy: 155.0,
  tf: '1H',
  minScoreBuy: ALIGNED_DEFAULTS.minScoreBuy,
  maxScoreSell: ALIGNED_DEFAULTS.maxScoreSell,
  minChecklist: ALIGNED_DEFAULTS.minChecklist,
  fxCommissionMode: 'standard',
  telegramChatId: '',
  telegramTradeAlerts: true,
};

function getEnforcedRules(s = {}) {
  const th = getAlignedThresholds(s, s.tf || '1H');
  return {
    strictChartAi: th.strictChartAi,
    allowedMarkets: normalizeAllowedMarkets(s.allowedMarkets),
    maxRiskUsd: Number(s.maxRiskUsd) || ALIGNED_DEFAULTS.maxRiskUsd,
    minRiskUsd: Number(s.minRiskUsd) || ALIGNED_DEFAULTS.minRiskUsd,
    dailyLossCapPct: Number(s.dailyLossCapPct) || ALIGNED_DEFAULTS.dailyLossCapPct,
    minScoreBuy: th.minScoreBuy,
    maxScoreSell: th.maxScoreSell,
    minChecklist: th.minChecklist,
    maxCostPctOfRisk: th.maxCostPctOfRisk,
    maxCostPct5m: th.maxCostPct5m,
    maxOpenPerSymbol: th.maxOpenPerSymbol,
    reentryCooldownMin: th.reentryCooldownMin,
    requireLowNewsForLive: th.requireLowNewsForLive,
    fxMaxLev: Number(s.fxMaxLev) || 100,
    fxCommissionMode: s.fxCommissionMode || 'standard',
  };
}

const FAST_5M_KEYS = ['MT5:XAUUSD', 'MT5:EURUSD', 'MT5:GBPUSD', 'MT5:USDJPY', 'MUDREX:XAUUSDT', 'MUDREX:ETHUSDT', 'MUDREX:SOLUSDT'];
const MID_15M_KEYS = [
  'MT5:XAUUSD', 'MT5:XAGUSD', 'MT5:EURUSD', 'MT5:GBPUSD', 'MT5:USDJPY', 'MT5:GBPJPY', 'MT5:AUDUSD',
  'MUDREX:XAUUSDT', 'MUDREX:XAGUSDT',
  'MUDREX:BTCUSDT', 'MUDREX:ETHUSDT', 'MUDREX:SOLUSDT',
  'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT', 'BINANCE:XRPUSDT',
];

function buildActiveScans(baseTf = '1H', multiTf = true, allowedMarkets = ['forex']) {
  const allowed = normalizeAllowedMarkets(allowedMarkets);
  const seen = new Set();
  const baseQ = [];
  const fastQ = [];
  const pushUnique = (q, pair, tf) => {
    if (!pair || !allowed.includes(pair.group)) return;
    const id = `${pair.key}|${tf}`;
    if (seen.has(id)) return;
    seen.add(id);
    q.push({ pair, tf, scanId: id });
  };
  for (const p of ACTIVE_PAIRS) pushUnique(baseQ, p, baseTf);
  if (multiTf !== false) {
    for (let i = 0; i < Math.max(FAST_5M_KEYS.length, MID_15M_KEYS.length); i++) {
      if (i < FAST_5M_KEYS.length) pushUnique(fastQ, PAIR_MAP[FAST_5M_KEYS[i]], '5m');
      if (i < MID_15M_KEYS.length) pushUnique(fastQ, PAIR_MAP[MID_15M_KEYS[i]], '15m');
    }
  }
  const out = [];
  let bi = 0, fi = 0;
  while (bi < baseQ.length || fi < fastQ.length) {
    for (let k = 0; k < 2 && bi < baseQ.length; k++) out.push(baseQ[bi++]);
    if (fi < fastQ.length) out.push(fastQ[fi++]);
  }
  return out;
}

function uid(prefix = 'id') {
  return `${prefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
}
function fmtIst(msOrIso = Date.now()) {
  try {
    return new Date(msOrIso).toLocaleString('en-IN', {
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
function fmtPx(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (Math.abs(n) >= 10) return n.toFixed(2);
  return n.toFixed(5);
}
function usdFmt(v) {
  const n = Number(v) || 0;
  return `${n >= 0 ? '' : '-'}$${Math.abs(n).toFixed(2)}`;
}
function escXml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function quoteToUsd(pair, price, settings) {
  if (pair?.group === 'india') return 1 / (Number(settings?.usdInr) || 85);
  const lbl = String(pair?.label || pair?.symbol || '').toUpperCase();
  if (lbl.includes('USDJPY')) return price > 0 ? 1 / price : 1 / (Number(settings?.usdJpy) || 155);
  if (lbl.includes('JPY')) return 1 / (Number(settings?.usdJpy) || 155);
  return 1.0;
}
function getRecentLossStreak(trades = []) {
  const closed = trades
    .filter((t) => t.status === 'CLOSED' && (t.postMortem?.outcome === 'WIN' || t.postMortem?.outcome === 'LOSS'))
    .sort((a, b) => String(b.closedAt || '').localeCompare(String(a.closedAt || '')));
  let s = 0;
  for (const t of closed) {
    if (t.postMortem.outcome === 'LOSS') s++;
    else break;
  }
  return s;
}

// ------------------------------------------------------------ D1 helpers
async function getAccount(env) {
  const row = await env.DB.prepare('SELECT * FROM account WHERE id = ?').bind('main').first();
  if (!row) {
    const now = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO account (id, starting_balance, cash_usd, locked_margin_usd, gross_realized_pnl_usd, realized_pnl_usd, total_fees_usd, total_spread_usd, total_slippage_usd, peak_equity_usd, max_drawdown_pct, daily_loss_date, daily_loss_usd, cursor_idx, settings_json, last_scan_at, last_cron_at, cron_runs, updated_at)
       VALUES ('main', 100000, 100000, 0, 0, 0, 0, 0, 0, 100000, 0, ?, 0, 0, ?, '', '', 0, ?)`
    ).bind(now.slice(0, 10), JSON.stringify(DEFAULT_SETTINGS), now).run();
    return {
      id: 'main', startingBalance: 100000, cashUsd: 100000, lockedMarginUsd: 0,
      grossRealizedPnlUsd: 0, realizedPnlUsd: 0, totalFeesUsd: 0, totalSpreadUsd: 0, totalSlippageUsd: 0,
      peakEquityUsd: 100000, maxDrawdownPct: 0, dailyLossDate: now.slice(0, 10), dailyLossUsd: 0,
      cursorIdx: 0, settings: { ...DEFAULT_SETTINGS }, lastScanAt: '', lastCronAt: '', cronRuns: 0, updatedAt: now,
    };
  }
  let settings = { ...DEFAULT_SETTINGS };
  try { settings = { ...DEFAULT_SETTINGS, ...JSON.parse(row.settings_json || '{}') }; } catch {}
  return {
    id: row.id,
    startingBalance: row.starting_balance,
    cashUsd: row.cash_usd,
    lockedMarginUsd: row.locked_margin_usd,
    grossRealizedPnlUsd: row.gross_realized_pnl_usd,
    realizedPnlUsd: row.realized_pnl_usd,
    totalFeesUsd: row.total_fees_usd,
    totalSpreadUsd: row.total_spread_usd,
    totalSlippageUsd: row.total_slippage_usd,
    peakEquityUsd: row.peak_equity_usd,
    maxDrawdownPct: row.max_drawdown_pct,
    dailyLossDate: row.daily_loss_date,
    dailyLossUsd: row.daily_loss_usd,
    cursorIdx: row.cursor_idx,
    settings,
    lastScanAt: row.last_scan_at,
    lastCronAt: row.last_cron_at,
    cronRuns: row.cron_runs,
    updatedAt: row.updated_at,
  };
}
async function saveAccount(env, a) {
  a.updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE account SET starting_balance=?, cash_usd=?, locked_margin_usd=?, gross_realized_pnl_usd=?, realized_pnl_usd=?, total_fees_usd=?, total_spread_usd=?, total_slippage_usd=?, peak_equity_usd=?, max_drawdown_pct=?, daily_loss_date=?, daily_loss_usd=?, cursor_idx=?, settings_json=?, last_scan_at=?, last_cron_at=?, cron_runs=?, updated_at=? WHERE id='main'`
  ).bind(
    a.startingBalance, a.cashUsd, a.lockedMarginUsd, a.grossRealizedPnlUsd, a.realizedPnlUsd,
    a.totalFeesUsd, a.totalSpreadUsd, a.totalSlippageUsd, a.peakEquityUsd, a.maxDrawdownPct,
    a.dailyLossDate, a.dailyLossUsd, a.cursorIdx, JSON.stringify(a.settings || DEFAULT_SETTINGS),
    a.lastScanAt || '', a.lastCronAt || '', a.cronRuns || 0, a.updatedAt,
  ).run();
}
async function ensureBrokerVaultSchema(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS broker_tokens (
      broker TEXT PRIMARY KEY,
      enc_token TEXT NOT NULL,
      iv TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS user_broker_tokens (
      uid TEXT NOT NULL,
      broker TEXT NOT NULL,
      enc_token TEXT NOT NULL,
      iv TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (uid, broker)
    )`
  ).run();
}
async function getUserBrokerRow(env, auth, broker) {
  const row = await env.DB.prepare(
    'SELECT enc_token, iv, updated_at FROM user_broker_tokens WHERE uid = ? AND broker = ?'
  ).bind(auth.uid, broker).first();
  if (row?.enc_token && row?.iv) return row;
  // Legacy single-owner rows stay strictly restricted to verified owner accounts only (NEVER exposed to other Google users!)
  if (auth.isOwner) {
    return await env.DB.prepare(
      'SELECT enc_token, iv, updated_at FROM broker_tokens WHERE broker = ?'
    ).bind(broker).first();
  }
  return null;
}
function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function b64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function getVaultSecret(env) {
  return String(env?.VAULT_ENCRYPTION_KEY || env?.ADMIN_TOKEN || '').trim();
}
async function deriveVaultKey(env, secretOverride = '') {
  const secret = String(secretOverride || getVaultSecret(env)).trim();
  if (!secret) throw new Error('Vault encryption secret unavailable');
  const raw = new TextEncoder().encode(`investmant-broker-vault-v1:${secret}`);
  const hash = await crypto.subtle.digest('SHA-256', raw);
  return crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptVaultToken(env, plaintext) {
  const key = await deriveVaultKey(env);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));
  return { encToken: bytesToB64(new Uint8Array(ct)), iv: bytesToB64(iv) };
}
async function decryptVaultToken(env, encToken, ivB64) {
  const ivBytes = b64ToBytes(ivB64);
  const ctBytes = b64ToBytes(encToken);
  const primarySecret = getVaultSecret(env);
  try {
    const key = await deriveVaultKey(env, primarySecret);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, ctBytes);
    return new TextDecoder().decode(pt);
  } catch (err) {
    const fallbackSecret = String(env?.ADMIN_TOKEN || '').trim();
    if (fallbackSecret && fallbackSecret !== primarySecret) {
      const legacyKey = await deriveVaultKey(env, fallbackSecret);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, legacyKey, ctBytes);
      return new TextDecoder().decode(pt);
    }
    throw err;
  }
}
async function ensureAlertsSchema(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      symbol TEXT NOT NULL,
      display TEXT DEFAULT '',
      key_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      repeat_mode TEXT NOT NULL DEFAULT 'once',
      cooldown_sec INTEGER NOT NULL DEFAULT 60,
      expires_at INTEGER,
      message TEXT DEFAULT '',
      params_json TEXT NOT NULL,
      channels_json TEXT NOT NULL,
      webhook TEXT,
      telegram_chat TEXT,
      last_value REAL,
      last_trigger_ts INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    )`
  ).run();
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS alert_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id INTEGER,
      symbol TEXT DEFAULT '',
      message TEXT NOT NULL,
      price REAL,
      delivered_json TEXT NOT NULL,
      ts INTEGER NOT NULL
    )`
  ).run();
}
function getDefaultTelegramChatId(env, settings = null) {
  const sChat = String(settings?.telegramChatId || '').trim();
  if (isValidTelegramChatId(sChat)) return sChat;
  const eChat = String(env?.TELEGRAM_CHAT_ID || '').trim();
  if (isValidTelegramChatId(eChat)) return eChat;
  return '';
}
async function sendTelegramMessage(env, chatId, text) {
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return { ok: false, status: 'bot_not_configured' };
  const target = String(chatId || '').trim();
  if (!isValidTelegramChatId(target)) return { ok: false, status: 'invalid_chat_id' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: target, text: String(text || '').slice(0, 3800), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      return { ok: false, status: errData?.description || `http_${res.status}` };
    }
    return { ok: true, status: 'sent' };
  } catch (e) {
    return { ok: false, status: e?.message || 'network_error' };
  }
}
async function sendSafeWebhook(url, payload) {
  if (!isSafeWebhookUrl(url)) return { ok: false, status: 'blocked_url' };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'InvestMantAlerts/1.0' },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    return { ok: res.ok, status: res.ok ? 'sent' : `http_${res.status}` };
  } catch (e) {
    return { ok: false, status: e?.message || 'network_error' };
  }
}
async function notifyTelegramTradeEvent(env, kind, symbol, message) {
  if (!['open', 'arm', 'tp1', 'win', 'loss'].includes(kind)) return;
  if (!String(env?.TELEGRAM_BOT_TOKEN || '').trim()) return;
  try {
    const row = await env.DB.prepare('SELECT settings_json FROM account WHERE id = ?').bind('main').first();
    let settings = {};
    try { settings = JSON.parse(row?.settings_json || '{}'); } catch {}
    if (settings.telegramTradeAlerts === false) return;
    const chatId = getDefaultTelegramChatId(env, settings);
    if (!chatId) return;
    const tag = { open: 'OPEN', arm: 'ARMED', tp1: 'TP1 HIT', win: 'WIN', loss: 'LOSS' }[kind] || kind.toUpperCase();
    await sendTelegramMessage(env, chatId, `[InvestMant AI Demo · ${tag}]\n${message}\n${fmtIst()}`);
  } catch {}
}
async function fetchLiveSpotTicker(pair, budget = null) {
  if (!pair) return null;
  if (pair.group === 'forex' || String(pair.key || '').startsWith('MT5:') || String(pair.key || '').startsWith('FX:')) {
    const sym = String(pair.label || pair.key || '').replace(/^(MT5|FX):/i, '').toUpperCase();
    if (sym && (!budget || budget.used < budget.max)) {
      try {
        if (budget) budget.used++;
        const r = await fetch(`https://biquote.io/api/${encodeURIComponent(sym)}`, {
          signal: AbortSignal.timeout(3500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const px = Number(d?.bid || d?.mid || d?.ask || 0);
          if (Number.isFinite(px) && px > 0) return { price: px, source: 'biquote-spot' };
        }
      } catch {}
    }
  }
  if (pair.binance) {
    for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
      if (budget && budget.used >= budget.max) break;
      try {
        if (budget) budget.used++;
        const r = await fetch(`${host}/api/v3/ticker/price?symbol=${encodeURIComponent(pair.binance)}`, {
          signal: AbortSignal.timeout(3500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const px = Number(d?.price);
          if (Number.isFinite(px) && px > 0) return { price: px, source: host.includes('vision') ? 'binance-vision' : 'binance' };
        }
      } catch {}
    }
    const okxMatch = String(pair.binance).match(/^([A-Z0-9]+)USDT$/);
    if (okxMatch && (!budget || budget.used < budget.max)) {
      try {
        if (budget) budget.used++;
        const r = await fetch(`https://www.okx.com/api/v5/market/ticker?instId=${okxMatch[1]}-USDT`, {
          signal: AbortSignal.timeout(3500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const px = Number(d?.data?.[0]?.last);
          if (Number.isFinite(px) && px > 0) return { price: px, source: 'okx' };
        }
      } catch {}
    }
    if (okxMatch && (!budget || budget.used < budget.max)) {
      try {
        if (budget) budget.used++;
        const r = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${okxMatch[1]}USDT`, {
          signal: AbortSignal.timeout(3500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const firstKey = Object.keys(d?.result || {})[0];
          const px = Number(firstKey ? d.result[firstKey]?.c?.[0] : NaN);
          if (Number.isFinite(px) && px > 0) return { price: px, source: 'kraken' };
        }
      } catch {}
    }
  }
  return null;
}
async function runAlertsEvaluation(env, memMap = new Map(), budget = { used: 0, max: 36 }, portfolioUnrealized = 0, settings = null, { forceFresh = false } = {}) {
  await ensureAlertsSchema(env);
  const res = await env.DB.prepare("SELECT * FROM alerts WHERE status = 'active' ORDER BY id ASC LIMIT 50").all();
  const rows = res.results || [];
  if (!rows.length) return { checked: 0, fired: 0, expired: 0, samples: [] };

  // Fetch missing unique symbols within subrequest cap (+8 max)
  let extraFetches = 0;
  const needPairs = new Map();
  const tickerCache = new Map();
  for (const row of rows) {
    if (row.kind === 'portfolio' || row.kind === 'watchlist') continue;
    let params = {};
    try { params = JSON.parse(row.params_json || '{}'); } catch {}
    const tf = ['5m', '15m', '1H', '1D'].includes(params.tf) ? params.tf : (row.kind === 'indicator' ? '15m' : '5m');
    const pair = resolveDynamicAlertPair(row.key_id, PAIR_MAP);
    if (!pair) continue;
    if ((pair.binance || pair.group === 'forex' || String(pair.key || '').startsWith('MT5:')) && (row.kind === 'price' || row.kind === 'percent') && !tickerCache.has(pair.key) && extraFetches < 8) {
      tickerCache.set(pair.key, 'pending');
      extraFetches++;
    }
    const fetchTf = row.kind === 'percent' ? '1D' : tf;
    const id = `${pair.key}|${fetchTf}`;
    if ((forceFresh || !memMap.has(id)) && !needPairs.has(id)) {
      if (extraFetches < 10) {
        needPairs.set(id, { pair, tf: fetchTf });
        extraFetches++;
      }
    }
  }
  const tasks = [];
  for (const [k] of tickerCache.entries()) {
    const pair = resolveDynamicAlertPair(k, PAIR_MAP);
    if (pair) tasks.push(fetchLiveSpotTicker(pair, budget).then((tk) => tickerCache.set(k, tk)));
  }
  for (const { pair, tf } of needPairs.values()) {
    tasks.push(fetchBarsCached(pair, tf, memMap, budget, { allowMissFetch: budget.used < budget.max, ttlOverride: forceFresh ? 1 : 20 }));
  }
  if (tasks.length) await Promise.allSettled(tasks);

  let fired = 0;
  let expired = 0;
  const nowMs = Date.now();
  const defaultChat = getDefaultTelegramChatId(env, settings);
  const samples = [];

  for (const row of rows) {
    let params = {};
    let channels = ['app', 'browser'];
    try { params = JSON.parse(row.params_json || '{}'); } catch {}
    try { channels = JSON.parse(row.channels_json || '["app","browser"]'); } catch {}
    const tf = ['5m', '15m', '1H', '1D'].includes(params.tf) ? params.tf : (row.kind === 'indicator' ? '15m' : '5m');
    const pair = resolveDynamicAlertPair(row.key_id, PAIR_MAP);
    const liveTk = pair && tickerCache.get(pair.key) && tickerCache.get(pair.key) !== 'pending' ? tickerCache.get(pair.key) : null;
    const bars = pair ? (memMap.get(`${pair.key}|${tf}`) || memMap.get(`${pair.key}|1H`) || memMap.get(`${pair.key}|15m`) || memMap.get(`${pair.key}|5m`) || null) : null;
    const currPrice = liveTk?.price || (bars?.length ? Number(bars[bars.length - 1].c) : NaN);
    const priceSource = liveTk?.source || (bars?.length ? (pair?.yahoo ? 'bars/yahoo' : 'bars') : 'none');
    const dailyBars = pair ? (memMap.get(`${pair.key}|1D`) || null) : null;
    const refBars = (row.kind === 'percent' && dailyBars?.length >= 2) ? dailyBars : bars;
    const prevClose = refBars?.length >= 2 ? Number(refBars[refBars.length - 2].c) : NaN;
    if (samples.length < 10) samples.push({ id: row.id, key: row.key_id, price: currPrice, source: priceSource, target: params.value ?? null });

    const ev = evaluateAlertCondition(row, { bars, currPrice, prevClose, portfolioUnrealized, nowMs });
    if (ev.skip) continue;

    if (ev.expired) {
      expired++;
      await env.DB.prepare('UPDATE alerts SET status = ?, updated_at = ? WHERE id = ?').bind('paused', nowMs, row.id).run();
      await env.DB.prepare('INSERT INTO alert_events (alert_id, symbol, message, price, delivered_json, ts) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(row.id, row.symbol, `${row.display || row.symbol}: Alert expired`, Number.isFinite(currPrice) ? currPrice : null, JSON.stringify({ status: 'expired' }), nowMs).run();
      continue;
    }

    if (ev.triggered) {
      fired++;
      const delivered = { app: 'logged' };
      const msgText = (row.message && row.message.trim()) ? `${row.message.trim()}\n${ev.reason}` : ev.reason;
      if (channels.includes('telegram')) {
        const chatId = isValidTelegramChatId(row.telegram_chat) ? String(row.telegram_chat).trim() : defaultChat;
        if (chatId) {
          const tg = await sendTelegramMessage(env, chatId, `[InvestMant Alert]\n${msgText}\n${fmtIst(nowMs)}`);
          delivered.telegram = tg.ok ? 'sent' : tg.status;
        } else {
          delivered.telegram = 'no_chat_id';
        }
      }
      if (channels.includes('webhook') && row.webhook) {
        const wh = await sendSafeWebhook(row.webhook, {
          event: 'investmant_alert',
          id: row.id,
          key: row.key_id,
          symbol: row.symbol,
          kind: row.kind,
          message: row.message || ev.reason,
          reason: ev.reason,
          price: Number.isFinite(ev.value) ? ev.value : null,
          ts: nowMs,
          ist: fmtIst(nowMs),
        });
        delivered.webhook = wh.ok ? 'sent' : wh.status;
      }
      await env.DB.prepare('UPDATE alerts SET status = ?, last_value = ?, last_trigger_ts = ?, updated_at = ? WHERE id = ?')
        .bind(ev.nextStatus, ev.nextValue ?? null, nowMs, nowMs, row.id).run();
      await env.DB.prepare('INSERT INTO alert_events (alert_id, symbol, message, price, delivered_json, ts) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(row.id, row.symbol, msgText.slice(0, 500), Number.isFinite(ev.value) ? ev.value : null, JSON.stringify(delivered), nowMs).run();
    } else if (ev.nextValue != null && ev.nextValue !== row.last_value) {
      await env.DB.prepare('UPDATE alerts SET last_value = ?, updated_at = ? WHERE id = ?')
        .bind(ev.nextValue, nowMs, row.id).run();
    }
  }
  return { checked: rows.length, fired, expired, samples };
}

async function sendTelegramPhoto(env, chatId, pngBytes, caption) {
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) return { ok: false, status: 'bot_not_configured' };
  const target = String(chatId || '').trim();
  if (!isValidTelegramChatId(target)) return { ok: false, status: 'invalid_chat_id' };
  try {
    const fd = new FormData();
    fd.append('chat_id', target);
    fd.append('caption', String(caption || '').slice(0, 1020));
    fd.append('photo', new Blob([pngBytes], { type: 'image/png' }), 'trade-chart.png');
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
      method: 'POST',
      body: fd,
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      const fallback = await sendTelegramMessage(env, target, caption);
      return { ok: fallback.ok, status: fallback.ok ? 'fallback_text' : (errData?.description || `http_${res.status}`) };
    }
    return { ok: true, status: 'photo_sent' };
  } catch (e) {
    const fallback = await sendTelegramMessage(env, target, caption);
    return { ok: fallback.ok, status: fallback.ok ? 'fallback_text' : (e?.message || 'network_error') };
  }
}
async function notifyTelegramTradePlan(env, settings, phase, trade, bars = []) {
  if (!String(env?.TELEGRAM_BOT_TOKEN || '').trim()) return { ok: false, status: 'bot_not_configured' };
  if (settings?.telegramTradeAlerts === false) return { ok: false, status: 'disabled' };
  const chatId = getDefaultTelegramChatId(env, settings);
  if (!chatId) return { ok: false, status: 'no_chat_id' };
  const istTime = fmtIst();
  const caption = formatFullTradePlanCaption(phase, trade, { istTime });
  try {
    const png = await renderTradeChartPng(phase, trade, bars, { istTime });
    return await sendTelegramPhoto(env, chatId, png, caption);
  } catch (e) {
    console.error(JSON.stringify({ event: 'tg_photo_error', msg: e?.message || String(e) }));
    const fallback = await sendTelegramMessage(env, chatId, caption);
    return { ok: fallback.ok, status: fallback.ok ? 'fallback_text_after_render_err' : (e?.message || 'render_error') };
  }
}
async function addEvent(env, kind, symbol, message, skipTelegram = false) {
  await env.DB.prepare('INSERT INTO events_log (id, at, kind, symbol, message) VALUES (?, ?, ?, ?, ?)')
    .bind(uid('ev'), new Date().toISOString(), kind, symbol || '', String(message).slice(0, 400)).run();
  if (!skipTelegram) await notifyTelegramTradeEvent(env, kind, symbol, message);
}
async function getAllTrades(env) {
  const [activeRes, recentRes] = await Promise.all([
    env.DB.prepare("SELECT payload_json FROM trades WHERE status IN ('OPEN', 'PARTIAL', 'ARMED') ORDER BY updated_at DESC").all(),
    env.DB.prepare("SELECT payload_json FROM trades WHERE status NOT IN ('OPEN', 'PARTIAL', 'ARMED') ORDER BY updated_at DESC LIMIT 120").all(),
  ]);
  const out = [];
  for (const r of [...(activeRes.results || []), ...(recentRes.results || [])]) {
    try { out.push(JSON.parse(r.payload_json)); } catch {}
  }
  return out;
}
async function upsertTrade(env, t) {
  t.updatedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO trades (id, symbol, status, side, opened_at, closed_at, updated_at, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, side=excluded.side, closed_at=excluded.closed_at, updated_at=excluded.updated_at, payload_json=excluded.payload_json`
  ).bind(t.id, t.symbol, t.status, t.side, t.openedAt || '', t.closedAt || '', t.updatedAt, JSON.stringify(t)).run();
}
async function getAllRecs(env) {
  const { results } = await env.DB.prepare('SELECT payload_json FROM recommendations ORDER BY priority DESC LIMIT 80').all();
  return (results || []).map((r) => JSON.parse(r.payload_json));
}
async function upsertRec(env, r) {
  await env.DB.prepare(
    `INSERT INTO recommendations (rec_id, symbol, display, grp, tag, tf, price, status_label, action, side, score, priority, payload_json, scanned_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(rec_id) DO UPDATE SET price=excluded.price, status_label=excluded.status_label, action=excluded.action, side=excluded.side, score=excluded.score, priority=excluded.priority, payload_json=excluded.payload_json, scanned_at=excluded.scanned_at`
  ).bind(r.recId, r.symbol, r.display, r.group, r.tag, r.tf, r.price, r.statusLabel, r.action, r.side, r.score, r.priority, JSON.stringify(r), r.scannedAt).run();
}

// ------------------------------------------------------------ D1 Self-Learner (Real Closed Trade Feedback Loop)
async function ensureLearnedSchema(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS learned_edge (id TEXT PRIMARY KEY, trade_id TEXT, symbol TEXT, tf TEXT, grp TEXT, outcome TEXT, won INTEGER, pnl_usd REAL, features_json TEXT, recorded_at TEXT)`
  ).run();
}
async function recordD1LearnedOutcome(env, t) {
  try {
    const out = t.postMortem?.outcome;
    if (out !== 'WIN' && out !== 'LOSS') return;
    await ensureLearnedSchema(env);
    const features = Array.isArray(t.features) && t.features.length ? t.features : (Array.isArray(t.entryMeta?.features) ? t.entryMeta.features : []);
    await env.DB.prepare(
      `INSERT INTO learned_edge (id, trade_id, symbol, tf, grp, outcome, won, pnl_usd, features_json, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO NOTHING`
    ).bind(`le_${t.id}`, t.id, t.symbol, t.tf || '1H', t.group || '', out, out === 'WIN' ? 1 : 0, Number((t.totalPnlUsd || 0).toFixed(4)), JSON.stringify(features), new Date().toISOString()).run();
  } catch {}
}
async function getD1LearnedSummary(env) {
  try {
    await ensureLearnedSchema(env);
    const { results } = await env.DB.prepare('SELECT won, features_json FROM learned_edge ORDER BY recorded_at DESC LIMIT 300').all();
    const rows = results || [];
    if (!rows.length) return { hasData: false, total: 0, wins: 0, losses: 0, wrPct: 0, featureRows: [], source: '24x7 D1 Server' };
    let wins = 0, losses = 0;
    const fMap = {};
    for (const r of rows) {
      const won = Number(r.won) === 1;
      if (won) wins++; else losses++;
      let feats = [];
      try { feats = JSON.parse(r.features_json || '[]'); } catch {}
      for (const f of feats) {
        if (!fMap[f]) fMap[f] = { name: f, wins: 0, losses: 0 };
        if (won) fMap[f].wins++; else fMap[f].losses++;
      }
    }
    const total = wins + losses;
    const featureRows = Object.values(fMap).map((x) => {
      const tot = x.wins + x.losses;
      return { name: x.name, wins: x.wins, losses: x.losses, total: tot, wrPct: tot > 0 ? Number(((x.wins / tot) * 100).toFixed(1)) : 0 };
    }).sort((a, b) => b.total - a.total || b.wrPct - a.wrPct);
    return {
      hasData: total > 0,
      total,
      wins,
      losses,
      wrPct: total > 0 ? Number(((wins / total) * 100).toFixed(1)) : 0,
      featureRows,
      source: '24x7 D1 Server',
    };
  } catch {
    return { hasData: false, total: 0, wins: 0, losses: 0, wrPct: 0, featureRows: [], source: '24x7 D1 Server' };
  }
}

// ------------------------------------------------------------ Market data fetchers + Edge Cache
async function fetchBarsForPair(pair, tf = '1H', budget = null) {
  if (budget && budget.used >= budget.max) return null;
  if (pair.mudrex) {
    try {
      if (budget) { if (budget.used >= budget.max) return null; budget.used++; }
      const agg = tf === '5m' ? '5t' : tf === '15m' ? '15t' : tf === '1D' ? '1d' : '1h';
      const endSec = Math.floor(Date.now() / 1000);
      const startSec = endSec - (tf === '1D' ? 300 * 86400 : tf === '5m' ? 2 * 86400 : tf === '15m' ? 5 * 86400 : 12 * 86400);
      const url = `https://trade.mudrex.com/fapi/v1/price/kline?assets=${encodeURIComponent(pair.mudrex)}&aggregation=${agg}&start_time=${startSec}&end_time=${endSec}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
      if (r.ok) {
        const d = await r.json();
        const pairKey = String(pair.mudrex).toLowerCase();
        const tickRows = d?.data?.asset_ticks?.[pairKey];
        let parsed = [];
        if (Array.isArray(tickRows) && tickRows.length) {
          parsed = tickRows.slice(-180).map((x) => {
            const ts = Number(x[0] || 0);
            return { t: ts > 1e11 ? ts : ts * 1000, o: Number(x[1]), h: Number(x[2]), l: Number(x[3]), c: Number(x[4]), v: Number(x[5] || 0) };
          }).filter((b) => Number.isFinite(b.c) && b.c > 0);
        } else {
          const rows = Array.isArray(d?.data) ? d.data : Array.isArray(d?.data?.candles) ? d.data.candles : Array.isArray(d) ? d : [];
          parsed = rows.slice(-180).map((x) => ({
            t: Number(x.timestamp ?? x.t ?? x.start_time ?? 0),
            o: Number(x.open ?? x.o),
            h: Number(x.high ?? x.h),
            l: Number(x.low ?? x.l),
            c: Number(x.close ?? x.c),
            v: Number(x.volume ?? x.v ?? 0),
          })).filter((b) => Number.isFinite(b.c) && b.c > 0);
        }
        if (parsed.length >= 25) return parsed;
      }
    } catch {}
  }
  // MT5 / FX live spot via BiQuote first (matches MWS Charts spot XAUUSD/XAGUSD/FX instead of GC=F/SI=F futures lag)
  if ((pair.group === 'forex' || String(pair.key || '').startsWith('MT5:') || String(pair.key || '').startsWith('FX:')) && (!budget || budget.used < budget.max)) {
    try {
      const sym = String(pair.label || pair.key || '').replace(/^(MT5|FX):/i, '').replace(/\.P$/i, '').toUpperCase();
      if (sym) {
        if (budget) budget.used++;
        const bqIv = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1d' : '1h';
        const r = await fetch(`https://biquote.io/api/${encodeURIComponent(sym)}/ohlc?interval=${bqIv}&limit=180`, {
          signal: AbortSignal.timeout(4500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const rows = Array.isArray(d?.bars) ? d.bars : [];
          const parsed = rows
            .map((b) => ({ t: Date.parse(b.openTime) || 0, o: Number(b.open), h: Number(b.high), l: Number(b.low), c: Number(b.close), v: Number(b.tickVolume || b.volume || 0) }))
            .filter((b) => b.t > 0 && Number.isFinite(b.c) && b.c > 0)
            .sort((a, b) => a.t - b.t);
          if (parsed.length >= 25) return parsed.slice(-180);
        }
      }
    } catch {}
  }
  if (pair.binance) {
    const iv = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1d' : '1h';
    for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
      try {
        if (budget) { if (budget.used >= budget.max) return null; budget.used++; }
        const url = `${host}/api/v3/klines?symbol=${pair.binance}&interval=${iv}&limit=180`;
        const r = await fetch(url, { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' } });
        if (r.ok) {
          const arr = await r.json();
          if (Array.isArray(arr) && arr.length >= 25) {
            return arr.map((k) => ({ t: k[0], o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) }));
          }
        }
      } catch {}
    }
    // OKX USDT spot fallback (works cleanly from CF edge & tracks Binance USDT within cents)
    const okxMatch = String(pair.binance).match(/^([A-Z0-9]+)USDT$/);
    if (okxMatch && (!budget || budget.used < budget.max)) {
      try {
        if (budget) budget.used++;
        const okxBar = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1D' : '1H';
        const url = `https://www.okx.com/api/v5/market/candles?instId=${okxMatch[1]}-USDT&bar=${okxBar}&limit=100`;
        const r = await fetch(url, { signal: AbortSignal.timeout(4500), headers: { Accept: 'application/json' } });
        if (r.ok) {
          const d = await r.json();
          const rows = Array.isArray(d?.data) ? d.data.slice().reverse() : [];
          if (rows.length >= 25) {
            return rows.map((k) => ({ t: Number(k[0]), o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[5]) }));
          }
        }
      } catch {}
    }
    // Kraken USDT spot OHLC fallback (works cleanly from CF edge & matches live USDT ticker)
    if (okxMatch && (!budget || budget.used < budget.max)) {
      try {
        if (budget) budget.used++;
        const krIv = tf === '5m' ? 5 : tf === '15m' ? 15 : tf === '1D' ? 1440 : 60;
        const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${okxMatch[1]}USDT&interval=${krIv}`, {
          signal: AbortSignal.timeout(4500),
          headers: { Accept: 'application/json' },
        });
        if (r.ok) {
          const d = await r.json();
          const key0 = Object.keys(d?.result || {}).find((k) => k !== 'last');
          const rows = key0 && Array.isArray(d.result[key0]) ? d.result[key0] : [];
          if (rows.length >= 25) {
            return rows.slice(-180).map((k) => ({ t: Number(k[0]) * 1000, o: Number(k[1]), h: Number(k[2]), l: Number(k[3]), c: Number(k[4]), v: Number(k[6] || 0) }));
          }
        }
      } catch {}
    }
  }
  if (pair.yahoo) {
    try {
      if (budget) { if (budget.used >= budget.max) return null; budget.used++; }
      const iv = tf === '5m' ? '5m' : tf === '15m' ? '15m' : tf === '1D' ? '1d' : '1h';
      const rng = tf === '5m' ? '5d' : tf === '15m' ? '10d' : tf === '1D' ? '1y' : '30d';
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(pair.yahoo)}?interval=${iv}&range=${rng}`;
      const r = await fetch(url, {
        signal: AbortSignal.timeout(5500),
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0.0.0', Accept: 'application/json' },
      });
      if (r.ok) {
        const d = await r.json();
        const res0 = d?.chart?.result?.[0];
        const ts = res0?.timestamp || [];
        const q = res0?.indicators?.quote?.[0] || {};
        const out = [];
        for (let i = 0; i < ts.length; i++) {
          if (q.open?.[i] != null && q.close?.[i] != null) {
            out.push({ t: ts[i] * 1000, o: Number(q.open[i]), h: Number(q.high[i]), l: Number(q.low[i]), c: Number(q.close[i]), v: Number(q.volume?.[i] ?? 0) });
          }
        }
        if (out.length >= 25) return out.slice(-180);
      }
    } catch {}
  }
  return null;
}

async function fetchLiveMt5Tick(pair, budget) {
  if (!pair || (budget && budget.used >= budget.max)) return null;
  const isFx = pair.group === 'forex' || String(pair.key || '').startsWith('MT5:') || String(pair.key || '').startsWith('FX:');
  if (!isFx) return null;
  const sym = String(pair.label || pair.key || '').replace(/^(MT5|FX):/i, '').replace(/\.P$/i, '').toUpperCase();
  if (!sym) return null;
  try {
    if (budget) budget.used++;
    const r = await fetch(`https://biquote.io/api/${encodeURIComponent(sym)}`, {
      signal: AbortSignal.timeout(2500),
      headers: { Accept: 'application/json' },
    });
    if (!r.ok) return null;
    const d = await r.json();
    if (d?.stale) return null;
    const mid = Number(d?.mid || ((Number(d?.bid) > 0 && Number(d?.ask) > 0) ? (Number(d.bid) + Number(d.ask)) / 2 : (d?.bid || d?.ask || 0)));
    return mid > 0 && Number.isFinite(mid) ? mid : null;
  } catch {
    return null;
  }
}

async function fetchBarsCached(pair, tf, memMap, budget, { allowMissFetch = true, ttlOverride = 0 } = {}) {
  if (!pair) return null;
  const id = `${pair.key}|${tf}`;
  if (memMap.has(id)) return memMap.get(id);
  const ttl = ttlOverride || (tf === '5m' ? 50 : tf === '15m' ? 120 : tf === '1D' ? 1800 : 300);
  const cacheKey = new Request(`https://internal-cache.investmant/bars_v26/${encodeURIComponent(id)}`);
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) {
      const bars = await hit.json();
      if (Array.isArray(bars) && bars.length >= 25) {
        memMap.set(id, bars);
        return bars;
      }
    }
  } catch {}
  if (!allowMissFetch) return null;
  const bars = await fetchBarsForPair(pair, tf, budget);
  if (bars?.length >= 25) {
    memMap.set(id, bars);
    try {
      await caches.default.put(cacheKey, new Response(JSON.stringify(bars), {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${ttl}` },
      }));
    } catch {}
  }
  return bars;
}

async function fetchFfEventsCached() {
  try {
    const cache = caches.default;
    const key = new Request('https://internal-cache.investmant/ff_calendar_v1');
    const hit = await cache.match(key);
    if (hit) return await hit.json();
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      signal: AbortSignal.timeout(4500),
      headers: { 'User-Agent': 'InvestMantCron/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const arr = Array.isArray(data) ? data : [];
    const clean = arr.filter((e) => /high/i.test(e.impact || '')).map((e) => ({
      title: e.title || 'High Impact News',
      country: String(e.country || '').toUpperCase(),
      impact: 'High',
      timeMs: Date.parse(e.date || '') || 0,
    }));
    await cache.put(key, new Response(JSON.stringify(clean), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=900' } }));
    return clean;
  } catch {
    return [];
  }
}

async function fetchMarketNewsCached() {
  try {
    const cache = caches.default;
    const key = new Request('https://internal-cache.investmant/biquote_news_v1');
    const hit = await cache.match(key);
    if (hit) return await hit.json();
    const res = await fetch('https://biquote.io/api/news/market?limit=15', {
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': 'InvestMantCron/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json();
    const clean = (Array.isArray(data) ? data : []).slice(0, 15).map((n) => ({
      title: n.title || n.headline || '',
      source: n.source || n.publisher || '',
      time: n.publishedAt || n.pubDate || n.date || '',
    })).filter((n) => n.title);
    await cache.put(key, new Response(JSON.stringify(clean), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' } }));
    return clean;
  } catch {
    return [];
  }
}

// ------------------------------------------------------------ SVG Candlestick Screenshot Generator
function generateSvgShot(phase, trade, bars) {
  const W = 760, H = 400, padL = 14, padR = 96, padT = 56, padB = 52;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const slice = (bars || []).slice(-56);
  const vals = [trade.entry, trade.sl, trade.currentSl, trade.tp1, trade.tp2, trade.exitPrice].filter((v) => Number.isFinite(v) && v > 0);
  for (const b of slice) { vals.push(b.h, b.l); }
  const hi = Math.max(...vals), lo = Math.min(...vals);
  const pad = (hi - lo) * 0.08 || Math.abs(trade.entry) * 0.005 || 1;
  const maxP = hi + pad, minP = lo - pad;
  const yOf = (p) => (padT + ((maxP - p) / (maxP - minP || 1)) * plotH).toFixed(1);

  const isLong = trade.side === 'LONG';
  const accent = phase === 'CLOSE' ? ((trade.totalPnlUsd || 0) >= 0 ? '#10b981' : '#ef4444') : (phase === 'TP1' ? '#f59e0b' : (isLong ? '#10b981' : '#ef4444'));
  const badge = phase === 'CLOSE' ? ((trade.totalPnlUsd || 0) >= 0 ? `CLOSED WIN (${trade.exitReason})` : `CLOSED LOSS (${trade.exitReason})`) : phase === 'TP1' ? 'TP1 HIT · SL->BE' : `OPEN ${trade.side} · 24x7 QUANT`;

  let candles = '';
  const step = slice.length ? plotW / slice.length : plotW;
  const cw = Math.max(2, step * 0.62);
  slice.forEach((b, i) => {
    const cx = padL + i * step + step * 0.5;
    const up = b.c >= b.o;
    const col = up ? '#10b981' : '#ef4444';
    const yT = Number(yOf(Math.max(b.o, b.c)));
    const yB = Number(yOf(Math.min(b.o, b.c)));
    candles += `<line x1="${cx.toFixed(1)}" y1="${yOf(b.h)}" x2="${cx.toFixed(1)}" y2="${yOf(b.l)}" stroke="${col}" stroke-width="1.2"/>`;
    candles += `<rect x="${(cx - cw / 2).toFixed(1)}" y="${yT}" width="${cw.toFixed(1)}" height="${Math.max(1.5, yB - yT).toFixed(1)}" fill="${col}"/>`;
  });

  const lvl = (px, lbl, col, dash = '4,3') => {
    if (!Number.isFinite(px) || px <= 0) return '';
    const y = yOf(px);
    return `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="${col}" stroke-width="1.4" stroke-dasharray="${dash}"/><rect x="${W - padR + 2}" y="${(Number(y) - 8).toFixed(1)}" width="84" height="16" rx="3" fill="${col}"/><text x="${W - padR + 6}" y="${y}" fill="#fff" font-size="9" font-weight="700" dominant-baseline="middle">${escXml(`${lbl} ${fmtPx(px)}`.slice(0, 14))}</text>`;
  };

  const costTot = trade.costs?.totalCostUsd || 0;
  const net = trade.totalPnlUsd || 0;
  const wp = trade.winProb || {};
  const foot1 = phase === 'CLOSE'
    ? `Gross ${usdFmt(trade.grossPnlUsd || 0)} - Cost $${costTot.toFixed(3)} = NET ${usdFmt(net)} | ${trade.postMortem?.summary || ''}`
    : `Risk $${(trade.riskUsd || 0).toFixed(2)} | Win% ${wp.winProbPct ?? '—'}% vs BE ${wp.beWrPct ?? '—'}% | EV ${wp.evUsd != null ? usdFmt(wp.evUsd) : '—'} | Cost $${costTot.toFixed(3)}`;
  const smtTag = trade.entryMeta?.smcDetail?.smt && trade.entryMeta.smcDetail.smt !== 'N/A' ? ` | SMT: ${trade.entryMeta.smcDetail.smt}` : '';
  const foot2 = `${trade.tradeType || ''} | ${trade.planReason || ''}${smtTag}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui,Segoe UI,Arial,sans-serif">
<rect width="${W}" height="${H}" fill="#0b1220"/>
<rect x="0" y="0" width="${W}" height="46" fill="#111b2e"/>
<rect x="14" y="11" width="166" height="24" rx="5" fill="${accent}"/>
<text x="24" y="23" fill="#fff" font-size="11" font-weight="700" dominant-baseline="middle">${escXml(badge)}</text>
<text x="192" y="23" fill="#f1f5f9" font-size="13.5" font-weight="700" dominant-baseline="middle">${escXml(`${trade.display} · ${trade.tf}`)}</text>
<text x="${W - 14}" y="23" fill="#94a3b8" font-size="11" text-anchor="end" dominant-baseline="middle">${escXml(fmtIst())}</text>
${candles}
${lvl(trade.entry, 'ENTRY', '#3b82f6', '4,3')}
${lvl(trade.currentSl, trade.tp1Hit ? 'BE SL' : 'SL', '#ef4444', '5,3')}
${lvl(trade.tp1, 'TP1', '#10b981', '3,3')}
${lvl(trade.tp2, 'TP2', '#059669', '0')}
${phase === 'CLOSE' && trade.exitPrice ? `<circle cx="${W - padR - 14}" cy="${yOf(trade.exitPrice)}" r="6" fill="${accent}" stroke="#fff" stroke-width="1.5"/>` : ''}
<rect x="0" y="${H - 42}" width="${W}" height="42" fill="#111b2e"/>
<line x1="0" y1="${H - 42}" x2="${W}" y2="${H - 42}" stroke="#1f2d47"/>
<text x="14" y="${H - 26}" fill="#e2e8f0" font-size="10.5">${escXml(foot1.slice(0, 118))}</text>
<text x="14" y="${H - 11}" fill="#94a3b8" font-size="10">${escXml(foot2.slice(0, 120))}</text>
</svg>`;
}

async function saveSvgShot(env, phase, trade, bars) {
  const shotId = uid(`shot_${phase}`);
  const now = new Date().toISOString();
  const ist = fmtIst(now);
  // Exact same MWS Charts renderer used for Telegram trade plan screenshots
  const svg = buildMwsChartSvg(phase, trade, bars, { istTime: ist });
  await env.DB.prepare(
    `INSERT INTO screenshots (shot_id, trade_id, symbol, display, phase, captured_at, captured_ist, pnl_usd, cost_usd, score, win_prob_pct, svg)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(shotId, trade.id, trade.symbol, trade.display, phase, now, ist, phase === 'CLOSE' ? Number((trade.totalPnlUsd || 0).toFixed(2)) : null, Number((trade.costs?.totalCostUsd || 0).toFixed(3)), trade.score ?? null, trade.winProb?.winProbPct ?? null, svg).run();
  return shotId;
}

function buildPostMortem(t) {
  const net = Number(t.totalPnlUsd || 0);
  const won = net > 0.005, lost = net < -0.005;
  const rMult = t.riskUsd > 0 ? Number((net / t.riskUsd).toFixed(2)) : 0;
  const holdMin = t.closedAt && t.openedAt ? Math.max(1, Math.round((Date.parse(t.closedAt) - Date.parse(t.openedAt)) / 60000)) : 0;
  const snap = t.entryMeta || {};
  const feats = Array.isArray(t.features) && t.features.length ? t.features : (snap.features || []);
  const tags = [], why = [];
  if (lost) {
    const htf = String(snap.htfBias || t.htfBias || '').toUpperCase();
    if ((t.side === 'LONG' && htf.includes('BEAR')) || (t.side === 'SHORT' && htf.includes('BULL'))) { tags.push('HTF_CONFLICT'); why.push(`HTF (${htf}) opposite tha`); }
    if (Number.isFinite(snap.adx) && snap.adx < 22) { tags.push('LOW_ADX_CHOP'); why.push(`Chop market (ADX ${snap.adx.toFixed(0)})`); }
    if ((snap.checklistPassed ?? t.checklistPassed ?? 9) < 5) { tags.push('LOW_SMC_SCORE'); why.push(`SMC weak (${snap.checklistPassed ?? t.checklistPassed}/9)`); }
    if ((snap.newsRisk || t.newsRisk || 'LOW') !== 'LOW') { tags.push('NEWS_SPIKE_RISK'); why.push(`News ${snap.newsRisk || t.newsRisk} tha`); }
    if (snap.slAtrMult > 0 && snap.slAtrMult < 1.15) { tags.push('TIGHT_SL_NOISE'); why.push(`SL tight (${snap.slAtrMult.toFixed(2)}x ATR)`); }
    if (feats.includes('MACD_Mixed_Or_Fade')) { tags.push('COUNTER_MACD'); why.push('MACD fade/mixed'); }
    if (holdMin > 0 && holdMin <= 20) { tags.push('FAST_STOPOUT'); why.push(`${holdMin}m fast SL hit`); }
    if (!why.length) why.push('Normal SL — market reversal, capital protected inside risk cap.');
  } else if (won) {
    if (t.exitReason === 'TP2' || t.exitReason === 'TP2_EXT') {
      tags.push(t.exitReason === 'TP2_EXT' ? 'RUNNER_EXTENDED_WIN' : 'FULL_TP2_WIN');
      why.push(t.exitReason === 'TP2_EXT' ? `Extended TP2 runner (#${t.tpExtCount || 1}) hit hua` : 'Full TP1 (50%+BE) → TP2 plan hit hua');
    }
    else if (t.exitReason === 'TP2_TRAIL') { tags.push('RUNNER_TRAIL_WIN'); why.push(`TP2 extended (#${t.tpExtCount || 1}) ke baad trailing SL profit lock par close`); }
    else if (t.exitReason === 'TP1_BE') { tags.push('TP1_THEN_BE'); why.push('TP1 book + BE risk-free exit'); }
    else { tags.push('PROFIT_EXIT'); why.push('Profit mein close hua'); }
    if (feats.includes('OB_FVG_Confluence')) why.push('OB+FVG confluence reaction');
    if (feats.includes('SMT_Confirmed')) why.push('SMT confirmation');
    if (feats.includes('BB_Squeeze_Setup')) why.push('BB Squeeze breakout');
    if (Number.isFinite(snap.adx) && snap.adx >= 25) why.push(`ADX ${snap.adx.toFixed(0)} trend`);
  } else {
    tags.push('BREAKEVEN');
    why.push('Breakeven exit — capital protected.');
  }
  return {
    outcome: won ? 'WIN' : lost ? 'LOSS' : 'BE',
    rMultiple: rMult,
    holdMin,
    mistakeTags: lost ? tags : [],
    winTags: won ? tags : [],
    summary: won ? `Kyu Sahi Gaya: ${why.join(' · ')}` : lost ? `Kyu Galat Hua: ${why.join(' · ')}` : why[0],
    lessonsLearned: lost ? `Avoid: ${tags.join(', ') || 'tight stop / weak trigger'}` : won ? `Repeat edge: ${feats.slice(0, 3).join(', ') || 'disciplined plan'}` : 'Capital preserved.',
  };
}

function liveEquityOf(account, trades) {
  let unrealizedGross = 0, unrealizedNet = 0, estExitCosts = 0, openRiskUsd = 0, openCount = 0, armedCount = 0;
  for (const t of trades) {
    if (t.status === 'ARMED') armedCount++;
    if (t.status === 'OPEN' || t.status === 'PARTIAL') {
      openCount++;
      if (!t.tp1Hit) openRiskUsd += Number(t.riskUsd || 0);
      const dir = t.side === 'LONG' ? 1 : -1;
      const rem = Number(t.remainingUnits) || 0;
      const init = Number(t.initialUnits) || rem || 1;
      const gross = ((t.lastPrice ?? t.entry) - t.entry) * dir * rem * (t.quoteToUsd || 1);
      const remFrac = init > 0 ? Math.min(1, Math.max(0, rem / init)) : 1;
      const c = t.costs || {};
      const exitCost = ((Number(c.commExitUsd) || 0) + (Number(c.spreadUsd) || 0) + (Number(c.slippageUsd) || 0)) * remFrac;
      unrealizedGross += gross;
      unrealizedNet += (gross - exitCost);
      estExitCosts += exitCost;
    }
  }
  return {
    equityUsd: Number((account.cashUsd + account.lockedMarginUsd + unrealizedNet).toFixed(2)),
    grossEquityUsd: Number((account.cashUsd + account.lockedMarginUsd + unrealizedGross).toFixed(2)),
    unrealizedUsd: Number(unrealizedNet.toFixed(2)),
    unrealizedGrossUsd: Number(unrealizedGross.toFixed(2)),
    estExitCostsUsd: Number(estExitCosts.toFixed(2)),
    openRiskUsd: Number(openRiskUsd.toFixed(2)),
    freeMarginUsd: Math.max(0, Number(account.cashUsd.toFixed(2))),
    openCount,
    armedCount,
  };
}

async function openTrade(env, account, trades, rec, triggerPrice, bars, note = '24x7 CRON QUANT', opts = {}) {
  const isAuto = opts.isAuto !== false;
  const pair = PAIR_MAP[rec.symbol];
  if (!pair) return { ok: false, reason: 'Unknown symbol' };
  if (!isMarketAllowed(pair.group, account.settings)) {
    return { ok: false, reason: `Market '${pair.group}' disabled (active: ${normalizeAllowedMarkets(account.settings.allowedMarkets).join(', ')})` };
  }
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Market closed / near close` };
  const recTf = rec.tf || '1H';
  if (Array.isArray(bars) && bars.length > 0) {
    const fresh = isBarFeedFresh(bars, recTf);
    if (!fresh.fresh) return { ok: false, reason: fresh.reason };
  }
  const rules = getEnforcedRules(account.settings);
  const multiTf = account.settings.multiTf !== false;
  const openOnSym = trades.filter((t) => t.symbol === rec.symbol && (t.status === 'OPEN' || t.status === 'PARTIAL'));
  if (!multiTf && openOnSym.length > 0) return { ok: false, reason: 'Already open' };
  if (openOnSym.some((t) => (t.tf || '1H') === recTf)) return { ok: false, reason: `Already open on ${recTf}` };
  if (openOnSym.length >= rules.maxOpenPerSymbol) {
    return { ok: false, reason: `Max ${rules.maxOpenPerSymbol} open position(s) on ${rec.display} (no stacking)` };
  }
  if (isAuto && rules.reentryCooldownMin > 0) {
    const lastClosed = trades
      .filter((t) => t.symbol === rec.symbol && t.status === 'CLOSED' && t.closedAt)
      .sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt))[0];
    if (lastClosed) {
      const elapsedMin = (Date.now() - Date.parse(lastClosed.closedAt)) / 60000;
      if (elapsedMin >= 0 && elapsedMin < rules.reentryCooldownMin) {
        const rem = Math.ceil(rules.reentryCooldownMin - elapsedMin);
        return { ok: false, reason: `Cooldown active on ${rec.display} (${rem}m left after ${lastClosed.exitReason || 'CLOSE'})` };
      }
    }
  }
  const pf = checkPortfolioGuard(trades, {
    symbol: rec.symbol,
    side: rec.side,
    excludeTradeId: opts.excludeTradeId || '',
    maxActivePerSymbol: rules.maxOpenPerSymbol,
    maxMetalsSameDir: 1,
    maxUsdSameDir: 1,
  });
  if (!pf.ok) return { ok: false, blocked: pf.blocked, reason: pf.reason };
  if (isAuto) {
    const gate = checkLiveExecutionGate({
      score: rec.score,
      checklistPassed: rec.checklistPassed,
      convictionGrade: rec.convictionGrade,
      newsRisk: rec.newsRisk || 'LOW',
      mtfAlign: rec.mtfAlign || null,
      costPctOfRisk: Number(rec.costEst?.costPctOfRisk) || 0,
      tf: recTf,
      tradeType: rec.tradeType || '',
      adx: rec.adx ?? rec.entryMeta?.adx ?? null,
      smcDetail: rec.smcDetail || rec.entryMeta?.smcDetail || null,
      slAtrMult: rec.slAtrMult ?? rec.entryMeta?.slAtrMult ?? null,
      settings: account.settings,
    });
    if (!gate.ok) return { ok: false, reason: gate.reason };
  }
  const eq = liveEquityOf(account, trades);
  if (eq.openCount >= (account.settings.maxOpen || 5)) return { ok: false, reason: 'Max open reached' };
  const today = new Date().toISOString().slice(0, 10);
  const dailyCapUsd = (account.startingBalance || 100000) * ((account.settings.dailyLossCapPct || 1) / 100);
  const realizedDailyLoss = account.dailyLossDate === today ? (Number(account.dailyLossUsd) || 0) : 0;
  const floatingLoss = Math.max(0, -eq.unrealizedUsd);
  if (realizedDailyLoss + floatingLoss >= dailyCapUsd) {
    return { ok: false, reason: `Daily loss cap hit (realized ${realizedDailyLoss.toFixed(2)} + floating ${floatingLoss.toFixed(2)} >= ${dailyCapUsd.toFixed(2)}) — protecting fund` };
  }
  if (rec.newsRisk === 'HIGH') return { ok: false, reason: 'High-impact news block' };

  const entry = Number(triggerPrice) > 0 ? Number(triggerPrice) : Number(rec.entry);
  const sl = Number(rec.sl);
  const riskDist = Math.abs(entry - sl);
  if (riskDist <= 0 || (rec.side === 'LONG' && sl >= entry) || (rec.side === 'SHORT' && sl <= entry)) {
    return { ok: false, reason: 'Invalid SL vs live entry' };
  }
  if (isAuto) {
    const chase = checkEntryChase({
      side: rec.side,
      plannedEntry: rec.entry,
      triggerPrice: entry,
      riskDist,
      atr: Number(rec.atr) || 0,
    });
    if (!chase.ok) return { ok: false, reason: chase.reason };
  }
  const qUsd = quoteToUsd(pair, entry, account.settings);
  const unitCostEst = estimateMarketCosts(pair, { entry, sl, units: 1, quoteToUsd: qUsd, settings: account.settings });
  const sz = sizePositionForAsset({
    pair, entry, sl, quoteToUsd: qUsd, equityUsd: eq.equityUsd, freeMarginUsd: eq.freeMarginUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
    estCostPerUnitUsd: unitCostEst.totalCostUsd,
    settings: account.settings,
  });
  if (!sz.ok) return { ok: false, blocked: sz.blocked, reason: sz.reason };
  const units = sz.units;
  const marginUsd = sz.marginUsd;
  const riskUsd = sz.riskUsd;
  const costs = estimateMarketCosts(pair, { entry, sl, units, quoteToUsd: qUsd, settings: account.settings });
  const tfCostCap = recTf === '5m' ? rules.maxCostPct5m : rules.maxCostPctOfRisk;
  if (isAuto && Number(costs.costPctOfRisk) > tfCostCap) {
    return { ok: false, reason: `Cost drag ${costs.costPctOfRisk}% > ${tfCostCap}% cap (${recTf})` };
  }

  // Cancel existing armed order on same (symbol, tf)
  for (const a of trades) {
    if (a.symbol === rec.symbol && (a.tf || '1H') === recTf && a.status === 'ARMED') {
      a.status = 'CANCELLED'; a.exitReason = 'REPLACED'; await upsertTrade(env, a);
    }
  }

  // Keep TP1/TP2 anchored to real opposing structure — skip if drift collapsed R:R < 1.3 instead of pushing past walls!
  const tp1 = Number(rec.tp1);
  const liveRr = riskDist > 0 ? (rec.side === 'LONG' ? (tp1 - entry) : (entry - tp1)) / riskDist : 0;
  if (isAuto && (!Number.isFinite(tp1) || tp1 <= 0 || liveRr < 1.3)) {
    return { ok: false, reason: `Entry drifted — live R:R ${liveRr.toFixed(2)} < 1:1.3 vs structure TP1` };
  }
  const rawTp2 = Number(rec.tp2);
  const tp2 = rec.side === 'LONG'
    ? Math.max(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : 0, tp1 + riskDist * 0.8)
    : Math.min(Number.isFinite(rawTp2) && rawTp2 > 0 ? rawTp2 : Infinity, tp1 - riskDist * 0.8);
  const now = new Date().toISOString();
  const trade = {
    id: uid('srv'),
    engine: rec.engine || 'QUANT_FULL_V32',
    symbol: rec.symbol, display: rec.display, group: rec.group, tag: rec.tag, tf: recTf, side: rec.side,
    status: 'OPEN', entry, plannedEntry: rec.entry, sl, currentSl: sl, tp1, tp2, tp1Hit: false,
    initialUnits: units, remainingUnits: units, lots: sz.lots, lotLabel: sz.lotLabel,
    contractSize: sz.contractSize, minLot: sz.minLot, lotStep: sz.lotStep, unitStep: sz.unitStep, minUnits: sz.minUnits,
    venue: sz.venue, minSpecLabel: sz.minSpecLabel, leverageUsed: sz.leverageUsed, effLev: sz.effLev,
    notionalUsd: sz.notionalUsd, initialMarginUsd: sz.marginUsd,
    canPartialClose: sz.canPartialClose, tp1CloseUnits: sz.tp1CloseUnits,
    quoteToUsd: qUsd, lockedMarginUsd: marginUsd, riskUsd, targetRiskUsd: sz.targetRiskUsd, flexNote: sz.flexNote || '',
    planLocked: true, convictionGrade: rec.convictionGrade || '', convictionPts: rec.convictionPts ?? null, convictionSummary: rec.convictionSummary || '',
    score: rec.score, checklistPassed: rec.checklistPassed, htfBias: rec.htfBias, newsRisk: rec.newsRisk,
    tradeType: rec.tradeType, planReason: rec.planReason, winProb: rec.winProb, costs,
    features: rec.features || [], entryMeta: rec.entryMeta || null,
    playbookRefs: rec.playbookRefs || [], smcDetail: rec.smcDetail || null,
    grossPnlUsd: 0, totalPnlUsd: Number((-costs.commEntryUsd).toFixed(4)),
    lastPrice: entry, triggerNote: note, openedAt: now, openedAtIst: fmtIst(now), closedAt: '', closedAtIst: '',
    exitPrice: null, exitReason: '', postMortem: null, openShotId: '', closeShotId: '', updatedAt: now,
  };

  account.cashUsd = Number((account.cashUsd - marginUsd - costs.commEntryUsd).toFixed(4));
  account.lockedMarginUsd = Number((account.lockedMarginUsd + marginUsd).toFixed(4));
  account.realizedPnlUsd = Number((account.realizedPnlUsd - costs.commEntryUsd).toFixed(4));
  account.totalFeesUsd = Number((account.totalFeesUsd + costs.commEntryUsd).toFixed(4));

  trade.openShotId = await saveSvgShot(env, 'OPEN', trade, bars);
  await upsertTrade(env, trade);
  trades.unshift(trade);
  await addEvent(env, 'open', trade.symbol, `OPEN [${trade.convictionGrade || 'STD'}] ${trade.side} ${trade.display} (${recTf}) ${sz.lotLabel} @ ${fmtPx(entry)} (${sz.venue} ${sz.leverageUsed}x · Risk $${riskUsd.toFixed(2)}) | SL ${fmtPx(sl)} | TP1 ${fmtPx(tp1)}`, true);
  await notifyTelegramTradePlan(env, account.settings, 'OPEN', trade, bars);
  return { ok: true, trade };
}

async function armPlan(env, account, trades, rec, bars = null) {
  const pair = PAIR_MAP[rec.symbol] || rec.symbol;
  if (typeof pair === 'object' && !isMarketAllowed(pair.group, account.settings)) {
    return { ok: false, reason: `Market '${pair.group}' disabled (Forex-only mode)` };
  }
  const mkt = getMarketStatus(pair);
  if (!mkt.canEnter) return { ok: false, reason: mkt.reason || `${mkt.label}: Cannot arm in closed market` };
  const recTf = rec.tf || '1H';
  const rules = getEnforcedRules(account.settings);
  const pfArm = checkPortfolioGuard(trades, {
    symbol: rec.symbol,
    side: rec.side,
    maxActivePerSymbol: rules.maxOpenPerSymbol,
    maxMetalsSameDir: 1,
    maxUsdSameDir: 1,
  });
  if (!pfArm.ok) return { ok: false, blocked: pfArm.blocked, reason: pfArm.reason };
  const eq = liveEquityOf(account, trades);
  if (eq.openCount >= (account.settings.maxOpen || 5)) return { ok: false, reason: 'Max open reached' };
  const todayArm = new Date().toISOString().slice(0, 10);
  const dailyCapArm = (account.startingBalance || 100000) * ((account.settings.dailyLossCapPct || 1) / 100);
  const realizedLossArm = account.dailyLossDate === todayArm ? (Number(account.dailyLossUsd) || 0) : 0;
  if (realizedLossArm + Math.max(0, -eq.unrealizedUsd) >= dailyCapArm) {
    return { ok: false, reason: 'Daily loss cap hit — arming blocked' };
  }
  if (rec.newsRisk === 'HIGH') return { ok: false, reason: 'High-impact news block' };
  if (rules.strictChartAi) {
    const chk = Number(rec.checklistPassed) || 0;
    if (chk < rules.minChecklist) return { ok: false, reason: `Strict Chart AI: SMC ${chk}/9 < ${rules.minChecklist}/9` };
    if (rec.mtfAlign && !rec.mtfAlign.aligned) {
      return { ok: false, reason: `MTF/Overview conflict: ${(rec.mtfAlign.conflicts || [])[0] || 'unaligned'}` };
    }
    const armQual = checkSetupQuality({
      side: rec.side,
      tradeType: rec.tradeType || '',
      adx: rec.adx ?? rec.entryMeta?.adx ?? null,
      smcDetail: rec.smcDetail || rec.entryMeta?.smcDetail || null,
      slAtrMult: rec.slAtrMult ?? rec.entryMeta?.slAtrMult ?? null,
      mode: 'ARM',
    });
    if (!armQual.ok) return { ok: false, reason: armQual.reason };
    const cg = String(rec.convictionGrade || '').toUpperCase();
    if (cg && !['A+', 'A', 'B'].includes(cg)) {
      return { ok: false, reason: `Strict Chart AI: Grade ${cg} not eligible for ARM (requires A+/A/B)` };
    }
  }
  const qUsd = quoteToUsd(typeof pair === 'object' ? pair : { group: rec.group, label: rec.display }, rec.entry, account.settings);
  const unitCostArm = estimateMarketCosts(pair, { entry: rec.entry, sl: rec.sl, units: 1, quoteToUsd: qUsd, settings: account.settings });
  const sz = sizePositionForAsset({
    pair, entry: rec.entry, sl: rec.sl, quoteToUsd: qUsd, equityUsd: eq.equityUsd, freeMarginUsd: eq.freeMarginUsd,
    targetRiskUsdOverride: Number(rec.targetRiskUsd) || 0,
    maxFlexRiskUsd: Number(rec.maxFlexRiskUsd) || 0,
    convictionGrade: rec.convictionGrade || '',
    estCostPerUnitUsd: unitCostArm.totalCostUsd,
    settings: account.settings,
  });
  if (!sz.ok) return { ok: false, blocked: sz.blocked, reason: sz.reason };
  const now = new Date().toISOString();
  const ttlHours = recTf === '5m' ? 1.5 : recTf === '15m' ? 4 : 12;
  const trade = {
    id: uid('sarm'),
    engine: rec.engine || 'QUANT_FULL_V32',
    symbol: rec.symbol, display: rec.display, group: rec.group, tag: rec.tag, tf: recTf, side: rec.side,
    status: 'ARMED', entry: rec.entry, sl: rec.sl, currentSl: rec.sl, tp1: rec.tp1, tp2: rec.tp2, atr: rec.atr || 0,
    planLocked: true, expiresAt: new Date(Date.now() + ttlHours * 3600 * 1000).toISOString(),
    convictionGrade: rec.convictionGrade || '', convictionPts: rec.convictionPts ?? null, targetRiskUsd: sz.targetRiskUsd, riskUsd: sz.riskUsd, lotLabel: sz.lotLabel,
    score: rec.score, checklistPassed: rec.checklistPassed, htfBias: rec.htfBias, newsRisk: rec.newsRisk,
    tradeType: rec.tradeType, planReason: rec.planReason, winProb: rec.winProb, costs: rec.costEst,
    features: rec.features || [], entryMeta: rec.entryMeta || null,
    lastPrice: rec.price, recSnapshot: rec, openedAt: now, updatedAt: now,
  };
  await upsertTrade(env, trade);
  trades.unshift(trade);
  await addEvent(env, 'arm', trade.symbol, `ARMED ${trade.side} ${trade.display} (${recTf}) @ ${fmtPx(rec.entry)} (waiting trigger)`, true);
  await notifyTelegramTradePlan(env, account.settings, 'ARMED', trade, bars);
  return { ok: true, trade };
}

async function closeSlice(env, account, t, exitPrice, fraction, reason, bars) {
  const dir = t.side === 'LONG' ? 1 : -1;
  const qty = Math.min(t.remainingUnits, t.initialUnits * fraction);
  const ratio = t.remainingUnits > 0 ? qty / t.remainingUnits : 1;
  const fracInit = t.initialUnits > 0 ? qty / t.initialUnits : 1;
  const relMargin = t.lockedMarginUsd * ratio;
  const gross = (exitPrice - t.entry) * dir * qty * (t.quoteToUsd || 1);
  const feeExit = (t.costs?.commExitUsd || 0) * fracInit;
  const spr = (t.costs?.spreadUsd || 0) * fracInit;
  const slp = (t.costs?.slippageUsd || 0) * fracInit;
  const net = gross - feeExit - spr - slp;

  t.remainingUnits = Math.max(0, t.remainingUnits - qty);
  t.lockedMarginUsd = Math.max(0, Number((t.lockedMarginUsd - relMargin).toFixed(4)));
  t.grossPnlUsd = Number(((t.grossPnlUsd || 0) + gross).toFixed(4));
  t.totalPnlUsd = Number(((t.totalPnlUsd || 0) + net).toFixed(4));
  t.lastPrice = exitPrice;

  account.lockedMarginUsd = Math.max(0, Number((account.lockedMarginUsd - relMargin).toFixed(4)));
  account.cashUsd = Number((account.cashUsd + relMargin + net).toFixed(4));
  account.grossRealizedPnlUsd = Number(((account.grossRealizedPnlUsd || 0) + gross).toFixed(4));
  account.realizedPnlUsd = Number(((account.realizedPnlUsd || 0) + net).toFixed(4));
  account.totalFeesUsd = Number(((account.totalFeesUsd || 0) + feeExit).toFixed(4));
  account.totalSpreadUsd = Number(((account.totalSpreadUsd || 0) + spr).toFixed(4));
  account.totalSlippageUsd = Number(((account.totalSlippageUsd || 0) + slp).toFixed(4));

  const today = new Date().toISOString().slice(0, 10);
  if (account.dailyLossDate !== today) { account.dailyLossDate = today; account.dailyLossUsd = 0; }
  if (net < 0) account.dailyLossUsd = Number((account.dailyLossUsd + Math.abs(net)).toFixed(4));

  const done = t.remainingUnits <= t.initialUnits * 0.01 || fraction >= 0.99;
  if (done) {
    t.remainingUnits = 0; t.lockedMarginUsd = 0; t.status = 'CLOSED';
    t.exitPrice = exitPrice; t.exitReason = reason;
    t.closedAt = new Date().toISOString(); t.closedAtIst = fmtIst(t.closedAt);
    t.postMortem = buildPostMortem(t);
    t.closeShotId = await saveSvgShot(env, 'CLOSE', t, bars);
    await recordD1LearnedOutcome(env, t);
    await addEvent(env, t.postMortem.outcome === 'WIN' ? 'win' : 'loss', t.symbol, `CLOSE ${t.postMortem.outcome} ${t.display} (${t.tf}) @ ${fmtPx(exitPrice)} | NET ${usdFmt(t.totalPnlUsd)} (${reason})`, true);
    await notifyTelegramTradePlan(env, account.settings, 'CLOSE', t, bars);
  } else {
    t.status = 'PARTIAL'; t.tp1Hit = true; t.currentSl = t.entry;
    await saveSvgShot(env, 'TP1', t, bars);
    await addEvent(env, 'tp1', t.symbol, `TP1 HIT ${t.display} (${t.tf}) @ ${fmtPx(exitPrice)} | 50% booked NET ${usdFmt(net)} · SL->BE`, true);
    await notifyTelegramTradePlan(env, account.settings, 'TP1', t, bars);
  }
  await upsertTrade(env, t);
}

// ------------------------------------------------------------ Atomic D1 Lease Lock
async function acquireCycleLock(env, ttlMs = 50000) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS cycle_lock (name TEXT PRIMARY KEY, owner TEXT, expires_at INTEGER)`
  ).run();
  const owner = uid('lock');
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO cycle_lock (name, owner, expires_at) VALUES ('main', ?, ?)
     ON CONFLICT(name) DO UPDATE SET owner = excluded.owner, expires_at = excluded.expires_at
     WHERE cycle_lock.expires_at < ?`
  ).bind(owner, now + ttlMs, now).run();
  const row = await env.DB.prepare(`SELECT owner FROM cycle_lock WHERE name = 'main'`).first();
  return row?.owner === owner ? owner : null;
}
async function releaseCycleLock(env, owner) {
  if (!owner) return;
  try {
    await env.DB.prepare(`DELETE FROM cycle_lock WHERE name = 'main' AND owner = ?`).bind(owner).run();
  } catch {}
}

// ------------------------------------------------------------ Full Quant Cron / Batch Cycle (bounded <30 subrequests!)
async function runBatchCycle(env, source = 'cron', batchSize = 5) {
  const lockOwner = await acquireCycleLock(env, 50000);
  if (!lockOwner) {
    console.log(JSON.stringify({ event: 'autodemo_cycle_skipped', source, reason: 'lock_busy' }));
    return { skipped: true, reason: 'Another scan/trade cycle is currently running' };
  }
  try {
    const [account, trades, ffEvents, newsArr, learnedSummary, recsSnap] = await Promise.all([
      getAccount(env),
      getAllTrades(env),
      fetchFfEventsCached(),
      fetchMarketNewsCached(),
      getD1LearnedSummary(env),
      env.DB.prepare('SELECT rec_id, payload_json FROM recommendations').all().catch(() => ({ results: [] })),
    ]);
    const recMap = new Map();
    for (const r of recsSnap?.results || []) {
      try { recMap.set(r.rec_id, JSON.parse(r.payload_json)); } catch {}
    }
    const baseTf = account.settings.tf || '1H';
    const scans = buildActiveScans(baseTf, account.settings.multiTf !== false, account.settings.allowedMarkets);
    if (!scans.length) return { scanned: 0, subreqs: 0, totalScans: 0, batch: [], equity: account.cashUsd, open: 0, armed: 0 };

    const startIdx = account.cursorIdx % scans.length;
    const batchScans = [];
    for (let i = 0; i < Math.min(batchSize, scans.length); i++) batchScans.push(scans[(startIdx + i) % scans.length]);
    account.cursorIdx = (startIdx + batchSize) % scans.length;

    const memMap = new Map();
    const budget = { used: 0, max: 36 };

    // Prioritize OPEN/PARTIAL trades first, then ARMED, capped at +5 extra fetches
    const fetchIds = new Set(batchScans.map((sc) => sc.scanId));
    const activeExtra = [];
    const activeOrdered = [
      ...trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL'),
      ...trades.filter((t) => t.status === 'ARMED'),
    ];
    for (const t of activeOrdered) {
      const tTf = t.tf || baseTf;
      const scanId = `${t.symbol}|${tTf}`;
      if (!fetchIds.has(scanId) && PAIR_MAP[t.symbol] && activeExtra.length < 5) {
        fetchIds.add(scanId);
        activeExtra.push({ pair: PAIR_MAP[t.symbol], tf: tTf, scanId });
      }
    }

    const liveTickMap = new Map();
    const openForTicks = trades.filter((t) => (t.status === 'OPEN' || t.status === 'PARTIAL') && PAIR_MAP[t.symbol]);
    const uniqueTickSyms = [...new Set(openForTicks.map((t) => t.symbol))];
    await Promise.allSettled([
      ...[...batchScans, ...activeExtra].map((sc) =>
        fetchBarsCached(sc.pair, sc.tf, memMap, budget, { allowMissFetch: true })
      ),
      ...uniqueTickSyms.map(async (sym) => {
        const px = await fetchLiveMt5Tick(PAIR_MAP[sym], budget);
        if (px != null) liveTickMap.set(sym, px);
      }),
    ]);

    // 1. Update open/partial/armed positions FIRST (+ strict pre-close / closed-market auto square-off!)
    for (const t of [...trades]) {
      const pairObj = PAIR_MAP[t.symbol] || t.symbol;
      const mkt = getMarketStatus(pairObj);
      const tTf = t.tf || baseTf;
      const bars = memMap.get(`${t.symbol}|${tTf}`) || null;
      const liveTickPx = liveTickMap.get(t.symbol);
      const px = liveTickPx != null ? liveTickPx : (bars?.length ? bars[bars.length - 1].c : (t.lastPrice || t.entry));

      if (t.status === 'ARMED') {
        if (!mkt.canEnter) {
          t.status = 'CANCELLED';
          t.exitReason = mkt.open ? 'PRE_CLOSE_CANCEL' : 'MKT_CLOSED_CANCEL';
          await upsertTrade(env, t);
          await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} (${tTf}) — ${mkt.label}`);
          continue;
        }
        if (t.expiresAt && Date.now() > Date.parse(t.expiresAt)) {
          t.status = 'CANCELLED';
          t.exitReason = 'EXPIRED_TTL';
          await upsertTrade(env, t);
          await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} (${tTf}) — TTL expired`);
          continue;
        }
        if (!bars?.length) continue;
        if (t.side === 'LONG' ? px <= t.sl : px >= t.sl) {
          t.status = 'CANCELLED';
          t.exitReason = 'INVALIDATED_BY_SL';
          await upsertTrade(env, t);
          await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} (${tTf}) — price hit invalidation SL before entry`);
          continue;
        }
        // Auto-resize ARMED plan lot down if user lowered maxRiskUsd (e.g. $1,000 -> $200)
        const maxR = Number(account.settings.maxRiskUsd) || 200;
        if ((Number(t.riskUsd) || 0) > maxR * 1.01) {
          const eqArm = liveEquityOf(account, trades);
          const qUsdA = quoteToUsd(typeof pairObj === 'object' ? pairObj : { group: t.group, label: t.display }, t.entry, account.settings);
          const uCostA = estimateMarketCosts(pairObj, { entry: t.entry, sl: t.sl, units: 1, quoteToUsd: qUsdA, settings: account.settings });
          const szA = sizePositionForAsset({
            pair: pairObj, entry: t.entry, sl: t.sl, quoteToUsd: qUsdA, equityUsd: eqArm.equityUsd, freeMarginUsd: eqArm.freeMarginUsd,
            targetRiskUsdOverride: maxR, maxFlexRiskUsd: maxR, convictionGrade: t.convictionGrade || '',
            estCostPerUnitUsd: uCostA.totalCostUsd, settings: account.settings,
          });
          if (szA.ok) {
            const oldLot = t.lotLabel;
            const oldRisk = Number(t.riskUsd || 0).toFixed(2);
            t.targetRiskUsd = szA.targetRiskUsd; t.riskUsd = szA.riskUsd; t.lotLabel = szA.lotLabel;
            if (t.recSnapshot && typeof t.recSnapshot === 'object') {
              t.recSnapshot = { ...t.recSnapshot, targetRiskUsd: szA.targetRiskUsd, maxFlexRiskUsd: maxR, riskUsd: szA.riskUsd, lotLabel: szA.lotLabel };
            }
            await upsertTrade(env, t);
            await addEvent(env, 'info', t.symbol, `RESIZED ARMED ${t.display} (${tTf}) ${oldLot} ($${oldRisk}) → ${szA.lotLabel} ($${szA.riskUsd.toFixed(2)} + $${szA.estCostUsd.toFixed(2)} cost ≤ $${maxR})`);
          } else {
            t.status = 'CANCELLED'; t.exitReason = 'RISK_CAP_RESIZE_SKIP';
            await upsertTrade(env, t);
            await addEvent(env, 'info', t.symbol, `CANCELLED ARMED ${t.display} (${tTf}) — min lot exceeds $${maxR} max risk cap`);
            continue;
          }
        }
        if (account.settings.autoTrade) {
          const tol = Math.max((t.atr || 0) * 0.25, t.entry * 0.0015);
          if (Math.abs(px - t.entry) <= tol) {
            await openTrade(env, account, trades, t.recSnapshot || t, px, bars, '24x7 TRIGGER HIT', { isAuto: true, excludeTradeId: t.id });
          }
        }
        continue;
      }
      if (t.status === 'OPEN' || t.status === 'PARTIAL') {
        if (mkt.shouldSquareOff) {
          const reason = mkt.open ? 'PRE_CLOSE_EXIT' : 'MARKET_CLOSE';
          await closeSlice(env, account, t, px, 1.0, reason, bars);
          await addEvent(env, 'info', t.symbol, `AUTO SQUARE-OFF ${t.display} (${tTf}) — ${mkt.reason}`);
          continue;
        }
        if (!bars?.length) continue;
        t.lastPrice = px;
        const isLong = t.side === 'LONG';
        const lastBar = bars[bars.length - 1];
        const rawBarTs = Number(lastBar?.t) || 0;
        const barMs = rawBarTs > 1e11 ? rawBarTs : rawBarTs * 1000;
        const openedMs = Date.parse(t.openedAt || '') || 0;
        const useWick = barMs > 0 && openedMs > 0 && barMs >= openedMs;
        const hiCheck = useWick && Number.isFinite(lastBar.h) ? Math.max(px, lastBar.h) : px;
        const loCheck = useWick && Number.isFinite(lastBar.l) ? Math.min(px, lastBar.l) : px;
        const hitSl = isLong ? loCheck <= t.currentSl : hiCheck >= t.currentSl;
        const hitTp1 = !t.tp1Hit && (isLong ? hiCheck >= t.tp1 : loCheck <= t.tp1);
        const hitTp2 = t.tp1Hit && (isLong ? hiCheck >= t.tp2 : loCheck <= t.tp2);
        const trAvg = bars.slice(-15).reduce((s, b, idx, arr) => {
          if (idx === 0) return s;
          const prev = arr[idx - 1].c;
          return s + Math.max(b.h - b.l, Math.abs(b.h - prev), Math.abs(b.l - prev));
        }, 0);
        const liveAtr = bars.length > 2 ? trAvg / Math.min(14, bars.length - 1) : (Number(t.atr) || 0);
        const tradeCurs = relevantCurrencies({ key: t.symbol, symbol: t.display }) || [];
        const curRec = recMap.get(`${t.symbol}|${tTf}`) || null;
        const nowMs = Date.now();

        if (hitSl) {
          await closeSlice(env, account, t, t.currentSl, 1.0, t.tpExtCount > 0 ? 'TP2_TRAIL' : (t.tp1Hit ? 'TP1_BE' : 'SL'), bars);
        } else if (hitTp1) {
          if (t.canPartialClose === false || !(t.tp1CloseUnits > 0)) {
            t.status = 'PARTIAL'; t.tp1Hit = true; t.currentSl = t.entry;
            await saveSvgShot(env, 'TP1', t, bars);
            await upsertTrade(env, t);
            await addEvent(env, 'tp1', t.symbol, `TP1 HIT ${t.display} (${tTf}) @ ${fmtPx(t.tp1)} | Min lot (${t.lotLabel || ''}) cannot split — SL->BE`, true);
            await notifyTelegramTradePlan(env, account.settings, 'TP1', t, bars);
          } else {
            const tp1Frac = t.initialUnits > 0 ? Math.min(0.95, t.tp1CloseUnits / t.initialUnits) : 0.5;
            await closeSlice(env, account, t, t.tp1, tp1Frac, 'TP1', bars);
          }
        } else {
          // Step 2: Condition-Flip Early Protection (high-impact news <15m / HTF + BOS/CHoCH reversal)
          const flip = evaluateConditionFlipProtection({
            trade: t,
            price: px,
            curRec,
            ffEvents,
            tradeCurrencies: tradeCurs,
            nowMs,
            atr: liveAtr,
          });
          if (flip.action === 'EXIT' && !hitTp2) {
            await closeSlice(env, account, t, px, 1.0, flip.reason, bars);
            await addEvent(env, 'info', t.symbol, `PROTECT EXIT ${t.display} (${tTf}) — ${flip.detail}`);
            continue;
          }

          // Step 3: Trailing Runner TP Extension (TP1 hit, strong aligned trend ADX>=30, no flip/news)
          if (t.tp1Hit && flip.action === 'HOLD') {
            const ext = evaluateTpExtension({ trade: t, price: px, curRec, atr: liveAtr, nowMs });
            if (ext.extend) {
              const oldTp2 = t.tp2;
              const oldSl = t.currentSl;
              if (!(t.originalTp2 > 0)) t.originalTp2 = oldTp2;
              t.tp2 = ext.nextTp2;
              t.tpExtCount = ext.extCount;
              if (ext.slMoved) {
                t.currentSl = ext.nextSl;
                t.trailStage = ext.stage;
              }
              await upsertTrade(env, t);
              await addEvent(env, 'info', t.symbol, `EXTEND TP2 ${t.display} (${tTf}) ${fmtPx(oldTp2)} → ${fmtPx(ext.nextTp2)}${ext.slMoved ? ` | SL ${fmtPx(oldSl)} → ${fmtPx(ext.nextSl)}` : ''} | ${ext.reason}`);
              continue;
            }
          }

          if (hitTp2) {
            await closeSlice(env, account, t, t.tp2, 1.0, t.tpExtCount > 0 ? 'TP2_EXT' : 'TP2', bars);
          } else if (flip.action === 'TIGHTEN_BE') {
            const oldSl = t.currentSl;
            t.currentSl = flip.nextSl;
            t.condFlipShield = flip.reason;
            await upsertTrade(env, t);
            await addEvent(env, 'info', t.symbol, `SHIELD SL->BE ${t.display} (${tTf}) ${fmtPx(oldSl)} → ${fmtPx(flip.nextSl)} | ${flip.detail}`);
          } else {
            // Step 1: Dynamic Trailing SL (profit lock, strictly monotonic — never widens risk)
            const trail = evaluateTrailingSl({ trade: t, price: px, atr: liveAtr });
            if (trail.move) {
              const oldSl = t.currentSl;
              t.currentSl = trail.nextSl;
              t.trailStage = trail.stage;
              await upsertTrade(env, t);
              await addEvent(env, 'info', t.symbol, `TRAIL SL ${t.display} (${tTf}) ${fmtPx(oldSl)} → ${fmtPx(trail.nextSl)} | ${trail.reason}`);
            } else {
              await upsertTrade(env, t);
            }
          }
        }
      }
    }

    // 2. Full Quant Brain scan — prefetch unique HTF & SMT bars in parallel to eliminate sequential wait
    const auxJobs = [];
    const auxSeen = new Set(fetchIds);
    for (const sc of batchScans) {
      const htfTf = getHtfForTf(sc.tf);
      if (htfTf) {
        const hid = `${sc.pair.key}|${htfTf}`;
        if (!auxSeen.has(hid)) {
          auxSeen.add(hid);
          auxJobs.push({ pair: sc.pair, tf: htfTf });
        }
      }
      const corr = correlatedPairFor({ key: sc.pair.key, symbol: sc.pair.label });
      const corrPair = corr && PAIR_MAP[corr.key] ? PAIR_MAP[corr.key] : null;
      if (corrPair) {
        const cid = `${corrPair.key}|${sc.tf}`;
        if (!auxSeen.has(cid)) {
          auxSeen.add(cid);
          auxJobs.push({ pair: corrPair, tf: sc.tf });
        }
      }
    }
    if (auxJobs.length && budget.used < budget.max - 2) {
      await Promise.allSettled(auxJobs.map((j) =>
        fetchBarsCached(j.pair, j.tf, memMap, budget, { allowMissFetch: budget.used < budget.max - 2 })
      ));
    }

    const lossStreak = getRecentLossStreak(trades);
    const today = new Date().toISOString().slice(0, 10);
    const dailyLossUsd = account.dailyLossDate === today ? (account.dailyLossUsd || 0) : 0;
    let scanned = 0;
    for (const sc of batchScans) {
      const bars = memMap.get(sc.scanId);
      if (!bars) continue;
      const htfTf = getHtfForTf(sc.tf);
      const corr = correlatedPairFor({ key: sc.pair.key, symbol: sc.pair.label });
      const corrPair = corr && PAIR_MAP[corr.key] ? PAIR_MAP[corr.key] : null;
      const htfBars = htfTf ? (memMap.get(`${sc.pair.key}|${htfTf}`) || null) : null;
      const smtBars = corrPair ? (memMap.get(`${corrPair.key}|${sc.tf}`) || null) : null;

      const eq = liveEquityOf(account, trades);
      const rec = await analyzePairFullQuant({
        pair: sc.pair,
        tf: sc.tf,
        barsArr: bars,
        htfBarsArr: htfBars,
        smtBarsArr: smtBars,
        smtLabel: corr?.label || '',
        ffEvents,
        newsArr,
        account,
        equityUsd: eq.equityUsd,
        freeMarginUsd: eq.freeMarginUsd,
        lossStreak,
        dailyLossUsd,
        learnedSummary,
        quoteToUsdFn: quoteToUsd,
        fmtIstFn: fmtIst,
      });
      if (!rec) continue;
      scanned++;
      if (sc.pair.key === 'MT5:USDJPY' && rec.price > 50) account.settings.usdJpy = Number(rec.price.toFixed(2));
      await upsertRec(env, rec);

      if (account.settings.autoTrade) {
        if (rec.statusLabel === 'LIVE READY') {
          await openTrade(env, account, trades, rec, rec.price, bars, `24x7 QUANT ${sc.tf}`, { isAuto: true });
        } else if (rec.statusLabel === 'ARM PLAN' && account.settings.allowConditionalArm) {
          await armPlan(env, account, trades, rec, bars);
        }
      }
    }

    // 3. Evaluate 24x7 User Alerts (reusing memMap bars — minimal subrequests!)
    const eqEnd = liveEquityOf(account, trades);
    let alertsRes = { checked: 0, fired: 0, expired: 0 };
    try {
      alertsRes = await runAlertsEvaluation(env, memMap, budget, eqEnd.unrealizedUsd, account.settings);
    } catch (e) {
      console.error(JSON.stringify({ event: 'alerts_eval_error', msg: e?.message || String(e) }));
    }

    // 4. Peak Equity & Drawdown
    if (eqEnd.equityUsd > account.peakEquityUsd) account.peakEquityUsd = eqEnd.equityUsd;
    const dd = account.peakEquityUsd > 0 ? ((account.peakEquityUsd - eqEnd.equityUsd) / account.peakEquityUsd) * 100 : 0;
    if (dd > account.maxDrawdownPct) account.maxDrawdownPct = Number(dd.toFixed(2));

    const now = new Date().toISOString();
    account.lastScanAt = now;
    if (source === 'cron') { account.lastCronAt = now; account.cronRuns = (account.cronRuns || 0) + 1; }
    await saveAccount(env, account);

    const batchLabels = batchScans.map((sc) => `${sc.pair.label}:${sc.tf}`);
    console.log(JSON.stringify({ event: 'autodemo_cycle_v32', source, scanned, subreqs: budget.used, totalScans: scans.length, batch: batchLabels, equity: eqEnd.equityUsd, open: eqEnd.openCount, armed: eqEnd.armedCount, alertsChecked: alertsRes.checked, alertsFired: alertsRes.fired }));
    return { scanned, subreqs: budget.used, totalScans: scans.length, batch: batchLabels, equity: eqEnd.equityUsd, open: eqEnd.openCount, armed: eqEnd.armedCount, alertsChecked: alertsRes.checked, alertsFired: alertsRes.fired };
  } finally {
    await releaseCycleLock(env, lockOwner);
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runBatchCycle(env, 'cron', 6).catch((err) => {
      console.error(JSON.stringify({ event: 'cron_error', msg: err?.message || String(err) }));
    }));
  },

  async fetch(request, env, ctx) {
    const cors = buildCors(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const url = new URL(request.url);
      const path = url.pathname;

      if (path === '/' || path === '/health') {
        const a = await getAccount(env);
        return jsonResCors({ ok: true, engine: ALIGNED_ENGINE_VERSION, service: 'investmant-autodemo-cron', enforcedRules: getEnforcedRules(a.settings), cronRuns: a.cronRuns, lastCronAt: a.lastCronAt, serverTimeIst: fmtIst() }, 200, cors);
      }

      if (path === '/api/state') {
        const auth = await checkAdminAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        const [account, recs, trades, evRes, shRes, learned] = await Promise.all([
          getAccount(env),
          getAllRecs(env),
          getAllTrades(env),
          env.DB.prepare('SELECT id, at, kind, symbol, message FROM events_log ORDER BY at DESC LIMIT 40').all(),
          env.DB.prepare('SELECT shot_id, trade_id, symbol, display, phase, captured_at, captured_ist, pnl_usd, cost_usd, score, win_prob_pct FROM screenshots ORDER BY captured_at DESC LIMIT 80').all(),
          getD1LearnedSummary(env),
        ]);
        const live = liveEquityOf(account, trades);
        let activeAlerts = 0;
        try {
          await ensureAlertsSchema(env);
          const cntRow = await env.DB.prepare("SELECT COUNT(*) AS c FROM alerts WHERE status = 'active'").first();
          activeAlerts = Number(cntRow?.c) || 0;
        } catch {}
        const alertsSummary = {
          botConfigured: Boolean(String(env?.TELEGRAM_BOT_TOKEN || '').trim()),
          defaultChatSet: Boolean(getDefaultTelegramChatId(env, account.settings)),
          activeCount: activeAlerts,
        };
        const tradeMetaById = new Map(trades.map((tr) => [tr.id, { tf: tr.tf || '', side: tr.side || '' }]));
        const enrichedShots = (shRes.results || []).map((s) => {
          const meta = tradeMetaById.get(s.trade_id);
          return meta ? { ...s, tf: meta.tf, side: meta.side } : s;
        });
        return jsonResCors({ ok: true, engine: ALIGNED_ENGINE_VERSION, enforcedRules: getEnforcedRules(account.settings), serverTimeIst: fmtIst(), account, live, learned, alertsSummary, recommendations: recs, trades, events: evRes.results || [], shots: enrichedShots }, 200, cors);
      }

      if (path.startsWith('/api/shot/')) {
        const auth = await checkAdminAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        let shotId;
        try { shotId = decodeURIComponent(path.slice('/api/shot/'.length)); } catch {
          return new Response('Bad shot ID', { status: 400, headers: cors });
        }
        if (!/^[A-Za-z0-9_-]{4,80}$/.test(shotId)) return new Response('Bad shot ID', { status: 400, headers: cors });
        const row = await env.DB.prepare('SELECT svg FROM screenshots WHERE shot_id = ?').bind(shotId).first();
        if (!row?.svg) return new Response('Not found', { status: 404, headers: cors });
        return new Response(row.svg, {
          status: 200,
          headers: {
            ...cors,
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'private, max-age=86400',
          },
        });
      }

      if (path === '/api/broker/upstox-token') {
        const auth = await checkVaultAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        if (!getVaultSecret(env)) {
          return jsonResCors({ ok: false, error: 'Vault secret not configured on Worker' }, 503, cors);
        }
        await ensureBrokerVaultSchema(env);
        if (request.method === 'GET') {
          const row = await getUserBrokerRow(env, auth, 'upstox');
          if (!row?.enc_token || !row?.iv) {
            return jsonResCors({ ok: true, hasToken: false, token: '', updatedAt: null }, 200, cors);
          }
          try {
            const raw = await decryptVaultToken(env, row.enc_token, row.iv);
            let token = raw;
            try {
              const parsed = JSON.parse(raw);
              if (parsed && typeof parsed === 'object' && typeof parsed.token === 'string') token = parsed.token;
            } catch {}
            return jsonResCors({ ok: true, hasToken: Boolean(token), token, updatedAt: Number(row.updated_at) || null }, 200, cors);
          } catch {
            return jsonResCors({ ok: false, error: 'Failed to decrypt stored token — re-save token' }, 500, cors);
          }
        }
        if (request.method === 'POST') {
          const rawText = await request.text();
          if (rawText.length > 4096) return jsonResCors({ ok: false, error: 'Payload too large' }, 413, cors);
          let body = null;
          try { body = JSON.parse(rawText); } catch { return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors); }
          const token = String(body?.token || '').trim();
          if (!token || token.length < 20 || token.length > 2048 || /\s/.test(token)) {
            return jsonResCors({ ok: false, error: 'Invalid Upstox access token format' }, 400, cors);
          }
          const { encToken, iv } = await encryptVaultToken(env, JSON.stringify({ token }));
          const nowMs = Date.now();
          await env.DB.prepare(
            `INSERT INTO user_broker_tokens (uid, broker, enc_token, iv, updated_at) VALUES (?, 'upstox', ?, ?, ?)
             ON CONFLICT(uid, broker) DO UPDATE SET enc_token=excluded.enc_token, iv=excluded.iv, updated_at=excluded.updated_at`
          ).bind(auth.uid, encToken, iv, nowMs).run();
          return jsonResCors({ ok: true, saved: true, updatedAt: nowMs }, 200, cors);
        }
        if (request.method === 'DELETE') {
          await env.DB.prepare("DELETE FROM user_broker_tokens WHERE uid = ? AND broker = 'upstox'").bind(auth.uid).run();
          if (auth.isOwner) await env.DB.prepare("DELETE FROM broker_tokens WHERE broker = 'upstox'").run();
          return jsonResCors({ ok: true, cleared: true }, 200, cors);
        }
        return jsonResCors({ ok: false, error: 'Method not allowed' }, 405, cors);
      }

      if (path === '/api/broker/angel-token') {
        const auth = await checkVaultAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        if (!getVaultSecret(env)) {
          return jsonResCors({ ok: false, error: 'Vault secret not configured on Worker' }, 503, cors);
        }
        await ensureBrokerVaultSchema(env);
        if (request.method === 'GET') {
          const row = await getUserBrokerRow(env, auth, 'angel');
          if (!row?.enc_token || !row?.iv) {
            return jsonResCors({ ok: true, hasToken: false, jwtToken: '', apiKey: '', clientCode: '', updatedAt: null }, 200, cors);
          }
          try {
            const raw = await decryptVaultToken(env, row.enc_token, row.iv);
            const parsed = JSON.parse(raw);
            return jsonResCors({
              ok: true,
              hasToken: Boolean(parsed?.jwtToken),
              jwtToken: String(parsed?.jwtToken || ''),
              apiKey: String(parsed?.apiKey || ''),
              clientCode: String(parsed?.clientCode || ''),
              updatedAt: Number(row.updated_at) || null,
            }, 200, cors);
          } catch {
            return jsonResCors({ ok: false, error: 'Failed to decrypt stored Angel session — reconnect with TOTP' }, 500, cors);
          }
        }
        if (request.method === 'POST') {
          const rawText = await request.text();
          if (rawText.length > 4096) return jsonResCors({ ok: false, error: 'Payload too large' }, 413, cors);
          let body = null;
          try { body = JSON.parse(rawText); } catch { return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors); }
          const jwtToken = String(body?.jwtToken || '').trim();
          const apiKey = String(body?.apiKey || '').trim();
          const clientCode = String(body?.clientCode || '').trim();
          if (!jwtToken || jwtToken.length < 20 || jwtToken.length > 2048 || /\s/.test(jwtToken)) {
            return jsonResCors({ ok: false, error: 'Invalid Angel One JWT token format' }, 400, cors);
          }
          if (!apiKey || apiKey.length < 4 || apiKey.length > 64 || /\s/.test(apiKey) || clientCode.length > 32) {
            return jsonResCors({ ok: false, error: 'Invalid Angel One API key or client code format' }, 400, cors);
          }
          // Explicitly never store MPIN/password or TOTP in vault
          const payload = JSON.stringify({ jwtToken, apiKey, clientCode });
          const { encToken, iv } = await encryptVaultToken(env, payload);
          const nowMs = Date.now();
          await env.DB.prepare(
            `INSERT INTO user_broker_tokens (uid, broker, enc_token, iv, updated_at) VALUES (?, 'angel', ?, ?, ?)
             ON CONFLICT(uid, broker) DO UPDATE SET enc_token=excluded.enc_token, iv=excluded.iv, updated_at=excluded.updated_at`
          ).bind(auth.uid, encToken, iv, nowMs).run();
          return jsonResCors({ ok: true, saved: true, updatedAt: nowMs }, 200, cors);
        }
        if (request.method === 'DELETE') {
          await env.DB.prepare("DELETE FROM user_broker_tokens WHERE uid = ? AND broker = 'angel'").bind(auth.uid).run();
          if (auth.isOwner) await env.DB.prepare("DELETE FROM broker_tokens WHERE broker = 'angel'").run();
          return jsonResCors({ ok: true, cleared: true }, 200, cors);
        }
        return jsonResCors({ ok: false, error: 'Method not allowed' }, 405, cors);
      }

      if (path === '/api/broker/vault' && request.method === 'GET') {
        const auth = await checkVaultAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        await ensureBrokerVaultSchema(env);
        const brokers = {};
        if (auth.isOwner) {
          const legacy = await env.DB.prepare('SELECT broker, updated_at FROM broker_tokens').all();
          for (const row of legacy?.results || []) {
            brokers[row.broker] = { saved: true, updatedAt: Number(row.updated_at) || null };
          }
        }
        const rows = await env.DB.prepare('SELECT broker, updated_at FROM user_broker_tokens WHERE uid = ?').bind(auth.uid).all();
        for (const row of rows?.results || []) {
          brokers[row.broker] = { saved: true, updatedAt: Number(row.updated_at) || null };
        }
        return jsonResCors({ ok: true, brokers }, 200, cors);
      }

      if (path.startsWith('/api/broker/vault/')) {
        const auth = await checkVaultAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        if (!getVaultSecret(env)) {
          return jsonResCors({ ok: false, error: 'Vault secret not configured on Worker' }, 503, cors);
        }
        const broker = path.slice('/api/broker/vault/'.length).trim().toLowerCase();
        const ALLOWED_VAULT_BROKERS = new Set(['upstox', 'angel', 'dhan', 'zerodha', 'binance', 'binance_web3', 'groww', 'kotak', 'fyers']);
        if (!ALLOWED_VAULT_BROKERS.has(broker)) {
          return jsonResCors({ ok: false, error: 'Unsupported broker vault key' }, 400, cors);
        }
        await ensureBrokerVaultSchema(env);
        if (request.method === 'GET') {
          const row = await getUserBrokerRow(env, auth, broker);
          if (!row?.enc_token || !row?.iv) {
            return jsonResCors({ ok: true, broker, hasToken: false, data: null, updatedAt: null }, 200, cors);
          }
          try {
            const raw = await decryptVaultToken(env, row.enc_token, row.iv);
            let data;
            try { data = JSON.parse(raw); } catch { data = broker === 'upstox' ? { token: raw } : null; }
            return jsonResCors({ ok: true, broker, hasToken: Boolean(data), data, updatedAt: Number(row.updated_at) || null }, 200, cors);
          } catch {
            return jsonResCors({ ok: false, error: 'Failed to decrypt stored broker credentials — re-save' }, 500, cors);
          }
        }
        if (request.method === 'POST') {
          const rawText = await request.text();
          if (rawText.length > 4096) return jsonResCors({ ok: false, error: 'Payload too large' }, 413, cors);
          let body = null;
          try { body = JSON.parse(rawText); } catch { return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors); }
          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return jsonResCors({ ok: false, error: 'Invalid credentials object' }, 400, cors);
          }
          // Strictly strip forbidden sensitive ephemeral fields (MPIN, password, TOTP)
          const ALLOWED_FIELDS = {
            upstox: ['token', 'apiKey', 'apiSecret'],
            angel: ['jwtToken', 'apiKey', 'clientCode'],
            dhan: ['clientId', 'accessToken'],
            zerodha: ['apiKey', 'apiSecret', 'accessToken'],
            binance: ['apiKey', 'apiSecret'],
            binance_web3: ['apiKey', 'apiSecret', 'walletAddress', 'chainId'],
            groww: ['accessToken', 'apiKey', 'apiSecret'],
            kotak: ['consumerKey', 'tradingToken', 'tradingSid', 'baseUrl', 'ucc'],
            fyers: ['appId', 'secretId', 'accessToken', 'refreshToken'],
          };
          const clean = {};
          for (const f of ALLOWED_FIELDS[broker]) {
            const v = String(body[f] ?? '').trim();
            if (v) {
              if (v.length > 2048 || /[\r\n]/.test(v)) {
                return jsonResCors({ ok: false, error: `Invalid field format: ${f}` }, 400, cors);
              }
              clean[f] = v;
            }
          }
          if (!Object.keys(clean).length) {
            return jsonResCors({ ok: false, error: 'No valid credential fields provided' }, 400, cors);
          }
          const { encToken, iv } = await encryptVaultToken(env, JSON.stringify(clean));
          const nowMs = Date.now();
          await env.DB.prepare(
            `INSERT INTO user_broker_tokens (uid, broker, enc_token, iv, updated_at) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(uid, broker) DO UPDATE SET enc_token=excluded.enc_token, iv=excluded.iv, updated_at=excluded.updated_at`
          ).bind(auth.uid, broker, encToken, iv, nowMs).run();
          return jsonResCors({ ok: true, broker, saved: true, updatedAt: nowMs }, 200, cors);
        }
        if (request.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM user_broker_tokens WHERE uid = ? AND broker = ?').bind(auth.uid, broker).run();
          if (auth.isOwner) await env.DB.prepare('DELETE FROM broker_tokens WHERE broker = ?').bind(broker).run();
          return jsonResCors({ ok: true, broker, cleared: true }, 200, cors);
        }
        return jsonResCors({ ok: false, error: 'Method not allowed' }, 405, cors);
      }

      if (path.startsWith('/api/alerts')) {
        const auth = await checkAdminAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
        await ensureAlertsSchema(env);
        const nowMs = Date.now();

        if (path === '/api/alerts/channels' && request.method === 'GET') {
          const account = await getAccount(env);
          const botConfigured = Boolean(String(env?.TELEGRAM_BOT_TOKEN || '').trim());
          const defaultChatId = getDefaultTelegramChatId(env, account.settings);
          return jsonResCors({
            ok: true,
            channels: ['app', 'browser', 'sound', 'telegram', 'webhook'],
            botConfigured,
            telegram: botConfigured && Boolean(defaultChatId),
            defaultChatSet: Boolean(defaultChatId),
            email: false,
          }, 200, cors);
        }

        if (path === '/api/alerts/events' && request.method === 'GET') {
          const { results } = await env.DB.prepare('SELECT * FROM alert_events ORDER BY ts DESC LIMIT 100').all();
          return jsonResCors((results || []).map(rowToClientAlertEvent), 200, cors);
        }

        if (path === '/api/alerts/test' && request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const account = await getAccount(env);
          const botConfigured = Boolean(String(env?.TELEGRAM_BOT_TOKEN || '').trim());
          if (!botConfigured) {
            return jsonResCors({ ok: false, error: 'TELEGRAM_BOT_TOKEN secret Worker par set nahi hai. @BotFather se token lekar `wrangler secret put TELEGRAM_BOT_TOKEN` chalayein.' }, 400, cors);
          }
          const target = body?.chatId ? String(body.chatId).trim() : getDefaultTelegramChatId(env, account.settings);
          if (!isValidTelegramChatId(target)) {
            return jsonResCors({ ok: false, error: 'Valid numeric Telegram Chat ID enter karein (e.g. 123456789 ya -100...).' }, 400, cors);
          }
          const sent = await sendTelegramMessage(env, target, `[InvestMant 24x7 Alerts]\nTelegram test OK! Ab aapke price alerts aur AI Demo trade open/TP1/close alerts yahan aayenge.\n${fmtIst(nowMs)}`);
          return jsonResCors(sent.ok ? { ok: true, status: 'sent' } : { ok: false, error: `Telegram error: ${sent.status}` }, sent.ok ? 200 : 502, cors);
        }

        if (path === '/api/alerts/test-plan' && request.method === 'POST') {
          const body = await request.json().catch(() => ({}));
          const account = await getAccount(env);
          const recs = await getAllRecs(env);
          const botConfigured = Boolean(String(env?.TELEGRAM_BOT_TOKEN || '').trim());
          if (!botConfigured) return jsonResCors({ ok: false, error: 'TELEGRAM_BOT_TOKEN not configured' }, 400, cors);
          const chatId = body?.chatId ? String(body.chatId).trim() : getDefaultTelegramChatId(env, account.settings);
          if (!isValidTelegramChatId(chatId)) return jsonResCors({ ok: false, error: 'Invalid Telegram Chat ID' }, 400, cors);
          const picked = (body?.recId ? recs.find((r) => r.recId === body.recId) : null)
            || recs.find((r) => r.tf === '5m' || r.tf === '15m')
            || recs[0]
            || null;
          let sampleTrade;
          let bars = [];
          if (picked && PAIR_MAP[picked.symbol]) {
            bars = (await fetchBarsForPair(PAIR_MAP[picked.symbol], picked.tf || '15m')) || [];
            const px = bars.length ? bars[bars.length - 1].c : picked.price;
            sampleTrade = {
              symbol: picked.symbol,
              display: picked.display,
              tf: picked.tf || '15m',
              side: picked.side || 'LONG',
              entry: picked.entry || px,
              sl: picked.sl || px * 0.996,
              currentSl: picked.sl || px * 0.996,
              tp1: picked.tp1 || px * 1.006,
              tp2: picked.tp2 || px * 1.011,
              lotLabel: picked.lotLabel || '0.10 lot',
              riskUsd: picked.targetRiskUsd || 120,
              score: picked.score ?? 72,
              checklistPassed: picked.checklistPassed ?? 6,
              htfBias: picked.htfBias || 'BULLISH',
              newsRisk: picked.newsRisk || 'LOW',
              convictionGrade: picked.convictionGrade || 'SAMPLE',
              tradeType: picked.tradeType || 'Quant Setup Preview',
              planReason: picked.planReason || 'Live chart screenshot preview (no trade opened).',
              winProb: picked.winProb || null,
              costs: picked.costEst || { totalCostUsd: 12.5, costPctOfRisk: 10.4 },
              entryMeta: picked.entryMeta || null,
              triggerNote: 'Manual screenshot preview (no trade placed)',
            };
          } else {
            bars = (await fetchBarsForPair(PAIR_MAP['MT5:EURUSD'], '15m')) || [];
            const px = bars.length ? bars[bars.length - 1].c : 1.085;
            sampleTrade = {
              symbol: 'MT5:EURUSD', display: 'EURUSD', tf: '15m', side: 'LONG',
              entry: px, sl: px - 0.0012, currentSl: px - 0.0012, tp1: px + 0.0018, tp2: px + 0.003,
              lotLabel: '0.10 lot', riskUsd: 120, score: 70, checklistPassed: 6, htfBias: 'BULLISH',
              convictionGrade: 'SAMPLE', tradeType: 'Preview (No Trade)',
              planReason: 'Live 15m chart screenshot test — jab bhi real AI Demo trade OPEN/ARM/TP1/CLOSE hoga, aisa hi full plan + chart photo aayega.',
              costs: { totalCostUsd: 8.5, costPctOfRisk: 7.1 },
            };
          }
          const istTime = fmtIst(nowMs);
          const png = await renderTradeChartPng('TEST', sampleTrade, bars, { istTime });
          const caption = formatFullTradePlanCaption('TEST', sampleTrade, { istTime });
          const sent = await sendTelegramPhoto(env, chatId, png, caption);
          return jsonResCors({ ok: sent.ok, status: sent.status, symbol: sampleTrade.display, tf: sampleTrade.tf, pngBytes: png.length, barsCount: bars.length }, sent.ok ? 200 : 502, cors);
        }

        if (path === '/api/alerts/check' && request.method === 'POST') {
          const [account, trades] = await Promise.all([getAccount(env), getAllTrades(env)]);
          const eq = liveEquityOf(account, trades);
          const checkRes = await runAlertsEvaluation(env, new Map(), { used: 0, max: 24 }, eq.unrealizedUsd, account.settings, { forceFresh: true });
          return jsonResCors({ ok: true, ...checkRes }, 200, cors);
        }

        if (path === '/api/alerts' && request.method === 'GET') {
          const { results } = await env.DB.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 200').all();
          return jsonResCors((results || []).map(rowToClientAlert), 200, cors);
        }

        if (path === '/api/alerts' && request.method === 'POST') {
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== 'object') return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors);
          const kind = String(body.kind || 'price').trim().toLowerCase();
          if (!VALID_ALERT_KINDS.includes(kind)) return jsonResCors({ ok: false, error: 'Invalid alert kind' }, 400, cors);
          const keyId = String(body.key || '').trim().toUpperCase().slice(0, 48);
          if (!keyId) return jsonResCors({ ok: false, error: 'Symbol key required' }, 400, cors);
          if (!['PORTFOLIO', 'WATCHLIST'].includes(keyId) && !resolveDynamicAlertPair(keyId, PAIR_MAP)) {
            return jsonResCors({ ok: false, error: `Unsupported alert symbol: ${keyId}` }, 400, cors);
          }
          const symbol = String(body.symbol || keyId.split(':').pop() || keyId).trim().slice(0, 32);
          const display = String(body.display || symbol).trim().slice(0, 32);
          const repeat = body.repeat === 'every' ? 'every' : 'once';
          const cooldown = Math.max(30, Math.min(86400, Number(body.cooldown) || 60));
          const expires = body.expires && Number.isFinite(Number(body.expires)) ? Math.floor(Number(body.expires)) : null;
          const message = String(body.message || '').trim().slice(0, 400);
          const params = body.params && typeof body.params === 'object' ? body.params : {};
          const channels = sanitizeChannels(body.channels);
          const webhook = body.webhook ? String(body.webhook).trim() : null;
          if (webhook && !isSafeWebhookUrl(webhook)) {
            return jsonResCors({ ok: false, error: 'Webhook must be a public https:// URL' }, 400, cors);
          }
          const tgChat = body.telegram_chat ? String(body.telegram_chat).trim() : null;
          if (tgChat && !isValidTelegramChatId(tgChat)) {
            return jsonResCors({ ok: false, error: 'Invalid Telegram Chat ID (must be numeric)' }, 400, cors);
          }
          const cntRow = await env.DB.prepare('SELECT COUNT(*) AS c FROM alerts').first();
          if ((Number(cntRow?.c) || 0) >= 100) return jsonResCors({ ok: false, error: 'Max 100 alerts allowed' }, 400, cors);

          let initLastVal = null;
          if (kind === 'price') {
            const pObj = resolveDynamicAlertPair(keyId, PAIR_MAP);
            if (pObj && (pObj.binance || pObj.group === 'forex' || String(pObj.key || '').startsWith('MT5:'))) {
              const tk = await fetchLiveSpotTicker(pObj, { used: 0, max: 6 });
              if (tk?.price) initLastVal = tk.price;
            }
          }
          const ins = await env.DB.prepare(
            `INSERT INTO alerts (symbol, display, key_id, kind, status, repeat_mode, cooldown_sec, expires_at, message, params_json, channels_json, webhook, telegram_chat, last_value, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            symbol, display, keyId, kind, repeat, cooldown, expires, message,
            JSON.stringify(params), JSON.stringify(channels), webhook, tgChat, initLastVal, nowMs, nowMs,
          ).run();
          const created = await env.DB.prepare('SELECT * FROM alerts WHERE id = ?').bind(ins.meta.last_row_id).first();
          return jsonResCors(rowToClientAlert(created), 201, cors);
        }

        const idMatch = path.match(/^\/api\/alerts\/(\d{1,12})$/);
        if (idMatch && request.method === 'PUT') {
          const alertId = Number(idMatch[1]);
          const existing = await env.DB.prepare('SELECT * FROM alerts WHERE id = ?').bind(alertId).first();
          if (!existing) return jsonResCors({ ok: false, error: 'Alert not found' }, 404, cors);
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== 'object') return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors);
          const status = body.status && VALID_ALERT_STATUSES.includes(body.status) ? body.status : existing.status;
          const repeat = body.repeat === 'every' ? 'every' : body.repeat === 'once' ? 'once' : existing.repeat_mode;
          const cooldown = body.cooldown != null ? Math.max(30, Math.min(86400, Number(body.cooldown) || 60)) : existing.cooldown_sec;
          const expires = 'expires' in body ? (body.expires && Number.isFinite(Number(body.expires)) ? Math.floor(Number(body.expires)) : null) : existing.expires_at;
          const message = 'message' in body ? String(body.message || '').trim().slice(0, 400) : existing.message;
          const paramsJson = body.params && typeof body.params === 'object' ? JSON.stringify(body.params) : existing.params_json;
          const channelsJson = Array.isArray(body.channels) ? JSON.stringify(sanitizeChannels(body.channels)) : existing.channels_json;
          let webhook = existing.webhook;
          if ('webhook' in body) {
            webhook = body.webhook ? String(body.webhook).trim() : null;
            if (webhook && !isSafeWebhookUrl(webhook)) return jsonResCors({ ok: false, error: 'Webhook must be a public https:// URL' }, 400, cors);
          }
          let tgChat = existing.telegram_chat;
          if ('telegram_chat' in body) {
            tgChat = body.telegram_chat ? String(body.telegram_chat).trim() : null;
            if (tgChat && !isValidTelegramChatId(tgChat)) return jsonResCors({ ok: false, error: 'Invalid Telegram Chat ID' }, 400, cors);
          }
          const resetLast = status === 'active' && existing.status !== 'active';
          await env.DB.prepare(
            `UPDATE alerts SET status=?, repeat_mode=?, cooldown_sec=?, expires_at=?, message=?, params_json=?, channels_json=?, webhook=?, telegram_chat=?, last_value=?, updated_at=? WHERE id=?`
          ).bind(status, repeat, cooldown, expires, message, paramsJson, channelsJson, webhook, tgChat, resetLast ? null : existing.last_value, nowMs, alertId).run();
          const updated = await env.DB.prepare('SELECT * FROM alerts WHERE id = ?').bind(alertId).first();
          return jsonResCors(rowToClientAlert(updated), 200, cors);
        }

        if (idMatch && request.method === 'DELETE') {
          const alertId = Number(idMatch[1]);
          await env.DB.prepare('DELETE FROM alerts WHERE id = ?').bind(alertId).run();
          return jsonResCors({ ok: true, id: alertId }, 200, cors);
        }

        return jsonResCors({ ok: false, error: 'Alerts route not found' }, 404, cors);
      }

      if (path.startsWith('/api/') && request.method === 'POST') {
        const auth = await checkAdminAuth(request, env);
        if (!auth.ok) return jsonResCors({ ok: false, error: auth.error }, auth.status, cors);
      }

      if (path === '/api/ai/generate' && request.method === 'POST') {
        const apiKey = String(env.GEMINI_API_KEY || '').trim();
        if (!apiKey) return jsonResCors({ ok: false, error: 'GEMINI_API_KEY secret not configured on Worker' }, 503, cors);
        const rawText = await request.text();
        if (rawText.length > 48000) return jsonResCors({ ok: false, error: 'Payload too large' }, 413, cors);
        let body = null;
        try { body = JSON.parse(rawText); } catch { return jsonResCors({ ok: false, error: 'Invalid JSON' }, 400, cors); }
        if (!Array.isArray(body?.contents) || !body.contents.length) {
          return jsonResCors({ ok: false, error: 'contents array required' }, 400, cors);
        }
        const payload = { contents: body.contents };
        if (body.generationConfig && typeof body.generationConfig === 'object') {
          payload.generationConfig = body.generationConfig;
        }
        let lastErr = '';
        for (const modelName of ['gemini-3.5-flash-lite', 'gemini-3.5-flash']) {
          try {
            const gRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(20000),
            });
            if (gRes.ok) {
              const gData = await gRes.json();
              const parts = gData?.candidates?.[0]?.content?.parts || [];
              const text = parts.filter((p) => p && !p.thought && typeof p.text === 'string').map((p) => p.text).join('').trim();
              if (text) return jsonResCors({ ok: true, model: modelName, text }, 200, cors);
              lastErr = 'Empty model response';
            } else {
              const errJson = await gRes.json().catch(() => null);
              lastErr = errJson?.error?.message || `HTTP ${gRes.status}`;
              if (gRes.status === 401 || gRes.status === 403) break;
            }
          } catch (e) {
            lastErr = e?.message || String(e);
          }
        }
        return jsonResCors({ ok: false, error: lastErr || 'Gemini proxy request failed' }, 502, cors);
      }

      if (path === '/api/scan-now' && request.method === 'POST') {
        const res = await runBatchCycle(env, 'manual', 6);
        return jsonResCors({ ok: true, ...res }, 200, cors);
      }

      if (path === '/api/take' && request.method === 'POST') {
        const lockOwner = await acquireCycleLock(env, 20000);
        if (!lockOwner) return jsonResCors({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409, cors);
        try {
          const body = await request.json().catch(() => ({}));
          const [account, trades, recs] = await Promise.all([getAccount(env), getAllTrades(env), getAllRecs(env)]);
          const rec = recs.find((r) => r.recId === body.recId);
          if (!rec) return jsonResCors({ ok: false, reason: 'Recommendation not found' }, 404, cors);
          const bars = PAIR_MAP[rec.symbol] ? await fetchBarsForPair(PAIR_MAP[rec.symbol], rec.tf) : null;
          const px = bars?.[bars.length - 1]?.c || rec.price;
          const res = await openTrade(env, account, trades, rec, px, bars, 'MANUAL SERVER DEMO', { isAuto: false });
          if (res.ok) await saveAccount(env, account);
          return jsonResCors(res, res.ok ? 200 : 400, cors);
        } finally {
          await releaseCycleLock(env, lockOwner);
        }
      }

      if (path === '/api/arm' && request.method === 'POST') {
        const lockOwner = await acquireCycleLock(env, 20000);
        if (!lockOwner) return jsonResCors({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409, cors);
        try {
          const body = await request.json().catch(() => ({}));
          const [account, trades, recs] = await Promise.all([getAccount(env), getAllTrades(env), getAllRecs(env)]);
          const rec = recs.find((r) => r.recId === body.recId);
          if (!rec) return jsonResCors({ ok: false, reason: 'Recommendation not found' }, 404, cors);
          const bars = PAIR_MAP[rec.symbol] ? await fetchBarsForPair(PAIR_MAP[rec.symbol], rec.tf) : null;
          const res = await armPlan(env, account, trades, rec, bars);
          return jsonResCors(res, res.ok ? 200 : 400, cors);
        } finally {
          await releaseCycleLock(env, lockOwner);
        }
      }

      if (path === '/api/close' && request.method === 'POST') {
        const lockOwner = await acquireCycleLock(env, 20000);
        if (!lockOwner) return jsonResCors({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409, cors);
        try {
          const body = await request.json().catch(() => ({}));
          const [account, trades] = await Promise.all([getAccount(env), getAllTrades(env)]);
          const t = trades.find((x) => x.id === body.tradeId);
          if (!t) return jsonResCors({ ok: false, reason: 'Trade not found' }, 404, cors);
          if (t.status === 'ARMED') {
            t.status = 'CANCELLED'; t.exitReason = 'MANUAL_CANCEL'; await upsertTrade(env, t);
            return jsonResCors({ ok: true, trade: t }, 200, cors);
          }
          if (t.status !== 'OPEN' && t.status !== 'PARTIAL') {
            return jsonResCors({ ok: false, reason: `Trade already ${t.status}` }, 409, cors);
          }
          const bars = PAIR_MAP[t.symbol] ? await fetchBarsForPair(PAIR_MAP[t.symbol], t.tf) : null;
          const px = bars?.[bars.length - 1]?.c || t.lastPrice || t.entry;
          await closeSlice(env, account, t, px, 1.0, 'MANUAL', bars);
          await saveAccount(env, account);
          return jsonResCors({ ok: true, trade: t }, 200, cors);
        } finally {
          await releaseCycleLock(env, lockOwner);
        }
      }

      if (path === '/api/ai-note' && request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const tradeId = String(body?.tradeId || '').trim();
        const kind = body?.kind === 'entry' ? 'entry' : 'postmortem';
        const note = String(body?.note || '').trim().slice(0, 4000);
        if (!tradeId || !note) return jsonResCors({ ok: false, error: 'tradeId and note required' }, 400, cors);
        const trades = await getAllTrades(env);
        const t = trades.find((x) => x.id === tradeId);
        if (!t) return jsonResCors({ ok: false, error: 'Trade not found' }, 404, cors);
        if (kind === 'entry') t.aiEntryNote = note;
        else t.aiPostMortem = note;
        await upsertTrade(env, t);
        return jsonResCors({ ok: true, trade: t }, 200, cors);
      }

      if (path === '/api/settings' && request.method === 'POST') {
        const lockOwner = await acquireCycleLock(env, 15000);
        if (!lockOwner) return jsonResCors({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409, cors);
        try {
          const body = await request.json().catch(() => ({}));
          if (!body || typeof body !== 'object') return jsonResCors({ ok: false, error: 'Invalid settings payload' }, 400, cors);
          const account = await getAccount(env);
          const allowed = ['autoTrade', 'allowConditionalArm', 'strictChartAi', 'multiTf', 'allowedMarkets', 'maxOpenPerSymbol', 'maxPerSymbol', 'maxCostPctOfRisk', 'reentryCooldownMin', 'minScoreBuy', 'maxScoreSell', 'minChecklist', 'spotMaxMarginUsd', 'dynamicRisk', 'minRiskUsd', 'maxRiskUsd', 'riskPct', 'dailyLossCapPct', 'maxOpen', 'maxLev', 'fxMaxLev', 'usdInr', 'tf', 'fxCommissionMode', 'telegramChatId', 'telegramTradeAlerts'];
          const next = { ...account.settings };
          for (const k of allowed) {
            if (!(k in body)) continue;
            if (!isValidSettingValue(k, body[k])) return jsonResCors({ ok: false, error: `Invalid value for ${k}` }, 400, cors);
            next[k] = k === 'allowedMarkets' ? normalizeAllowedMarkets(body[k]) : body[k];
          }
          if (Number(next.minRiskUsd) > Number(next.maxRiskUsd)) {
            return jsonResCors({ ok: false, error: 'minRiskUsd cannot exceed maxRiskUsd' }, 400, cors);
          }
          account.settings = next;
          await saveAccount(env, account);
          return jsonResCors({ ok: true, settings: account.settings }, 200, cors);
        } finally {
          await releaseCycleLock(env, lockOwner);
        }
      }

      if (path === '/api/reset' && request.method === 'POST') {
        const lockOwner = await acquireCycleLock(env, 20000);
        if (!lockOwner) return jsonResCors({ ok: false, reason: 'Busy — scan cycle running, retry in a moment' }, 409, cors);
        try {
          const body = await request.json().catch(() => ({}));
          const rawBal = Number(body.balance);
          const bal = Number.isFinite(rawBal) && rawBal >= 50 && rawBal <= 100_000_000 ? rawBal : 100000;
          const now = new Date().toISOString();
          await ensureLearnedSchema(env);
          await Promise.all([
            env.DB.prepare('DELETE FROM recommendations').run(),
            env.DB.prepare('DELETE FROM trades').run(),
            env.DB.prepare('DELETE FROM events_log').run(),
            env.DB.prepare('DELETE FROM screenshots').run(),
            env.DB.prepare('DELETE FROM learned_edge').run(),
          ]);
          const acc = await getAccount(env);
          acc.startingBalance = bal; acc.cashUsd = bal; acc.lockedMarginUsd = 0;
          acc.grossRealizedPnlUsd = 0; acc.realizedPnlUsd = 0;
          acc.totalFeesUsd = 0; acc.totalSpreadUsd = 0; acc.totalSlippageUsd = 0;
          acc.peakEquityUsd = bal; acc.maxDrawdownPct = 0;
          acc.dailyLossDate = now.slice(0, 10); acc.dailyLossUsd = 0; acc.cursorIdx = 0;
          if (body.freshStart) acc.cronRuns = 0;
          if (body.resetSettings !== false) acc.settings = { ...DEFAULT_SETTINGS };
          await saveAccount(env, acc);
          await addEvent(env, 'reset', '', `Fresh reset 24x7 server demo account to ${bal.toFixed(2)} (all old trades & learned data cleared)`);
          return jsonResCors({ ok: true, account: acc }, 200, cors);
        } finally {
          await releaseCycleLock(env, lockOwner);
        }
      }

      return jsonResCors({ error: 'Not found' }, 404, cors);
    } catch (err) {
      console.error(JSON.stringify({ event: 'fetch_error', msg: err?.message || String(err) }));
      return jsonResCors({ ok: false, error: 'Internal server error' }, 500, cors);
    }
  },
};
