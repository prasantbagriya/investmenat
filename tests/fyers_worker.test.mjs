import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleFyersRequest } from '../cloudflare-worker/fyersRoutes.js';

const env = { ALLOWED_ORIGINS: 'https://investstment.web.app' };
const validAuth = 'ABCD12345-100:eyJhbGciOiJIUzI1NiJ9.payload.sig';

test('FYERS Worker enforces strict CORS, /status, 401, and auth format', async () => {
  const pre = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/holdings', {
      method: 'OPTIONS',
      headers: { Origin: 'https://investstment.web.app' },
    }),
    new URL('https://proxy.example/api/fyers/holdings'),
    env,
  );
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), 'https://investstment.web.app');
  assert.match(pre.headers.get('Access-Control-Allow-Methods') || '', /PATCH/);
  assert.match(pre.headers.get('Access-Control-Allow-Methods') || '', /DELETE/);

  const badOrigin = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/status', {
      headers: { Origin: 'https://evil.example' },
    }),
    new URL('https://proxy.example/api/fyers/status'),
    env,
  );
  assert.notEqual(badOrigin.headers.get('Access-Control-Allow-Origin'), 'https://evil.example');

  const st = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/status'),
    new URL('https://proxy.example/api/fyers/status'),
    env,
  );
  assert.equal(st.status, 200);
  const sj = await st.json();
  assert.equal(sj.proxyLive, true);
  assert.equal(sj.broker, 'fyers');

  const unauth = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/funds'),
    new URL('https://proxy.example/api/fyers/funds'),
    env,
  );
  assert.equal(unauth.status, 401);

  const badFmt = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/funds', {
      headers: { Authorization: 'missing-colon-token' },
    }),
    new URL('https://proxy.example/api/fyers/funds'),
    env,
  );
  assert.equal(badFmt.status, 400);
});

test('FYERS Worker validates auth, orders, multi-order limit, and market data params', async () => {
  const badAuthCode = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/validate-authcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: 'A' }),
    }),
    new URL('https://proxy.example/api/fyers/validate-authcode'),
    env,
  );
  assert.equal(badAuthCode.status, 400);

  const badRefresh = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/validate-refresh-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: 'A', secret_id: 'S', refresh_token: 'R', pin: '12' }),
    }),
    new URL('https://proxy.example/api/fyers/validate-refresh-token'),
    env,
  );
  assert.equal(badRefresh.status, 400);

  const badOrder = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/order', {
      method: 'POST',
      headers: { Authorization: validAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'NSE:SBIN-EQ', qty: 0, side: 1 }),
    }),
    new URL('https://proxy.example/api/fyers/order'),
    env,
  );
  assert.equal(badOrder.status, 400);

  const bigBasket = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/multi-order', {
      method: 'POST',
      headers: { Authorization: validAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify(Array(11).fill({ symbol: 'NSE:SBIN-EQ', qty: 1, side: 1 })),
    }),
    new URL('https://proxy.example/api/fyers/multi-order'),
    env,
  );
  assert.equal(bigBasket.status, 400);

  const badHist = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/data/history?symbol=NSE:SBIN-EQ', {
      headers: { Authorization: validAuth },
    }),
    new URL('https://proxy.example/api/fyers/data/history?symbol=NSE:SBIN-EQ'),
    env,
  );
  assert.equal(badHist.status, 400);

  const badOc = await handleFyersRequest(
    new Request('https://proxy.example/api/fyers/data/option-chain', {
      headers: { Authorization: validAuth },
    }),
    new URL('https://proxy.example/api/fyers/data/option-chain'),
    env,
  );
  assert.equal(badOc.status, 400);
});

test('AutoDemo vault supports fyers and strips forbidden PIN/TOTP/password fields', () => {
  const src = fs.readFileSync(new URL('../cloudflare-autodemo/worker.js', import.meta.url), 'utf8');
  assert.match(src, /ALLOWED_VAULT_BROKERS\s*=\s*new Set\([^)]*'fyers'/);
  const fyersLine = src.match(/fyers:\s*\[[^\]]+\]/)?.[0] || '';
  assert.ok(fyersLine.includes("'appId'"));
  assert.ok(fyersLine.includes("'secretId'"));
  assert.ok(fyersLine.includes("'accessToken'"));
  assert.ok(fyersLine.includes("'refreshToken'"));
  assert.ok(!fyersLine.includes('pin'));
  assert.ok(!fyersLine.includes('totp'));
  assert.ok(!fyersLine.includes('password'));
});
