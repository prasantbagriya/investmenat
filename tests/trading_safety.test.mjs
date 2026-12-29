import test from 'node:test';
import assert from 'node:assert/strict';
import { adx } from '../public/mws-charts/js/quant/rules.js';
import {
  computeConfluence,
  dipprofitChecklist,
  relevantCurrencies,
  smtDivergence,
} from '../public/mws-charts/js/quant/smc.js';
import {
  ALIGNED_ENGINE_VERSION,
  sliceClosedBars,
  checkMtfAlignment,
  checkSetupQuality,
  checkEntryChase,
  evaluateFivePillarAlignment,
  evaluateTrailingSl,
  evaluateConditionFlipProtection,
  evaluateTpExtension,
  checkLiveExecutionGate,
  getAlignedThresholds,
  getHtfForTf,
  enforceMinSlPlan,
} from '../public/mws-charts/js/quant/alignedRules.js';
import { estimateMarketCosts } from '../public/mws-charts/js/autodemo/demoCosts.js';
import fs from 'node:fs';
import {
  checkPortfolioGuard,
  getJpyExposure,
  getUsdExposure,
} from '../public/mws-charts/js/autodemo/portfolioGuard.js';
import { FUNCS, PArray } from '../public/mws-charts/js/quant/pine/builtins.js';
import { getMarketStatus, isBarFeedFresh } from '../public/mws-charts/js/autodemo/marketHours.js';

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

test('alignedRules sliceClosedBars strips live forming candle to prevent repainting', () => {
  const closes = Array.from({ length: 40 }, (_, i) => 100 + i * 0.1);
  const bars = makeBarsFromCloses(closes);
  const closed = sliceClosedBars(bars);
  assert.equal(closed.close.length, 39);
  assert.equal(closed.close[38], closes[38]);
  // Mutating live forming candle (index 39) must not alter closed series
  bars.close[39] = 99999;
  assert.equal(sliceClosedBars(bars).close[38], closes[38]);
});

test('dipprofitChecklist rejects distant OB/FVG zones (>1.2x ATR) instead of inflating 9/9', () => {
  // EURUSD ~1.0700 with ATR 0.0010 (10 pips): a zone at 1.0550 (~150 pips / 1.4% away) must NOT count as near!
  const chk = dipprofitChecklist({
    price: 1.0700,
    atr: 0.0010,
    side: 'LONG',
    tr: { available: true, bias: 'uptrend' },
    rng: { available: true, zone: 'Discount', pct: 35 },
    liq: { sweeps: [] },
    ms: { events: [] },
    fvg: { active: [{ type: 'bull', top: 1.0555, bot: 1.0545 }] },
    ob: { active: [{ type: 'bull', top: 1.0552, bot: 1.0542 }] },
    ifvgData: { ifvgs: [], bprs: [] },
    brkData: { blocks: [] },
    idms: [],
    candle: { bias: 'neutral', signal: 'None' },
    conf: { setup: null },
  });
  const fvgStep = chk.steps.find((s) => s.label.startsWith('FVG'));
  const obStep = chk.steps.find((s) => s.label.startsWith('Valid OB'));
  assert.equal(fvgStep.ok, false);
  assert.equal(obStep.ok, false);
});

