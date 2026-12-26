// Hardened Zerodha Kite Connect v3 proxy routes for investmant-market-proxy Cloudflare Worker.
// Stateless passthrough — never caches, stores, or logs API keys, secrets, or access tokens.

import { buildUpstoxCors } from './upstoxRoutes.js';

const KITE_BASE = 'https://api.kite.trade';

export function buildKiteCors(request, env) {
  const headers = buildUpstoxCors(request, env);
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, X-Kite-Version, Accept';
  return headers;
}

function ktJson(data, status, cors) {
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

async function safeJson(res) {
  const txt = await res.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { status: 'error', message: `Upstream returned non-JSON (${res.status})` };
  }
}

export async function handleKiteRequest(request, url, env) {
  const cors = buildKiteCors(request, env);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const endpoint = url.pathname.slice('/api/kite'.length) || '/';

  if (endpoint === '/status' && request.method === 'GET') {
    return ktJson({ ok: true, proxyLive: true, broker: 'zerodha', apiVersion: '3' }, 200, cors);
  }

  try {
    if (request.method === 'POST' && endpoint === '/token') {
      const rawText = await request.text();
      if (rawText.length > 4096) return ktJson({ error: 'Payload too large' }, 413, cors);
      let body = null;
      try {
        body = JSON.parse(rawText);
      } catch {
        return ktJson({ error: 'Invalid JSON' }, 400, cors);
      }
      const apiKey = String(body?.api_key || '').trim();
      const requestToken = String(body?.request_token || '').trim();
      const apiSecret = String(body?.api_secret || '').trim();
      if (!apiKey || !requestToken || !apiSecret) {
        return ktJson({ error: 'Missing required fields for Zerodha Auth (api_key, request_token, api_secret)' }, 400, cors);
      }
      const checksum = await sha256Hex(`${apiKey}${requestToken}${apiSecret}`);
      const params = new URLSearchParams();
      params.append('api_key', apiKey);
      params.append('request_token', requestToken);
      params.append('checksum', checksum);

      const res = await fetch(`${KITE_BASE}/session/token`, {
        method: 'POST',
        headers: { 'X-Kite-Version': '3', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
        signal: AbortSignal.timeout(10000),
      });
      const data = await safeJson(res);
      if (!res.ok || data?.status === 'error') {
        return ktJson(data, !res.ok ? res.status : 400, cors);
      }
      return ktJson(data, 200, cors);
    }

    const authHeader = (request.headers.get('Authorization') || '').trim();
    if (!authHeader || !/^token\s+\S+:\S+$/i.test(authHeader)) {
      return ktJson({ error: 'Missing or invalid Kite Authorization header (expected: token api_key:access_token)' }, 401, cors);
    }
    const headers = {
      'X-Kite-Version': '3',
      Authorization: authHeader,
      Accept: 'application/json',
    };

    if (request.method === 'GET' && endpoint === '/funds') {
      const res = await fetch(`${KITE_BASE}/user/margins`, { headers, signal: AbortSignal.timeout(10000) });
      return ktJson(await safeJson(res), res.status, cors);
    }
    if (request.method === 'GET' && endpoint === '/holdings') {
      const res = await fetch(`${KITE_BASE}/portfolio/holdings`, { headers, signal: AbortSignal.timeout(10000) });
      return ktJson(await safeJson(res), res.status, cors);
    }
    if (request.method === 'GET' && endpoint === '/positions') {
      const res = await fetch(`${KITE_BASE}/portfolio/positions`, { headers, signal: AbortSignal.timeout(10000) });
      return ktJson(await safeJson(res), res.status, cors);
    }
    if (request.method === 'GET' && endpoint === '/orders') {
      const res = await fetch(`${KITE_BASE}/orders`, { headers, signal: AbortSignal.timeout(10000) });
      return ktJson(await safeJson(res), res.status, cors);
    }

    if (request.method === 'POST' && endpoint === '/order') {
      const rawText = await request.text();
      if (rawText.length > 8192) return ktJson({ error: 'Payload too large' }, 413, cors);
      let body = null;
      try {
        body = JSON.parse(rawText);
      } catch {
        return ktJson({ error: 'Invalid JSON' }, 400, cors);
      }
      const { tradingsymbol, exchange, transaction_type, order_type, quantity, product, price, trigger_price } = body || {};
      const qtyNum = Number(quantity);
      if (
        !tradingsymbol ||
        !exchange ||
        !['BUY', 'SELL'].includes(transaction_type) ||
        !['MARKET', 'LIMIT', 'SL', 'SL-M'].includes(order_type) ||
        !Number.isFinite(qtyNum) ||
        qtyNum <= 0
      ) {
        return ktJson({ error: 'Invalid Kite order parameters' }, 400, cors);
      }
      if ((order_type === 'SL' || order_type === 'SL-M') && !(Number(trigger_price) > 0)) {
        return ktJson({ error: 'trigger_price must be > 0 for SL / SL-M orders' }, 400, cors);
      }
      const params = new URLSearchParams();
      params.append('tradingsymbol', String(tradingsymbol));
      params.append('exchange', String(exchange));
      params.append('transaction_type', transaction_type);
      params.append('order_type', order_type);
      params.append('quantity', String(Math.floor(qtyNum)));
      if (product) params.append('product', String(product));
      params.append('validity', 'DAY');
      if (price != null && Number.isFinite(Number(price))) params.append('price', String(Number(price)));
      if (trigger_price != null && Number.isFinite(Number(trigger_price))) params.append('trigger_price', String(Number(trigger_price)));

      const res = await fetch(`${KITE_BASE}/orders/regular`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params,
        signal: AbortSignal.timeout(10000),
      });
      return ktJson(await safeJson(res), res.status, cors);
    }

    return ktJson({ error: 'Kite endpoint not permitted via proxy' }, 404, cors);
  } catch (err) {
    return ktJson({ error: 'Kite upstream request failed' }, 502, cors);
  }
}
