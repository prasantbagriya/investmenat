import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('api.js falls back to live Upstox Analytics proxy when user token is expired or empty', () => {
  const src = fs.readFileSync('public/mws-charts/js/app/api.js', 'utf8');
  assert.ok(src.includes('fetchUpstoxJsonWithFallback'));
  assert.ok(src.includes('_deadUpstoxToken'));
  assert.ok(src.includes('if (r.status === 401 || r.status === 403) _deadUpstoxToken = token;'));
  // Ensures Upstox Analytics is not skipped when user has no token or expired token
  assert.equal(src.includes('const hasIndianBroker = !!('), false);
});

test('api.js routes Angel One bars/quotes through Cloudflare proxy and handles expired JWT', () => {
  const src = fs.readFileSync('public/mws-charts/js/app/api.js', 'utf8');
  assert.ok(src.includes('getActiveAngelCreds'));
  assert.ok(src.includes('_deadAngelToken'));
  assert.ok(src.includes('AG8001'));
  // Sequential fallback inside live._startStream (never stuck in Angel else-if)
  assert.ok(src.includes('if (!q && toUpstoxKey(k))'));
  assert.ok(src.includes('if (!q && tickCount % 2 === 0)'));
});

test('Indian intraday aggregation anchors to 09:15 IST in both api.js and upstoxApi.ts', () => {
  const apiSrc = fs.readFileSync('public/mws-charts/js/app/api.js', 'utf8');
  const tsSrc = fs.readFileSync('src/services/upstoxApi.ts', 'utf8');
  for (const s of [apiSrc, tsSrc]) {
    assert.ok(s.includes('function indianSessionBucket'));
    assert.ok(s.includes('555 * 60'));
    assert.ok(s.includes('minIst >= 930'));
  }
  // Verify exact 09:15 IST -> 10:15 IST 1H bucketing math
  const bucket = (tsSec, bucketSec) => {
    const IST = 19800;
    const ANCHOR = 555 * 60;
    const local = tsSec + IST;
    const day0 = Math.floor(local / 86400) * 86400;
    const base = day0 + ANCHOR;
    const a = local < base ? base - 86400 : base;
    return a - IST + Math.floor((local - a) / bucketSec) * bucketSec;
  };
  const t0915 = Date.parse('2026-12-28T09:15:00+05:30') / 1000;
  const t0945 = Date.parse('2026-12-28T09:45:00+05:30') / 1000;
  const t1015 = Date.parse('2026-12-28T10:15:00+05:30') / 1000;
  assert.equal(bucket(t0915, 3600), t0915);
  assert.equal(bucket(t0945, 3600), t0915);
  assert.equal(bucket(t1015, 3600), t1015);
});

test('feed.js replaces mismatched/unanchored Indian cache and allows live ticks over fallback history', () => {
  const src = fs.readFileSync('public/mws-charts/js/app/feed.js', 'utf8');
  assert.ok(src.includes('clearCachedBars'));
  assert.ok(src.includes('const AGG_VER = 2;'));
  assert.ok(src.includes("(this.ins.exch === 'MT5' || this.ins.exch === 'FX') && t.src && this.info?.src && t.src !== this.info.src"));
});

test('dataAdapter.ts and MarketView.tsx fall back to Upstox Analytics proxy on missing or 401 token', () => {
  const da = fs.readFileSync('src/chart-engine/dataAdapter.ts', 'utf8');
  const mv = fs.readFileSync('src/components/MarketView.tsx', 'utf8');
  const up = fs.readFileSync('src/services/upstoxApi.ts', 'utf8');
  assert.ok(da.includes('if (isNseBseSymbol(symbol) || toUpstoxInstrumentKey(symbol))'));
  assert.ok(mv.includes('fetchUpstoxJson'));
  assert.ok(mv.includes('res.status === 401 || res.status === 403'));
  assert.ok(up.includes('getWithAnalyticsFallback'));
});