test('aligned MTF and LIVE gates block B-grade, MEDIUM news, HTF conflict, and excessive cost drag', () => {
  // Mimic losing live Worker V31 EURUSD SHORT (htf: BULL) & XAGUSD LONG (htf: BEAR)
  const bearHtf = { available: true, pa: { bias: 'bear', label: 'BEAR' }, emaRsi: { bias: 'bear', label: 'BEAR' } };
  const bullHtf = { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bull', label: 'BULL' } };
  const okCur = { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bull', label: 'BULL' }, matchStatus: 'MATCH' };

  const mtfBadLong = checkMtfAlignment({ side: 'LONG', curReport: okCur, htfReport: bearHtf });
  assert.equal(mtfBadLong.aligned, false);

  const mtfBadShort = checkMtfAlignment({ side: 'SHORT', curReport: okCur, htfReport: bullHtf });
  assert.equal(mtfBadShort.aligned, false);

  const mtfGoodLong = checkMtfAlignment({ side: 'LONG', curReport: okCur, htfReport: bullHtf });
  assert.equal(mtfGoodLong.aligned, true);

  // B-grade blocked
  assert.equal(checkLiveExecutionGate({ score: 68, checklistPassed: 6, convictionGrade: 'B', newsRisk: 'LOW', mtfAlign: mtfGoodLong, costPctOfRisk: 8, tf: '15m' }).ok, false);
  // MEDIUM news blocked (fixes AUDUSD V31 loss)
  assert.equal(checkLiveExecutionGate({ score: 68, checklistPassed: 6, convictionGrade: 'A', newsRisk: 'MEDIUM', mtfAlign: mtfGoodLong, costPctOfRisk: 8, tf: '1H' }).ok, false);
  // HTF conflict blocked (fixes EURUSD V31 loss)
  assert.equal(checkLiveExecutionGate({ score: 28, checklistPassed: 7, convictionGrade: 'A', newsRisk: 'LOW', mtfAlign: mtfBadShort, costPctOfRisk: 8, tf: '15m' }).ok, false);
  // 5m cost drag >15% blocked
  assert.equal(checkLiveExecutionGate({ score: 70, checklistPassed: 6, convictionGrade: 'A', newsRisk: 'LOW', mtfAlign: mtfGoodLong, costPctOfRisk: 16, tf: '5m' }).ok, false);
  // Aligned A-grade setup passes
  assert.equal(checkLiveExecutionGate({ score: 70, checklistPassed: 6, convictionGrade: 'A', newsRisk: 'LOW', mtfAlign: mtfGoodLong, costPctOfRisk: 10, tf: '1H' }).ok, true);

  // Thresholds unified across 1m/3m/5m/15m/1H (V35 tightened after D1 audit)
  assert.equal(getAlignedThresholds({}, '5m').minChecklist, 5);
  assert.equal(getAlignedThresholds({}, '5m').maxCostPctForTf, 12);
  assert.equal(getAlignedThresholds({}, '1H').maxCostPctForTf, 18);
  assert.equal(getAlignedThresholds({}, '1H').minScoreBuy, 66);
  assert.equal(getAlignedThresholds({}, '1H').maxScoreSell, 34);
  assert.equal(ALIGNED_ENGINE_VERSION, 'QUANT_FULL_V37_PROVEN_1H');
});

test('V35 post-mortem regression guards block every real mistake from D1 trades #1-#13', () => {
  // 1. Range Chop / No-Trade label (blocked EURUSD #1, GBPJPY #3/#11/#13, XAGUSD #12)
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'Range Chop (Wait Expansion)', adx: 17.6, mode: 'ARM' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'SHORT', tradeType: 'No-Trade (Wait for Confirmation)', adx: 27.2, mode: 'ARM' }).ok, false);

  // 2. Low ADX chop (<20 ARM, <25 LIVE in V36)
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 18.4, mode: 'ARM' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 22.0, mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 26.0, mode: 'LIVE' }).ok, true);

  // 3. Opposing regular RSI divergence + CONFIRMED/RETEST chart pattern (XAGUSD #12, GBPJPY #13)
  assert.equal(
    checkSetupQuality({
      side: 'SHORT',
      tradeType: 'OB + FVG Pullback Retest',
      adx: 27.2,
      smcDetail: { rsiDiv: 'bullish regular', pattern: 'double bottom', patternState: 'RETEST', patternBias: 'bull' },
      mode: 'ARM',
    }).ok,
    false
  );
  assert.equal(
    checkSetupQuality({
      side: 'LONG',
      tradeType: 'OB + FVG Pullback Retest',
      adx: 25.0,
      smcDetail: { rsiDiv: 'bearish regular' },
      mode: 'ARM',
    }).ok,
    false
  );

  // 4. Opposing entry candle (AUDUSD #9) & ultra-tight SL (<1.15x ATR, GBPJPY #6)
  assert.equal(checkSetupQuality({ side: 'SHORT', tradeType: 'ICT Sweep', adx: 29, candleOpposes: true, smcDetail: { candle: 'Bullish Close' }, mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep', adx: 39, slAtrMult: 0.80, mode: 'LIVE' }).ok, false);

  // 5. Entry chase guard (EURUSD #1 filled +24 pips past planned entry toward TP1)
  assert.equal(checkEntryChase({ side: 'LONG', plannedEntry: 1.06872, triggerPrice: 1.07112, riskDist: 0.0029, atr: 0.0005 }).ok, false);
  assert.equal(checkEntryChase({ side: 'LONG', plannedEntry: 1.06872, triggerPrice: 1.06880, riskDist: 0.0029, atr: 0.0005 }).ok, true);

  // 6. Sunday opening gap/spread guard (AUDUSD #9 opened Sun 23:18Z)
  const sunOpen = getMarketStatus({ key: 'MT5:AUDUSD', group: 'forex' }, Date.parse('2026-12-27T23:18:00Z'));
  assert.equal(sunOpen.canEnter, false);
  assert.equal(sunOpen.label, 'SUNDAY OPEN HOLD');

  // 7. USD correlation cap tightened to 1 (EURUSD LONG + GBPUSD LONG blocked)
  const pfStack = checkPortfolioGuard(
    [{ id: 't1', symbol: 'MT5:EURUSD', display: 'EURUSD', side: 'LONG', status: 'OPEN', tf: '15m' }],
    { symbol: 'MT5:GBPUSD', side: 'LONG' }
  );
  assert.equal(pfStack.ok, false);
  assert.equal(pfStack.blocked, 'USD_CORR');
});

test('V36 post-mortem regression guards block EURUSD & USDJPY live losses while passing clean setups', () => {
  // EURUSD 5m LONG (-$197.34): 4.37x ATR SL, fading MACD, Off-KZ, ADX 22, HTF EMA+RSI BEAR
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 28, slAtrMult: 4.37, tf: '5m', mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 28, macdMomentum: 'fading_bull', tf: '5m', mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'ICT Sweep + CHoCH Reversal', adx: 28, smcDetail: { killzone: 'Off-KZ' }, tf: '5m', group: 'forex', mode: 'LIVE' }).ok, false);
  const htfConflict = checkMtfAlignment({
    side: 'LONG',
    curReport: { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bull', label: 'BULL' }, matchStatus: 'MATCH' },
    htfReport: { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bear', label: 'BEAR' } },
  });
  assert.equal(htfConflict.aligned, false);

  // USDJPY 5m LONG (-$57.19): Doji, RSI 70, double bottom target exhausted, BSL Sweep exhaustion
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'Pattern Breakout', adx: 48, smcDetail: { candle: 'Doji (Indecision)' }, tf: '5m', mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({ side: 'LONG', tradeType: 'Pattern Breakout', adx: 48, rsi14: 70, tf: '5m', mode: 'LIVE' }).ok, false);
  assert.equal(checkSetupQuality({
    side: 'LONG', tradeType: 'Pattern Breakout', adx: 48, entry: 162.7705, sl: 162.646,
    smcDetail: { pattern: 'double bottom', patternState: 'CONFIRMED', patternBias: 'bull', patternTarget: 162.7785 },
    tf: '5m', mode: 'LIVE',
  }).ok, false);
  assert.equal(checkSetupQuality({
    side: 'LONG', tradeType: 'Pattern Breakout', adx: 48,
    smcDetail: { latestSweep: 'BSL Sweep' },
    tf: '5m', mode: 'LIVE',
  }).ok, false);

  // Clean aligned setup STILL passes V36 LIVE check
  assert.equal(checkSetupQuality({
    side: 'LONG',
    tradeType: 'OB + FVG Pullback Retest',
    adx: 31,
    slAtrMult: 1.75,
    macdMomentum: 'expanding_bull',
    rsi14: 56,
    entry: 1.07000,
    sl: 1.06850,
    tf: '15m',
    group: 'forex',
    smcDetail: {
      candle: 'Bullish Engulfing',
      killzone: 'London Killzone',
      latestSweep: 'SSL Sweep',
      pattern: 'double bottom',
      patternState: 'CONFIRMED',
      patternBias: 'bull',
      patternTarget: 1.07400,
    },
    mode: 'LIVE',
  }).ok, true);
});

