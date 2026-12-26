// Hardened FYERS API v3 proxy routes for investmant-market-proxy Cloudflare Worker.
// Endpoints and headers verified from https://fyers.in/api-docs/introduction/
// Stateless passthrough — never caches, stores, or logs app secrets, access/refresh tokens, or PINs.

import { buildUpstoxCors } from './upstoxRoutes.js';

const FYERS_BASE = 'https://api-t1.fyers.in';
const FYERS_AUTH_HEADER_RE = /^[A-Za-z0-9._-]+:[A-Za-z0-9._-]+$/;

export function buildFyersCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, Accept';
  return headers;
}

function fyJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readCappedJson(request, maxBytes = 16384) {
  const raw = await request.text();
  if (raw.length > maxBytes) return { err: 'Payload too large', status: 413 };
  try {
    const data = raw ? JSON.parse(raw) : null;
    if (!data || typeof data !== 'object') {
      return { err: 'Invalid JSON payload', status: 400 };
    }
    return { data };
  } catch {
    return { err: 'Invalid JSON', status: 400 };
  }
}

async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { s: 'error', message: `Upstream returned non-JSON (${res.status})` };
  }
}

function appendQuery(basePath, searchParams, allowedKeys) {
  const out = new URLSearchParams();
  for (const k of allowedKeys) {
    const v = searchParams.get(k);
    if (v !== null && v !== '') out.set(k, v);
  }
  const qs = out.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

async function forwardFyers(targetPath, { method = 'GET', auth = '', body = undefined }, cors) {
  try {
    const headers = { Accept: 'application/json' };
    if (auth) headers.Authorization = auth;
    const init = { method, headers, signal: AbortSignal.timeout(12000) };
    if (body !== undefined && method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${FYERS_BASE}${targetPath}`, init);
    return fyJson(await safeJson(res), res.status, cors);
  } catch {
    return fyJson({ s: 'error', message: 'FYERS upstream request failed' }, 502, cors);
  }
}

export async function handleFyersRequest(request, url, env) {
  const cors = buildFyersCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const endpoint = url.pathname.slice('/api/fyers'.length) || '/';
  const q = url.searchParams;

  if (endpoint === '/status' && request.method === 'GET') {
    return fyJson(
      {
        ok: true,
        proxyLive: true,
        broker: 'fyers',
        note: 'FYERS API v3 tokens expire daily at 6:30 AM IST. Secrets and PINs are never logged or persisted in Worker.',
      },
      200,
      cors,
    );
  }

  // OAuth 2.0: Exchange auth_code for daily access_token (SHA-256 computed server-side inside Worker)
  if (endpoint === '/validate-authcode' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
    const appId = String(parsed.data.app_id || '').trim();
    const secretId = String(parsed.data.secret_id || '').trim();
    const code = String(parsed.data.code || '').trim();
    if (!appId || !secretId || !code) {
      return fyJson({ s: 'error', message: 'app_id, secret_id, and code are required' }, 400, cors);
    }
    const appIdHash = await sha256Hex(`${appId}:${secretId}`);
    return forwardFyers(
      '/api/v3/validate-authcode',
      { method: 'POST', body: { grant_type: 'authorization_code', appIdHash, code } },
      cors,
    );
  }

  // Refresh Token: Exchange refresh_token + ephemeral PIN for new access_token (never logs PIN)
  if (endpoint === '/validate-refresh-token' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
    const appId = String(parsed.data.app_id || '').trim();
    const secretId = String(parsed.data.secret_id || '').trim();
    const refreshToken = String(parsed.data.refresh_token || '').trim();
    const pin = String(parsed.data.pin || '').trim();
    if (!appId || !secretId || !refreshToken || !/^\d{4}$/.test(pin)) {
      return fyJson({ s: 'error', message: 'app_id, secret_id, refresh_token, and 4-digit pin are required' }, 400, cors);
    }
    const appIdHash = await sha256Hex(`${appId}:${secretId}`);
    return forwardFyers(
      '/api/v3/validate-refresh-token',
      { method: 'POST', body: { grant_type: 'refresh_token', appIdHash, refresh_token: refreshToken, pin } },
      cors,
    );
  }

  // All remaining routes require Authorization: <app_id>:<access_token>
  const auth = (request.headers.get('Authorization') || '').trim();
  if (!auth) {
    return fyJson({ s: 'error', message: 'Missing Authorization header (app_id:access_token)' }, 401, cors);
  }
  if (auth.length > 2048 || /[\r\n]/.test(auth) || !FYERS_AUTH_HEADER_RE.test(auth)) {
    return fyJson({ s: 'error', message: 'Invalid Authorization format (expected app_id:access_token)' }, 400, cors);
  }

  // Logout
  if (endpoint === '/logout' && (request.method === 'POST' || request.method === 'GET')) {
    return forwardFyers('/api/v3/logout', { method: 'POST', auth, body: {} }, cors);
  }

  // Profile, Funds, Holdings, Positions
  if (endpoint === '/profile' && request.method === 'GET') {
    return forwardFyers('/api/v3/profile', { auth }, cors);
  }
  if (endpoint === '/funds' && request.method === 'GET') {
    return forwardFyers('/api/v3/funds', { auth }, cors);
  }
  if (endpoint === '/holdings' && request.method === 'GET') {
    return forwardFyers('/api/v3/holdings', { auth }, cors);
  }
  if (endpoint === '/positions') {
    if (request.method === 'GET') {
      return forwardFyers('/api/v3/positions', { auth }, cors);
    }
    if (request.method === 'PUT' || request.method === 'DELETE') {
      const parsed = await readCappedJson(request, 8192);
      if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
      return forwardFyers('/api/v3/positions', { method: request.method, auth, body: parsed.data }, cors);
    }
  }

  // Orders & Tradebook
  if (endpoint === '/orders' && request.method === 'GET') {
    return forwardFyers(appendQuery('/api/v3/orders', q, ['id', 'order_tag']), { auth }, cors);
  }
  if (endpoint === '/tradebook' && request.method === 'GET') {
    return forwardFyers(appendQuery('/api/v3/tradebook', q, ['order_tag']), { auth }, cors);
  }
  if (endpoint === '/order') {
    if (request.method === 'POST') {
      const parsed = await readCappedJson(request, 8192);
      if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
      const d = parsed.data;
      if (!d.symbol || !(Number(d.qty) > 0) || (Number(d.side) !== 1 && Number(d.side) !== -1)) {
        return fyJson({ s: 'error', message: 'Invalid FYERS order (symbol, positive qty, side 1/-1 required)' }, 400, cors);
      }
      return forwardFyers('/api/v3/orders/sync', { method: 'POST', auth, body: d }, cors);
    }
    if (request.method === 'PATCH') {
      const parsed = await readCappedJson(request, 8192);
      if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
      if (!parsed.data.id) return fyJson({ s: 'error', message: 'Order id is required to modify' }, 400, cors);
      return forwardFyers('/api/v3/orders/sync', { method: 'PATCH', auth, body: parsed.data }, cors);
    }
    if (request.method === 'DELETE') {
      const parsed = await readCappedJson(request, 4096);
      if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
      if (!parsed.data.id) return fyJson({ s: 'error', message: 'Order id is required to cancel' }, 400, cors);
      return forwardFyers('/api/v3/orders/sync', { method: 'DELETE', auth, body: parsed.data }, cors);
    }
  }
  if (endpoint === '/multi-order' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 32768);
    if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
    if (!Array.isArray(parsed.data) || parsed.data.length === 0 || parsed.data.length > 10) {
      return fyJson({ s: 'error', message: 'multi-order payload must be an array of 1 to 10 orders' }, 400, cors);
    }
    return forwardFyers('/api/v3/multi-order/sync', { method: 'POST', auth, body: parsed.data }, cors);
  }

  // GTT Orders (Single & OCO)
  if (endpoint === '/gtt') {
    if (request.method === 'GET') {
      return forwardFyers('/api/v3/gtt/orders/sync', { auth }, cors);
    }
    if (request.method === 'POST' || request.method === 'PATCH' || request.method === 'DELETE') {
      const parsed = await readCappedJson(request, 8192);
      if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
      return forwardFyers('/api/v3/gtt/orders/sync', { method: request.method, auth, body: parsed.data }, cors);
    }
  }

  // Margin Calculators
  if (endpoint === '/margin/multiorder' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 32768);
    if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
    return forwardFyers('/api/v3/multiorder/margin', { method: 'POST', auth, body: parsed.data }, cors);
  }
  if (endpoint === '/margin/span' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 32768);
    if (parsed.err) return fyJson({ s: 'error', message: parsed.err }, parsed.status, cors);
    return forwardFyers('/api/v3/span_margin', { method: 'POST', auth, body: parsed.data }, cors);
  }

  // Market Data (History, Quotes, Depth, Option Chain, Market Status)
  if (endpoint === '/data/history' && request.method === 'GET') {
    if (!q.get('symbol') || !q.get('resolution') || !q.get('range_from') || !q.get('range_to')) {
      return fyJson({ s: 'error', message: 'symbol, resolution, range_from, and range_to are required' }, 400, cors);
    }
    return forwardFyers(
      appendQuery('/data/history', q, ['symbol', 'resolution', 'date_format', 'range_from', 'range_to', 'cont_flag', 'oi_flag']),
      { auth },
      cors,
    );
  }
  if (endpoint === '/data/quotes' && request.method === 'GET') {
    if (!q.get('symbols')) {
      return fyJson({ s: 'error', message: 'symbols query parameter is required' }, 400, cors);
    }
    return forwardFyers(appendQuery('/data/quotes', q, ['symbols']), { auth }, cors);
  }
  if (endpoint === '/data/depth' && request.method === 'GET') {
    if (!q.get('symbol')) {
      return fyJson({ s: 'error', message: 'symbol query parameter is required' }, 400, cors);
    }
    return forwardFyers(appendQuery('/data/depth', q, ['symbol', 'ohlcv_flag']), { auth }, cors);
  }
  if (endpoint === '/data/option-chain' && request.method === 'GET') {
    if (!q.get('symbol')) {
      return fyJson({ s: 'error', message: 'symbol query parameter is required' }, 400, cors);
    }
    return forwardFyers(
      appendQuery('/data/options-chain-v3', q, ['symbol', 'strikecount', 'timestamp']),
      { auth },
      cors,
    );
  }
  if (endpoint === '/data/market-status' && request.method === 'GET') {
    return forwardFyers('/data/marketStatus', { auth }, cors);
  }

  return fyJson({ s: 'error', message: 'FYERS endpoint not permitted via proxy' }, 404, cors);
}
