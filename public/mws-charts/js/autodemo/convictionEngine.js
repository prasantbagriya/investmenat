// Multi-Parameter Conviction Scoring & Dynamic Risk Engine (scales cleanly from $100 to $100,000+).
// Pure JS (zero DOM) — shared by demoEngine.js, demoPanel.js, Worker quantEngine.js, and Node tests.
// Rule-driven ONLY: never forces weak/negative-EV trades; scales risk strictly by confluence quality.

export function evaluateConviction({
  score = 50,
  side = 'LONG',
  checklistPassed = 0,
  checklistTotal = 9,
  htfBias = '',
  adx = null,
  winProbPct = 40,
  beWrPct = 36,
  evUsd = 0,
  newsRisk = 'LOW',
  costPctOfRisk = 0,
  bbSqueeze = false,
  hasBreakout = false,
  hasSweep = false,
  hasFvg = false,
  emaAligned = false,
  macdAligned = false,
  macdFading = false,
  slTooWide = false,
  candleOpposes = false,
  rsiExtreme = false,
  rsiDivOpposes = false,
  patternOpposes = false,
  tradeType = '',
  recentLossStreak = 0,
  equityUsd = 100000,
  dailyCapUsd = 3000,
  dailyLossUsd = 0,
  openRiskUsd = 0,
  settings = {},
}) {
  const dynamicOn = settings.dynamicRisk !== false;
  const baseEquity = Math.max(1, Number(equityUsd) || 100000);
  const isProp = baseEquity >= 20000;
  const isMicro = baseEquity < 300;
  const defaultMinRisk = isMicro ? 1.0 : isProp ? Number(Math.min(100, baseEquity * 0.001).toFixed(2)) : Number((baseEquity * 0.005).toFixed(2));
  const defaultMaxRisk = isMicro ? 10.0 : isProp ? Number(Math.min(200, baseEquity * 0.002).toFixed(2)) : Number((baseEquity * 0.025).toFixed(2));
  const eqCapPct = isMicro ? 0.10 : isProp ? 0.01 : 0.03;
  const eqHardCap = Math.min(Math.max(1, Number(settings.maxRiskUsd) || defaultMaxRisk), baseEquity * eqCapPct);
  const minRiskUsd = Math.max(0.5, Math.min(eqHardCap, Number(settings.minRiskUsd) || defaultMinRisk));
  const maxRiskUsd = Math.max(minRiskUsd, Math.min(eqHardCap, Number(settings.maxRiskUsd) || defaultMaxRisk));
  const riskSpan = Math.max(0, maxRiskUsd - minRiskUsd);
  const flatRiskPct = Math.max(0.05, Math.min(isProp ? 1.0 : 10, Number(settings.riskPct) || (isProp ? 0.15 : 1.5)));
  const edgeVsBe = Number(winProbPct) - Number(beWrPct);
  const dist = Math.abs((Number(score) || 50) - 50);
  const htf = String(htfBias || '').toUpperCase();
  const htfAligned = (side === 'LONG' && htf.includes('BULL')) || (side === 'SHORT' && htf.includes('BEAR'));
  const htfConflict = (side === 'LONG' && htf.includes('BEAR')) || (side === 'SHORT' && htf.includes('BULL'));
  const remDaily = Math.max(0, Number(dailyCapUsd) - Number(dailyLossUsd));

  const reasons = [];
  if (htfAligned) reasons.push('HTF aligned');
  if (emaAligned) reasons.push('EMA trend');
  if (macdAligned) reasons.push('MACD mom');
  if (hasSweep) reasons.push('Liq sweep');
  if (hasFvg) reasons.push('FVG');
  if (bbSqueeze) reasons.push('BB squeeze');
  if (Number.isFinite(adx) && adx >= 22) reasons.push(`ADX ${Math.round(adx)}`);

  const base = {
    grade: 'NONE',
    tier: 'SKIP',
    autoMode: 'HOLD', // 'LIVE' | 'ARM' | 'HOLD'
    targetRiskUsd: 0,
    maxFlexRiskUsd: 0,
    edgeVsBePct: Number(edgeVsBe.toFixed(1)),
    htfAligned,
    convictionPts: 0,
    reasons,
    summary: '',
  };

  if (!dynamicOn) {
    const flat = Number(Math.min(maxRiskUsd, Math.max(0.25, baseEquity * (flatRiskPct / 100))).toFixed(2));
    const ok = newsRisk !== 'HIGH' && evUsd > 0 && checklistPassed >= 5 && dist >= 10;
    return {
      ...base,
      grade: ok ? 'FLAT' : 'NONE',
      tier: ok ? 'STANDARD' : 'SKIP',
      autoMode: ok && dist >= 18 && checklistPassed >= 6 ? 'LIVE' : ok ? 'ARM' : 'HOLD',
      targetRiskUsd: flat,
      maxFlexRiskUsd: Math.min(eqHardCap, Math.max(flat, minRiskUsd)),
      summary: ok ? `Flat ${flatRiskPct}% ($${flat.toFixed(2)})` : 'Flat mode wait',
    };
  }

  // Hard safety disqualifiers — never override these!
  const maxCostPct = Math.max(5, Math.min(35, Number(settings.maxCostPctOfRisk) || 18));
  if (newsRisk === 'HIGH') return { ...base, summary: 'Blocked: High-impact news' };
  if (/no-trade|range chop|wait expansion|wait for confirmation/i.test(String(tradeType || ''))) {
    return { ...base, summary: `Wait: ${tradeType}` };
  }
  if (Number.isFinite(adx) && adx !== null && adx < 20) {
    return { ...base, summary: `Wait: Chop market (ADX ${Math.round(adx)} < 20)` };
  }
  if (candleOpposes) return { ...base, summary: 'Wait: Opposing candle trigger' };
  if (macdFading) return { ...base, summary: 'Wait: MACD fading/opposing' };
  if (slTooWide) return { ...base, summary: 'Wait: Stop loss too wide vs ATR' };
  if (patternOpposes) return { ...base, summary: 'Wait: Opposing confirmed/retest pattern' };
  if (rsiDivOpposes) return { ...base, summary: 'Wait: Opposing regular RSI divergence' };
  if (rsiExtreme) return { ...base, summary: 'Wait: RSI extreme (no chase)' };
  if (bbSqueeze && !hasBreakout) return { ...base, summary: 'Wait: BB Squeeze coiling (no breakout)' };
  if (costPctOfRisk > maxCostPct) return { ...base, summary: `Blocked: Fee/spread ${costPctOfRisk}% of SL (>${maxCostPct}%)` };
  if (remDaily < minRiskUsd) return { ...base, summary: `Daily guard: $${remDaily.toFixed(2)} cap left (<$${minRiskUsd.toFixed(2)})` };
  if (checklistPassed < 4) return { ...base, summary: `Wait: SMC ${checklistPassed}/${checklistTotal} (<4/9)` };
  if (evUsd <= 0 || edgeVsBe < 3.0) return { ...base, summary: `Wait: Weak edge (EV $${Number(evUsd).toFixed(2)}, +${edgeVsBe.toFixed(1)}% vs BE)` };
  if (htfConflict && dist < 24) return { ...base, summary: `Wait: Counter-HTF (${htfBias})` };

  // Composite multi-parameter conviction points (0..100)
  let pts = 0;
  pts += Math.min(28, dist * 1.1);                                // Score distance from 50
  pts += Math.min(24, Math.max(0, checklistPassed - 2) * 4.0);    // Aligned SMC/Checklist (honest directional!)
  pts += htfAligned ? 14 : (htfConflict ? -12 : -4);              // Higher-TF alignment
  pts += Math.min(14, Math.max(0, edgeVsBe) * 0.9);               // Win% edge over Break-Even
  if (Number.isFinite(adx)) pts += adx >= 25 ? 8 : adx >= 20 ? 5 : -12; // Penalize chop (ADX < 20)!
  else pts += emaAligned ? 5 : 0;
  if (hasSweep) pts += 5;
  if (hasFvg) pts += 3;
  if (bbSqueeze && hasBreakout) pts += 4;
  if (macdAligned) pts += 3;
  if (newsRisk === 'MEDIUM') pts -= 8;
  if (recentLossStreak >= 2) pts -= 8;
  pts = Math.round(Math.max(0, Math.min(100, pts)));

  let grade = 'NONE';
  let tier = 'SKIP';
  let autoMode = 'HOLD';
  let rawRisk = 0;
  let flexCap = 0;

  const trendOk = !Number.isFinite(adx) || adx >= 25;
  const strictAi = settings.strictChartAi !== false;
  if (pts >= 74 && dist >= 18 && checklistPassed >= 6 && htfAligned && trendOk && newsRisk === 'LOW' && edgeVsBe >= 10 && recentLossStreak < 2) {
    grade = 'A+'; tier = 'MAX CONVICTION'; autoMode = 'LIVE';
    rawRisk = isProp
      ? minRiskUsd + riskSpan * (0.80 + 0.20 * Math.min(1, (pts - 74) / 16))
      : Math.min(maxRiskUsd, baseEquity * (isMicro ? 0.08 : 0.020) + (pts - 74) * (baseEquity * 0.0004));
    flexCap = maxRiskUsd;
  } else if (pts >= 64 && dist >= 16 && checklistPassed >= 5 && htfAligned && trendOk && newsRisk === 'LOW' && edgeVsBe >= 8) {
    grade = 'A'; tier = 'HIGH CONVICTION'; autoMode = 'LIVE';
    rawRisk = isProp
      ? minRiskUsd + riskSpan * (0.55 + 0.25 * Math.min(1, (pts - 64) / 10))
      : baseEquity * (isMicro ? 0.05 : 0.015) + ((pts - 64) / 10) * (baseEquity * (isMicro ? 0.025 : 0.005));
    flexCap = isProp ? (minRiskUsd + riskSpan * 0.90) : Math.min(maxRiskUsd, baseEquity * (isMicro ? 0.08 : 0.022));
  } else if (pts >= 46 && dist >= 12 && checklistPassed >= 5 && htfAligned && edgeVsBe >= 5.5) {
    grade = 'B'; tier = 'STRONG SETUP'; autoMode = 'ARM';
    rawRisk = isProp
      ? minRiskUsd + riskSpan * (0.25 + 0.30 * Math.min(1, (pts - 46) / 18))
      : baseEquity * (isMicro ? 0.025 : 0.008) + ((pts - 46) / 18) * (baseEquity * (isMicro ? 0.02 : 0.006));
    flexCap = isProp ? (minRiskUsd + riskSpan * 0.70) : Math.min(maxRiskUsd, baseEquity * (isMicro ? 0.05 : 0.016));
  } else if (!strictAi && pts >= 30 && checklistPassed >= 4 && dist >= 7 && htfAligned && edgeVsBe >= 4.0 && (emaAligned || hasSweep || hasFvg)) {
    grade = 'C'; tier = 'STANDARD SETUP'; autoMode = 'ARM';
    rawRisk = isProp
      ? minRiskUsd + riskSpan * (0.25 * Math.min(1, (pts - 30) / 12))
      : baseEquity * (isMicro ? 0.01 : 0.005) + ((pts - 30) / 12) * (baseEquity * (isMicro ? 0.01 : 0.003));
    flexCap = isProp ? (minRiskUsd + riskSpan * 0.45) : Math.min(maxRiskUsd, baseEquity * (isMicro ? 0.0275 : 0.010));
  } else {
    return {
      ...base,
      convictionPts: pts,
      summary: `Wait: Conviction ${pts}/100 (needs stronger confluence)`,
    };
  }

  // Throttle slightly during losing streak so capital stays safe
  if (recentLossStreak >= 2) {
    rawRisk = isProp ? (minRiskUsd + (rawRisk - minRiskUsd) * 0.40) : (rawRisk * 0.65);
    flexCap = Math.min(flexCap, isProp ? (minRiskUsd + riskSpan * 0.35) : (baseEquity * (isMicro ? 0.04 : 0.012)));
    reasons.push('Loss-streak guard (-35%)');
  }

  // Cap by equity %, hard user maxRiskUsd ceiling ($200 default on $100K), and remaining daily budget
  const capNow = Math.max(0, Math.min(eqHardCap, remDaily));
  const maxFlexRiskUsd = Number(Math.min(flexCap, capNow).toFixed(2));
  const targetRiskUsd = Number(Math.max(Math.min(minRiskUsd, maxFlexRiskUsd), Math.min(rawRisk, maxFlexRiskUsd)).toFixed(2));

  if (targetRiskUsd < 0.5) {
    return { ...base, convictionPts: pts, summary: `Daily guard: $${capNow.toFixed(2)} left` };
  }

  return {
    grade,
    tier,
    autoMode,
    targetRiskUsd,
    maxFlexRiskUsd,
    convictionPts: pts,
    edgeVsBePct: Number(edgeVsBe.toFixed(1)),
    htfAligned,
    reasons,
    summary: `${grade} (${pts}/100) · Risk $${targetRiskUsd.toFixed(2)} (flex ≤$${maxFlexRiskUsd.toFixed(2)}) · ${autoMode}`,
  };
}
