// Hardened Groww Trade API v1.0 proxy routes for investmant-market-proxy Cloudflare Worker.
// Endpoints and headers verified from https://groww.in/trade-api/docs/curl
// Stateless passthrough — never caches, stores, or logs API keys, secrets, TOTPs, or access tokens.

import { buildUpstoxCors } from './upstoxRoutes.js';

const GROWW_BASE = 'https://api.groww.in';
const GROWW_API_VERSION = '1.0';
const ALLOWED_SEGMENTS = new Set(['CASH', 'FNO', 'COMMODITY']);
const ALLOWED_EXCHANGES = new Set(['NSE', 'BSE', 'MCX']);

export function buildGrowwCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-API-VERSION, Accept';
  return headers;
}

function gwJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function sha256Hex(str) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return hex;
}

function safeId(raw, maxLen = 80) {
  const s = String(raw || '').trim();
  return s.length >= 1 && s.length <= maxLen && /^[A-Za-z0-9._-]+$/.test(s);
}

function safeSegment(raw, fallback = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return fallback;
  return ALLOWED_SEGMENTS.has(s) ? s : null;
}

function safeExchange(raw, fallback = '') {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return fallback;
  return ALLOWED_EXCHANGES.has(s) ? s : null;
}

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { status: 'FAILURE', error: { message: `Upstream returned non-JSON (${res.status})` } };
  }
}

async function readCappedJson(request, maxBytes = 16384) {
  const raw = await request.text();
  if (raw.length > maxBytes) return { err: 'Payload too large', status: 413 };
  if (!raw) return { data: {} };
  try {
    return { data: JSON.parse(raw) };
  } catch {
    return { err: 'Invalid JSON', status: 400 };
  }
}