test('5-Pillar alignment unites Multi-EMA, MTF, SMT, Price Action, and ICT cleanly', () => {
  const baseArgs = {
    side: 'LONG',
    price: 1.0700,
    tr: { available: true, alignment: 'bullish', ema20: 1.0695, ema50: 1.0685, ema200: 1.0660 },
    curReport: { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bull', label: 'BULL' }, matchStatus: 'MATCH' },
    htfReport: { available: true, pa: { bias: 'bull', label: 'BULL' }, emaRsi: { bias: 'bull', label: 'BULL' } },
    smt: { available: true, bias: 'neutral', corrLabel: 'GBPUSD' },
    ms: { bias: 'bull', events: [{ kind: 'BOS', dir: 'up' }] },
    candle: { bias: 'bull', signal: 'Bullish Engulfing' },
    pat: { patterns: [] },
    ob: { active: [{ type: 'bull' }] },
    fvg: { active: [{ type: 'bull' }] },
    ifvgData: { ifvgs: [], bprs: [] },
    brkData: { blocks: [] },
    liq: { sweeps: [{ kind: 'bull', barsAgo: 3 }] },
    rng: { available: true, pct: 42 },
  };
  // Clean 4/5 (SMT neutral allowed) => allClean true
  const okRes = evaluateFivePillarAlignment(baseArgs);
  assert.equal(okRes.allClean, true);
  assert.equal(okRes.alignedCount, 4);

  // SMT conflict => hard blocked
  const smtBad = evaluateFivePillarAlignment({ ...baseArgs, smt: { available: true, bias: 'bear', corrLabel: 'GBPUSD' } });
  assert.equal(smtBad.allClean, false);
  assert.ok(smtBad.conflicts.some((c) => c.startsWith('SMT')));

  // ICT Premium trap (>72% without breakout) => hard blocked
  const pdBad = evaluateFivePillarAlignment({ ...baseArgs, rng: { available: true, pct: 84 }, hasBreakout: false });
  assert.equal(pdBad.allClean, false);
  assert.ok(pdBad.conflicts.some((c) => c.includes('Premium trap')));

  // Multi-EMA bearish stack => hard blocked
  const emaBad = evaluateFivePillarAlignment({ ...baseArgs, tr: { available: true, alignment: 'bearish', ema20: 1.0705, ema50: 1.0715, ema200: 1.0740 } });
  assert.equal(emaBad.allClean, false);
  assert.ok(emaBad.conflicts.some((c) => c.startsWith('Multi-EMA')));

  // Full 5/5 with confirmed SMT => allClean true & count 5
  const full5 = evaluateFivePillarAlignment({ ...baseArgs, smt: { available: true, bias: 'bull', corrLabel: 'GBPUSD' } });
  assert.equal(full5.allClean, true);
  assert.equal(full5.alignedCount, 5);

  // Regular opposing RSI divergence => PA conflict
  const divBad = evaluateFivePillarAlignment({ ...baseArgs, div: [{ type: 'bearish regular' }] });
  assert.equal(divBad.allClean, false);
  assert.ok(divBad.conflicts.some((c) => c.startsWith('PA conflict') && c.includes('bearish regular')));

  // Distant OB/FVG zones (>2.5x ATR away) => ICT conflict when only stale zones exist
  const farIct = evaluateFivePillarAlignment({
    ...baseArgs,
    price: 1.0700,
    atr: 0.0010,
    ob: { active: [{ type: 'bull', bot: 1.0500, top: 1.0510 }] },
    fvg: { active: [{ type: 'bull', bot: 1.0520, top: 1.0530 }] },
    liq: { sweeps: [] },
  });
  assert.equal(farIct.allClean, false);
  assert.ok(farIct.conflicts.some((c) => c.startsWith('ICT conflict')));
});

test('Forensic regressions: direction-aware EMA tags, score=51 checklist, H&S neckline clamp, and worker gate parity', async () => {
  const { extractFeatureTags } = await import('../cloudflare-autodemo/quantEngine.js');
  const { dipprofitChecklist } = await import('../public/mws-charts/js/quant/smc.js');
  const { chartPatterns } = await import('../public/mws-charts/js/quant/analysis.js');
  const fs = await import('node:fs');

  // 1) extractFeatureTags must tag opposing EMA stack as EMA_Trend_Counter, not EMA_Trend_Aligned
  const oppTags = extractFeatureTags({ tr: { available: true, alignment: 'bearish', adx: 28 }, conf: { score: 52 } }, 'LONG');
  assert.ok(oppTags.includes('EMA_Trend_Counter'));
  assert.ok(!oppTags.includes('EMA_Trend_Aligned'));
  const okTags = extractFeatureTags({ tr: { available: true, alignment: 'bullish', adx: 28 }, conf: { score: 70 } }, 'LONG');
  assert.ok(okTags.includes('EMA_Trend_Aligned'));

  // 2) dipprofitChecklist must not treat Bearish Harami as aligned LONG trigger when score === 51
  const chk = dipprofitChecklist({
    price: 1.0675, atr: 0.0004,
    tr: { available: true },
    rng: { available: true, zone: 'Discount', pct: 20 },
    liq: { sweeps: [] },
    ms: { events: [{ kind: 'BOS', dir: 'down' }] },
    fvg: { active: [] }, ob: { active: [] },
    ifvgData: { ifvgs: [], bprs: [] }, brkData: { blocks: [] }, idms: [],
    candle: { bias: 'bear', signal: 'Bearish Harami' },
    conf: { score: 51, setup: null },
  });
  const trigStep = chk.steps.find((s) => /Candlestick Trigger/i.test(s.label));
  assert.equal(trigStep?.ok, false);
  const bosStep = chk.steps.find((s) => /BOS \(aligned\)/i.test(s.label));
  assert.equal(bosStep?.ok, false);

  // 3) Inverse H&S neckline extrapolation must not emit CONFIRMED with target behind price
  const n = 90;
  const bars = { time: [], open: [], high: [], low: [], close: [], volume: [] };
  for (let i = 0; i < n; i++) {
    let px = 162.5 + Math.sin(i * 0.25) * 0.15;
    if (i === 18) px = 162.10; // LS
    if (i === 28) px = 162.85; // n1 (high)
    if (i === 40) px = 161.60; // Head
    if (i === 52) px = 162.20; // n2 (steeply lower)
    if (i === 64) px = 162.05; // RS
    if (i > 70) px = 162.75;   // Current price
    bars.time.push(1700000000 + i * 900);
    bars.open.push(px - 0.02);
    bars.high.push(px + 0.06);
    bars.low.push(px - 0.06);
    bars.close.push(px);
    bars.volume.push(100);
  }
  const pats = chartPatterns(bars).patterns || [];
  for (const p of pats) {
    if (p.type === 'inverse head and shoulders' && (p.state === 'CONFIRMED' || p.state === 'RETEST')) {
      assert.ok(p.targetPrice > bars.close[n - 1], `inverse H&S target ${p.targetPrice} must sit above price ${bars.close[n - 1]}`);
    }
  }

  // 4) worker.js openTrade & armPlan must forward fivePillar + macdMomentum + rsi14 + candleOpposes
  const workerSrc = fs.readFileSync(new URL('../cloudflare-autodemo/worker.js', import.meta.url), 'utf8');
  assert.match(workerSrc, /fivePillar:\s*rec\.fivePillar/);
  assert.match(workerSrc, /macdMomentum:\s*rec\.entryMeta\?\.macdMomentum/);
  assert.match(workerSrc, /fpArm\?\.conflicts\?\.length/);
  assert.match(workerSrc, /liveRr < 0\.8/);

  // 5) solidVerdict keeps WAIT planSide aligned with BEAR HTF when score is weak (e.g. 54)
  const { solidVerdict } = await import('../public/mws-charts/js/quant/smc.js');
  const v = solidVerdict({
    price: 1541,
    tr: { available: true, bias: 'uptrend', adx: 22 },
    sr: { levels: [] },
    bo: [],
    ms: { events: [] },
    fvg: { active: [] },
    ob: { active: [] },
    liq: { sweeps: [] },
    rng: { available: true, pct: 25, zone: 'Discount' },
    ifvgData: { ifvgs: [], bprs: [] },
    brkData: { blocks: [] },
    idms: [],
    candle: { bias: 'neutral', signal: 'Doji' },
    indSig: { atrPlan: { atr: 6 } },
    smt: { available: false, signals: [] },
    kz: { active: false, name: 'Off-KZ' },
    checklist: { passed: 4, steps: [] },
    conf: { score: 54, newsRisk: 'LOW', setup: null },
    htfBias: 'BEAR',
  });
  assert.equal(v.action, 'WAIT');
  assert.equal(v.plan?.side, 'SHORT');

  // 6) cryptoFeeMode='futures' cuts Binance taker commission from 0.10%/side to 0.05%/side
  const { getFeeSchedule } = await import('../public/mws-charts/js/autodemo/demoCosts.js');
  assert.equal(getFeeSchedule({ key: 'BINANCE:BTCUSDT', group: 'crypto' }, { cryptoFeeMode: 'spot' }).commPctPerSide, 0.001);
  assert.equal(getFeeSchedule({ key: 'BINANCE:BTCUSDT', group: 'crypto' }, { cryptoFeeMode: 'futures' }).commPctPerSide, 0.0005);
});

test('V37 Backtest-Proven 1H+ Trend-Continuation gates LTF watch-only and captures early MTF+EMA+MACD edge', async () => {
  const { isAutoExecTf, evaluateTrendEdgeV37 } = await import('../public/mws-charts/js/quant/alignedRules.js');
  assert.equal(isAutoExecTf('1H'), true);
  assert.equal(isAutoExecTf('4H'), true);
  assert.equal(isAutoExecTf('1D'), true);
  assert.equal(isAutoExecTf('15m'), false);
  assert.equal(isAutoExecTf('5m'), false);

  const okBase = {
    side: 'LONG',
    tf: '1H',
    score: 64,
    htfBias: 'BULL',
    mtfAlign: { aligned: true, conflicts: [] },
    fivePillar: { pillars: [{ key: 'EMA', status: 'ALIGNED' }] },
    macdMomentum: 'expanding_bull',
    candleOpposes: false,
    rsi14: 54,
    newsRisk: 'LOW',
    costPctOfRisk: 7,
    maxCostPct: 18,
    smtBias: 'neutral',
    slAtrMult: 1.5,
    patternOpposes: false,
  };
  assert.equal(evaluateTrendEdgeV37(okBase).ok, true);
  // LTF 15m/5m strictly watch-only
  assert.equal(evaluateTrendEdgeV37({ ...okBase, tf: '15m' }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, tf: '5m' }).ok, false);
  // Strict HTF required (no MISSING/NEUTRAL/opposing)
  assert.equal(evaluateTrendEdgeV37({ ...okBase, htfBias: 'NEUTRAL' }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, htfBias: 'MISSING' }).ok, false);
  // Expanding MACD, RSI zone, candle/SMT/pattern/news/cost/SL guards
  assert.equal(evaluateTrendEdgeV37({ ...okBase, macdMomentum: 'fading_bull' }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, rsi14: 70 }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, candleOpposes: true }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, smtBias: 'bear' }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, patternOpposes: true }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, newsRisk: 'MEDIUM' }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, costPctOfRisk: 21 }).ok, false);
  assert.equal(evaluateTrendEdgeV37({ ...okBase, slAtrMult: 3.1 }).ok, false);
  // SHORT clean case
  assert.equal(evaluateTrendEdgeV37({
    ...okBase, side: 'SHORT', score: 36, htfBias: 'BEAR', macdMomentum: 'expanding_bear', rsi14: 46,
  }).ok, true);
});

