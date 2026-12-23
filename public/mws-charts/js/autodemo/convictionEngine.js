// Multi-Parameter Conviction Scoring & Dynamic Risk Engine ($1 - $10 per trade).
// Pure JS (zero DOM) — shared by demoEngine.js, demoPanel.js, and Node tests.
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
  hasSweep = false,
  hasFvg = false,
  emaAligned = false,
  macdAligned = false,
  recentLossStreak = 0,
  equityUsd = 100,
  dailyCapUsd = 15,
  dailyLossUsd = 0,
  openRiskUsd = 0,
  settings = {},
}) {
  const dynamicOn = settings.dynamicRisk !== false;
  const minRiskUsd = Math.max(0.5, Math.min(5, Number(settings.minRiskUsd) || 1.0));
  const maxRiskUsd = Math.max(minRiskUsd, Math.min(10, Number(settings.maxRiskUsd) || 10.0));
  const flatRiskPct = Math.max(0.25, Math.min(10, Number(settings.riskPct) || 2.0));
  const baseEquity = Math.max(1, Number(equityUsd) || 100);
  const edgeVsBe = Number(winProbPct) - Number(beWrPct);
  const dist = Math.abs((Number(score) || 50) - 50);
  const htf = String(htfBias || '').toUpperCase();
  const htfAligned = (side === 'LONG' && htf.includes('BULL')) || (side === 'SHORT' && htf.includes('BEAR'));
  const htfConflict = (side === 'LONG' && htf.includes('BEAR')) || (side === 'SHORT' && htf.includes('BULL'));
  const remDaily = Math.max(0, Number(dailyCapUsd) - Number(dailyLossUsd));
  const eqHardCap = Math.min(maxRiskUsd, baseEquity * 0.10);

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
  if (costPctOfRisk > maxCostPct) return { ...base, summary: `Blocked: Fee/spread ${costPctOfRisk}% of SL (>${maxCostPct}%)` };
  if (remDaily < minRiskUsd) return { ...base, summary: `Daily guard: $${remDaily.toFixed(2)} cap left (<$${minRiskUsd.toFixed(2)})` };
  if (checklistPassed < 5) return { ...base, summary: `Wait: SMC ${checklistPassed}/${checklistTotal} (<5/9)` };
  if (evUsd <= 0 || edgeVsBe < 3.0) return { ...base, summary: `Wait: Weak edge (EV $${Number(evUsd).toFixed(2)}, +${edgeVsBe.toFixed(1)}% vs BE)` };
  if (htfConflict && dist < 24) return { ...base, summary: `Wait: Counter-HTF (${htfBias})` };

  // Composite multi-parameter conviction points (0..100)
  let pts = 0;
  pts += Math.min(28, dist * 1.1);                                // Score distance from 50
  pts += Math.min(24, Math.max(0, checklistPassed - 3) * 4.0);    // SMC/Checklist (up to 9/9)
  pts += htfAligned ? 14 : 0;                                     // Higher-TF alignment
  pts += Math.min(14, Math.max(0, edgeVsBe) * 0.9);               // Win% edge over Break-Even
  if (Number.isFinite(adx)) pts += adx >= 25 ? 8 : adx >= 20 ? 5 : 0;
  else pts += emaAligned ? 5 : 0;
  if (hasSweep) pts += 5;
  if (hasFvg) pts += 3;
  if (bbSqueeze) pts += 3;
  if (macdAligned) pts += 3;
  if (newsRisk === 'MEDIUM') pts -= 6;
  if (recentLossStreak >= 2) pts -= 8;
  pts = Math.round(Math.max(0, Math.min(100, pts)));

  let grade = 'NONE';
  let tier = 'SKIP';
  let autoMode = 'HOLD';
  let rawRisk = 0;
  let flexCap = 0;

  if (pts >= 74 && checklistPassed >= 8 && htfAligned && newsRisk === 'LOW' && edgeVsBe >= 12 && recentLossStreak < 2) {
    grade = 'A+'; tier = 'MAX CONVICTION'; autoMode = 'LIVE';
    rawRisk = Math.min(maxRiskUsd, 8.0 + (pts - 74) * 0.25);
    flexCap = maxRiskUsd;
  } else if (pts >= 60 && checklistPassed >= 7 && htfAligned && newsRisk === 'LOW' && edgeVsBe >= 9) {
    grade = 'A'; tier = 'HIGH CONVICTION'; autoMode = 'LIVE';
    rawRisk = 5.0 + ((pts - 60) / 14) * 2.5;
    flexCap = Math.min(maxRiskUsd, 8.0);
  } else if (pts >= 42 && checklistPassed >= 6 && (htfAligned || dist >= 16) && edgeVsBe >= 5.5) {
    grade = 'B'; tier = 'STRONG SETUP'; autoMode = (dist >= 16 && checklistPassed >= 7 && htfAligned) ? 'LIVE' : 'ARM';
    rawRisk = 2.5 + ((pts - 42) / 18) * 2.0;
    flexCap = Math.min(maxRiskUsd, 5.0);
  } else if (pts >= 30 && checklistPassed >= 5 && dist >= 7 && htfAligned && edgeVsBe >= 4.0 && (emaAligned || hasSweep || hasFvg)) {
    grade = 'C'; tier = 'STANDARD SETUP'; autoMode = 'ARM';
    rawRisk = 1.0 + ((pts - 30) / 12) * 1.0;
    flexCap = Math.min(maxRiskUsd, 2.75);
  } else {
    return {
      ...base,
      convictionPts: pts,
      summary: `Wait: Conviction ${pts}/100 (needs stronger confluence)`,
    };
  }

  // Throttle slightly during losing streak so $100 stays safe
  if (recentLossStreak >= 2) {
    rawRisk *= 0.65;
    flexCap = Math.min(flexCap, 4.0);
    reasons.push('Loss-streak guard (-35%)');
  }

  // Cap by equity 10% rule, $10 hard ceiling, and remaining daily budget
  const capNow = Math.max(0, Math.min(eqHardCap, remDaily));
  const targetRiskUsd = Number(Math.max(Math.min(minRiskUsd, capNow), Math.min(rawRisk, capNow)).toFixed(2));
  const maxFlexRiskUsd = Number(Math.min(flexCap, capNow).toFixed(2));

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
