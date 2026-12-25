import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  isValidTelegramChatId,
  isSafeWebhookUrl,
  sanitizeChannels,
  resolveDynamicAlertPair,
  computeLinePriceAt,
  evaluateAlertCondition,
} from '../cloudflare-autodemo/alertsCore.js';

test('isValidTelegramChatId accepts user/channel numeric IDs and rejects invalid values', () => {
  assert.equal(isValidTelegramChatId('123456789'), true);
  assert.equal(isValidTelegramChatId('-1001234567890'), true);
  assert.equal(isValidTelegramChatId('1234'), false);
  assert.equal(isValidTelegramChatId('abc123456'), false);
  assert.equal(isValidTelegramChatId(''), false);
});

test('isSafeWebhookUrl allows public https URLs and blocks SSRF targets', () => {
  assert.equal(isSafeWebhookUrl('https://hooks.example.com/alert'), true);
  assert.equal(isSafeWebhookUrl('http://hooks.example.com/alert'), false);
  assert.equal(isSafeWebhookUrl('https://localhost/hook'), false);
  assert.equal(isSafeWebhookUrl('https://127.0.0.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeWebhookUrl('https://10.0.0.5/hook'), false);
  assert.equal(isSafeWebhookUrl('https://192.168.1.10/hook'), false);
  assert.equal(isSafeWebhookUrl('https://172.16.0.1/hook'), false);
  assert.equal(isSafeWebhookUrl('https://[::1]/hook'), false);
  assert.equal(isSafeWebhookUrl('https://user:pass@hooks.example.com/hook'), false);
  assert.equal(isSafeWebhookUrl('https://hooks.example.com:8443/hook'), false);
});

test('sanitizeChannels always includes app and filters unknown channels', () => {
  assert.deepEqual(sanitizeChannels(['telegram', 'evil', 'webhook', 'telegram']), ['app', 'telegram', 'webhook']);
});

test('resolveDynamicAlertPair resolves Indian, FX, Crypto and blocks invalid keys', () => {
  assert.equal(resolveDynamicAlertPair('NSE:99926000', {})?.yahoo, '^NSEI');
  assert.equal(resolveDynamicAlertPair('NSE:RELIANCE', {})?.yahoo, 'RELIANCE.NS');
  assert.equal(resolveDynamicAlertPair('MT5:EURUSD', {})?.yahoo, 'EURUSD=X');
  assert.equal(resolveDynamicAlertPair('BINANCE:BTCUSDT', {})?.binance, 'BTCUSDT');
  assert.equal(resolveDynamicAlertPair('NSE:../../etc', {}), null);
  assert.equal(resolveDynamicAlertPair('PORTFOLIO', {}), null);
});

test('evaluateAlertCondition handles price cross without false first-eval trigger and respects repeat/cooldown/expiry', () => {
  const now = Date.now();
  const base = {
    id: 1, symbol: 'EURUSD', display: 'EURUSD', kind: 'price', status: 'active',
    repeat_mode: 'once', cooldown_sec: 60, expires_at: null,
    params_json: JSON.stringify({ op: 'cross_up', value: 1.1000 }),
    last_value: null, last_trigger_ts: null, created_at: now - 60000,
  };
  const bars = [{ t: now - 5000, o: 1.099, h: 1.101, l: 1.098, c: 1.0995, v: 100 }];

  // First eval must NOT falsely fire cross_up using historical wick
  const r1 = evaluateAlertCondition(base, { bars, currPrice: 1.0995, nowMs: now });
  assert.equal(r1.triggered, false);
  assert.equal(r1.nextValue, 1.0995);

  // Next eval crosses above 1.1000 -> fires and marks triggered (repeat=once)
  const r2 = evaluateAlertCondition({ ...base, last_value: 1.0995 }, { bars: [{ t: now, o: 1.0995, h: 1.1008, l: 1.0994, c: 1.1005, v: 100 }], currPrice: 1.1005, nowMs: now + 60000 });
  assert.equal(r2.triggered, true);
  assert.equal(r2.nextStatus, 'triggered');

  // Cooldown blocks repeat='every'
  const r3 = evaluateAlertCondition({ ...base, repeat_mode: 'every', last_value: 1.0995, last_trigger_ts: now + 40000 }, { bars, currPrice: 1.1005, nowMs: now + 60000 });
  assert.equal(r3.triggered, false);
  assert.equal(r3.nextStatus, 'active');

  // Expired alert pauses
  const r4 = evaluateAlertCondition({ ...base, expires_at: Math.floor(now / 1000) - 5 }, { bars, currPrice: 1.1005, nowMs: now });
  assert.equal(r4.expired, true);
  assert.equal(r4.nextStatus, 'paused');
});

test('evaluateAlertCondition handles trend line, percent, portfolio, and closed-bar indicator', () => {
  const t0 = 1700000000;
  assert.equal(computeLinePriceAt({ t1: t0, p1: 100, t2: t0 + 100, p2: 110, extend_right: true }, t0 + 200), 120);
  assert.equal(computeLinePriceAt({ t1: t0, p1: 100, t2: t0 + 100, p2: 110, extend_right: false }, t0 + 200), null);

  const pf = evaluateAlertCondition(
    { id: 2, symbol: 'PORTFOLIO', display: 'PORTFOLIO', kind: 'portfolio', status: 'active', repeat_mode: 'once', cooldown_sec: 60, params_json: JSON.stringify({ op: 'above', value: 250 }), last_value: null, created_at: 1 },
    { portfolioUnrealized: 310, nowMs: 10000 },
  );
  assert.equal(pf.triggered, true);

  // Closed-bar RSI (> 50) on monotonic uptrend
  const upBars = Array.from({ length: 40 }, (_, i) => ({ t: i * 60000, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 50 }));
  const ind = evaluateAlertCondition(
    { id: 3, symbol: 'BTCUSDT', display: 'BTCUSDT', kind: 'indicator', status: 'active', repeat_mode: 'once', cooldown_sec: 60, params_json: JSON.stringify({ tf: '15m', rule: { left: { ind: 'rsi', params: { length: 14 } }, op: '>', right: 70 } }), last_value: null, created_at: 1 },
    { bars: upBars, currPrice: 140, nowMs: 5000000 },
  );
  assert.equal(ind.triggered, true);
});

test('worker.js enforces auth on all /api/alerts routes and includes PUT/DELETE in CORS', () => {
  const src = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.match(src, /if \(path\.startsWith\('\/api\/alerts'\)\) \{\s*const auth = await checkAdminAuth\(request, env\);/);
  assert.match(src, /'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'/);
  assert.doesNotMatch(src, /\d{8,11}:AA[A-Za-z0-9_-]{30,}/, 'No hardcoded Telegram bot token');
});
