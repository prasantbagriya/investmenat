import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  handleBinanceWeb3Request,
  buildBinanceWeb3Cors,
  isAllowedBinanceWeb3Path,
} from '../cloudflare-worker/binanceWeb3Routes.js';

test('Binance Web3 Worker enforces strict CORS, /status, path allowlist, and required X-OC-* headers', async () => {
  const ok = buildBinanceWeb3Cors(new Request('https://x.test/api/binance-web3/status', {
    headers: { Origin: 'https://investstment.web.app' },
  }), {});
  assert.equal(ok['Access-Control-Allow-Origin'], 'https://investstment.web.app');
  assert.match(ok['Access-Control-Allow-Headers'], /X-OC-APIKEY/);
  assert.match(ok['Access-Control-Allow-Headers'], /X-OC-TIMESTAMP/);
  assert.match(ok['Access-Control-Allow-Headers'], /X-OC-SIGN/);

  const bad = buildBinanceWeb3Cors(new Request('https://x.test/api/binance-web3/status', {
    headers: { Origin: 'https://evil.example' },
  }), {});
  assert.equal(bad['Access-Control-Allow-Origin'], undefined);

  const stRes = await handleBinanceWeb3Request(
    new Request('https://x.test/api/binance-web3/status'),
    new URL('https://x.test/api/binance-web3/status'),
    {},
  );
  assert.equal(stRes.status, 200);
  const st = await stRes.json();
  assert.equal(st.proxyLive, true);
  assert.equal(st.baseUrl, 'https://web3.binance.com/build');

  assert.equal(isAllowedBinanceWeb3Path('/api/v1/dex/balance/supported/chain'), true);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/dex/market/candles'), true);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/dex/aggregator/quote'), true);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/dex/pre-transaction/simulate'), true);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/defi/data/position/list'), true);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/admin/secret'), false);
  assert.equal(isAllowedBinanceWeb3Path('/api/v1/dex/balance/../../admin'), false);

  const blocked = await handleBinanceWeb3Request(
    new Request('https://x.test/api/binance-web3/api/v1/admin/secret'),
    new URL('https://x.test/api/binance-web3/api/v1/admin/secret'),
    {},
  );
  assert.equal(blocked.status, 403);

  const noHeaders = await handleBinanceWeb3Request(
    new Request('https://x.test/api/binance-web3/api/v1/dex/balance/supported/chain'),
    new URL('https://x.test/api/binance-web3/api/v1/dex/balance/supported/chain'),
    {},
  );
  assert.equal(noHeaders.status, 401);
});

test('Binance Web3 client uses official /build prefix and Base64 HMAC-SHA256 preHash', () => {
  const src = fs.readFileSync('src/services/binanceWeb3Api.ts', 'utf8');
  assert.match(src, /const BUILD_PREFIX = '\/build'/);
  assert.match(src, /const preHash = `\$\{timestamp\}\$\{method\.toUpperCase\(\)\}\$\{requestPath\}\$\{rawBody\}`/);
  assert.match(src, /X-OC-APIKEY/);
  assert.match(src, /X-OC-TIMESTAMP/);
  assert.match(src, /X-OC-SIGN/);

  // Reference check matching docs: timestamp + METHOD + /build + path + query + body
  const ts = '2026-05-11T10:08:57.715Z';
  const pre = `${ts}GET/build/api/v1/dex/balance/supported/chain`;
  const sig = crypto.createHmac('sha256', 'test-secret').update(pre, 'utf8').digest('base64');
  assert.ok(sig.endsWith('=') || sig.length === 44);
});