test('Step 1 Dynamic Trailing SL locks profit monotonically without widening risk', () => {
  const baseLong = { symbol: 'MT5:EURUSD', display: 'EURUSD', side: 'LONG', entry: 1.10000, sl: 1.09800, currentSl: 1.09800, tp1Hit: false };
  // Below +1.0R: no move
  assert.equal(evaluateTrailingSl({ trade: baseLong, price: 1.10150, atr: 0.0010 }).move, false);
  // At +1.0R (1.10200): cuts risk to -0.25R (1.09950)
  const r1 = evaluateTrailingSl({ trade: baseLong, price: 1.10200, atr: 0.0010 });
  assert.equal(r1.move, true);
  assert.equal(r1.stage, 'RISK_CUT_025R');
  assert.equal(r1.nextSl, 1.0995);
  // At +1.3R (1.10260): moves SL to BE (1.10000)
  const r13 = evaluateTrailingSl({ trade: { ...baseLong, currentSl: 1.0995 }, price: 1.10260, atr: 0.0010 });
  assert.equal(r13.move, true);
  assert.equal(r13.stage, 'BE_PRE_TP1');
  assert.equal(r13.nextSl, 1.1000);
  // After TP1 at +2.1R (1.10420): locks at least +0.80R (1.10160) or tighter ATR trail (1.10420 - 1.6*0.001 = 1.10260)
  const r21 = evaluateTrailingSl({ trade: { ...baseLong, tp1Hit: true, currentSl: 1.1000 }, price: 1.10420, atr: 0.0010 });
  assert.equal(r21.move, true);
  assert.equal(r21.stage, 'ATR_TRAIL');
  assert.equal(r21.nextSl, 1.1026);
  // Never widens SL downward on pullback
  assert.equal(evaluateTrailingSl({ trade: { ...baseLong, tp1Hit: true, currentSl: 1.1026 }, price: 1.1030, atr: 0.0010 }).move, false);
  // Short JPY rounding (3 decimals)
  const shortJpy = { symbol: 'MT5:USDJPY', display: 'USDJPY', side: 'SHORT', entry: 162.500, sl: 162.700, currentSl: 162.700, tp1Hit: false };
  const rs = evaluateTrailingSl({ trade: shortJpy, price: 162.290, atr: 0.08 });
  assert.equal(rs.move, true);
  assert.equal(rs.nextSl, 162.55);
});

