import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildMwsChartSvg,
  formatFullTradePlanCaption,
  isShortTimeframe,
} from '../cloudflare-autodemo/chartSvg.js';

test('buildMwsChartSvg renders exact MWS Charts dark theme, R:R bands, pills, and overlay tags', () => {
  const bars = Array.from({ length: 65 }, (_, i) => {
    const base = 1.08 + Math.sin(i / 4) * 0.002;
    return { t: 1798180000000 + i * 300_000, o: base, h: base + 0.0008, l: base - 0.0007, c: base + (i % 2 ? 0.0004 : -0.0003), v: 100 + i * 10 };
  });
  const trade = {
    display: 'GBPUSD', tf: '15m', side: 'LONG', status: 'OPEN', lotLabel: '0.10 lot',
    entry: 1.081, sl: 1.0798, currentSl: 1.0798, tp1: 1.0828, tp2: 1.0842,
    riskUsd: 120, score: 78, checklistPassed: 7, htfBias: 'BULLISH',
  };
  const svg = buildMwsChartSvg('OPEN', trade, bars, { istTime: '25 Dec 05:00 PM IST' });
  assert.match(svg, /width="1280" height="720"/);
  assert.match(svg, /fill="#0f0f0f"/);
  assert.match(svg, /#089981/);
  assert.match(svg, /#f23645/);
  assert.match(svg, /rgba\(8,153,129,0\.09\)/);
  assert.match(svg, /rgba\(242,54,69,0\.09\)/);
  assert.match(svg, /AI Demo · GBPUSD 15m · LONG · 78\/100 · 7\/9/);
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

test('chartPng.js bundles resvg-wasm and Roboto TTF fonts for exact MWS rendering', () => {
  assert.ok(fs.existsSync('cloudflare-autodemo/fonts/Roboto-Regular.ttf'));
  assert.ok(fs.existsSync('cloudflare-autodemo/fonts/Roboto-Medium.ttf'));
  assert.ok(fs.existsSync('cloudflare-autodemo/node_modules/@resvg/resvg-wasm/index_bg.wasm'));
});
