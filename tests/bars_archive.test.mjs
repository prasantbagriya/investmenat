import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeArchiveKey,
  normalizeArchiveTf,
  archiveObjectPath,
  compactBars,
  mergeCompactBars,
  archiveBarsToR2,
  handleBarsArchiveRequest,
} from '../cloudflare-worker/barsArchiveRoutes.js';

function makeMockR2() {
  const store = new Map();
  return {
    store,
    putCount: 0,
    getCount: 0,
    async head(key) {
      const e = store.get(key);
      if (!e) return null;
      return {
        key,
        size: e.size,
        customMetadata: { ...e.customMetadata },
        etag: e.etag,
        uploaded: e.uploaded,
      };
    },
    async get(key) {
      this.getCount++;
      const e = store.get(key);
      if (!e) return null;
      return {
        key,
        size: e.size,
        etag: e.etag,
        customMetadata: { ...e.customMetadata },
        body: e.body,
        async json() { return JSON.parse(e.body); },
        async text() { return e.body; },
      };
    },
    async put(key, body, opts = {}) {
      this.putCount++;
      const text = typeof body === 'string' ? body : String(body);
      store.set(key, {
        body: text,
        size: Buffer.byteLength(text, 'utf8'),
        customMetadata: { ...(opts.customMetadata || {}) },
        etag: `etag-${this.putCount}`,
        uploaded: new Date().toISOString(),
      });
    },
    async list(opts = {}) {
      const prefix = opts.prefix || '';
      const objects = [];
      for (const [key, e] of store.entries()) {
        if (!key.startsWith(prefix)) continue;
        objects.push({
          key,
          size: e.size,
          etag: e.etag,
          uploaded: e.uploaded,
          ...(opts.include?.includes('customMetadata') ? { customMetadata: { ...e.customMetadata } } : {}),
        });
      }
      return { objects, truncated: false };
    },
  };
}

test('sanitizeArchiveKey rejects traversal and invalid chars', () => {
  assert.equal(sanitizeArchiveKey('EURUSD=X'), 'EURUSD=X');
  assert.equal(sanitizeArchiveKey('BTCUSDT'), 'BTCUSDT');
  assert.equal(sanitizeArchiveKey('^nsei'), '^NSEI');
  assert.equal(sanitizeArchiveKey('reliance.ns'), 'RELIANCE.NS');
  assert.equal(sanitizeArchiveKey('../secret'), null);
  assert.equal(sanitizeArchiveKey('foo/bar'), null);
  assert.equal(sanitizeArchiveKey('a\\b'), null);
  assert.equal(sanitizeArchiveKey('BAD SYMBOL'), null);
  assert.equal(sanitizeArchiveKey(''), null);
});

test('normalizeArchiveTf normalizes valid timeframes and rejects invalid', () => {
  assert.equal(normalizeArchiveTf('1h'), '1H');
  assert.equal(normalizeArchiveTf('1H'), '1H');
  assert.equal(normalizeArchiveTf('1d'), '1D');
  assert.equal(normalizeArchiveTf('D'), '1D');
  assert.equal(normalizeArchiveTf('1mo'), '1M');
  assert.equal(normalizeArchiveTf('1M'), '1M');
  assert.equal(normalizeArchiveTf('15m'), '15m');
  assert.equal(normalizeArchiveTf('invalid'), null);
  assert.equal(archiveObjectPath('EURUSD=X', '1H'), 'bars/EURUSD=X/1H.json');
});

test('compactBars and mergeCompactBars preserve older history and deduplicate', () => {
  const older = [
    { timestamp: 1700000000, open: 1.1, high: 1.2, low: 1.0, close: 1.15, volume: 10 },
    { timestamp: 1700003600, open: 1.15, high: 1.25, low: 1.1, close: 1.2, volume: 20 },
  ];
  const newer = [
    [1700003600000, 1.15, 1.26, 1.1, 1.21, 25], // ms timestamp, updates bar 1700003600
    [1700007200, 1.21, 1.3, 1.2, 1.28, 30],
    [1700010800, 0, 0, 0, 0, 0], // filtered invalid close
  ];
  const cOld = compactBars(older);
  assert.equal(cOld.length, 2);
  const merged = mergeCompactBars(cOld, newer);
  assert.equal(merged.bars.length, 3);
  assert.equal(merged.added, 1);
  assert.equal(merged.updated, 1);
  assert.equal(merged.bars[0][0], 1700000000);
  assert.equal(merged.bars[1][4], 1.21);
  assert.equal(merged.bars[2][0], 1700007200);
});