test('Step 2 Condition-Flip Protection handles high-impact news and regime reversal cleanly', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const trade = { symbol: 'MT5:EURUSD', display: 'EURUSD', side: 'LONG', entry: 1.10000, sl: 1.09800, currentSl: 1.09800, tp1Hit: false };

  // Irrelevant currency news ignored
  const audNews = [{ impact: 'High', country: 'AUD', title: 'RBA Rate', timeMs: now + 5 * 60_000 }];
  assert.equal(evaluateConditionFlipProtection({ trade, price: 1.10020, ffEvents: audNews, tradeCurrencies: ['EUR', 'USD'], nowMs: now }).action, 'HOLD');

  // Matching high-impact news <15m while flat => EXIT
  const usdNews = [{ impact: 'High', country: 'USD', title: 'NFP', timeMs: now + 8 * 60_000 }];
  const newsExit = evaluateConditionFlipProtection({ trade, price: 1.10020, ffEvents: usdNews, tradeCurrencies: ['EUR', 'USD'], nowMs: now });
  assert.equal(newsExit.action, 'EXIT');
  assert.equal(newsExit.reason, 'NEWS_SHIELD_EXIT');

  // Matching high-impact news <15m while +0.6R => TIGHTEN_BE
  const newsBe = evaluateConditionFlipProtection({ trade, price: 1.10120, ffEvents: usdNews, tradeCurrencies: ['EUR', 'USD'], nowMs: now });
  assert.equal(newsBe.action, 'TIGHTEN_BE');
  assert.equal(newsBe.reason, 'NEWS_SHIELD_BE');
  assert.equal(newsBe.nextSl, 1.1000);

  // Confirmed HTF + score + CHoCH reversal => EXIT
  const freshFlip = {
    scannedAt: new Date(now - 2 * 60_000).toISOString(),
    htfBias: 'BEAR',
    score: 29,
    smcDetail: { bosChoch: 'CHoCH down' },
  };
  const rev = evaluateConditionFlipProtection({ trade, price: 1.10050, curRec: freshFlip, nowMs: now });
  assert.equal(rev.action, 'EXIT');
  assert.equal(rev.reason, 'REVERSAL_EXIT_PROFIT');

  // Partial HTF flip while +0.6R (no full CHoCH yet) => TIGHTEN_BE
  const warnFlip = {
    scannedAt: new Date(now - 2 * 60_000).toISOString(),
    htfBias: 'BEAR',
    score: 48,
    smcDetail: { bosChoch: 'neutral' },
  };
  const warnBe = evaluateConditionFlipProtection({ trade, price: 1.10120, curRec: warnFlip, nowMs: now });
  assert.equal(warnBe.action, 'TIGHTEN_BE');
  assert.equal(warnBe.reason, 'COND_FLIP_BE');

  // Stale scan (>20 min old) ignored
  const staleFlip = { ...freshFlip, scannedAt: new Date(now - 45 * 60_000).toISOString() };
  assert.equal(evaluateConditionFlipProtection({ trade, price: 1.10050, curRec: staleFlip, nowMs: now }).action, 'HOLD');
});

