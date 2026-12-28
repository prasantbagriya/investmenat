import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleBinanceRequest, buildBinanceCors, isAllowedBinancePath } from '../cloudflare-worker/binanceRoutes.js';
import { handleGrowwRequest, buildGrowwCors } from '../cloudflare-worker/growwRoutes.js';

test('Binance Worker enforces strict CORS, blocks withdrawals/traversal, and allows account/market paths', async () => {
  const ok = buildBinanceCors(new Request('https://x.test/api/binance/api/v3/time', {
    headers: { Origin: 'https://investstment.web.app' },
  }), {});
  assert.equal(ok['Access-Control-Allow-Origin'], 'https://investstment.web.app');
  assert.match(ok['Access-Control-Allow-Headers'], /X-MBX-APIKEY/);

  const bad = buildBinanceCors(new Request('https://x.test/api/binance/api/v3/time', {
    headers: { Origin: 'https://evil.example' },
  }), {});
  assert.equal(bad['Access-Control-Allow-Origin'], undefined);

  assert.equal(isAllowedBinancePath('/api/v3/account'), true);
  assert.equal(isAllowedBinancePath('/fapi/v1/openInterest'), true);
  assert.equal(isAllowedBinancePath('/sapi/v1/capital/withdraw/apply'), false);
  assert.equal(isAllowedBinancePath('/api/v3/../sapi/v1/capital/withdraw/apply'), false);

  const blocked = await handleBinanceRequest(
    new Request('https://x.test/api/binance/sapi/v1/capital/withdraw/apply'),
    new URL('https://x.test/api/binance/sapi/v1/capital/withdraw/apply'),
    {},
  );
  assert.equal(blocked.status, 403);
});

test('Groww Worker enforces strict CORS, status, auth 401, token validation, and option-chain validation', async () => {
  const ok = buildGrowwCors(new Request('https://x.test/api/groww/status', {
    headers: { Origin: 'https://investstment.web.app' },
  }), {});
  assert.equal(ok['Access-Control-Allow-Origin'], 'https://investstment.web.app');
  assert.match(ok['Access-Control-Allow-Headers'], /X-API-VERSION/);

  const stRes = await handleGrowwRequest(
    new Request('https://x.test/api/groww/status'),
    new URL('https://x.test/api/groww/status'),
    {},
  );
  assert.equal(stRes.status, 200);
  const st = await stRes.json();
  assert.equal(st.proxyLive, true);
  assert.equal(st.apiVersion, '1.0');

  const noAuth = await handleGrowwRequest(
    new Request('https://x.test/api/groww/holdings'),
    new URL('https://x.test/api/groww/holdings'),
    {},
  );
  assert.equal(noAuth.status, 401);

  const badTotp = await handleGrowwRequest(
    new Request('https://x.test/api/groww/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: '1234567890abcdef', key_type: 'totp', totp: '12ab' }),
    }),
    new URL('https://x.test/api/groww/token'),
    {},
  );
  assert.equal(badTotp.status, 400);

  const missingSecret = await handleGrowwRequest(
    new Request('https://x.test/api/groww/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: '1234567890abcdef', key_type: 'approval' }),
    }),
    new URL('https://x.test/api/groww/token'),
    {},
  );
  assert.equal(missingSecret.status, 400);

  const badEx = await handleGrowwRequest(
    new Request('https://x.test/api/groww/option-chain/BADEX/NIFTY', {
      headers: { Authorization: 'Bearer dummy_access_token_1234567890' },
    }),
    new URL('https://x.test/api/groww/option-chain/BADEX/NIFTY'),
    {},
  );
  assert.equal(badEx.status, 400);
});

test('worker.js generalized vault covers all brokers with checkVaultAuth per-UID isolation and strips forbidden fields', () => {
  const src = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(src, /if \(path\.startsWith\('\/api\/broker\/vault\/'\)\) \{\s*const auth = await checkVaultAuth\(request, env\);/);
  assert.match(src, /DELETE FROM user_broker_tokens WHERE uid = \? AND broker = \?/);
  for (const b of ['upstox', 'angel', 'dhan', 'zerodha', 'binance', 'groww']) {
    assert.match(src, new RegExp(`'${b}'`));
  }
  assert.match(src, /ALLOWED_FIELDS/);
  const gw = fs.readFileSync('cloudflare-worker/growwRoutes.js', 'utf8');
  assert.match(gw, /\/v1\/margins\/detail\/user/);
  const gwClient = fs.readFileSync('src/services/growwApi.ts', 'utf8');
  assert.match(gwClient, /errorMessage\?\.message/);
  const bm = fs.readFileSync('src/components/BrokerManager.tsx', 'utf8');
  assert.match(bm, /growwApi/);
  assert.match(bm, /saveBrokerVault\('dhan'/);
  assert.match(bm, /saveBrokerVault\('binance'/);
  assert.match(bm, /saveBrokerVault\('zerodha'/);
  assert.match(bm, /saveBrokerVault\('groww'/);
});
