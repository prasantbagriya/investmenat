// Hardened Upstox API v2 proxy routes for investmant-market-proxy Cloudflare Worker.
// Stateless passthrough — never stores, caches, or logs client secrets or access tokens.

const DEFAULT_UPSTOX_ORIGINS = new Set([
  'https://investstment.web.app',
  'https://investstment.firebaseapp.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://localhost',
  'capacitor://localhost',
  'ionic://localhost',
]);

const ALLOWED_FUNDAMENTAL_ENDPOINTS = new Set([
  'company-essential', 'financials', 'balance-sheet', 'income-statement',
  'cash-flow', 'ratios', 'shareholding', 'peers', 'corporate-actions', 'summary',
]);

const ALLOWED_INTERVALS = new Set([
  '1minute', '30minute', 'day', 'week', 'month',
]);

const UPSTOX_BASE = 'https://api.upstox.com/v2';

export function buildUpstoxCors(request, env) {
  const origin = request?.headers?.get('Origin') || '';
  const extra = String(env?.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowed = new Set([...DEFAULT_UPSTOX_ORIGINS, ...extra]);
  const headers = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (origin && allowed.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

export function isAllowedRedirectUri(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

export function isValidInstrumentKey(raw) {
  const s = String(raw || '').trim();
  return s.length >= 2 && s.length <= 160 && !/[\\;\r\n]/.test(s) && !s.includes('..');
}

function upJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function safeUpstoxJson(res) {
  const txt = await res.text();
  try { return JSON.parse(txt); } catch { return { error: `Upstream returned non-JSON (${res.status})` }; }
}

async function readCappedJson(request, maxBytes = 32768) {
  const raw = await request.text();
  if (raw.length > maxBytes) return { err: 'Payload too large', status: 413 };
  if (!raw) return { data: {} };
  try { return { data: JSON.parse(raw) }; } catch { return { err: 'Invalid JSON', status: 400 }; }
}

async function forwardUpstox(targetUrl, { method = 'GET', token = '', body = undefined }, cors) {
  try {
    const headers = { 'Api-Version': '2.0', Accept: 'application/json' };
    if (token) headers.Authorization = token;
    const init = { method, headers, signal: AbortSignal.timeout(10000) };
    if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const res = await fetch(targetUrl, init);
    const data = await safeUpstoxJson(res);
    return upJson(data, res.status, cors);
  } catch {
    return upJson({ error: 'Upstox upstream request failed' }, 502, cors);
  }
}

const READ_ONLY_MARKET_PATHS = new Set([
  '/api/upstox/market-quote',
  '/api/upstox/ltp',
  '/api/upstox/option-chain',
  '/api/upstox/option-expiry',
  '/api/upstox/historical-data',
  '/api/upstox/fundamentals',
]);

export function isReadOnlyMarketPath(path) {
  return READ_ONLY_MARKET_PATHS.has(path) || path.startsWith('/api/upstox/fundamentals/');
}

export async function handleUpstoxRequest(request, url, env) {
  const cors = buildUpstoxCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const path = url.pathname;
  const q = url.searchParams;
  let token = (request.headers.get('Authorization') || '').trim();

  // Lightweight capability check (never exposes any secret value)
  if (path === '/api/upstox/status' && request.method === 'GET') {
    return upJson({ ok: true, analyticsConfigured: Boolean(String(env?.UPSTOX_ANALYTICS_TOKEN || '').trim()) }, 200, cors);
  }

  // 1. OAuth Token Exchange (does not require prior Bearer token)
  if (path === '/api/upstox/token' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return upJson({ error: parsed.err }, parsed.status, cors);
    const { code, client_id, client_secret, redirect_uri } = parsed.data || {};
    if (!code || !client_id || !client_secret || !redirect_uri) {
      return upJson({ error: 'Missing required fields for Upstox OAuth' }, 400, cors);
    }
    if (!isAllowedRedirectUri(redirect_uri)) {
      return upJson({ error: 'Invalid redirect_uri' }, 400, cors);
    }
    try {
      const params = new URLSearchParams();
      params.append('code', String(code).trim());
      params.append('client_id', String(client_id).trim());
      params.append('client_secret', String(client_secret).trim());
      params.append('redirect_uri', String(redirect_uri).trim());
      params.append('grant_type', 'authorization_code');
      const res = await fetch(`${UPSTOX_BASE}/login/authorization/token`, {
        method: 'POST',
        headers: {
          'Api-Version': '2.0',
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: params,
        signal: AbortSignal.timeout(10000),
      });
      const data = await safeUpstoxJson(res);
      if (!res.ok) {
        return upJson({ error: data?.errors?.[0]?.message || data?.error || 'Failed to exchange Upstox token' }, res.status, cors);
      }
      return upJson(data, 200, cors);
    } catch {
      return upJson({ error: 'Failed to reach Upstox token endpoint' }, 502, cors);
    }
  }

  // Optional read-only Analytics token fallback strictly for market-data GET routes from allowed origins.
  // Never used for private account/portfolio routes or order endpoints.
  if ((!token || !/^Bearer\s+\S+/i.test(token)) && request.method === 'GET' && isReadOnlyMarketPath(path)) {
    const serverAnalytics = String(env?.UPSTOX_ANALYTICS_TOKEN || '').trim();
    const originAllowed = Boolean(cors['Access-Control-Allow-Origin']);
    if (serverAnalytics && originAllowed) {
      token = `Bearer ${serverAnalytics}`;
    }
  }

  // All remaining Upstox endpoints require Authorization Bearer token
  if (!token || !/^Bearer\s+\S+/i.test(token)) {
    return upJson({ error: 'Missing authorization token' }, 401, cors);
  }

  // 2. Account & Portfolio
  if (path === '/api/upstox/profile' && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/user/profile`, { token }, cors);
  }
  if (path === '/api/upstox/funds' && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/user/get-funds-and-margin`, { token }, cors);
  }
  if (path === '/api/upstox/holdings' && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/portfolio/long-term-holdings`, { token }, cors);
  }
  if ((path === '/api/upstox/short-term-positions' || path === '/api/upstox/positions') && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/portfolio/short-term-positions`, { token }, cors);
  }
  if ((path === '/api/upstox/mutual-funds' || path === '/api/upstox/portfolio/mutual-fund') && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/portfolio/mutual-fund-holdings`, { token }, cors);
  }

  // 3. Orders
  if (path === '/api/upstox/orders' && request.method === 'GET') {
    return forwardUpstox(`${UPSTOX_BASE}/order/retrieve-all`, { token }, cors);
  }
  if ((path === '/api/upstox/order' || path === '/api/upstox/order/place') && request.method === 'POST') {
    const parsed = await readCappedJson(request, 16384);
    if (parsed.err) return upJson({ error: parsed.err }, parsed.status, cors);
    return forwardUpstox(`${UPSTOX_BASE}/order/place`, { method: 'POST', token, body: parsed.data }, cors);
  }
  if (path === '/api/upstox/order/modify' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 16384);
    if (parsed.err) return upJson({ error: parsed.err }, parsed.status, cors);
    return forwardUpstox(`${UPSTOX_BASE}/order/modify`, { method: 'PUT', token, body: parsed.data }, cors);
  }
  if (path === '/api/upstox/order/cancel' && (request.method === 'GET' || request.method === 'DELETE')) {
    const orderId = (q.get('order_id') || '').trim();
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(orderId)) return upJson({ error: 'Invalid order_id' }, 400, cors);
    return forwardUpstox(`${UPSTOX_BASE}/order/cancel?order_id=${encodeURIComponent(orderId)}`, { method: 'DELETE', token }, cors);
  }
  if (path === '/api/upstox/gtt-order' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 16384);
    if (parsed.err) return upJson({ error: parsed.err }, parsed.status, cors);
    return forwardUpstox(`${UPSTOX_BASE}/order/gtt/place`, { method: 'POST', token, body: parsed.data }, cors);
  }

  // 4. Market Data & Options
  if (path === '/api/upstox/market-quote' && request.method === 'GET') {
    const sym = (q.get('symbol') || q.get('instrument_key') || '').trim();
    if (!isValidInstrumentKey(sym)) return upJson({ error: 'Invalid symbol' }, 400, cors);
    return forwardUpstox(`${UPSTOX_BASE}/market-quote/quotes?instrument_key=${encodeURIComponent(sym)}`, { token }, cors);
  }
  if (path === '/api/upstox/ltp' && request.method === 'GET') {
    const keys = (q.get('instrument_key') || '').trim();
    if (!keys || keys.length > 1000 || /[\\;\r\n]/.test(keys)) return upJson({ error: 'Invalid instrument_key' }, 400, cors);
    return forwardUpstox(`${UPSTOX_BASE}/market-quote/ltp?instrument_key=${encodeURIComponent(keys)}`, { token }, cors);
  }
  if (path === '/api/upstox/option-chain' && request.method === 'GET') {
    const ik = (q.get('instrument_key') || '').trim();
    const exp = (q.get('expiry_date') || '').trim();
    if (!isValidInstrumentKey(ik) || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
      return upJson({ error: 'Invalid instrument_key or expiry_date' }, 400, cors);
    }
    return forwardUpstox(`${UPSTOX_BASE}/option/chain?instrument_key=${encodeURIComponent(ik)}&expiry_date=${encodeURIComponent(exp)}`, { token }, cors);
  }
  if (path === '/api/upstox/option-expiry' && request.method === 'GET') {
    const ik = (q.get('instrument_key') || '').trim();
    if (!isValidInstrumentKey(ik)) return upJson({ error: 'Invalid instrument_key' }, 400, cors);
    return forwardUpstox(`${UPSTOX_BASE}/option/contract?instrument_key=${encodeURIComponent(ik)}`, { token }, cors);
  }
  if (path === '/api/upstox/historical-data' && request.method === 'GET') {
    const ik = (q.get('instrument_key') || '').trim();
    const iv = (q.get('interval') || '1minute').trim();
    const toDate = (q.get('to_date') || '').trim();
    const fromDate = (q.get('from_date') || '').trim();
    if (!isValidInstrumentKey(ik)) return upJson({ error: 'Invalid instrument_key' }, 400, cors);
    if (!ALLOWED_INTERVALS.has(iv)) return upJson({ error: 'Unsupported interval' }, 400, cors);
    let target = `${UPSTOX_BASE}/historical-candle/intraday/${encodeURIComponent(ik)}/${encodeURIComponent(iv)}`;
    if (toDate && fromDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(toDate) || !/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
        return upJson({ error: 'Invalid date format (YYYY-MM-DD)' }, 400, cors);
      }
      target = `${UPSTOX_BASE}/historical-candle/${encodeURIComponent(ik)}/${encodeURIComponent(iv)}/${encodeURIComponent(toDate)}/${encodeURIComponent(fromDate)}`;
    }
    return forwardUpstox(target, { token }, cors);
  }

  // 5. P&L, Charges, Margin, News
  if (path === '/api/upstox/trade-pnl' && request.method === 'GET') {
    const qp = new URLSearchParams();
    for (const k of ['segment', 'financial_year', 'page_number', 'page_size', 'from_date', 'to_date']) {
      const v = q.get(k);
      if (v) qp.set(k, v);
    }
    return forwardUpstox(`${UPSTOX_BASE}/trade/profit-loss/data?${qp.toString()}`, { token }, cors);
  }
  if (path === '/api/upstox/brokerage' && request.method === 'GET') {
    const qp = new URLSearchParams();
    for (const k of ['instrument_key', 'quantity', 'product', 'transaction_type', 'price']) {
      const v = q.get(k);
      if (v) qp.set(k, v);
    }
    return forwardUpstox(`${UPSTOX_BASE}/charges/brokerage?${qp.toString()}`, { token }, cors);
  }
  if (path === '/api/upstox/margin' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 16384);
    if (parsed.err) return upJson({ error: parsed.err }, parsed.status, cors);
    return forwardUpstox(`${UPSTOX_BASE}/charges/margin`, { method: 'POST', token, body: parsed.data }, cors);
  }
  if (path === '/api/upstox/news' && request.method === 'GET') {
    const symbol = (q.get('symbol') || '').trim();
    const category = (q.get('category') || 'positions').trim();
    const iks = (q.get('instrument_keys') || '').trim();
    let target = `${UPSTOX_BASE}/news?category=${encodeURIComponent(category)}`;
    if (symbol) target = `${UPSTOX_BASE}/market-news/instrument?instrument_key=${encodeURIComponent(symbol)}`;
    else if (iks) target += `&instrument_keys=${encodeURIComponent(iks)}`;
    return forwardUpstox(target, { token }, cors);
  }

  // 6. Fundamentals (allowlisted endpoint + ISIN check blocks path traversal)
  if (path === '/api/upstox/fundamentals' && request.method === 'GET') {
    const sym = (q.get('symbol') || q.get('instrument_key') || '').trim();
    if (!isValidInstrumentKey(sym)) return upJson({ error: 'Invalid symbol' }, 400, cors);
    return forwardUpstox(`${UPSTOX_BASE}/fundamentals/company-essential?instrument_key=${encodeURIComponent(sym)}`, { token }, cors);
  }
  if (path.startsWith('/api/upstox/fundamentals/') && request.method === 'GET') {
    const endpoint = path.slice('/api/upstox/fundamentals/'.length).replace(/^\/+|\/+$/g, '');
    if (!ALLOWED_FUNDAMENTAL_ENDPOINTS.has(endpoint)) {
      return upJson({ error: 'Unsupported fundamentals endpoint' }, 400, cors);
    }
    const ik = (q.get('instrument_key') || '').trim();
    let target = `${UPSTOX_BASE}/fundamentals/${encodeURIComponent(endpoint)}`;
    if (ik) {
      const isin = ik.includes('|') ? ik.split('|')[1] : ik;
      if (!/^[A-Z0-9]{8,20}$/i.test(isin)) return upJson({ error: 'Invalid instrument ISIN' }, 400, cors);
      target = `${UPSTOX_BASE}/fundamentals/${encodeURIComponent(isin)}/${encodeURIComponent(endpoint)}`;
    }
    return forwardUpstox(target, { token }, cors);
  }

  return upJson({ error: 'Unsupported Upstox route' }, 404, cors);
}
