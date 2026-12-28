import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleAngelRequest, buildAngelCors } from '../cloudflare-worker/angelRoutes.js';

test('Angel One Worker CORS allows investstment.web.app and blocks unknown origins', () => {
  const ok = buildAngelCors(new Request('https://x.test/api/angel/status', {
    headers: { Origin: 'https://investstment.web.app' },
  }), {});
  assert.equal(ok['Access-Control-Allow-Origin'], 'https://investstment.web.app');
  assert.match(ok['Access-Control-Allow-Headers'], /X-PrivateKey/);

  const bad = buildAngelCors(new Request('https://x.test/api/angel/status', {
    headers: { Origin: 'https://evil.example' },
  }), {});
  assert.equal(bad['Access-Control-Allow-Origin'], undefined);
});

test('Angel One Worker /status returns proxyLive and /search returns 501', async () => {
  const stRes = await handleAngelRequest(
    new Request('https://x.test/api/angel/status'),
    new URL('https://x.test/api/angel/status'),
    {},
  );
  assert.equal(stRes.status, 200);
  const st = await stRes.json();
  assert.equal(st.proxyLive, true);
  assert.equal(st.websocketSupported, false);

  const sRes = await handleAngelRequest(
    new Request('https://x.test/api/angel/search?q=RELIANCE'),
    new URL('https://x.test/api/angel/search?q=RELIANCE'),
    {},
  );
  assert.equal(sRes.status, 501);
});

test('Angel One Worker enforces auth headers on account routes and validates login body', async () => {
  const fundsRes = await handleAngelRequest(
    new Request('https://x.test/api/angel/funds'),
    new URL('https://x.test/api/angel/funds'),
    {},
  );
  assert.equal(fundsRes.status, 401);

  const badTotpRes = await handleAngelRequest(
    new Request('https://x.test/api/angel/login', {
      method: 'POST',
      body: JSON.stringify({ clientcode: 'A1', password: '1234', totp: 'abc', api_key: 'testkey1' }),
      headers: { 'Content-Type': 'application/json' },
    }),
    new URL('https://x.test/api/angel/login'),
    {},
  );
  assert.equal(badTotpRes.status, 400);
});

test('worker.js protects /api/broker/angel-token per-UID and never stores MPIN or fake console logs', () => {
  const workerSrc = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(workerSrc, /if \(path === '\/api\/broker\/angel-token'\) \{\s*const auth = await checkVaultAuth\(request, env\);/);
  assert.match(workerSrc, /DELETE FROM user_broker_tokens WHERE uid = \? AND broker = 'angel'/);
  assert.match(workerSrc, /DELETE FROM broker_tokens WHERE broker = 'angel'/);

  const bmSrc = fs.readFileSync('src/components/BrokerManager.tsx', 'utf8');
  assert.doesNotMatch(bmSrc, /localStorage\.setItem\('angel_pin'/);
  assert.doesNotMatch(bmSrc, /Live prices are now syncing/);
  assert.doesNotMatch(bmSrc, /SMARTAPI TICK CONSOLE/);
});
