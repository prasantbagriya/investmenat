// Hardened Kotak Neo Trade API v2 proxy routes for investmant-market-proxy Cloudflare Worker.
// Endpoints and headers verified from https://github.com/Kotak-Neo/Kotak-Neo/tree/main/docs
// Stateless passthrough — never caches, stores, or logs consumer keys, tokens, SIDs, TOTP, or MPIN.

import { buildUpstoxCors } from './upstoxRoutes.js';

const KOTAK_LOGIN_BASE = 'https://mis.kotaksecurities.com';
const KOTAK_FIN_KEY = 'neotradeapi';
const KOTAK_BASE_HOST_RE = /^https:\/\/[a-z0-9-]+\.kotaksecurities\.com$/i;

export function buildKotakCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] =
    'Content-Type, Authorization, Auth, Sid, X-Kotak-Base-Url, neo-fin-key, Accept';
  return headers;
}

function knJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readCappedJson(request, maxBytes = 8192) {
  const raw = await request.text();
  if (raw.length > maxBytes) return { err: 'Payload too large', status: 413 };
  try {
    const data = raw ? JSON.parse(raw) : null;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { err: 'Invalid JSON object', status: 400 };
    }
    return { data };
  } catch {
    return { err: 'Invalid JSON', status: 400 };
  }
}

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { error: `Upstream returned non-JSON (${res.status})` };
  }
}

function hasBadHeaderChars(val, maxLen = 2048) {
  return !val || val.length > maxLen || /[\r\n]/.test(val);
}

export function isValidKotakBaseUrl(raw) {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  return KOTAK_BASE_HOST_RE.test(clean);
}

async function forwardKotakForm(targetUrl, authHeaders, jData, cors) {
  try {
    const body = new URLSearchParams({ jData: JSON.stringify(jData) }).toString();
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body,
      signal: AbortSignal.timeout(10000),
    });
    return knJson(await safeJson(res), res.status, cors);
  } catch {
    return knJson({ error: 'Kotak Neo upstream request failed' }, 502, cors);
  }
}

async function forwardKotakGet(targetUrl, authHeaders, cors) {
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        ...authHeaders,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10000),
    });
    return knJson(await safeJson(res), res.status, cors);
  } catch {
    return knJson({ error: 'Kotak Neo upstream request failed' }, 502, cors);
  }
}

