// InvestMant Top-Down Multi-Timeframe Quant Brain
// Stage 1: Independent Per-Timeframe Report (1W, 1D, 1H, 15m) — Price Action & SMC/ICT
// Stage 2: Independent EMA + RSI Verification Report per Timeframe
// Stage 3: Parallel Signal Branches (SMT, Market Sentiment, Macro/Finance News)
// Stage 4: Cross-Check Gate -> ONE Final Conclusion (BUY / SELL / WAIT)

import { trend, supportResistance, divergences, breakouts, marketStructure } from './analysis.js';
import { fairValueGaps, orderBlocks, liquiditySweeps, dealingRange, inverseFvgAndBpr, breakerBlocks, candlestickTrigger, indicatorSignals } from './smc.js?v=32';
import { rsi, toF64Bars } from './rules.js';

export const MTF_LIST = ['1W', '1D', '1H', '15m'];

const TF_META = {
  '1W': { role: 'Macro Trend', who: 'Long-term Investors', weight: 0.25 },
  '1D': { role: 'Swing Bias', who: 'Institutions / Funds', weight: 0.35 },
  '1H': { role: 'Intraday Flow', who: 'Day Traders', weight: 0.25 },
  '15m': { role: 'Entry Trigger', who: 'Scalpers / Timing', weight: 0.15 },
};

const fin = (x) => Number.isFinite(x);

const POS_WORDS = /\b(rally|surge|gain|gains|bull|bullish|cut|cuts|dovish|beat|beats|growth|boom|record|breakout|inflow|inflows|buying|recovery|soar|jump|highs|strong|upgrade|optimism)\b/i;
const NEG_WORDS = /\b(crash|fall|falls|drop|drops|bear|bearish|hike|hikes|hawkish|miss|misses|recession|slump|selloff|outflow|outflows|fear|risk|plunge|war|tariff|inflation|weak|downgrade|default|liquidation)\b/i;

function scoreToBias(score) {
  if (score >= 60) return 'bull';
  if (score <= 40) return 'bear';
  return 'neutral';
}

function biasLabel(bias) {
  return bias === 'bull' ? 'BULL' : bias === 'bear' ? 'BEAR' : 'NEUTRAL';
}

/**
 * Analyze ONE timeframe independently into two separate sub-reports:
 * (1) Price Action / SMC/ICT report, and (2) Independent EMA + RSI Verification report.
 */
