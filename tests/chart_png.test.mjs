import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderTradeChartPng,
  formatFullTradePlanCaption,
  isShortTimeframe,
} from '../cloudflare-autodemo/chartPng.js';

test('renderTradeChartPng produces a valid 840x460 PNG binary with real candles', async () => {
  const bars = Array.from({ length: 40 }, (_, i) => {
    const base = 1.08 + Math.sin(i / 4) * 0.002;
    return { t: i * 300_000, o: base, h: base + 0.0008, l: base - 0.0007, c: base + (i % 2 ? 0.0004 : -0.0003), v: 100 };
  });
  const trade = {
    display: 'EURUSD', tf: '5m', side: 'LONG',
    entry: 1.081, sl: 1.0798, currentSl: 1.0798, tp1: 1.0828, tp2: 1.0842,
    riskUsd: 120, score: 78, checklistPassed: 7, htfBias: 'BULLISH',
    costs: { totalCostUsd: 14.2, costPctOfRisk: 11.8 },
    winProb: { winProbPct: 62, beWrPct: 40, evUsd: 45 },
  };
  const png = await renderTradeChartPng('OPEN', trade, bars, { istTime: '25 Dec 05:00 PM IST' });
  assert.ok(png instanceof Uint8Array);
  assert.ok(png.length > 2500, `Expected PNG > 2.5KB, got ${png.length}`);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.deepEqual(Array.from(png.slice(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  // IHDR width/height
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.equal(view.getUint32(16, false), 840);
  assert.equal(view.getUint32(20, false), 460);
});

test('formatFullTradePlanCaption includes short-TF label, HTF bias, levels, R:R, and stays under Telegram 1024 limit', () => {
  assert.equal(isShortTimeframe('5m'), true);
  assert.equal(isShortTimeframe('15m'), true);
  assert.equal(isShortTimeframe('1H'), false);
  const cap = formatFullTradePlanCaption('ARMED', {
    display: 'XAUUSD', tf: '5m', side: 'SHORT', convictionGrade: 'A',
    entry: 2640.5, sl: 2648.5, currentSl: 2648.5, tp1: 2628.5, tp2: 2616.5,
    lotLabel: '0.15 lot', riskUsd: 120, score: 22, checklistPassed: 7,
    htfBias: 'BEARISH', tradeType: 'OB + IFVG Retest',
    planReason: 'Bearish sweep of Asian high into 1H supply OB with clean MSS.',
    costs: { totalCostUsd: 9.5, costPctOfRisk: 7.9 },
    winProb: { winProbPct: 58, beWrPct: 40, evUsd: 38.4 },
    expiresAt: '2026-12-25T13:00:00Z',
  }, { istTime: '25 Dec 05:00 PM IST' });
  assert.ok(cap.length <= 1024, `Caption too long: ${cap.length}`);
  assert.match(cap, /\[SHORT TF\]/);
  assert.match(cap, /XAUUSD · 5m/);
  assert.match(cap, /HTF: BEARISH/);
  assert.match(cap, /Entry:/);
  assert.match(cap, /SL:/);
  assert.match(cap, /TP1:.*1:1\.50/);
  assert.match(cap, /TP2:.*1:3\.00/);
  assert.match(cap, /Risk: \$120\.00/);
  assert.match(cap, /OB \+ IFVG Retest/);
});