test('archiveBarsToR2 writes, throttles duplicate writes, and merges newer bars', async () => {
  const bucket = makeMockR2();
  const r1 = await archiveBarsToR2(bucket, 'EURUSD=X', '1H', [
    [1000, 1.1, 1.2, 1.0, 1.15, 5],
    [4600, 1.15, 1.2, 1.1, 1.18, 6],
  ], 'yahoo');
  assert.equal(r1.ok, true);
  assert.equal(r1.skipped, false);
  assert.equal(r1.count, 2);
  assert.equal(bucket.putCount, 1);

  // Same window within 10 minutes should skip via HEAD check (no GET, no PUT)
  const r2 = await archiveBarsToR2(bucket, 'EURUSD=X', '1H', [
    [1000, 1.1, 1.2, 1.0, 1.15, 5],
    [4600, 1.15, 1.2, 1.1, 1.18, 6],
  ], 'yahoo');
  assert.equal(r2.skipped, true);
  assert.equal(bucket.putCount, 1);
  assert.equal(bucket.getCount, 0);

  // Newer candle triggers merge & preserves older candle 1000
  const r3 = await archiveBarsToR2(bucket, 'EURUSD=X', '1H', [
    [4600, 1.15, 1.21, 1.1, 1.19, 7],
    [8200, 1.19, 1.25, 1.18, 1.22, 8],
  ], 'yahoo');
  assert.equal(r3.skipped, false);
  assert.equal(r3.count, 3);
  assert.equal(r3.added, 1);
  assert.equal(r3.oldestT, 1000);
  assert.equal(r3.newestT, 8200);
  assert.equal(bucket.putCount, 2);
});

test('handleBarsArchiveRequest serves status, read, 404, and enforces secret on sync', async () => {
  const bucket = makeMockR2();
  await archiveBarsToR2(bucket, 'GC=F', '1H', [[1000, 3500, 3510, 3490, 3505, 100]], 'yahoo');
  const env = { BARS_BUCKET: bucket, ARCHIVE_SYNC_SECRET: 'test-secret-123' };

  const statusRes = await handleBarsArchiveRequest(
    new Request('https://w.test/api/bars-archive/status'),
    new URL('https://w.test/api/bars-archive/status'),
    env
  );
  assert.equal(statusRes.status, 200);
  const statusJson = await statusRes.json();
  assert.equal(statusJson.bucket, 'investmant-market-bars');
  assert.equal(statusJson.totalObjects, 1);
  assert.equal(statusJson.totalBars, 1);
  assert.equal(statusJson.items[0].key, 'GC=F');

  const hitRes = await handleBarsArchiveRequest(
    new Request('https://w.test/api/bars-archive?key=GC=F&tf=1H'),
    new URL('https://w.test/api/bars-archive?key=GC=F&tf=1H'),
    env
  );
  assert.equal(hitRes.status, 200);
  assert.equal(hitRes.headers.get('X-R2-Archive'), 'HIT');
  const hitJson = await hitRes.json();
  assert.equal(hitJson.bars.length, 1);

  const badRes = await handleBarsArchiveRequest(
    new Request('https://w.test/api/bars-archive?key=../evil&tf=1H'),
    new URL('https://w.test/api/bars-archive?key=../evil&tf=1H'),
    env
  );
  assert.equal(badRes.status, 400);

  const missRes = await handleBarsArchiveRequest(
    new Request('https://w.test/api/bars-archive?key=EURUSD=X&tf=1H'),
    new URL('https://w.test/api/bars-archive?key=EURUSD=X&tf=1H'),
    env
  );
  assert.equal(missRes.status, 404);

  const unauthSync = await handleBarsArchiveRequest(
    new Request('https://w.test/api/bars-archive/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ symbol: 'EURUSD=X', tf: '1H' }),
    }),
    new URL('https://w.test/api/bars-archive/sync'),
    env
  );
  assert.equal(unauthSync.status, 403);
});

test('handleBarsArchiveRequest accepts 3-letter crypto symbols like BTCUSDT in sync', async () => {
  const bucket = makeMockR2();
  const env = { BARS_BUCKET: bucket };
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    assert.match(String(u), /data-api\.binance\.vision\/api\/v3\/klines/);
    assert.match(String(u), /symbol=BTCUSDT/);
    return new Response(JSON.stringify([[1700000000000, '60000', '60100', '59900', '60050', '12.5']]), { status: 200 });
  };
  try {
    const res = await handleBarsArchiveRequest(
      new Request('https://w.test/api/bars-archive/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'https://investstment.web.app' },
        body: JSON.stringify({ symbol: 'BTCUSDT', tf: '1H', source: 'binance' }),
      }),
      new URL('https://w.test/api/bars-archive/sync'),
      env
    );
    assert.equal(res.status, 200);
    const j = await res.json();
    assert.equal(j.ok, true);
    assert.equal(j.src, 'binance');
    assert.equal(j.count, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});
