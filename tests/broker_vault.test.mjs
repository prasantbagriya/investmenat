import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('worker.js protects /api/broker/upstox-token with checkAdminAuth and AES-256-GCM encryption', () => {
  const src = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(src, /if \(path === '\/api\/broker\/upstox-token'\) \{\s*const auth = await checkAdminAuth\(request, env\);/);
  assert.match(src, /name: 'AES-GCM'/);
  assert.match(src, /crypto\.getRandomValues\(new Uint8Array\(12\)\)/);
  assert.match(src, /DELETE FROM broker_tokens WHERE broker = 'upstox'/);
  const schema = fs.readFileSync('cloudflare-autodemo/schema.sql', 'utf8');
  assert.match(schema, /CREATE TABLE IF NOT EXISTS broker_tokens/);
});
