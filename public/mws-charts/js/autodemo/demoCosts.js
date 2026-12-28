// Realistic Commission, Spread, Slippage, Win-Probability & Expected-Value Calculator
// for InvestMant AI Demo ($100) Paper Trader.

const FX_SPREAD_QUOTE = {
  EURUSD: 0.00008, // 0.8 pip
  GBPUSD: 0.00011, // 1.1 pip
  AUDUSD: 0.00009, // 0.9 pip
  USDJPY: 0.010,   // 1.0 pip
  GBPJPY: 0.018,   // 1.8 pip
  XAUUSD: 0.25,    // $0.25 / oz
  XAGUSD: 0.02,    // $0.02 / oz
};

const FUT_SPREAD_PCT = {
  BTCUSDT: 0.0001, // 0.01%
  ETHUSDT: 0.00015,
  SOLUSDT: 0.0003,
  XAUUSDT: 0.0002,
  XAGUSDT: 0.00025,
  NVDAUSDT: 0.0004,
  TSLAUSDT: 0.0004,
};

function cleanSym(key) {
  return String(key || '').split(':').pop().toUpperCase().replace(/\.P$/, '');
}

export function getFeeSchedule(pair, settings = {}) {
  const sym = cleanSym(pair?.key || pair?.symbol || pair?.display);
  const group = String(pair?.group || '').toLowerCase();
  const key = String(pair?.key || '').toUpperCase();

  if (group === 'futures' || key.startsWith('MUDREX:')) {
    return {
      market: 'Mudrex Futures',
      commPctPerSide: 0.0005, // 0.05% taker/side (0.10% RT)
      spreadMode: 'pct',
      spreadVal: FUT_SPREAD_PCT[sym] ?? 0.00025,
      slippagePctPerSide: 0.0001,
      label: `Comm 0.05%/side (0.10% RT) · Spread ${((FUT_SPREAD_PCT[sym] ?? 0.00025) * 100).toFixed(3)}%`,
    };
  }
  if (group === 'crypto' || key.startsWith('BINANCE:')) {
    if (settings?.cryptoFeeMode === 'futures') {
      return {
        market: 'Binance Futures',
        commPctPerSide: 0.0005, // 0.05% taker/side (0.10% RT)
        spreadMode: 'pct',
        spreadVal: FUT_SPREAD_PCT[sym] ?? 0.0002,
        slippagePctPerSide: 0.0001,
        label: 'Futures 0.05%/side (0.10% RT) · Spread ~0.015%',
      };
    }
    return {
      market: 'Binance Spot',
      commPctPerSide: 0.001, // 0.10%/side (0.20% RT)
      spreadMode: 'pct',
      spreadVal: FUT_SPREAD_PCT[sym] ?? 0.0002,
      slippagePctPerSide: 0.0001,
      label: 'Comm 0.10%/side (0.20% RT) · Spread ~0.015%',
    };
  }
  if (group === 'forex' || key.startsWith('MT5:')) {
    const ecn = settings.fxCommissionMode === 'ecn';
    const isMetal = /XAU|XAG/.test(sym);
    const spreadQuote = FX_SPREAD_QUOTE[sym] ?? (sym.includes('JPY') ? 0.015 : 0.00012);
    return {
      market: ecn ? 'Exness/MT5 ECN' : 'Exness/MT5 Std',
      // ECN adds ~$7 round-trip per $100k notional (0.0035% per side approx)
      commPctPerSide: ecn ? 0.000035 : 0,
      spreadMode: 'quote',
      spreadVal: spreadQuote,
      // Major liquid FX slippage ~0.1-0.2 pip/side (0.00001); keep metals conservative (0.00005)
      slippagePctPerSide: isMetal ? 0.00005 : 0.00001,
      label: ecn
        ? `ECN $7/lot RT · Spread ${spreadQuote}`
        : `Zero Comm · Spread ${spreadQuote}`,
    };
  }
  // India NSE/BSE intraday equivalent (brokerage + STT + exch + GST)
  return {
    market: 'India NSE/BSE',
    commPctPerSide: 0.0004, // ~0.04% per side (~0.08% RT)
    spreadMode: 'pct',
    spreadVal: 0.00015,
    slippagePctPerSide: 0.0001,
    label: 'Est. Charges 0.04%/side (0.08% RT) · Spread ~0.015%',
  };
}

/**
 * Compute exact USD round-trip commission, spread, and slippage for a position size.
 */