export function analyzeSingleTf(tf, barsIn) {
  const meta = TF_META[tf] || { role: 'Active TF', who: 'Traders', weight: 0.2 };
  if (!barsIn || !barsIn.close?.length || barsIn.close.length < 25) {
    return {
      tf,
      available: false,
      role: meta.role,
      who: meta.who,
      weight: meta.weight,
      reason: `Insufficient bars (${barsIn?.close?.length || 0})`,
    };
  }

  const b = toF64Bars(barsIn);
  const n = b.close.length;
  const price = b.close[n - 1];

  // --- Branch A (Per-TF): Price Action + SMC/ICT + Pattern/Breakout ---
  const ms = marketStructure(b);
  const ob = orderBlocks(b);
  const fvg = fairValueGaps(b);
  const ifvgData = inverseFvgAndBpr(b);
  const brkData = breakerBlocks(b);
  const liq = liquiditySweeps(b);
  const rng = dealingRange(b);
  const bo = breakouts(b, { length: 20, volLength: 20, scan: 8 });
  const candle = candlestickTrigger(b);
  const sr = supportResistance(b);
  const ind = indicatorSignals(b);

  let paRaw = 0; // -100..+100 approx
  const paWhy = [];
  if (ms.bias === 'bullish') { paRaw += 22; paWhy.push('Bull MS'); }
  else if (ms.bias === 'bearish') { paRaw -= 22; paWhy.push('Bear MS'); }
  if (ms.events?.length) {
    const e = ms.events[ms.events.length - 1];
    if (e.dir === 'up') { paRaw += 10; paWhy.push(`${e.kind}↑`); }
    else if (e.dir === 'down') { paRaw -= 10; paWhy.push(`${e.kind}↓`); }
  }
  if (liq.sweeps?.length) {
    const sw = liq.sweeps[0];
    if (sw.kind === 'bull') { paRaw += 14; paWhy.push('SSL Sweep'); }
    else { paRaw -= 14; paWhy.push('BSL Sweep'); }
  }
  if (bo.length) {
    if (bo[0].dir === 'up') { paRaw += 12; paWhy.push('Breakout↑'); }
    else { paRaw -= 12; paWhy.push('Breakout↓'); }
  }
  if (rng.available) {
    if (rng.zone === 'Discount') { paRaw += 8; paWhy.push(`Discount ${rng.pct.toFixed(0)}%`); }
    else if (rng.zone === 'Premium') { paRaw -= 8; paWhy.push(`Premium ${rng.pct.toFixed(0)}%`); }
  }
  if (fvg.active?.length) {
    if (fvg.bullCount > fvg.bearCount) paRaw += 6;
    else if (fvg.bearCount > fvg.bullCount) paRaw -= 6;
  }
  if (ifvgData.ifvgs?.length) {
    const ig = ifvgData.ifvgs[0];
    paRaw += ig.type === 'bull' ? 8 : -8;
    paWhy.push(ig.label);
  }
  if (candle.bias === 'bull') { paRaw += 8; paWhy.push(candle.signal); }
  else if (candle.bias === 'bear') { paRaw -= 8; paWhy.push(candle.signal); }

  const paScore = Math.max(0, Math.min(100, Math.round(50 + paRaw * 0.65)));
  const paBias = scoreToBias(paScore);

  // --- Branch B (Per-TF): Independent EMA + RSI Verification Audit ---
  const tr = trend(b);
  const rsiArr = rsi(b.close, 14);
  const rsiVal = fin(rsiArr[n - 1]) ? rsiArr[n - 1] : NaN;
  const divs = divergences(b).slice(0, 2);

  let erRaw = 0;
  const erWhy = [];
  let emaBias = 'neutral';
  if (tr.available) {
    if (tr.alignment.startsWith('bullish')) { erRaw += 26; emaBias = 'bull'; erWhy.push('EMA20>50>200'); }
    else if (tr.alignment.startsWith('bearish')) { erRaw -= 26; emaBias = 'bear'; erWhy.push('EMA20<50<200'); }
    else if (fin(tr.ema20) && fin(tr.ema50)) {
      if (price > tr.ema20 && tr.ema20 > tr.ema50) { erRaw += 14; emaBias = 'bull'; erWhy.push('Px>EMA20>50'); }
      else if (price < tr.ema20 && tr.ema20 < tr.ema50) { erRaw -= 14; emaBias = 'bear'; erWhy.push('Px<EMA20<50'); }
      else if (price > tr.ema20) { erRaw += 6; erWhy.push('Px>EMA20'); }
      else { erRaw -= 6; erWhy.push('Px<EMA20'); }
    }
    if (tr.adx >= 25) erRaw = Math.round(erRaw * 1.15);
  }

  let rsiZone = 'n/a';
  if (fin(rsiVal)) {
    if (rsiVal >= 70) { rsiZone = 'Overbought'; erRaw += 6; erWhy.push(`RSI ${rsiVal.toFixed(0)} OB`); }
    else if (rsiVal >= 55) { rsiZone = 'Bullish'; erRaw += 16; erWhy.push(`RSI ${rsiVal.toFixed(0)} Bull`); }
    else if (rsiVal <= 30) { rsiZone = 'Oversold'; erRaw -= 6; erWhy.push(`RSI ${rsiVal.toFixed(0)} OS`); }
    else if (rsiVal <= 45) { rsiZone = 'Bearish'; erRaw -= 16; erWhy.push(`RSI ${rsiVal.toFixed(0)} Bear`); }
    else { rsiZone = 'Neutral'; erWhy.push(`RSI ${rsiVal.toFixed(0)} Flat`); }
  }
  if (divs.length) {
    const d0 = divs[0];
    if (String(d0.type).includes('bull')) { erRaw += 14; erWhy.push('Bull Div'); }
    else if (String(d0.type).includes('bear')) { erRaw -= 14; erWhy.push('Bear Div'); }
  }
  if (ind.available && ind.macd) {
    if (ind.macd.histMomentum === 'expanding_bull') erRaw += 6;
    else if (ind.macd.histMomentum === 'expanding_bear') erRaw -= 6;
  }

  const erScore = Math.max(0, Math.min(100, Math.round(50 + erRaw * 0.7)));
  const erBias = scoreToBias(erScore);

  const matchStatus = (paBias === 'neutral' || erBias === 'neutral')
    ? 'PARTIAL'
    : paBias === erBias ? 'MATCH' : 'CONFLICT';

  return {
    tf,
    available: true,
    barsCount: n,
    price,
    role: meta.role,
    who: meta.who,
    weight: meta.weight,
    pa: {
      score: paScore,
      bias: paBias,
      label: biasLabel(paBias),
      structure: ms.bias,
      zone: rng.available ? `${rng.zone} (${rng.pct.toFixed(0)}%)` : 'n/a',
      candle: candle.signal,
      obCount: ob.active?.length || 0,
      fvgCount: fvg.active?.length || 0,
      ifvgCount: ifvgData.ifvgs?.length || 0,
      brkCount: brkData.blocks?.length || 0,
      sweeps: liq.sweeps?.length || 0,
      why: paWhy.slice(0, 3).join(' · ') || 'Range / mixed structure',
    },
    emaRsi: {
      score: erScore,
      bias: erBias,
      label: biasLabel(erBias),
      emaBias,
      ema20: tr.ema20,
      ema50: tr.ema50,
      ema200: tr.ema200,
      adx: tr.adx,
      rsi: rsiVal,
      rsiZone,
      div: divs[0]?.type || null,
      why: erWhy.slice(0, 3).join(' · ') || 'Neutral EMA/RSI',
    },
    bbSqueeze: !!ind.bb?.squeeze,
    macdMom: ind.macd?.histMomentum || null,
    atr: ind.atrPlan?.atr ?? null,
    sr,
    matchStatus,
  };
}

