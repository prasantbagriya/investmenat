import test from 'node:test';
import assert from 'node:assert/strict';
import { adx } from '../public/mws-charts/js/quant/rules.js';
import {
  computeConfluence,
  relevantCurrencies,
  smtDivergence,
} from '../public/mws-charts/js/quant/smc.js';
import {
  checkPortfolioGuard,
  getJpyExposure,
  getUsdExposure,
} from '../public/mws-charts/js/autodemo/portfolioGuard.js';
import { FUNCS, PArray } from '../public/mws-charts/js/quant/pine/builtins.js';

function makeFlatBars(n = 60, px = 100) {
  return {
    time: Float64Array.from({ length: n }, (_, i) => 1_700_000_000 + i * 3600),
    open: Float64Array.from({ length: n }, () => px),
    high: Float64Array.from({ length: n }, () => px),
    low: Float64Array.from({ length: n }, () => px),
    close: Float64Array.from({ length: n }, () => px),
    volume: Float64Array.from({ length: n }, () => 1000),
  };
}

function makeBarsFromCloses(closes, startSec = 1_700_000_000, stepSec = 3600) {
  return {
    time: Float64Array.from(closes, (_, i) => startSec + i * stepSec),
    open: Float64Array.from(closes),
    high: Float64Array.from(closes, (c) => c + 2),
    low: Float64Array.from(closes, (c) => c - 2),
    close: Float64Array.from(closes),
    volume: Float64Array.from(closes, () => 1000),
  };
}

test('rules.js adx() does not poison flat bars with NaN', () => {
  const res = adx(makeFlatBars(60, 2500), 14);
  for (let i = 0; i < res.adx.length; i++) {
    if (res.adx[i] !== null && !Number.isNaN(res.adx[i])) {
      assert.equal(Number.isFinite(res.adx[i]), true);
      assert.ok(res.adx[i] >= 0 && res.adx[i] <= 100);
    }
  }
  const late = res.adx.slice(-10).filter((v) => v !== null);
  assert.ok(late.length > 0, 'expected finite ADX values on trailing flat bars');
  for (const v of late) assert.equal(v, 0);
});

test('smc.js computeConfluence() scores uptrend and downtrend Trend pillar (was dead)', () => {
  const up = computeConfluence({
    price: 100,
    tr: { available: true, bias: 'uptrend', alignment: 'bullish', adx: 30 },
    sr: {},
    div: [],
    bo: [],
    ms: {},
    pat: [],
    tls: [],
    fvg: { active: [] },
    ob: { active: [] },
    liq: { sweeps: [] },
    rng: null,
    smt: null,
    events: [],
  });
  const down = computeConfluence({
    price: 100,
    tr: { available: true, bias: 'downtrend', alignment: 'bearish', adx: 30 },
    sr: {},
    div: [],
    bo: [],
    ms: {},
    pat: [],
    tls: [],
    fvg: { active: [] },
    ob: { active: [] },
    liq: { sweeps: [] },
    rng: null,
    smt: null,
    events: [],
  });
  assert.ok(up.score > down.score, `expected uptrend (${up.score}) > downtrend (${down.score})`);
  assert.ok(up.score > 50);
  assert.ok(down.score < 50);
});

test('smc.js computeConfluence() ignores stale past high-impact news events', () => {
  const pastMs = Date.now() - 2 * 3600_000;
  const futureMs = Date.now() + 30 * 60_000;
  const base = {
    price: 100, tr: { bias: 'neutral' }, sr: {}, div: [], bo: [], ms: {}, pat: [], tls: [],
    fvg: { active: [] }, ob: { active: [] }, liq: { sweeps: [] }, rng: null, smt: null,
  };
  const past = computeConfluence({
    ...base,
    events: [{ title: 'NFP', country: 'USD', impact: 'High', timeMs: pastMs }],
  });
  const soon = computeConfluence({
    ...base,
    events: [{ title: 'NFP', country: 'USD', impact: 'High', timeMs: futureMs }],
  });
  assert.equal(past.newsRisk, 'LOW');
  assert.equal(soon.newsRisk, 'HIGH');
});

test('smc.js relevantCurrencies() covers major FX crosses and crypto majors', () => {
  assert.deepEqual(relevantCurrencies({ symbol: 'GBPJPY' }).sort(), ['GBP', 'JPY']);
  assert.deepEqual(relevantCurrencies({ symbol: 'AUDUSD' }).sort(), ['AUD', 'USD']);
  assert.deepEqual(relevantCurrencies({ symbol: 'USDCAD' }).sort(), ['CAD', 'USD']);
  assert.ok(relevantCurrencies({ symbol: 'SOLUSDT' }).includes('USD'));
});

test('smc.js smtDivergence() handles timestamp mismatch without crashing or false signals', () => {
  const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 4) * 5);
  const a = makeBarsFromCloses(closes, 1_700_000_000, 3600);
  const bFar = makeBarsFromCloses(closes, 1_700_000_000 + 86400 * 10, 3600);
  const res = smtDivergence(a, bFar, 'Correlated');
  assert.equal(Array.isArray(res.signals), true);
  assert.equal(res.signals.length, 0);
});

test('portfolioGuard normalizes BUY/SELL and broker suffixes', () => {
  assert.equal(getUsdExposure('MT5:EURUSD.pro', 'BUY'), 'SHORT_USD');
  assert.equal(getUsdExposure('MT5:EURUSDm', 'SELL'), 'LONG_USD');
  assert.equal(getJpyExposure('GBPJPY_i', 'BUY'), 'SHORT_JPY');

  const trades = [{ id: 't1', symbol: 'MT5:XAUUSD.pro', display: 'XAUUSD', side: 'BUY', status: 'OPEN', tf: '1H' }];
  const blockSame = checkPortfolioGuard(trades, { symbol: 'XAUUSDm', side: 'LONG' });
  assert.equal(blockSame.ok, false);
  assert.equal(blockSame.blocked, 'SYM_STACK');

  const blockSilver = checkPortfolioGuard(trades, { symbol: 'MT5:XAGUSD', side: 'BUY' });
  assert.equal(blockSilver.ok, false);
  assert.equal(blockSilver.blocked, 'METALS_CORR');
});

test('pine/builtins.js guards str.replace empty target, str.repeat cap, ReDoS, and array.concat', () => {
  assert.equal(FUNCS['str.replace'].f(null, null, 'abc', '', 'X'), 'abc');
  assert.equal(FUNCS['str.replace_all'].f(null, null, 'abc', '', 'X'), 'abc');
  assert.throws(() => FUNCS['str.repeat'].f(null, null, 'a', 100_000), /65536|limit/i);
  assert.throws(() => FUNCS['str.match'].f(null, null, 'aaaaaaaaaaaaaaaaaaaaaa!', '(a+)+$'), /catastrophic|rejected/i);
  assert.equal(FUNCS['str.match'].f(null, null, 'EURUSD', '^EUR'), 'EUR');

  const arr1 = new PArray('int', new Array(60000).fill(1));
  const arr2 = new PArray('int', new Array(50000).fill(2));
  assert.throws(() => FUNCS['array.concat'].f(null, null, arr1, arr2), /max size|exceed/i);
});
