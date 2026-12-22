// InvestMant Distilled Trading Playbook & Lightweight RAG Retriever
// Original structured synthesis distilled from Dipprofit's 17 PDF archives (580 pages)
// and 142 evergreen educational guides across SMC/ICT, Price Action, Candlesticks,
// Chart Patterns, Technical Indicators, Risk Math, Execution, Macro News, and Crypto Microstructure.

export const PLAYBOOK_MODULES = [
  {
    id: 'smc_ict',
    title: 'SMC / ICT & Institutional Order Flow',
    tags: ['smc', 'ict', 'ifvg', 'fvg', 'bpr', 'ob', 'order block', 'breaker', 'mitigation', 'idm', 'inducement', 'liquidity', 'sweep', 'bos', 'choch', 'ote', 'discount', 'premium', 'killzone', 'silver bullet', 'smt', 'setup', 'overall', 'full', 'entry', 'stop'],
    rules: [
      'Structure: BOS confirms trend continuation; CHoCH is the first structural break warning of reversal. Always align LTF entry with HTF bias.',
      'Fair Value Gap (FVG) & IFVG: A valid Inverse FVG (IFVG) requires a full CANDLE CLOSE through a prior FVG — never a wick sweep alone. Enter on breakout close or retest.',
      'Balanced Price Range (BPR): Overlap between opposing Bullish and Bearish FVGs creates a high-probability magnet/reaction zone.',
      'Breaker / Mitigation Block: A failed Order Block cleanly closed through flips polarity (demand -> supply or supply -> demand) for retest entries.',
      'Inducement (IDM) Trap: Do not blindly buy/sell the first internal swing before an OB. Retail stops cluster at IDM; wait for IDM sweep into Discount (<45%) or Premium (>55%) / OTE (61.8%-78.6%).',
      'SMC Entry Styles: Reversal entry (sweep -> CHoCH -> OB/FVG/IFVG retest) vs Continuation flip entry (BOS -> pullback to fresh OB/BPR). Place SL strictly OUTSIDE the zone.',
      'Killzones & SMT: Favor London/NY Killzones, Silver Bullet windows, and NSE Opening/Closing Power Hours. Cross-asset SMT divergence strengthens sweep validity.',
    ],
  },
  {
    id: 'supply_demand',
    title: 'Supply & Demand Zone Rules',
    tags: ['supply', 'demand', 'zone', 'rbr', 'dbr', 'rbd', 'dbd', 'base', 'imbalance', 'mitigation', 'fresh', 'retest', 'wick', 'sr', 'support', 'resistance'],
    rules: [
      'Zone Quality: Valid S/D zones come from consolidation bases followed by strong momentum displacement candles (high body-to-range ratio).',
      'Fresh vs Tested: First retest of a fresh/unmitigated zone holds highest probability; each subsequent touch absorbs orders and weakens the zone.',
      'Wick Concentration: Clusters of long rejection wicks mark aggressive absorption; anchor stop loss past the zone distal line + ATR buffer.',
    ],
  },
  {
    id: 'candlesticks',
    title: 'Candlestick Pattern Confirmation (24-Pattern Guide)',
    tags: ['candle', 'candlestick', 'engulfing', 'hammer', 'pin bar', 'shooting star', 'hanging man', 'doji', 'morning star', 'evening star', 'piercing', 'dark cloud', 'marubozu', 'harami', 'inside bar', 'three methods', 'trigger', 'confirmation'],
    rules: [
      'Context First: Candlestick patterns are triggers ONLY at key locations (S/R, OB, IFVG, Demand/Supply, Trendline) — never in mid-range noise.',
      'Reversal Signals: Bullish/Bearish Engulfing, Hammer / Inverted Hammer, Shooting Star, Morning/Evening Star (3-bar), Piercing Line, Dark Cloud Cover.',
      'Continuation & Indecision: Rising/Falling Three Methods and strong Marubozu confirm impulse; Doji and Inside Bar signal compression/breakout watch.',
      'Confirmation Rule: Require candle CLOSE confirmation (e.g., Engulfing closes beyond prior body; Pin Bar wick >= 2x body with small opposing wick).',
    ],
  },
  {
    id: 'chart_patterns',
    title: 'Chart Patterns, Price Action & Dow Theory',
    tags: ['pattern', 'double top', 'double bottom', 'head and shoulders', 'triangle', 'wedge', 'flag', 'pennant', 'cup', 'neckline', 'breakout', 'false breakout', 'trap', 'dow theory', 'trendline', 'price action'],
    rules: [
      'Dow Theory Phases: Primary trends move via accumulation, public participation, and distribution; confirm breaks with volume expansion.',
      'Reversal Patterns: Double Top/Bottom and Head & Shoulders require neckline candle-close break (conservative entry: retest of broken neckline).',
      'Measured Move: Target height of pattern projected from neckline/breakout point; invalidate if price closes decisively back inside pattern.',
      'False Breakout Filter: Most breakouts fail on thin volume or straight into HTF liquidity/EQH/EQL. Require retest hold or displacement close.',
    ],
  },
  {
    id: 'indicators_trend_mom',
    title: 'Indicators: RSI, MACD, Moving Averages, Stochastic & Ichimoku',
    tags: ['rsi', 'macd', 'ema', 'sma', 'moving average', 'crossover', 'golden cross', 'death cross', 'histogram', 'divergence', 'stochastic', 'ichimoku', 'adx', 'trend', 'momentum'],
    rules: [
      'Moving Averages: EMA 20/50/200 stacking defines dynamic trend alignment and pullback support/resistance. Avoid crossover whipsaws when ADX < 20.',
      'RSI (14): Regular divergence warns of momentum exhaustion near extremes; Hidden divergence signals trend continuation. RSI stays overbought/oversold in strong trends.',
      'MACD (12,26,9): Histogram contraction warns of slowing momentum BEFORE the MACD/Signal line cross. Zero-line side filters macro trend direction.',
      'Stochastic & Ichimoku: Use Stochastic %K/%D divergence near range boundaries; use Ichimoku cloud thickness/position for dynamic trend & equilibrium bias.',
    ],
  },
  {
    id: 'indicators_vol_atr',
    title: 'Volatility: Bollinger Bands Squeeze & ATR Stop Loss',
    tags: ['bollinger', 'bb', 'squeeze', 'band', 'walk', 'bandwidth', 'atr', 'stop loss', 'stop', 'chandelier', 'trailing', 'volatility', 'wick'],
    rules: [
      'Bollinger Bands (20,2): Define price as relatively high/low vs recent volatility. A band touch is NOT a reversal signal — price can walk the band in strong trends.',
      'BB Squeeze: Low bandwidth (bottom ~20% percentile) warns of volatility compression and upcoming expansion, NOT breakout direction. Wait for close outside band + volume/SMC alignment.',
      'ATR Stop Loss: Place stops at structure + 1.5x ATR (intraday/tight) to 2.0x ATR (swing) to survive normal wick noise, then shrink position size to keep dollar/INR risk fixed.',
      'Chandelier Exit: Trail longs below Highest High(22) - 3x ATR; trail shorts above Lowest Low(22) + 3x ATR to lock in trend gains without choking winners.',
    ],
  },
  {
    id: 'risk_math',
    title: 'Risk Math: 1% Rule, Breakeven WR, Expectancy & Half Kelly',
    tags: ['risk', 'kelly', 'half kelly', 'expectancy', 'breakeven', 'win rate', 'rr', 'r:r', 'position size', 'lot', 'qty', 'drawdown', 'daily loss', 'sharpe', 'margin', 'leverage', 'money management', 'setup'],
    rules: [
      'Fixed Fractional Risk: Cap risk at 0.5%-1% of equity per trade. Position Qty = (Account * Risk%) / |Entry - Stop|.',
      'Breakeven Win Rate: BE_WR = 1 / (1 + R:R). At 1:2 R:R you only need 33.3% wins to break even; at 1:1.5 you need 40%.',
      'Expectancy: E = (Win% * AvgWin) - (Loss% * AvgLoss). Positive expectancy over a large sample beats chasing high win rate alone.',
      'Kelly Criterion: f* = (b*p - q) / b (where b = AvgWin/AvgLoss, p = win%, q = 1-p). Never trade Full Kelly — use Quarter/Half Kelly (or cap at 1%-2%) to control drawdowns.',
      'Daily Loss Limit & Drawdown: A -50% drawdown requires +100% to recover. Enforce a hard daily stop (e.g., 2%-3% or 2 consecutive losses) to eliminate tilt.',
    ],
  },
  {
    id: 'styles_execution',
    title: 'Trading Styles, Hedging & Order Execution',
    tags: ['scalp', 'scalping', 'day trade', 'day trading', 'intraday', 'swing', 'hedg', 'hedge', 'hedging', 'oco', 'gtc', 'ioc', 'fok', 'slippage', 'swap', 'rollover', 'pip', 'spread', 'execution', 'broker'],
    rules: [
      'Style Matching: Scalping (1m-5m, tight spreads, killzones), Day Trading (5m-1H, session highs/lows, flat before close), Swing Trading (4H-1D, wider 2x ATR stops, HTF structure).',
      'Hedging: Offsetting correlated/opposite exposure caps downside during uncertain macro shocks, but watch spread/swap costs and avoid locking permanent losing legs without an exit plan.',
      'Order Types: Use OCO (One-Cancels-the-Other) to pair TP & SL; understand GTC/IOC/FOK time-in-force, slippage during news, and rollover/swap fees on overnight FX positions.',
    ],
  },
  {
    id: 'macro_news',
    title: 'Forex Factory Macro Events & Sentiment Risk',
    tags: ['news', 'macro', 'forex factory', 'nfp', 'cpi', 'fomc', 'fed', 'rate', 'rbi', 'ecb', 'boe', 'boj', 'calendar', 'straddle', 'sentiment', 'fear', 'greed', 'intervention'],
    rules: [
      'High-Impact News Filter: Central bank rate decisions (Fed/RBI/ECB/BoE/BoJ), CPI, NFP, and PCE spike spreads and slippage; avoid opening fresh tight-stop positions right before release.',
      'NFP Straddle Warning: Placing blind pre-news buy/sell stops risks double-wick whipsaws. Wait for initial liquidity sweep + post-news structure reclaim.',
      'Rate Divergence: Relative central-bank policy expectations drive multi-week FX trends more reliably than single headline prints.',
    ],
  },
  {
    id: 'crypto_micro',
    title: 'Crypto Derivatives: Open Interest, Funding & Liquidations',
    tags: ['crypto', 'btc', 'eth', 'open interest', 'oi', 'funding', 'squeeze', 'short squeeze', 'dead cat', 'liquidation', 'mark price', 'last price', 'adl', 'auto-deleveraging', 'perpetual', 'futures', 'options expiry'],
    rules: [
      'OI + Price Matrix: Price Up + OI Up = fresh longs (trend continuation); Price Up + OI Down = short covering (fragile rally); Price Down + OI Up = fresh shorts; Price Down + OI Down = long liquidation flush.',
      'Negative Funding Rate: Crowded shorts paying longs increases short-squeeze risk when price reclaims a sweep or IFVG level.',
      'Dead Cat Bounce vs Reversal: Low-volume relief bounces with falling OI that reject beneath prior supply/Breaker are often traps.',
      'Liquidation Safety: Exchanges liquidate on Mark Price (not Last Price); verify ATR stop sits well BEFORE liquidation price to prevent ADL/forced closure.',
    ],
  },
  {
    id: 'fundamentals_equity',
    title: 'Fundamental Analysis: Tickertape 7-Step Equity Framework',
    tags: ['fundamental', 'fundamentals', 'tickertape', 'valuation', 'intrinsic', 'pe', 'p/e', 'pb', 'p/b', 'roe', 'roce', 'debt', 'cash flow', 'ocf', 'fcf', 'balance sheet', 'income statement', 'profit', 'promoter', 'pledging', 'moat', 'swot', 'porter', 'pest', 'annual report', 'governance', 'red flag', 'stock', 'equity', 'long term', 'invest'],
    rules: [
      'Step 1 — Macro/Economy: Assess GDP growth, inflation, RBI/Fed interest rates, INR/USD currency, and policy cycle before picking stocks.',
      'Step 2 — Industry Structure: Apply Porter Five Forces (rivalry, new entrants, supplier/buyer power, substitutes) + PEST (Political, Economic, Social, Tech) + lifecycle (emerging vs mature vs declining).',
      'Step 3 — Qualitative Company Quality: Evaluate business model scalability, competitive moat (brand, patents, switching costs, network effects), management integrity, governance, Annual Report & Investor Presentations.',
      'Step 4 — Financial Statements (3-5Y Growth): Check P&L revenue/margin trend, Balance Sheet solvency, and ALWAYS verify Operating Cash Flow (OCF) tracks or exceeds Net Profit (paper profits without cash = warning).',
      'Step 5 — Core Ratios: ROE (watch out for debt-inflated ROE!), ROCE (capital efficiency incl. debt), Debt-to-Equity (low leverage safety), P/E vs historical/peers, P/B (crucial for banks & asset-heavy firms).',
      'Step 6 — Red Flags & SWOT: Check Promoter Pledging (high/rising pledge risks forced liquidation dumps!), falling promoter/FII/DII stakes, rising receivables vs sales, contingent liabilities, and auditor qualifications.',
      'Step 7 — Valuation & Timing: Compare Intrinsic Value vs Market Price for margin of safety, THEN combine with chart structure/SMC/EMA200 before timing entry.',
    ],
  },
  {
    id: 'fundamentals_fx_crypto',
    title: 'Macro & Fundamental Framework: Forex, Gold & Crypto',
    tags: ['forex', 'gold', 'xau', 'silver', 'xag', 'dxy', 'yield', 'real yield', 'central bank', 'rbi', 'fed', 'boj', 'ecb', 'boe', 'tokenomics', 'fdv', 'tvl', 'unlock', 'halving', 'onchain', 'on-chain', 'etf', 'stablecoin'],
    rules: [
      'Forex Fundamentals: Compare central-bank rate differentials (Fed vs ECB/BoE/BoJ/RBI), CPI/PCE/NFP/GDP surprise trends, current account/trade balance, and risk-on vs risk-off capital flows.',
      'Gold / Silver Macro: Real US yields (TIPs), DXY direction, central-bank bullion buying, inflation expectations, and geopolitical safe-haven demand drive primary swings.',
      'Crypto Fundamentals & Tokenomics: Compare Market Cap vs FDV (unlock dilution risk!), circulating supply schedule, TVL/active addresses/protocol revenue, stablecoin & spot ETF inflows, and smart-contract/centralization audits.',
    ],
  },
];