/**
 * Computes transparent, real-data Market Sentiment (0..100) from:
 * - Multi-TF Momentum Breadth
 * - Live Watchlist Advancing/Declining Breadth
 * - Live News Headline Polarity
 * - Cross-Asset SMT Confirmation
 */
export function computeMarketSentiment({ tfReports = [], watchlistTicks = [], news = [], smt = null }) {
  const validTfs = tfReports.filter((r) => r.available);
  const tfBull = validTfs.filter((r) => r.emaRsi.bias === 'bull').length;
  const tfBear = validTfs.filter((r) => r.emaRsi.bias === 'bear').length;
  const tfScore = validTfs.length ? Math.round(((tfBull - tfBear) / validTfs.length) * 50 + 50) : 50;

  let wlAdv = 0, wlDec = 0;
  for (const tk of watchlistTicks) {
    if (fin(tk?.chgp)) {
      if (tk.chgp > 0.05) wlAdv++;
      else if (tk.chgp < -0.05) wlDec++;
    }
  }
  const wlTotal = wlAdv + wlDec;
  const wlScore = wlTotal ? Math.round(((wlAdv - wlDec) / wlTotal) * 50 + 50) : null;

  let posH = 0, negH = 0;
  for (const n of news || []) {
    const t = String(n.title || '');
    if (POS_WORDS.test(t)) posH++;
    if (NEG_WORDS.test(t)) negH++;
  }
  const newsTotal = posH + negH;
  const newsScore = newsTotal ? Math.round(((posH - negH) / newsTotal) * 40 + 50) : 50;

  const smtAdj = smt?.bias === 'bull' ? 12 : smt?.bias === 'bear' ? -12 : 0;

  let sum = tfScore * 0.45 + newsScore * 0.25;
  let wSum = 0.7;
  if (wlScore !== null) { sum += wlScore * 0.30; wSum += 0.30; }
  const score = Math.max(0, Math.min(100, Math.round(sum / wSum + smtAdj)));
  const bias = score >= 62 ? 'bull' : score <= 38 ? 'bear' : 'neutral';
  const label = score >= 70 ? 'Strong Greed / Bullish'
    : score >= 58 ? 'Bullish'
      : score <= 30 ? 'Strong Fear / Bearish'
        : score <= 42 ? 'Bearish'
          : 'Neutral / Mixed';

  return {
    score,
    bias,
    label,
    tfBreadth: `${tfBull}↑ / ${tfBear}↓ of ${validTfs.length} TFs`,
    wlBreadth: wlTotal ? `${wlAdv} green / ${wlDec} red` : 'No live ticks',
    newsTone: newsTotal ? `${posH} pos / ${negH} neg headlines` : 'Neutral headlines',
    smtNote: smt?.signals?.length ? smt.signals[0].label : 'Neutral',
  };
}

/**
 * Full 4-Stage Top-Down Funnel:
 * 1) Independent Multi-TF Reports (1W, 1D, 1H, 15m)
 * 2) Independent EMA+RSI Verification Audit
 * 3) Parallel Branches: Price Action/SMC, EMA+RSI, SMT, Sentiment, Macro/News
 * 4) Cross-Check Gate -> ONE Final Conclusion (BUY / SELL / WAIT)
 */
