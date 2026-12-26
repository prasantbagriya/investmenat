import test from 'node:test';
import assert from 'node:assert/strict';
import { handleDhanRequest } from '../cloudflare-worker/dhanRoutes.js';
import { handleKiteRequest } from '../cloudflare-worker/kiteRoutes.js';

const env = { ALLOWED_ORIGINS: 'https://investstment.web.app' };
const makeReq = (path, init = {}) =>
  new Request(`https://worker.test${path}`, {
    ...init,
    headers: { Origin: 'https://investstment.web.app', ...(init.headers || {}) },
  });

test('Dhan Worker enforces strict CORS, /status, 401 auth, and order payload validation', async () => {
  const stRes = await handleDhanRequest(makeReq('/api/dhan/status'), new URL('https://worker.test/api/dhan/status'), env);
  assert.equal(stRes.status, 200);
  assert.equal(stRes.headers.get('Access-Control-Allow-Origin'), 'https://investstment.web.app');
  const stJson = await stRes.json();
  assert.equal(stJson.proxyLive, true);

  const badOrigin = new Request('https://worker.test/api/dhan/status', { headers: { Origin: 'https://evil.example' } });
  const boRes = await handleDhanRequest(badOrigin, new URL('https://worker.test/api/dhan/status'), env);
  assert.notEqual(boRes.headers.get('Access-Control-Allow-Origin'), 'https://evil.example');

  const unauth = await handleDhanRequest(makeReq('/api/dhan/funds'), new URL('https://worker.test/api/dhan/funds'), env);
  assert.equal(unauth.status, 401);

  const badOrder = await handleDhanRequest(
    makeReq('/api/dhan/order', {
      method: 'POST',
      headers: { 'access-token': 'tok123', 'client-id': 'cid123', 'Content-Type': 'application/json' },
      body: JSON.stringify({ securityId: '1333', transactionType: 'BUY', quantity: 0 }),
    }),
    new URL('https://worker.test/api/dhan/order'),
    env,
  );
  assert.equal(badOrder.status, 400);

  const unknown = await handleDhanRequest(
    makeReq('/api/dhan/withdraw', { headers: { 'access-token': 'tok123', 'client-id': 'cid123' } }),
    new URL('https://worker.test/api/dhan/withdraw'),
    env,
  );
  assert.equal(unknown.status, 404);
});

test('Kite Worker enforces strict CORS, /status, token format, 401 auth, and SL trigger validation', async () => {
  const stRes = await handleKiteRequest(makeReq('/api/kite/status'), new URL('https://worker.test/api/kite/status'), env);
  assert.equal(stRes.status, 200);
  assert.equal(stRes.headers.get('Access-Control-Allow-Origin'), 'https://investstment.web.app');
  const stJson = await stRes.json();
  assert.equal(stJson.proxyLive, true);

  const badTok = await handleKiteRequest(
    makeReq('/api/kite/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: 'k' }),
    }),
    new URL('https://worker.test/api/kite/token'),
    env,
  );
  assert.equal(badTok.status, 400);

  const unauth = await handleKiteRequest(makeReq('/api/kite/funds'), new URL('https://worker.test/api/kite/funds'), env);
  assert.equal(unauth.status, 401);

  const badFmt = await handleKiteRequest(
    makeReq('/api/kite/funds', { headers: { Authorization: 'Bearer notkite' } }),
    new URL('https://worker.test/api/kite/funds'),
    env,
  );
  assert.equal(badFmt.status, 401);

  const badSl = await handleKiteRequest(
    makeReq('/api/kite/order', {
      method: 'POST',
      headers: { Authorization: 'token key1:tok1', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tradingsymbol: 'INFY',
        exchange: 'NSE',
        transaction_type: 'BUY',
        order_type: 'SL',
        quantity: 1,
        trigger_price: 0,
      }),
    }),
    new URL('https://worker.test/api/kite/order'),
    env,
  );
  assert.equal(badSl.status, 400);
});