async function forwardGroww(targetPath, { method = 'GET', token = '', body = undefined, includeVersion = true }, cors) {
  try {
    const headers = {
      Accept: 'application/json',
    };
    if (includeVersion) headers['X-API-VERSION'] = GROWW_API_VERSION;
    if (token) headers.Authorization = token.startsWith('Bearer ') ? token : `Bearer ${token}`;
    const init = { method, headers, signal: AbortSignal.timeout(12000) };
    if (body !== undefined && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${GROWW_BASE}${targetPath}`, init);
    const data = await safeJson(res);
    return gwJson(data, res.status, cors);
  } catch {
    return gwJson({ status: 'FAILURE', error: { message: 'Groww upstream request failed' } }, 502, cors);
  }
}

function appendParams(target, q, keys) {
  const p = new URLSearchParams();
  for (const k of keys) {
    const v = q.get(k);
    if (v !== null && v !== '') p.set(k, v);
  }
  const qs = p.toString();
  return qs ? `${target}?${qs}` : target;
}

export async function handleGrowwRequest(request, url, env) {
  const cors = buildGrowwCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const path = url.pathname;
  const q = url.searchParams;

  if (path === '/api/groww/status' && request.method === 'GET') {
    return gwJson({
      ok: true,
      proxyLive: true,
      apiVersion: GROWW_API_VERSION,
      note: 'Groww access tokens expire daily at 6:00 AM IST.',
    }, 200, cors);
  }

  // Token exchange: supports both official flows ('approval' checksum & 'totp')
  if (path === '/api/groww/token' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    const body = parsed.data || {};
    const apiKey = String(body.api_key || '').trim();
    const keyType = String(body.key_type || 'approval').trim().toLowerCase();
    if (!apiKey || apiKey.length < 10 || apiKey.length > 2048 || /\s/.test(apiKey)) {
      return gwJson({ status: 'FAILURE', error: { message: 'Invalid Groww API Key' } }, 400, cors);
    }

    if (keyType === 'totp') {
      const totp = String(body.totp || '').trim();
      if (!/^\d{6}$/.test(totp)) {
        return gwJson({ status: 'FAILURE', error: { message: 'TOTP must be a 6-digit code' } }, 400, cors);
      }
      return forwardGroww('/v1/token/api/access', {
        method: 'POST',
        token: apiKey,
        includeVersion: false,
        body: { key_type: 'totp', totp },
      }, cors);
    }

    if (keyType === 'approval') {
      const apiSecret = String(body.api_secret || '').trim();
      const timestamp = String(body.timestamp || Math.floor(Date.now() / 1000)).trim();
      let checksum = String(body.checksum || '').trim();
      if (!checksum) {
        if (!apiSecret) {
          return gwJson({ status: 'FAILURE', error: { message: 'api_secret or checksum required for approval flow' } }, 400, cors);
        }
        checksum = await sha256Hex(`${apiSecret}${timestamp}`);
      }
      return forwardGroww('/v1/token/api/access', {
        method: 'POST',
        token: apiKey,
        includeVersion: false,
        body: { key_type: 'approval', checksum, timestamp },
      }, cors);
    }

    return gwJson({ status: 'FAILURE', error: { message: 'key_type must be approval or totp' } }, 400, cors);
  }

  // All remaining routes require Bearer access token
  const token = (request.headers.get('Authorization') || '').trim();
  if (!token || !token.startsWith('Bearer ') || token.length < 16 || token.length > 2100) {
    return gwJson({ status: 'FAILURE', error: { message: 'Missing Bearer access token' } }, 401, cors);
  }

  // Profile & Portfolio
  if (path === '/api/groww/user/detail' && request.method === 'GET') {
    return forwardGroww('/v1/user/detail', { token }, cors);
  }
  if (path === '/api/groww/holdings' && request.method === 'GET') {
    return forwardGroww('/v1/holdings/user', { token }, cors);
  }
  if (path === '/api/groww/positions' && request.method === 'GET') {
    const seg = safeSegment(q.get('segment'), '');
    if (seg === null) return gwJson({ status: 'FAILURE', error: { message: 'Invalid segment' } }, 400, cors);
    const target = seg ? `/v1/positions/user?segment=${encodeURIComponent(seg)}` : '/v1/positions/user';
    return forwardGroww(target, { token }, cors);
  }
  if (path === '/api/groww/position-symbol' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/positions/trading-symbol', q, ['exchange', 'segment', 'trading_symbol']), { token }, cors);
  }

  // Margins
  if (path === '/api/groww/margins' && request.method === 'GET') {
    return forwardGroww('/v1/margins/detail/user', { token }, cors);
  }
  if (path === '/api/groww/margins/orders' && request.method === 'POST') {
    const seg = safeSegment(q.get('segment'), 'FNO');
    if (seg === null) return gwJson({ status: 'FAILURE', error: { message: 'Invalid segment' } }, 400, cors);
    const parsed = await readCappedJson(request, 16384);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww(`/v1/margins/detail/orders?segment=${encodeURIComponent(seg)}`, { method: 'POST', token, body: parsed.data }, cors);
  }

  // Orders
  if (path === '/api/groww/orders' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/order/list', q, ['segment', 'page', 'page_size']), { token }, cors);
  }
  if (path.startsWith('/api/groww/order/detail/') && request.method === 'GET') {
    const id = decodeURIComponent(path.slice('/api/groww/order/detail/'.length));
    if (!safeId(id)) return gwJson({ status: 'FAILURE', error: { message: 'Invalid order ID' } }, 400, cors);
    const seg = safeSegment(q.get('segment'), 'CASH');
    if (seg === null) return gwJson({ status: 'FAILURE', error: { message: 'Invalid segment' } }, 400, cors);
    return forwardGroww(`/v1/order/detail/${encodeURIComponent(id)}?segment=${encodeURIComponent(seg)}`, { token }, cors);
  }
  if (path.startsWith('/api/groww/order/status-ref/') && request.method === 'GET') {
    const refId = decodeURIComponent(path.slice('/api/groww/order/status-ref/'.length));
    if (!safeId(refId)) return gwJson({ status: 'FAILURE', error: { message: 'Invalid reference ID' } }, 400, cors);
    return forwardGroww(`/v1/order/status/reference/${encodeURIComponent(refId)}`, { token }, cors);
  }
  if (path.startsWith('/api/groww/order/status/') && request.method === 'GET') {
    const id = decodeURIComponent(path.slice('/api/groww/order/status/'.length));
    if (!safeId(id)) return gwJson({ status: 'FAILURE', error: { message: 'Invalid order ID' } }, 400, cors);
    return forwardGroww(`/v1/order/status/${encodeURIComponent(id)}`, { token }, cors);
  }
  if (path.startsWith('/api/groww/order/trades/') && request.method === 'GET') {
    const id = decodeURIComponent(path.slice('/api/groww/order/trades/'.length));
    if (!safeId(id)) return gwJson({ status: 'FAILURE', error: { message: 'Invalid order ID' } }, 400, cors);
    return forwardGroww(appendParams(`/v1/order/trades/${encodeURIComponent(id)}`, q, ['segment', 'page', 'page_size']), { token }, cors);
  }
  if (path === '/api/groww/order/create' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww('/v1/order/create', { method: 'POST', token, body: parsed.data }, cors);
  }
  if (path === '/api/groww/order/modify' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww('/v1/order/modify', { method: 'POST', token, body: parsed.data }, cors);
  }
  if (path === '/api/groww/order/cancel' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww('/v1/order/cancel', { method: 'POST', token, body: parsed.data }, cors);
  }

  // Smart Orders (GTT / OCO)
  if (path === '/api/groww/smart-order/create' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww('/v1/order-advance/create', { method: 'POST', token, body: parsed.data }, cors);
  }
  if (path === '/api/groww/smart-order/list' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/order-advance/list', q, ['segment', 'smart_order_type', 'state']), { token }, cors);
  }
  if (path === '/api/groww/smart-order/cancel' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return gwJson({ status: 'FAILURE', error: { message: parsed.err } }, parsed.status, cors);
    return forwardGroww('/v1/order-advance/cancel', { method: 'POST', token, body: parsed.data }, cors);
  }

  // Live Market Data
  if (path === '/api/groww/live-data/ltp' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/live-data/ltp', q, ['segment', 'exchange_symbols', 'exchange', 'trading_symbol']), { token }, cors);
  }
  if (path === '/api/groww/live-data/quote' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/live-data/quote', q, ['exchange', 'segment', 'trading_symbol']), { token }, cors);
  }
  if (path === '/api/groww/live-data/ohlc' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/live-data/ohlc', q, ['segment', 'exchange_symbols', 'exchange', 'trading_symbol']), { token }, cors);
  }

  // Historical Data & Derivatives Metadata
  if (path === '/api/groww/historical/candles' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/historical/candles', q, ['exchange', 'segment', 'groww_symbol', 'start_time', 'end_time', 'candle_interval']), { token }, cors);
  }
  if (path === '/api/groww/historical/range' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/historical/candle/range', q, ['exchange', 'segment', 'trading_symbol', 'start_time', 'end_time', 'interval_in_minutes']), { token }, cors);
  }
  if (path === '/api/groww/historical/expiries' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/historical/expiries', q, ['exchange', 'underlying_symbol', 'year', 'month']), { token }, cors);
  }
  if (path === '/api/groww/historical/contracts' && request.method === 'GET') {
    return forwardGroww(appendParams('/v1/historical/contracts', q, ['exchange', 'underlying_symbol', 'expiry_date']), { token }, cors);
  }

  // Option Chain & Greeks
  if (path.startsWith('/api/groww/option-chain/') && request.method === 'GET') {
    const rest = path.slice('/api/groww/option-chain/'.length).split('/');
    if (rest.length !== 2) return gwJson({ status: 'FAILURE', error: { message: 'Use /api/groww/option-chain/{exchange}/{underlying}' } }, 400, cors);
    const ex = safeExchange(rest[0]);
    const und = decodeURIComponent(rest[1] || '').trim().toUpperCase();
    if (!ex || !safeId(und, 40)) return gwJson({ status: 'FAILURE', error: { message: 'Invalid exchange or underlying symbol' } }, 400, cors);
    return forwardGroww(appendParams(`/v1/option-chain/exchange/${ex}/underlying/${encodeURIComponent(und)}`, q, ['expiry_date']), { token }, cors);
  }

  return gwJson({ status: 'FAILURE', error: { message: 'Groww endpoint not found' } }, 404, cors);
}