test('Step 3 Trailing Runner TP Extension extends only strong aligned runners and locks profit', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  const strongRec = {
    scannedAt: new Date(now - 2 * 60_000).toISOString(),
    htfBias: 'BULL',
    adx: 34,
    score: 76,
    newsRisk: 'LOW',
    smcDetail: { bosChoch: 'BOS up' },
  };
  const runner = {
    symbol: 'MT5:EURUSD', display: 'EURUSD', side: 'LONG',
    entry: 1.10000, sl: 1.09800, currentSl: 1.10000,
    tp1: 1.10250, tp2: 1.10500, originalTp2: 1.10500,
    tp1Hit: true, tpExtCount: 0,
  };

  // Pre-TP1 never extends
  assert.equal(evaluateTpExtension({ trade: { ...runner, tp1Hit: false }, price: 1.10450, curRec: strongRec, atr: 0.0010, nowMs: now }).extend, false);
  // Below 80% progress (< 1.10400) never extends
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10350, curRec: strongRec, atr: 0.0010, nowMs: now }).extend, false);
  // Weak ADX (< 30) blocked
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10450, curRec: { ...strongRec, adx: 24 }, atr: 0.0010, nowMs: now }).extend, false);
  // Opposing HTF or MEDIUM news blocked
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10450, curRec: { ...strongRec, htfBias: 'BEAR' }, atr: 0.0010, nowMs: now }).extend, false);
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10450, curRec: { ...strongRec, newsRisk: 'MEDIUM' }, atr: 0.0010, nowMs: now }).extend, false);
  // Opposing CHoCH or stale scan blocked
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10450, curRec: { ...strongRec, smcDetail: { bosChoch: 'CHoCH down' } }, atr: 0.0010, nowMs: now }).extend, false);
  assert.equal(evaluateTpExtension({ trade: runner, price: 1.10450, curRec: { ...strongRec, scannedAt: new Date(now - 35 * 60_000).toISOString() }, atr: 0.0010, nowMs: now }).extend, false);
  // Max 3 extensions cap enforced
  assert.equal(evaluateTpExtension({ trade: { ...runner, tpExtCount: 3 }, price: 1.10450, curRec: strongRec, atr: 0.0010, nowMs: now }).extend, false);

  // Valid strong runner near TP2 (1.10450, 90% of +2.5R TP2): extends TP2 by 1.0R (0.00200) -> 1.10700 & locks SL to +1.75R (1.10350)
  const ext1 = evaluateTpExtension({ trade: runner, price: 1.10450, curRec: strongRec, atr: 0.0010, nowMs: now });
  assert.equal(ext1.extend, true);
  assert.equal(ext1.extCount, 1);
  assert.equal(ext1.stage, 'TP2_EXT_1');
  assert.equal(ext1.nextTp2, 1.10700);
  assert.equal(ext1.slMoved, true);
  assert.equal(ext1.nextSl, 1.10350);

  // SHORT JPY rounding (3 decimals) & ceiling guard (+4.5R beyond originalTp2 = 161.200 - 0.900 = 160.300)
  const shortJpy = {
    symbol: 'MT5:USDJPY', display: 'USDJPY', side: 'SHORT',
    entry: 162.000, sl: 162.200, currentSl: 161.400,
    tp1: 161.600, tp2: 161.200, originalTp2: 161.200,
    tp1Hit: true, tpExtCount: 0,
  };
  const bearRec = { ...strongRec, htfBias: 'BEAR', score: 24, smcDetail: { bosChoch: 'BOS down' } };
  const extS = evaluateTpExtension({ trade: shortJpy, price: 161.300, curRec: bearRec, atr: 0.10, nowMs: now });
  assert.equal(extS.extend, true);
  assert.equal(extS.nextTp2, 161.000);
  assert.equal(extS.slMoved, true);
  assert.equal(extS.nextSl, 161.350);
  // Monotonic floor: if curSl is already tighter than floorR, keep curSl
  const extSTight = evaluateTpExtension({ trade: { ...shortJpy, currentSl: 161.320 }, price: 161.300, curRec: bearRec, atr: 0.10, nowMs: now });
  assert.equal(extSTight.extend, true);
  assert.equal(extSTight.slMoved, false);
  assert.equal(extSTight.nextSl, 161.320);

  // At ceiling (+4.5R beyond original TP2), stops extending
  assert.equal(evaluateTpExtension({ trade: { ...shortJpy, tp2: 160.320, tpExtCount: 2 }, price: 160.400, curRec: bearRec, atr: 0.10, nowMs: now }).extend, false);
});