/**
 * Retrieves top relevant playbook modules for a question + live chart snapshot (lightweight RAG).
 */
export function retrievePlaybook(query = '', snap = null, maxModules = 4) {
  const q = String(query || '').toLowerCase();
  const sym = `${snap?.ins?.display || ''} ${snap?.ins?.symbol || ''} ${snap?.ins?.exch || ''}`.toLowerCase();
  const scores = new Map();

  for (const mod of PLAYBOOK_MODULES) {
    let sc = 0;
    for (const tag of mod.tags) {
      if (q.includes(tag)) sc += tag.length > 4 ? 4 : 2;
    }
    // Signal-aware automatic context boost
    if (mod.id === 'smc_ict') sc += 3;
    if (mod.id === 'risk_math' && (snap?.conf?.setup || /risk|sl|stop|tp|qty|size|kelly|wr|rr/.test(q))) sc += 3;
    if (mod.id === 'indicators_vol_atr' && snap?.indSig?.bb?.squeeze) sc += 4;
    if (mod.id === 'indicators_trend_mom' && (snap?.div?.length || snap?.indSig?.macd?.cross)) sc += 2.5;
    if (mod.id === 'macro_news' && snap?.conf?.newsRisk === 'HIGH') sc += 5;
    if (mod.id === 'crypto_micro' && /binance|mudrex|btc|eth|sol|usdt|crypto/.test(sym)) sc += 4;
    if (mod.id === 'fundamentals_equity' && (/nse|bse/.test(sym) || /fundamental|valuation|pe\b|pb\b|roe|roce|debt|promoter|pledg|cash flow|moat|swot|invest|long.?term/.test(q))) sc += 4.5;
    if (mod.id === 'fundamentals_fx_crypto' && (/mt5|fx|oanda|xau|xag|gold|silver|eur|gbp|jpy|binance|mudrex|btc|eth|sol|crypto/.test(sym) || /tokenomics|fdv|tvl|yield|dxy|macro|fundamental/.test(q))) sc += 4;
    if (mod.id === 'candlesticks' && snap?.candle?.bias && snap.candle.bias !== 'neutral') sc += 2;
    scores.set(mod.id, sc);
  }

  return PLAYBOOK_MODULES
    .map((m) => ({ mod: m, score: scores.get(m.id) || 0 }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxModules)
    .map((x) => x.mod);
}

/**
 * Formats retrieved playbook modules into compact prompt context for Gemini AI.
 */
export function formatPlaybookContext(modules) {
  if (!modules || !modules.length) return '';
  return [
    'RETRIEVED PLAYBOOK MODULES (Dipprofit + Tickertape Fundamental Framework — apply strictly):',
    ...modules.map((m) => `[${m.title}]\n${m.rules.map((r) => `- ${r}`).join('\n')}`),
  ].join('\n\n');
}