export async function handleKotakRequest(request, url, env) {
  const cors = buildKotakCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const endpoint = url.pathname.slice('/api/kotak'.length) || '/';

  if (endpoint === '/status' && request.method === 'GET') {
    return knJson(
      {
        ok: true,
        proxyLive: true,
        broker: 'kotak',
        note: 'Kotak Neo v2 uses daily TOTP + MPIN login (dynamic baseUrl). MPIN and TOTP are never persisted.',
      },
      200,
      cors,
    );
  }

  // Step 1: TOTP Login -> returns view token & view sid
  if (endpoint === '/totp-login' && request.method === 'POST') {
    const consumerKey = (request.headers.get('Authorization') || '').trim();
    if (hasBadHeaderChars(consumerKey)) {
      return knJson({ error: 'Missing or invalid Authorization consumer key header' }, 401, cors);
    }
    const parsed = await readCappedJson(request, 2048);
    if (parsed.err) return knJson({ error: parsed.err }, parsed.status, cors);
    const mobileNumber = String(parsed.data.mobileNumber || '').trim();
    const ucc = String(parsed.data.ucc || '').trim().toUpperCase();
    const totp = String(parsed.data.totp || '').trim();
    if (!mobileNumber || !ucc || !/^\d{6}$/.test(totp)) {
      return knJson({ error: 'mobileNumber, ucc, and 6-digit totp are required' }, 400, cors);
    }
    try {
      const res = await fetch(`${KOTAK_LOGIN_BASE}/login/1.0/tradeApiLogin`, {
        method: 'POST',
        headers: {
          Authorization: consumerKey,
          'neo-fin-key': KOTAK_FIN_KEY,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ mobileNumber, ucc, totp }),
        signal: AbortSignal.timeout(10000),
      });
      return knJson(await safeJson(res), res.status, cors);
    } catch {
      return knJson({ error: 'Kotak Neo TOTP login request failed' }, 502, cors);
    }
  }

  // Step 2: MPIN Validate -> returns trading token, trading sid, and dynamic baseUrl
  if (endpoint === '/mpin-validate' && request.method === 'POST') {
    const consumerKey = (request.headers.get('Authorization') || '').trim();
    const viewToken = (request.headers.get('Auth') || '').trim();
    const viewSid = (request.headers.get('Sid') || '').trim();
    if (hasBadHeaderChars(consumerKey) || hasBadHeaderChars(viewToken) || hasBadHeaderChars(viewSid, 256)) {
      return knJson({ error: 'Missing Authorization, Auth (view token), or Sid (view sid) headers' }, 401, cors);
    }
    const parsed = await readCappedJson(request, 1024);
    if (parsed.err) return knJson({ error: parsed.err }, parsed.status, cors);
    const mpin = String(parsed.data.mpin || '').trim();
    if (!/^\d{4,6}$/.test(mpin)) {
      return knJson({ error: 'Valid numeric MPIN (4-6 digits) is required' }, 400, cors);
    }
    try {
      const res = await fetch(`${KOTAK_LOGIN_BASE}/login/1.0/tradeApiValidate`, {
        method: 'POST',
        headers: {
          Authorization: consumerKey,
          'neo-fin-key': KOTAK_FIN_KEY,
          Auth: viewToken,
          sid: viewSid,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ mpin }),
        signal: AbortSignal.timeout(10000),
      });
      return knJson(await safeJson(res), res.status, cors);
    } catch {
      return knJson({ error: 'Kotak Neo MPIN validate request failed' }, 502, cors);
    }
  }

  // Authenticated trading/portfolio routes require Auth, Sid, and strictly validated X-Kotak-Base-Url
  const authToken = (request.headers.get('Auth') || '').trim();
  const sid = (request.headers.get('Sid') || '').trim();
  const rawBaseUrl = (request.headers.get('X-Kotak-Base-Url') || '').trim().replace(/\/+$/, '');
  if (hasBadHeaderChars(authToken) || hasBadHeaderChars(sid, 256) || !rawBaseUrl) {
    return knJson({ error: 'Missing Kotak Neo session headers (Auth, Sid, X-Kotak-Base-Url required)' }, 401, cors);
  }
  if (!isValidKotakBaseUrl(rawBaseUrl)) {
    return knJson({ error: 'Invalid X-Kotak-Base-Url (must match https://<dc>.kotaksecurities.com)' }, 400, cors);
  }

  const sessionHeaders = {
    Auth: authToken,
    Sid: sid,
    'neo-fin-key': KOTAK_FIN_KEY,
  };

  if (request.method === 'GET' && endpoint === '/limits') {
    const seg = url.searchParams.get('seg') || 'ALL';
    const exch = url.searchParams.get('exch') || 'ALL';
    const prod = url.searchParams.get('prod') || 'ALL';
    return forwardKotakForm(`${rawBaseUrl}/quick/user/limits`, sessionHeaders, { seg, exch, prod }, cors);
  }

  if (request.method === 'GET' && endpoint === '/holdings') {
    return forwardKotakGet(`${rawBaseUrl}/portfolio/v1/holdings`, sessionHeaders, cors);
  }

  if (request.method === 'GET' && endpoint === '/positions') {
    return forwardKotakGet(`${rawBaseUrl}/quick/user/positions`, sessionHeaders, cors);
  }

  if (request.method === 'GET' && endpoint === '/orders') {
    return forwardKotakGet(`${rawBaseUrl}/quick/user/orders`, sessionHeaders, cors);
  }

  if (request.method === 'GET' && endpoint === '/trades') {
    return forwardKotakGet(`${rawBaseUrl}/quick/user/trades`, sessionHeaders, cors);
  }

  if (request.method === 'POST' && endpoint === '/order/place') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return knJson({ error: parsed.err }, parsed.status, cors);
    const d = parsed.data;
    const qty = Number(d.qt);
    const tt = String(d.tt || '').toUpperCase();
    if (!d.ts || !d.es || !d.pc || !d.pt || !(qty > 0) || (tt !== 'B' && tt !== 'S')) {
      return knJson(
        { error: 'Invalid Kotak order payload (ts, es, pc, pt, tt B/S, positive qt required)' },
        400,
        cors,
      );
    }
    return forwardKotakForm(`${rawBaseUrl}/Orders/2.0/quick/order/rule/ms/place`, sessionHeaders, d, cors);
  }

  if (request.method === 'POST' && endpoint === '/order/modify') {
    const parsed = await readCappedJson(request, 8192);
    if (parsed.err) return knJson({ error: parsed.err }, parsed.status, cors);
    if (!parsed.data.no) {
      return knJson({ error: 'Order number (no) is required to modify order' }, 400, cors);
    }
    return forwardKotakForm(`${rawBaseUrl}/Orders/2.0/quick/order/rule/ms/modify`, sessionHeaders, parsed.data, cors);
  }

  if (request.method === 'POST' && endpoint === '/order/cancel') {
    const parsed = await readCappedJson(request, 4096);
    if (parsed.err) return knJson({ error: parsed.err }, parsed.status, cors);
    if (!parsed.data.on) {
      return knJson({ error: 'Order number (on) is required to cancel order' }, 400, cors);
    }
    return forwardKotakForm(`${rawBaseUrl}/Orders/2.0/quick/order/rule/ms/cancel`, sessionHeaders, parsed.data, cors);
  }

  return knJson({ error: 'Kotak Neo endpoint not permitted via proxy' }, 404, cors);
}
