import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpstoxCors,
  isAllowedRedirectUri,
  isValidInstrumentKey,
  handleUpstoxRequest,
} from '../cloudflare-worker/upstoxRoutes.js';

test('Upstox Worker CORS allows investstment.web.app and blocks unknown origins', () => {
  const okReq = new Request('https://x.workers.dev/api/upstox/profile', {
    headers: { Origin: 'https://investstment.web.app' },
  });
  const badReq = new Request('https://x.workers.dev/api/upstox/profile', {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(buildUpstoxCors(okReq, {})['Access-Control-Allow-Origin'], 'https://investstment.web.app');
  assert.equal(buildUpstoxCors(badReq, {})['Access-Control-Allow-Origin'], undefined);
});

test('Upstox redirect_uri and instrument key validators block unsafe values', () => {
  assert.equal(isAllowedRedirectUri('https://investstment.web.app/brokers'), true);
  assert.equal(isAllowedRedirectUri('http://localhost:3000/brokers'), true);
  assert.equal(isAllowedRedirectUri('http://evil.com/brokers'), false);
  assert.equal(isAllowedRedirectUri('javascript:alert(1)'), false);
  assert.equal(isValidInstrumentKey('NSE_EQ|INE040A01034'), true);
  assert.equal(isValidInstrumentKey('../secret'), false);
  assert.equal(isValidInstrumentKey('NSE_EQ|INE001\r\nX-Inject: 1'), false);
});

test('Upstox Worker enforces auth, validates token body, and blocks fundamentals path traversal', async () => {
  const rUnauth = await handleUpstoxRequest(
    new Request('https://x.workers.dev/api/upstox/profile'),
    new URL('https://x.workers.dev/api/upstox/profile'),
    {},
  );
  assert.equal(rUnauth.status, 401);

  const rMissing = await handleUpstoxRequest(
    new Request('https://x.workers.dev/api/upstox/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'abc' }),
    }),
    new URL('https://x.workers.dev/api/upstox/token'),
    {},
  );
  assert.equal(rMissing.status, 400);

  const rBadRedir = await handleUpstoxRequest(
    new Request('https://x.workers.dev/api/upstox/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'a', client_id: 'b', client_secret: 'c', redirect_uri: 'http://evil.com/cb' }),
    }),
    new URL('https://x.workers.dev/api/upstox/token'),
    {},
  );
  assert.equal(rBadRedir.status, 400);

  const rTrav = await handleUpstoxRequest(
    new Request('https://x.workers.dev/api/upstox/fundamentals/evil-endpoint', {
      headers: { Authorization: 'Bearer tok123' },
    }),
    new URL('https://x.workers.dev/api/upstox/fundamentals/evil-endpoint'),
    {},
  );
  assert.equal(rTrav.status, 400);
});