test('mt5_multi_bridge/autoExec.mjs uses aligned rules, FF calendar, and deal-based guards', () => {
  const src = fs.readFileSync('mt5_multi_bridge/autoExec.mjs', 'utf8');
  assert.equal(src.includes('ffEvents: []'), false);
  assert.equal(src.includes('lossStreak: 0'), false);
  assert.equal(src.includes('dailyLossUsd: 0'), false);
  assert.equal(src.includes("https://biquote.io/api/news'"), false);
  assert.ok(src.includes('https://nfs.faireconomy.media/ff_calendar_thisweek.json'));
  assert.ok(src.includes('checkLiveExecutionGate'));
  assert.ok(src.includes('evaluateTrailingSl'));
  assert.ok(src.includes('evaluateConditionFlipProtection'));
  assert.ok(src.includes('evaluateTpExtension'));
  assert.ok(src.includes('runtime_state.json'));

  const demoSrc = fs.readFileSync('public/mws-charts/js/autodemo/demoEngine.js', 'utf8');
  assert.ok(demoSrc.includes('evaluateTrailingSl'));
  assert.ok(demoSrc.includes('evaluateConditionFlipProtection'));
  assert.ok(demoSrc.includes('evaluateTpExtension'));

  const qeSrc = fs.readFileSync('cloudflare-autodemo/quantEngine.js', 'utf8');
  assert.ok(qeSrc.includes('/^Cost drag /i'));

  const workerSrc = fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8');
  assert.equal(workerSrc.includes('function generateSvgShot('), false);
});

