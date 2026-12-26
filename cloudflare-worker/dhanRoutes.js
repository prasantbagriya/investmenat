// Hardened DhanHQ v2 proxy routes for investmant-market-proxy Cloudflare Worker.
// Stateless passthrough — never caches, stores, or logs access tokens or client IDs.

import { buildUpstoxCors } from './upstoxRoutes.js';

const DHAN_BASE = 'https://api.dhan.co';

export function buildDhanCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, access-token, client-id, Accept';
  return headers;
}

function dhJson(data, status, cors) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...cors,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { error: `Upstream returned non-JSON (${res.status})` };
  }
}

export async function handleDhanRequest(request, url, env) {
  const cors = buildDhanCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const endpoint = url.pathname.slice('/api/dhan'.length) || '/';

  if (endpoint === '/status' && request.method === 'GET') {
    return dhJson({ ok: true, proxyLive: true, broker: 'dhan' }, 200, cors);
  }

  const token = (request.headers.get('access-token') || '').trim();
  const clientId = (request.headers.get('client-id') || '').trim();
  if (!token || !clientId) {
    return dhJson({ error: 'Missing Dhan credentials (access-token and client-id headers required)' }, 401, cors);
  }
  if (token.length > 2048 || clientId.length > 64 || /[\r\n]/.test(token) || /[\r\n]/.test(clientId)) {
    return dhJson({ error: 'Invalid Dhan credential header format' }, 400, cors);
  }

  const headers = {
    'access-token': token,
    'client-id': clientId,
    Accept: 'application/json',
  };

  try {
    if (request.method === 'GET' && endpoint === '/funds') {
      const res = await fetch(`${DHAN_BASE}/fundlimit`, { headers, signal: AbortSignal.timeout(10000) });
      return dhJson(await safeJson(res), res.status, cors);
    }

    if (request.method === 'GET' && endpoint === '/holdings') {
      const res = await fetch(`${DHAN_BASE}/holdings`, { headers, signal: AbortSignal.timeout(10000) });
      return dhJson(await safeJson(res), res.status, cors);
    }

    if (request.method === 'GET' && endpoint === '/positions') {
      const res = await fetch(`${DHAN_BASE}/positions`, { headers, signal: AbortSignal.timeout(10000) });
      return dhJson(await safeJson(res), res.status, cors);
    }

    if (request.method === 'GET' && endpoint === '/orders') {
      const res = await fetch(`${DHAN_BASE}/orders`, { headers, signal: AbortSignal.timeout(10000) });
      return dhJson(await safeJson(res), res.status, cors);
    }

    if (request.method === 'POST' && endpoint === '/order') {
      const rawText = await request.text();
      if (rawText.length > 8192) return dhJson({ error: 'Payload too large' }, 413, cors);
      let body = null;
      try {
        body = JSON.parse(rawText);
      } catch {
        return dhJson({ error: 'Invalid JSON' }, 400, cors);
      }
      if (!body || !body.securityId || !body.transactionType || !(Number(body.quantity) > 0)) {
        return dhJson({ error: 'Invalid Dhan order payload (securityId, transactionType, positive quantity required)' }, 400, cors);
      }
      const res = await fetch(`${DHAN_BASE}/orders`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      return dhJson(await safeJson(res), res.status, cors);
    }

    return dhJson({ error: 'Dhan endpoint not permitted via proxy' }, 404, cors);
  } catch (err) {
    return dhJson({ error: 'Dhan upstream request failed' }, 502, cors);
  }
}