export function estimateMarketCosts(pair, { entry, sl, units, quoteToUsd = 1, settings = {} }) {
  const sched = getFeeSchedule(pair, settings);
  const px = Math.max(0, Number(entry) || 0);
  const qty = Math.max(0, Number(units) || 0);
  const qUsd = Math.max(0, Number(quoteToUsd) || 1);
  const notionalUsd = px * qty * qUsd;

  const commEntryUsd = notionalUsd * sched.commPctPerSide;
  const commExitUsd = notionalUsd * sched.commPctPerSide;
  const commTotalUsd = commEntryUsd + commExitUsd;

  const spreadQuote = sched.spreadMode === 'quote' ? sched.spreadVal : px * sched.spreadVal;
  const spreadUsd = spreadQuote * qty * qUsd;
  const spreadPct = px > 0 ? (spreadQuote / px) * 100 : 0;

  // Slippage applies on entry + exit fills
  const slippageUsd = notionalUsd * sched.slippagePctPerSide * 2;
  const totalCostUsd = commTotalUsd + spreadUsd + slippageUsd;

  const riskDistQuote = Math.abs(px - (Number(sl) || px));
  const grossRiskUsd = riskDistQuote * qty * qUsd;
  const costPctOfRisk = grossRiskUsd > 0 ? (totalCostUsd / grossRiskUsd) * 100 : 0;

  return {
    market: sched.market,
    feeLabel: sched.label,
    commEntryUsd: Number(commEntryUsd.toFixed(4)),
    commExitUsd: Number(commExitUsd.toFixed(4)),
    commTotalUsd: Number(commTotalUsd.toFixed(4)),
    spreadQuote,
    spreadPct: Number(spreadPct.toFixed(4)),
    spreadUsd: Number(spreadUsd.toFixed(4)),
    slippageUsd: Number(slippageUsd.toFixed(4)),
    totalCostUsd: Number(totalCostUsd.toFixed(4)),
    grossRiskUsd: Number(grossRiskUsd.toFixed(4)),
    costPctOfRisk: Number(costPctOfRisk.toFixed(1)),
    highCostWarn: costPctOfRisk >= 22,
  };
}

/**
 * Transparent blended Win Probability + Break-Even WR + Cost-Adjusted Expected Value (EV).
 * Clearly separates rule prior vs empirical learned win-rate (never claims fake 90%+!).
 */
export function computeWinProbability({
  score = 50,
  checklistPassed = 0,
  checklistTotal = 9,
  htfBias = '',
  side = 'LONG',
  adx = null,
  newsRisk = 'LOW',
  learnedSummary = null,
  features = [],
  riskUsd = 2,
  rewardUsd = 4,
  costUsd = 0,
}) {
  const factors = [];
  let prior = 34; // realistic 1:2 R:R base rate before edge

  const dist = Math.abs((Number(score) || 50) - 50);
  const scoreAdj = Math.min(14, dist * 0.48);
  prior += scoreAdj;
  if (scoreAdj >= 4) factors.push(`Score edge (${score}/100): +${scoreAdj.toFixed(0)}%`);

  const ratio = checklistTotal > 0 ? checklistPassed / checklistTotal : 0;
  const smcAdj = (ratio - 0.45) * 18;
  prior += smcAdj;
  factors.push(`SMC ${checklistPassed}/${checklistTotal}: ${smcAdj >= 0 ? '+' : ''}${smcAdj.toFixed(0)}%`);

  const htf = String(htfBias || '').toUpperCase();
  if ((side === 'LONG' && htf.includes('BULL')) || (side === 'SHORT' && htf.includes('BEAR'))) {
    prior += 5;
    factors.push('HTF aligned: +5%');
  } else if ((side === 'LONG' && htf.includes('BEAR')) || (side === 'SHORT' && htf.includes('BULL'))) {
    prior -= 9;
    factors.push('HTF conflict: -9%');
  }

  if (Number.isFinite(adx)) {
    if (adx >= 25) { prior += 4; factors.push(`ADX ${adx.toFixed(0)} trend: +4%`); }
    else if (adx < 18) { prior -= 6; factors.push(`ADX ${adx.toFixed(0)} chop: -6%`); }
  }

  if (newsRisk === 'HIGH') { prior -= 12; factors.push('High-impact news: -12%'); }
  else if (newsRisk === 'MEDIUM') { prior -= 4; factors.push('Med news risk: -4%'); }

  prior = Math.max(18, Math.min(72, prior));

  let blended = prior;
  let sourceLabel = 'Rule Prior';
  if (learnedSummary?.hasData && learnedSummary.total >= 5) {
    let emp = Number(learnedSummary.wrPct) || prior;
    const rows = (learnedSummary.featureRows || []).filter((r) => features.includes(r.name) && r.total >= 5);
    if (rows.length) {
      const fAvg = rows.reduce((s, r) => s + r.wrPct, 0) / rows.length;
      emp = emp * 0.4 + fAvg * 0.6;
      factors.push(`Empirical features (${rows.length}): ${fAvg.toFixed(1)}%`);
    } else {
      factors.push(`Empirical base (${learnedSummary.total} samples): ${emp.toFixed(1)}%`);
    }
    blended = prior * 0.45 + emp * 0.55;
    sourceLabel = `Blended (Learned ${learnedSummary.total} + Rules)`;
  }

  const winProbPct = Number(Math.max(16, Math.min(76, blended)).toFixed(1));
  const p = winProbPct / 100;
  const rRisk = Math.max(0.01, Number(riskUsd) || 1);
  const rRew = Math.max(0.01, Number(rewardUsd) || 2);
  const cUsd = Math.max(0, Number(costUsd) || 0);

  const beWrPct = Number(Math.min(95, ((rRisk + cUsd) / (rRisk + rRew)) * 100).toFixed(1));
  const evUsd = Number((p * (rRew - cUsd) - (1 - p) * (rRisk + cUsd)).toFixed(2));
  const evR = Number((evUsd / rRisk).toFixed(2));
  const edgeStatus = evUsd > 0.12 ? 'POSITIVE EV' : evUsd >= -0.05 ? 'MARGINAL' : 'NEGATIVE EV';

  return {
    winProbPct,
    beWrPct,
    edgeVsBePct: Number((winProbPct - beWrPct).toFixed(1)),
    evUsd,
    evR,
    edgeStatus,
    sourceLabel,
    factors,
  };
}
