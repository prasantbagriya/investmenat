// Hardened Binance Web3 API proxy routes for investmant-market-proxy Cloudflare Worker.
// Verified against https://web3.binance.com/en/dev-docs/introduction
// Base URL: https://web3.binance.com/build
// Auth: X-OC-APIKEY, X-OC-TIMESTAMP (ISO-8601 UTC ms), X-OC-SIGN (Base64 HMAC-SHA256 over timestamp+METHOD+/build+path+query+body)
// Stateless passthrough — forwards exact path, query, and raw body so X-OC-SIGN matches byte-for-byte.

import { buildUpstoxCors } from './upstoxRoutes.js';

const BINANCE_WEB3_ORIGIN = 'https://web3.binance.com';
const BINANCE_WEB3_PREFIX = '/build';

const ALLOWED_WEB3_PREFIXES = [
  '/api/v1/dex/balance/',
  '/api/v1/dex/market/',
  '/api/v1/dex/aggregator/',
  '/api/v1/dex/pre-transaction/',
  '/api/v1/dex/post-transaction/',
  '/api/v1/defi/data/',
];

export function buildBinanceWeb3Cors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] =
    'Content-Type, Accept, X-OC-APIKEY, X-OC-TIMESTAMP, X-OC-SIGN, X-OC-RECV-WINDOW, X-OC-NONCE';
  return headers;
}

function w3Json(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function isAllowedBinanceWeb3Path(pathname) {
  if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('..') || pathname.includes('\\')) {
    return false;
  }
  return ALLOWED_WEB3_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export async function handleBinanceWeb3Request(request, url, env) {
  const cors = buildBinanceWeb3Cors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const path = url.pathname;
  if (path === '/api/binance-web3/status' && request.method === 'GET') {
    return w3Json({
      ok: true,
      proxyLive: true,
      baseUrl: `${BINANCE_WEB3_ORIGIN}${BINANCE_WEB3_PREFIX}`,
      auth: 'X-OC-APIKEY + X-OC-TIMESTAMP (ISO-8601 UTC ms) + X-OC-SIGN (Base64 HMAC-SHA256)',
    }, 200, cors);
  }

  const endpointPath = path.slice('/api/binance-web3'.length) || '/';
  if (!isAllowedBinanceWeb3Path(endpointPath)) {
    return w3Json({ code: 40300, msg: 'Binance Web3 endpoint not permitted via proxy', success: false }, 403, cors);
  }

  const apiKey = (request.headers.get('X-OC-APIKEY') || '').trim();
  const timestamp = (request.headers.get('X-OC-TIMESTAMP') || '').trim();
  const sign = (request.headers.get('X-OC-SIGN') || '').trim();
  if (!apiKey || !timestamp || !sign) {
    return w3Json({ code: 40101, msg: 'Missing required X-OC-APIKEY, X-OC-TIMESTAMP, or X-OC-SIGN headers', success: false }, 401, cors);
  }

  const headers = {
    Accept: 'application/json',
    'X-OC-APIKEY': apiKey,
    'X-OC-TIMESTAMP': timestamp,
    'X-OC-SIGN': sign,
  };
  const recvWin = (request.headers.get('X-OC-RECV-WINDOW') || '').trim();
  if (recvWin) headers['X-OC-RECV-WINDOW'] = recvWin;
  const nonce = (request.headers.get('X-OC-NONCE') || '').trim();
  if (nonce) headers['X-OC-NONCE'] = nonce;

  let body = undefined;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    const raw = await request.text();
    if (raw.length > 32768) return w3Json({ code: 41300, msg: 'Payload too large', success: false }, 413, cors);
    body = raw;
    headers['Content-Type'] = request.headers.get('Content-Type') || 'application/json';
  }

  // Forward exact /build + path + raw query string so client HMAC signature matches byte-for-byte
  const targetUrl = `${BINANCE_WEB3_ORIGIN}${BINANCE_WEB3_PREFIX}${endpointPath}${url.search || ''}`;
  try {
    const res = await fetch(targetUrl, {
      method: request.method,
      headers,
      body,
      signal: AbortSignal.timeout(12000),
    });
    const txt = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(txt);
    } catch {
      parsed = { code: res.status || 502, msg: `Upstream returned non-JSON (${res.status})`, success: false };
    }
    return w3Json(parsed, res.status, cors);
  } catch {
    return w3Json({ code: 50200, msg: 'Binance Web3 upstream request failed', success: false }, 502, cors);
  }
}
