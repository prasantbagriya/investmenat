import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('worker.js protects /api/broker/upstox-token with checkVaultAuth, per-UID isolation, and AES-256-GCM encryption', () => {
  const src = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(src, /if \(path === '\/api\/broker\/upstox-token'\) \{\s*const auth = await checkVaultAuth\(request, env\);/);
  assert.match(src, /name: 'AES-GCM'/);
  assert.match(src, /crypto\.getRandomValues\(new Uint8Array\(12\)\)/);
  assert.match(src, /DELETE FROM user_broker_tokens WHERE uid = \? AND broker = 'upstox'/);
  assert.match(src, /DELETE FROM broker_tokens WHERE broker = 'upstox'/);
  const schema = fs.readFileSync('cloudflare-autodemo/schema.sql', 'utf8');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS broker_tokens/);
  assert.match(schema, /CREATE TABLE IF NOT EXISTS user_broker_tokens/);
});

test('Upstox frontend persists and restores token, apiKey, and apiSecret via /api/broker/vault/upstox', () => {
  const bm = fs.readFileSync('src/components/BrokerManager.tsx', 'utf8');
  assert.match(bm, /\/api\/broker\/vault\/upstox/);
  assert.match(bm, /if \(apiKey\) payload\.apiKey = apiKey;/);
  assert.match(bm, /if \(apiSecret\) payload\.apiSecret = apiSecret;/);
  assert.match(bm, /await syncUpstoxVault\(\{ apiKey: cleanKey, apiSecret: cleanSecret \}\)/);
  assert.doesNotMatch(bm, /localStorage\.setItem\('upstox_api_secret'/);

  const sync = fs.readFileSync('src/utils/brokerVaultSync.ts', 'utf8');
  assert.match(sync, /if \(d\.apiKey && !localStorage\.getItem\('upstox_api_key'\)\)/);
  assert.match(sync, /sessionStorage\.setItem\('upstox_api_secret'/);
  assert.doesNotMatch(sync, /localStorage\.setItem\('upstox_api_secret'/);
});
