import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

async function waitForServer(url, timeoutMs = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (r.status > 0) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

test('MT5 Hub enforces admin token, strict CORS, and refuses cross-account leaks', async () => {
  const port = await getFreePort();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'im-mt5-test-'));
  const adminToken = 'test-admin-token-' + Date.now();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['mt5_multi_bridge/server.mjs'], {
    env: {
      ...process.env,
      MT5_HUB_HOST: '127.0.0.1',
      MT5_HUB_PORT: String(port),
      MT5_HUB_DATA_DIR: tmpDir,
      MT5_HUB_ADMIN_TOKEN: adminToken,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitForServer(`${baseUrl}/api/mt5-hub/accounts`);

    // 1. Unauthenticated read blocked
    const rNoAuth = await fetch(`${baseUrl}/api/mt5-hub/accounts`);
    assert.equal(rNoAuth.status, 401);

    // 2. Wrong token blocked
    const rBadAuth = await fetch(`${baseUrl}/api/mt5-hub/accounts`, {
      headers: { 'X-MT5-Admin-Token': 'wrong-token' },
    });
    assert.equal(rBadAuth.status, 401);

    // 3. Valid token succeeds and default account starts READ-ONLY + AUTO=OFF
    const rOk = await fetch(`${baseUrl}/api/mt5-hub/accounts`, {
      headers: { 'X-MT5-Admin-Token': adminToken },
    });
    assert.equal(rOk.status, 200);
    const json = await rOk.json();
    assert.equal(json.ok, true);
    assert.ok(Array.isArray(json.accounts) && json.accounts.length >= 1);
    assert.equal(json.accounts[0].allowLiveOrders, false);
    assert.equal(json.accounts[0].autoTrade, false);

    // 4. Unauthorized CORS origin rejected without wildcard ACAO
    const rCors = await fetch(`${baseUrl}/api/mt5-hub/accounts`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(rCors.headers.get('access-control-allow-origin'), null);

    // 5. Unknown accountId on /api/mt5/history does not fall back to another account
    const rHist = await fetch(`${baseUrl}/api/mt5/history?symbol=EURUSD&tf=1H&accountId=nonexistent_acc`, {
      headers: { 'X-MT5-Admin-Token': adminToken },
    });
    assert.equal(rHist.status, 200);
    const hJson = await rHist.json();
    assert.equal(hJson.accountId, null);
    assert.deepEqual(hJson.bars, []);

    // 6. Unauthenticated order blocked
    const rOrder = await fetch(`${baseUrl}/api/mt5-hub/order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accountId: 'default_demo', kind: 'OPEN_MARKET' }),
    });
    assert.equal(rOrder.status, 401);

    // 7. Unauthenticated kill-all blocked
    const rKill = await fetch(`${baseUrl}/api/mt5-hub/kill-all`, { method: 'POST' });
    assert.equal(rKill.status, 401);
  } finally {
    child.kill();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Express server enforces auth, validates parameters, and sets security headers', async () => {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      NODE_ENV: 'production',
      GEMINI_API_KEY: '',
      VITE_GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    await waitForServer(`${baseUrl}/api/health`);

    const rHealth = await fetch(`${baseUrl}/api/health`);
    assert.equal(rHealth.status, 200);
    assert.equal(rHealth.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rHealth.headers.get('x-frame-options'), 'SAMEORIGIN');

    // No raw key exfiltration
    const rSa = await fetch(`${baseUrl}/api/get-sa-credentials`);
    assert.ok([401, 403, 503].includes(rSa.status), `expected 401/403/503 on /api/get-sa-credentials, got ${rSa.status}`);
    const saText = await rSa.text();
    assert.equal(saText.includes('PRIVATE KEY'), false);

    // Sensitive routes reject unauthenticated requests in production
    for (const [route, body] of [
      ['/api/sync-sqlite', { path: 'transactions/1', action: 'set', data: { userId: 'attacker' } }],
      ['/api/get-google-service-token', { scopes: [] }],
      ['/api/parse-sms-ai', { text: 'Rs 100 debited' }],
      ['/api/parse-csv-ai', { csvText: 'date,amount' }],
      ['/api/chat', { message: 'hello' }],
      ['/api/parse-receipt', { base64Image: 'AAAA' }],
      ['/api/parse-subscriptions', { emailSnippets: 'Netflix 649' }],
    ]) {
      const r = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.ok([401, 403, 503].includes(r.status), `expected 401/403/503 on ${route}, got ${r.status}`);
    }

    // MF NAV rejects non-numeric scheme code (path traversal guard)
    const rMf = await fetch(`${baseUrl}/api/mf-nav?code=../../etc/passwd`);
    assert.equal(rMf.status, 400);

    // Stock price rejects malformed symbol
    const rStock = await fetch(`${baseUrl}/api/stock-price?symbol=BAD%20SYMBOL%2F..`);
    assert.equal(rStock.status, 400);

    // CORS rejects untrusted origin
    const rCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(rCors.headers.get('access-control-allow-origin'), null);
  } finally {
    child.kill();
  }
});