test('marketHours blocks Christmas, New Year, Good Friday, Boxing Day thin liquidity, and stale feeds', () => {
  // Christmas Day 2026 (Friday 25 Dec)
  const xmasFx = getMarketStatus({ key: 'MT5:GBPUSD', group: 'forex' }, Date.parse('2026-12-25T07:00:00Z'));
  assert.equal(xmasFx.open, false);
  assert.equal(xmasFx.canEnter, false);
  assert.equal(xmasFx.shouldSquareOff, true);
  assert.equal(xmasFx.label, 'FX HOLIDAY');

  const xmasNse = getMarketStatus({ key: 'NSE:RELIANCE', group: 'india' }, Date.parse('2026-12-25T05:00:00Z'));
  assert.equal(xmasNse.open, false);
  assert.equal(xmasNse.label, 'NSE HOLIDAY');

  // New Year's Day 2027
  const nyFx = getMarketStatus({ key: 'MT5:EURUSD', group: 'forex' }, Date.parse('2027-01-01T12:00:00Z'));
  assert.equal(nyFx.open, false);
  assert.equal(nyFx.canEnter, false);
  assert.equal(nyFx.shouldSquareOff, true);

  // Boxing Day 2026 (thin liquidity pause)
  const boxFx = getMarketStatus({ key: 'MT5:EURUSD', group: 'forex' }, Date.parse('2026-12-26T10:00:00Z'));
  assert.equal(boxFx.canEnter, false);

  // Good Friday 2026 (3 Apr 2026)
  const gfFx = getMarketStatus({ key: 'MT5:XAUUSD', group: 'forex' }, Date.parse('2026-04-03T10:00:00Z'));
  assert.equal(gfFx.open, false);
  assert.equal(gfFx.label, 'FX HOLIDAY');

  // Normal weekday FX open (Wed 23 Dec 2026)
  const wedFx = getMarketStatus({ key: 'MT5:GBPUSD', group: 'forex' }, Date.parse('2026-12-23T10:00:00Z'));
  assert.equal(wedFx.open, true);
  assert.equal(wedFx.canEnter, true);

  // Stale feed check
  const now = Date.parse('2026-12-23T10:00:00Z');
  assert.equal(isBarFeedFresh([{ t: now - 5 * 60_000 }], '5m', now).fresh, true);
  assert.equal(isBarFeedFresh([{ t: now - 40 * 60_000 }], '5m', now).fresh, false);
  assert.equal(isBarFeedFresh([{ t: now - 150 * 60_000 }], '1H', now).fresh, false);
});

test('quantEngine enforces minimum 1.2R TP1 distance and stale-feed guard', () => {
  const src = fs.readFileSync('cloudflare-autodemo/quantEngine.js', 'utf8');
  assert.ok(src.includes('enforceMinSlPlan('));
  assert.ok(src.includes('isBarFeedFresh(barsArr, tf, nowMs)'));
  assert.ok(src.includes("label: 'STALE FEED'"));
});

test('short-TF alignment: getHtfForTf, enforceMinSlPlan, and realistic FX slippage keep 5m/15m tradable', () => {
  assert.equal(getHtfForTf('5m'), '1H');
  assert.equal(getHtfForTf('15m'), '1H');
  assert.equal(getHtfForTf('1H'), '1D');
  assert.equal(getHtfForTf('1D'), '1W');

  // Mimic EURUSD 5m 2.7-pip noise stop & EURUSD 15m tight 0.09R TP1
  const fixed5m = enforceMinSlPlan({
    pair: { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex' },
    tf: '5m',
    side: 'LONG',
    entry: 1.07112,
    sl: 1.07085, // 2.7 pips (too tight)
    tp1: 1.07141, // 0.09R (too tight)
    tp2: 1.07200,
    atr: 0.0003,
  });
  assert.equal(fixed5m.widened, true);
  assert.ok(Math.abs(fixed5m.entry - fixed5m.sl) >= 0.00079); // >= 8 pips
  assert.ok((fixed5m.tp1 - fixed5m.entry) >= (fixed5m.entry - fixed5m.sl) * 1.49); // >= 1.5R
  assert.ok((fixed5m.tp2 - fixed5m.tp1) >= (fixed5m.entry - fixed5m.sl) * 0.99);

  // Realistic Exness/MT5 FX cost on 8-pip EURUSD 5m stop stays under 15% cap (was 69.3%!)
  const cost = estimateMarketCosts(
    { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex' },
    { entry: fixed5m.entry, sl: fixed5m.sl, units: 100000, quoteToUsd: 1, settings: { fxCommissionMode: 'standard' } }
  );
  assert.ok(cost.costPctOfRisk <= 15, `expected <=15%, got ${cost.costPctOfRisk}%`);

  // Verify all 3 engines use shared getHtfForTf
  assert.ok(fs.readFileSync('public/mws-charts/js/app/panels/ai.js', 'utf8').includes('getHtfForTf(c.tf)'));
  assert.ok(fs.readFileSync('public/mws-charts/js/autodemo/demoEngine.js', 'utf8').includes('getHtfForTf(tf)'));
  assert.ok(fs.readFileSync('cloudflare-autodemo/worker.js', 'utf8').includes('getHtfForTf(sc.tf)'));
});
