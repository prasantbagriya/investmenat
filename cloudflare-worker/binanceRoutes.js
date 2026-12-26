// Hardened Binance Spot/Futures proxy routes for investmant-market-proxy Cloudflare Worker.
// Stateless passthrough — never caches or logs API keys, signatures, or account payloads.

import { buildUpstoxCors } from './upstoxRoutes.js';

const ALLOWED_BINANCE_PREFIXES = [
  '/api/v3/ping',
  '/api/v3/time',
  '/api/v3/exchangeInfo',
  '/api/v3/ticker/',
  '/api/v3/klines',
  '/api/v3/depth',
  '/api/v3/aggTrades',
  '/api/v3/account',
  '/api/v3/openOrders',
  '/api/v3/allOrders',
  '/api/v3/myTrades',
  '/api/v3/order',
  '/fapi/v1/ping',
  '/fapi/v1/time',
  '/fapi/v1/exchangeInfo',
  '/fapi/v1/ticker/',
  '/fapi/v1/klines',
  '/fapi/v1/depth',
  '/fapi/v1/openInterest',
  '/fapi/v1/premiumIndex',
  '/fapi/v1/openOrders',
  '/fapi/v1/allOrders',
  '/fapi/v1/order',
  '/fapi/v2/account',
  '/fapi/v2/balance',
  '/fapi/v2/positionRisk',
];

const PUBLIC_SPOT_PREFIXES = [
  '/api/v3/ping',
  '/api/v3/time',
  '/api/v3/exchangeInfo',
  '/api/v3/ticker/',
  '/api/v3/klines',
  '/api/v3/depth',
  '/api/v3/aggTrades',
];

export function buildBinanceCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-MBX-APIKEY, X-Binance-Futures, Accept';
  return headers;
}

function bnJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function isAllowedBinancePath(pathname) {
  if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('..') || pathname.includes('\\')) {
    return false;
  }
  return ALLOWED_BINANCE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix));
}

export async function handleBinanceRequest(request, url, env) {
  const cors = buildBinanceCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const endpoint = url.pathname.slice('/api/binance'.length) || '/';
  if (endpoint === '/status' && request.method === 'GET') {
    return bnJson({ ok: true, proxyLive: true, spotAllowed: true, futuresAllowed: true }, 200, cors);
  }
  if (!isAllowedBinancePath(endpoint)) {
    return bnJson({ code: -1000, msg: 'Binance endpoint not permitted via proxy' }, 403, cors);
  }

  const apiKey = (request.headers.get('X-MBX-APIKEY') || '').trim();
  const isFutures = request.headers.get('X-Binance-Futures') === 'true' || endpoint.startsWith('/fapi/');
  const qs = url.search || '';
  const bases = isFutures
    ? ['https://fapi.binance.com']
    : (!apiKey && request.method === 'GET' && PUBLIC_SPOT_PREFIXES.some((p) => endpoint.startsWith(p)))
      ? [
          'https://data-api.binance.vision',
          'https://api-gcp.binance.com',
          'https://api1.binance.com',
          'https://api2.binance.com',
          'https://api3.binance.com',
          'https://api4.binance.com',
          'https://api.binance.com',
        ]
      : [
          'https://api-gcp.binance.com',
          'https://api1.binance.com',
          'https://api2.binance.com',
          'https://api3.binance.com',
          'https://api4.binance.com',
          'https://api.binance.com',
        ];

  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Mozilla/5.0 (compatible; InvestMant/1.0)',
  };
  if (apiKey) headers['X-MBX-APIKEY'] = apiKey;

  let body = undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const raw = await request.text();
    if (raw.length > 8192) return bnJson({ code: -1000, msg: 'Payload too large' }, 413, cors);
    if (raw) {
      body = raw;
      headers['Content-Type'] = request.headers.get('Content-Type') || 'application/x-www-form-urlencoded';
    }
  }

  let lastStatus = 502;
  let lastData = { code: -1001, msg: 'Binance upstream request failed' };

  for (const base of bases) {
    try {
      const res = await fetch(`${base}${endpoint}${qs}`, {
        method: request.method,
        headers,
        body,
        signal: AbortSignal.timeout(10000),
      });
      const txt = await res.text();
      let parsed;
      try {
        parsed = JSON.parse(txt);
      } catch {
        const snippet = txt.toLowerCase().includes('restricted location') ? 'restricted location' : `HTTP ${res.status}`;
        parsed = {
          code: -1001,
          msg: `Binance blocked Cloudflare edge (${snippet}). Private balance/order API ke liye local backend (npm run dev / VITE_BACKEND_URL) use karein.`,
          upstreamHost: new URL(base).hostname,
          upstreamStatus: res.status,
        };
      }
      if (res.status !== 451 && res.status !== 403 && res.status < 500) {
        return bnJson(parsed, res.status, cors);
      }
      lastStatus = res.status;
      lastData = parsed;
    } catch {
      // try next mirror
    }
  }

  return bnJson(lastData, lastStatus, cors);
}
