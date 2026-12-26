import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleKotakRequest, isValidKotakBaseUrl } from '../cloudflare-worker/kotakRoutes.js';

const env = { ALLOWED_ORIGINS: 'https://investstment.web.app' };

test('Kotak Neo Worker enforces strict CORS, /status, and 401 auth', async () => {
  const pre = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/holdings', {
      method: 'OPTIONS',
      headers: { Origin: 'https://investstment.web.app' },
    }),
    new URL('https://proxy.example/api/kotak/holdings'),
    env,
  );
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), 'https://investstment.web.app');

  const badPre = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/status', {
      method: 'GET',
      headers: { Origin: 'https://evil.example' },
    }),
    new URL('https://proxy.example/api/kotak/status'),
    env,
  );
  assert.notEqual(badPre.headers.get('Access-Control-Allow-Origin'), 'https://evil.example');

  const statusRes = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/status'),
    new URL('https://proxy.example/api/kotak/status'),
    env,
  );
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.proxyLive, true);
  assert.equal(statusJson.broker, 'kotak');

  const unauthRes = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/holdings'),
    new URL('https://proxy.example/api/kotak/holdings'),
    env,
  );
  assert.equal(unauthRes.status, 401);
});

test('Kotak Neo Worker blocks SSRF via X-Kotak-Base-Url and validates orders', async () => {
  assert.equal(isValidKotakBaseUrl('https://e21.kotaksecurities.com'), true);
  assert.equal(isValidKotakBaseUrl('https://e43.kotaksecurities.com/'), true);
  assert.equal(isValidKotakBaseUrl('http://e21.kotaksecurities.com'), false);
  assert.equal(isValidKotakBaseUrl('https://e21.kotaksecurities.com.evil.com'), false);
  assert.equal(isValidKotakBaseUrl('https://127.0.0.1:8080'), false);
  assert.equal(isValidKotakBaseUrl('https://e21.kotaksecurities.com/admin'), false);

  const ssrfRes = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/holdings', {
      headers: {
        Auth: 'tok',
        Sid: 'sid',
        'X-Kotak-Base-Url': 'https://evil.example',
      },
    }),
    new URL('https://proxy.example/api/kotak/holdings'),
    env,
  );
  assert.equal(ssrfRes.status, 400);

  const badOrder = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/order/place', {
      method: 'POST',
      headers: {
        Auth: 'tok',
        Sid: 'sid',
        'X-Kotak-Base-Url': 'https://e21.kotaksecurities.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ts: 'RELIANCE-EQ', qt: 0, tt: 'B', es: 'nse_cm', pc: 'CNC', pt: 'MKT' }),
    }),
    new URL('https://proxy.example/api/kotak/order/place'),
    env,
  );
  assert.equal(badOrder.status, 400);

  const badTotp = await handleKotakRequest(
    new Request('https://proxy.example/api/kotak/totp-login', {
      method: 'POST',
      headers: { Authorization: 'ck', 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobileNumber: '+919999999999', ucc: 'ABC12', totp: '12' }),
    }),
    new URL('https://proxy.example/api/kotak/totp-login'),
    env,
  );
  assert.equal(badTotp.status, 400);
});

test('AutoDemo vault supports kotak and strips forbidden MPIN/TOTP fields', () => {
  const src = fs.readFileSync(new URL('../cloudflare-autodemo/worker.js', import.meta.url), 'utf8');
  assert.match(src, /ALLOWED_VAULT_BROKERS\s*=\s*new Set\([^)]*'kotak'/);
  const kotakLine = src.match(/kotak:\s*\[[^\]]+\]/)?.[0] || '';
  assert.ok(kotakLine.includes("'consumerKey'"));
  assert.ok(kotakLine.includes("'tradingToken'"));
  assert.ok(kotakLine.includes("'tradingSid'"));
  assert.ok(kotakLine.includes("'baseUrl'"));
  assert.ok(!kotakLine.includes('mpin'));
  assert.ok(!kotakLine.includes('totp'));
  assert.ok(!kotakLine.includes('password'));
});
