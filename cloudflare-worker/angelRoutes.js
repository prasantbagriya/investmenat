// Hardened Angel One SmartAPI proxy routes for investmant-market-proxy Cloudflare Worker.
// Stateless passthrough — never stores, caches, or logs API keys, MPINs, TOTPs, or JWT tokens.

import { buildUpstoxCors } from './upstoxRoutes.js';

const ANGEL_BASE = 'https://apiconnect.angelbroking.com';

export function buildAngelCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-PrivateKey, Accept';
  return headers;
}

function angelJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function angelUpstreamHeaders(apiKey, authHeader = '') {
  const h = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': '127.0.0.1',
    'X-MACAddress': '00-00-00-00-00-00',
    'X-PrivateKey': String(apiKey || '').trim(),
  };
  if (authHeader) h.Authorization = authHeader;
  return h;
}

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { status: false, message: `Upstream returned non-JSON (${res.status})` };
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

async function forwardAngel(targetPath, { method = 'GET', apiKey, authHeader = '', body = undefined }, cors) {
  try {
    const init = {
      method,
      headers: angelUpstreamHeaders(apiKey, authHeader),
      signal: AbortSignal.timeout(12000),
    };
    if (body !== undefined && method !== 'GET') {
      init.body = JSON.stringify(body);
    }
    const res = await fetch(`${ANGEL_BASE}${targetPath}`, init);
    const data = await safeJson(res);
    return angelJson(data, res.status, cors);
  } catch {
    return angelJson({ status: false, message: 'Angel One upstream request failed' }, 502, cors);
  }
}

function readAngelAuth(request) {
  const authHeader = (request.headers.get('Authorization') || '').trim();
  const apiKey = (request.headers.get('X-PrivateKey') || '').trim();
  if (!authHeader || !apiKey) return null;
  if (authHeader.length > 2100 || apiKey.length < 4 || apiKey.length > 64 || /\s/.test(apiKey)) return null;
  return { authHeader, apiKey };
}

export async function handleAngelRequest(request, url, env) {
  const cors = buildAngelCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const path = url.pathname;

  if (path === '/api/angel/status' && request.method === 'GET') {
    return angelJson({
      ok: true,
      proxyLive: true,
      websocketSupported: false,
      note: 'REST proxy active. Angel One JWT expires daily (fresh TOTP required). Order APIs require Static IP whitelisted on SmartAPI portal.',
    }, 200, cors);
  }

  if (path === '/api/angel/search' && request.method === 'GET') {
    return angelJson({
      status: false,
      error: 'Scrip master search exceeds Worker memory limits (~35 MB file). Use built-in symbol token map or local Express proxy.',
    }, 501, cors);
  }

  if (path === '/api/angel/login' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return angelJson({ status: false, message: parsed.err }, parsed.status, cors);
    const clientcode = String(parsed.data?.clientcode || '').trim();
    const password = String(parsed.data?.password || '');
    const totp = String(parsed.data?.totp || '').trim();
    const apiKey = String(parsed.data?.api_key || '').trim();
    if (!clientcode || !password || !totp || !apiKey) {
      return angelJson({ status: false, message: 'Missing required Angel One credentials' }, 400, cors);
    }
    if (!/^\d{6}$/.test(totp)) {
      return angelJson({ status: false, message: 'TOTP must be a 6-digit code' }, 400, cors);
    }
    if (apiKey.length < 4 || apiKey.length > 64 || /\s/.test(apiKey) || clientcode.length > 32) {
      return angelJson({ status: false, message: 'Invalid Angel One API key or client code format' }, 400, cors);
    }
    return forwardAngel('/rest/auth/angelbroking/user/v1/loginByPassword', {
      method: 'POST',
      apiKey,
      body: { clientcode, password, totp },
    }, cors);
  }

  const creds = readAngelAuth(request);
  if (!creds) {
    return angelJson({ status: false, message: 'Missing or invalid Angel One Authorization / X-PrivateKey headers' }, 401, cors);
  }

  if (path === '/api/angel/funds' && request.method === 'GET') {
    return forwardAngel('/rest/secure/angelbroking/user/v1/getRMS', {
      method: 'GET',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
    }, cors);
  }

  if (path === '/api/angel/holdings' && request.method === 'GET') {
    return forwardAngel('/rest/secure/angelbroking/portfolio/v1/getHolding', {
      method: 'GET',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
    }, cors);
  }

  if (path === '/api/angel/positions' && request.method === 'GET') {
    return forwardAngel('/rest/secure/angelbroking/order/v1/getPosition', {
      method: 'GET',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
    }, cors);
  }

  if (path === '/api/angel/orders' && request.method === 'GET') {
    return forwardAngel('/rest/secure/angelbroking/order/v1/getOrderBook', {
      method: 'GET',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
    }, cors);
  }

  if (path === '/api/angel/quote' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return angelJson({ status: false, message: parsed.err }, parsed.status, cors);
    return forwardAngel('/rest/secure/angelbroking/order/v1/getLtpData', {
      method: 'POST',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
      body: parsed.data,
    }, cors);
  }

  if (path === '/api/angel/historical' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return angelJson({ status: false, message: parsed.err }, parsed.status, cors);
    return forwardAngel('/rest/secure/angelbroking/historical/v1/getCandleData', {
      method: 'POST',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
      body: parsed.data,
    }, cors);
  }

  if (path === '/api/angel/order' && request.method === 'POST') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return angelJson({ status: false, message: parsed.err }, parsed.status, cors);
    return forwardAngel('/rest/secure/angelbroking/order/v1/placeOrder', {
      method: 'POST',
      apiKey: creds.apiKey,
      authHeader: creds.authHeader,
      body: parsed.data,
    }, cors);
  }

  return angelJson({ status: false, message: 'Angel One endpoint not found' }, 404, cors);
}