export async function runMtfBrain({
  ins,
  currentTf,
  currentBars,
  fetchBarsFn,
  smt,
  events = [],
  news = [],
  watchlistTicks = [],
  baseSnap = null,
}) {
  const tfSet = [...new Set([...MTF_LIST])];
  const fetched = await Promise.allSettled(
    tfSet.map(async (tf) => {
      if (tf === currentTf && currentBars?.close?.length >= 25) return { tf, bars: currentBars };
      const rows = await fetchBarsFn(tf);
      return { tf, bars: rows };
    })
  );

  const tfReports = fetched.map((res, idx) => {
    const tf = tfSet[idx];
    if (res.status !== 'fulfilled' || !res.value?.bars) {
      return analyzeSingleTf(tf, null);
    }
    return analyzeSingleTf(tf, res.value.bars);
  });

  const valid = tfReports.filter((r) => r.available);
  const wSum = valid.reduce((s, r) => s + r.weight, 0) || 1;
  const paScore = Math.round(valid.reduce((s, r) => s + r.pa.score * r.weight, 0) / wSum);
  const erScore = Math.round(valid.reduce((s, r) => s + r.emaRsi.score * r.weight, 0) / wSum);
  const paBias = scoreToBias(paScore);
  const erBias = scoreToBias(erScore);

  const sentiment = computeMarketSentiment({ tfReports, watchlistTicks, news, smt });

  const highEvents = (events || []).filter((e) => /high/i.test(String(e.impact || '')));
  const imminentHigh = highEvents.filter((e) => {
    const diff = e.timeMs - Date.now();
    return diff > -30 * 60 * 1000 && diff < 6 * 3600 * 1000;
  });
  const newsRisk = imminentHigh.length ? 'HIGH' : highEvents.length ? 'MEDIUM' : 'LOW';
  const macroBias = newsRisk === 'HIGH' ? 'warn' : 'neutral';

  const smtBias = smt?.available && smt.signals?.length ? (smt.bias || 'neutral') : 'neutral';

  // --- Stage 4: Cross-Check Both Reports + All Branches ---
  const htf = valid.filter((r) => r.tf === '1W' || r.tf === '1D');
  const ltf = valid.filter((r) => r.tf === '1H' || r.tf === '15m');
  const htfAvg = htf.length ? Math.round(htf.reduce((s, r) => s + (r.pa.score + r.emaRsi.score) / 2, 0) / htf.length) : 50;
  const ltfAvg = ltf.length ? Math.round(ltf.reduce((s, r) => s + (r.pa.score + r.emaRsi.score) / 2, 0) / ltf.length) : 50;
  const htfBias = scoreToBias(htfAvg);
  const ltfBias = scoreToBias(ltfAvg);

  const conflicts = [];
  if (paBias !== 'neutral' && erBias !== 'neutral' && paBias !== erBias) {
    conflicts.push(`PA/SMC (${biasLabel(paBias)}) vs EMA+RSI (${biasLabel(erBias)}) disagree`);
  }
  if (htfBias !== 'neutral' && ltfBias !== 'neutral' && htfBias !== ltfBias) {
    conflicts.push(`HTF 1W/1D (${biasLabel(htfBias)}) vs LTF 1H/15m (${biasLabel(ltfBias)}) pullback/conflict`);
  }
  if (smtBias !== 'neutral' && paBias !== 'neutral' && smtBias !== paBias) {
    conflicts.push(`SMT (${biasLabel(smtBias)}) opposes PA/SMC (${biasLabel(paBias)})`);
  }
  if (sentiment.bias !== 'neutral' && paBias !== 'neutral' && sentiment.bias !== paBias) {
    conflicts.push(`Sentiment (${biasLabel(sentiment.bias)}) diverges from PA/SMC (${biasLabel(paBias)})`);
  }
  if (newsRisk === 'HIGH') {
    conflicts.push(`High-impact macro event imminent (${imminentHigh[0]?.title || 'News'})`);
  }

  // Weighted final brain score (0..100, 0 = max bear, 50 = neutral, 100 = max bull)
  const smtScore = smtBias === 'bull' ? 80 : smtBias === 'bear' ? 20 : 50;
  const finalScore = Math.max(0, Math.min(100, Math.round(
    paScore * 0.35 + erScore * 0.30 + sentiment.score * 0.20 + smtScore * 0.15
  )));

  const bullCount = [paBias, erBias, sentiment.bias, smtBias].filter((x) => x === 'bull').length;
  const bearCount = [paBias, erBias, sentiment.bias, smtBias].filter((x) => x === 'bear').length;
  const agreementPct = Math.round((Math.max(bullCount, bearCount) / 4) * 100);

  // Strict Final Decision Gate
  let action = 'WAIT';
  let tier = 'HOLD';
  if (newsRisk !== 'HIGH' && conflicts.length === 0) {
    if (finalScore >= 62 && paBias === 'bull' && erBias === 'bull') { action = 'BUY'; tier = 'HIGH-CONVICTION'; }
    else if (finalScore <= 38 && paBias === 'bear' && erBias === 'bear') { action = 'SELL'; tier = 'HIGH-CONVICTION'; }
  }
  if (action === 'WAIT' && newsRisk !== 'HIGH' && paBias === erBias && paBias !== 'neutral' && conflicts.length <= 1) {
    if (finalScore >= 60 && paBias === 'bull') { action = 'BUY'; tier = 'RETEST ONLY'; }
    else if (finalScore <= 40 && paBias === 'bear') { action = 'SELL'; tier = 'RETEST ONLY'; }
  }

  // Top 3 crystal-clear reasons explaining the final conclusion
  const topReasons = [];
  topReasons.push(`PA/SMC Multi-TF: ${biasLabel(paBias)} (${paScore}/100) · HTF ${biasLabel(htfBias)} vs LTF ${biasLabel(ltfBias)}`);
  topReasons.push(`EMA+RSI Verify: ${biasLabel(erBias)} (${erScore}/100) · ${valid.filter((r) => r.matchStatus === 'MATCH').length}/${valid.length} TFs confirm PA`);
  topReasons.push(`Sentiment ${sentiment.score}/100 (${sentiment.label})${smtBias !== 'neutral' ? ` · ${biasLabel(smtBias)} SMT` : ''}`);

  const whyDiff = valid.length >= 2
    ? `Har TF alag dikhta hai kyunki ${valid.map((r) => `${r.tf}=${r.role} (${r.pa.label})`).join(' · ')}.`
    : 'Multiple timeframes loaded.';

  let plan = null;
  if (action !== 'WAIT' && baseSnap?.conf?.setup) {
    const s = baseSnap.conf.setup;
    if ((action === 'BUY' && s.side === 'LONG') || (action === 'SELL' && s.side === 'SHORT')) {
      plan = {
        side: s.side,
        entry: s.entry,
        sl: s.sl,
        tp1: s.tp1,
        rr: s.rr,
        beWr: (100 / (1 + s.rr)).toFixed(0),
      };
    }
  }

  const waitFor = action === 'WAIT'
    ? (conflicts.length
      ? `Wait until conflict clears: ${conflicts[0]}.`
      : 'Wait for both PA/SMC and EMA+RSI to agree on 1D + 1H with a trigger candle.')
    : null;

  return {
    ins,
    generatedAt: new Date().toISOString(),
    tfReports,
    whyDiff,
    branches: {
      priceAction: { name: 'PA / SMC (MTF)', score: paScore, bias: paBias, label: biasLabel(paBias), note: `HTF ${biasLabel(htfBias)} · LTF ${biasLabel(ltfBias)}` },
      emaRsi: { name: 'EMA + RSI Verify', score: erScore, bias: erBias, label: biasLabel(erBias), note: `${valid.filter((r) => r.matchStatus === 'MATCH').length}/${valid.length} TFs match PA` },
      smt: { name: 'SMT Divergence', score: smtScore, bias: smtBias, label: biasLabel(smtBias), note: smt?.signals?.length ? smt.signals[0].label : (smt?.reason || 'No div') },
      sentiment: { name: 'Market Sentiment', score: sentiment.score, bias: sentiment.bias, label: sentiment.label, note: `${sentiment.tfBreadth} · ${sentiment.wlBreadth}` },
      macroFinance: { name: 'Macro / Finance', score: newsRisk === 'HIGH' ? 20 : 50, bias: macroBias, label: newsRisk, note: imminentHigh.length ? imminentHigh[0].title : `${highEvents.length} high-impact ahead` },
    },
    sentiment,
    crossCheck: {
      paVsEmaRsi: paBias === erBias && paBias !== 'neutral' ? 'MATCH' : (paBias !== 'neutral' && erBias !== 'neutral' ? 'CONFLICT' : 'PARTIAL'),
      htfVsLtf: htfBias === ltfBias && htfBias !== 'neutral' ? 'MATCH' : (htfBias !== 'neutral' && ltfBias !== 'neutral' ? 'CONFLICT' : 'PARTIAL'),
      agreementPct,
      conflicts,
      finalScore,
    },
    conclusion: {
      action,
      tier,
      headline: action === 'WAIT' ? 'WAIT — Funnel Conflict / Hold' : `${action} — ${tier}`,
      finalScore,
      topReasons,
      conflicts,
      waitFor,
      plan,
    },
  };
}
