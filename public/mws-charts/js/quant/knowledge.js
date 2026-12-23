// InvestMant Distilled Trading Playbook & Lightweight RAG Retriever
// Original structured synthesis distilled from Dipprofit's 17 PDF archives (580 pages),
// 142 evergreen educational guides, HowToTrade's 60 chart-pattern guides (0 failed),
// and HowToTrade's 10 trading cheat sheets (0 failed) across SMC/ICT, Price Action,
// Candlesticks, Classical/Continuation/Structural/Harmonic Chart Patterns, Divergence,
// Forex Correlation, Options Greeks/Strategies, Indicators, Risk Math, Macro News & Crypto.

/**
 * Structured single-source-of-truth parameter map for detected chart patterns.
 * Distilled from HowToTrade's 60 chart-pattern guides.
 */
export const PATTERN_SPECS = {
  'double top': { family: 'reversal', bias: 'bear', entryRule: 'Candle close below neckline (conservative: failed retest of broken neckline)', slRule: 'Above 2nd peak + ATR buffer', tpRule: 'Measured height (Peak - Neckline) projected down from neckline', trapNote: 'Aggressive short before neckline break risks W/range continuation' },
  'double bottom': { family: 'reversal', bias: 'bull', entryRule: 'Candle close above neckline (conservative: retest hold of broken neckline)', slRule: 'Below 2nd trough - ATR buffer', tpRule: 'Measured height (Neckline - Trough) projected up from neckline', trapNote: 'Early buy before neckline close risks liquidity sweep lower' },
  'adam & eve double top': { family: 'reversal', bias: 'bear', entryRule: 'Break & close below valley neckline after sharp V-top (Adam) + rounded U-top (Eve)', slRule: 'Above Eve rounded peak + ATR buffer', tpRule: 'Measured height projected down from neckline', trapNote: 'Confirm falling volume on Eve bounce; avoid shorting mid-range' },
  'adam & eve double bottom': { family: 'reversal', bias: 'bull', entryRule: 'Break & close above peak neckline after sharp V-bottom (Adam) + rounded U-bottom (Eve)', slRule: 'Below Eve rounded base - ATR buffer', tpRule: 'Measured height projected up from neckline', trapNote: 'Watch for volume pickup on breakout; low-vol pops fail back inside' },
  'triple top': { family: 'reversal', bias: 'bear', entryRule: 'Candle close below horizontal support neckline after 3 failed highs', slRule: 'Above 3rd peak / resistance cluster + ATR buffer', tpRule: 'Full pattern height projected below neckline', trapNote: '3rd touch can sweep stops above resistance before reversing' },
  'triple bottom': { family: 'reversal', bias: 'bull', entryRule: 'Candle close above horizontal resistance neckline after 3 held lows', slRule: 'Below 3rd trough / support cluster - ATR buffer', tpRule: 'Full pattern height projected above neckline', trapNote: 'False breakdown below 3rd low common before real expansion' },
  'head and shoulders': { family: 'reversal', bias: 'bear', entryRule: 'Candle close below neckline connecting the two troughs (or retest rejection)', slRule: 'Above Right Shoulder high + ATR buffer', tpRule: 'Vertical Head-to-Neckline distance projected down from break', trapNote: 'Never short before neckline breaks; watch sloped-neckline whipsaws' },
  'inverse head and shoulders': { family: 'reversal', bias: 'bull', entryRule: 'Candle close above neckline connecting the two peaks (or retest hold)', slRule: 'Below Right Shoulder low - ATR buffer', tpRule: 'Vertical Neckline-to-Head distance projected up from break', trapNote: 'Shallow breakout without momentum often retests Right Shoulder' },
  'cup and handle': { family: 'continuation', bias: 'bull', entryRule: 'Candle close above cup rim / handle upper trendline (handle <=40% depth)', slRule: 'Below handle low - ATR buffer', tpRule: 'Cup depth (Rim - Bottom) projected above rim breakout', trapNote: 'Sharp V-shaped cup or oversized handle (>50% depth) invalidates setup' },
  'inverse cup and handle': { family: 'reversal', bias: 'bear', entryRule: 'Candle close below inverted cup support rim / handle low', slRule: 'Above handle high + ATR buffer', tpRule: 'Inverted cup depth projected down from rim breakdown', trapNote: 'Ensure clear prior uptrend; sideways drift produces weak follow-through' },
  'ascending triangle': { family: 'continuation', bias: 'bull', entryRule: 'Candle close above flat resistance line (or pullback retest)', slRule: 'Below last higher low inside triangle - ATR buffer', tpRule: 'Widest triangle base height projected up from breakout', trapNote: 'Late-apex breaks (>75% width) lose energy and fake out frequently' },
  'descending triangle': { family: 'continuation', bias: 'bear', entryRule: 'Candle close below flat support line (or pullback retest)', slRule: 'Above last lower high inside triangle + ATR buffer', tpRule: 'Widest triangle base height projected down from breakdown', trapNote: 'Support sweeps that close back inside signal bull trap squeeze' },
  'symmetrical triangle': { family: 'bilateral', bias: 'neutral', entryRule: 'Wait for decisive candle close outside converging line — never guess direction', slRule: 'Opposite side of recent swing pivot inside triangle', tpRule: 'Base height projected from breakout point', trapNote: 'High fakeout rate in low-ADX chop; align with HTF trend + volume' },
  'rising wedge': { family: 'reversal', bias: 'bear', entryRule: 'Candle close below lower rising trendline (confirm momentum divergence)', slRule: 'Above last wedge swing high + ATR buffer', tpRule: 'Base of wedge (lowest starting swing) or measured height', trapNote: 'Strong HTF uptrends can break upward briefly before snapping down' },
  'falling wedge': { family: 'reversal', bias: 'bull', entryRule: 'Candle close above upper falling trendline (confirm RSI/MACD divergence)', slRule: 'Below last wedge swing low - ATR buffer', tpRule: 'Base of wedge (highest starting swing) or measured height', trapNote: 'Wait for close outside resistance — catching lower line knife fails often' },
  'bull flag': { family: 'continuation', bias: 'bull', entryRule: 'Candle close above upper flag channel line after tight counter-trend pullback', slRule: 'Below flag channel low (or 50% pole retrace) - ATR buffer', tpRule: 'Flagpole height projected up from breakout', trapNote: 'Pullback >50% of pole weakens impulse; favor shallow <=38% flags' },
  'bear flag': { family: 'continuation', bias: 'bear', entryRule: 'Candle close below lower flag channel line after tight upward drift', slRule: 'Above flag channel high + ATR buffer', tpRule: 'Flagpole height projected down from breakdown', trapNote: 'Flag lasting too long or retracing >50% turns into range/reversal' },
  'bull pennant': { family: 'continuation', bias: 'bull', entryRule: 'Candle close above converging upper pennant line after sharp pole', slRule: 'Below lower pennant pivot - ATR buffer', tpRule: 'Flagpole height projected up from breakout', trapNote: 'Avoid wide messy pennants; best breaks occur before 75% apex' },
  'bear pennant': { family: 'continuation', bias: 'bear', entryRule: 'Candle close below converging lower pennant line after sharp drop', slRule: 'Above upper pennant pivot + ATR buffer', tpRule: 'Flagpole height projected down from breakdown', trapNote: 'Watch for sharp short-covering spikes above upper line' },
  'rectangle range': { family: 'bilateral', bias: 'neutral', entryRule: 'Trade breakout close outside range boundary (or mean-revert inside with tight SL)', slRule: 'Opposite mid-range or beyond broken boundary + ATR buffer', tpRule: 'Rectangle height projected from breakout point', trapNote: 'Fakeouts common at EQH/EQL boundaries — wait for candle close + retest' },
  'ascending channel': { family: 'continuation', bias: 'bull', entryRule: 'Buy lower channel bounce with trend; reversal short ONLY on decisive breakdown close', slRule: 'Outside channel boundary + ATR buffer', tpRule: 'Opposite channel rail (or channel width on breakout)', trapNote: 'Don\'t short upper rail blindly in strong ADX uptrend' },
  'descending channel': { family: 'continuation', bias: 'bear', entryRule: 'Sell upper channel rejection with trend; reversal long ONLY on breakout close above upper line', slRule: 'Outside channel boundary + ATR buffer', tpRule: 'Opposite channel rail (or channel width on breakout)', trapNote: 'Counter-trend buys inside channel have low R:R until upper rail breaks' },
  'broadening wedge': { family: 'bilateral', bias: 'neutral', entryRule: 'Avoid mid-pattern chases; wait for extreme line rejection + CHoCH or confirmed break', slRule: 'Past outer expanding swing extreme + ATR buffer', tpRule: 'Midline then opposite expanding boundary', trapNote: 'Expanding volatility (megaphone) hunts stops on BOTH sides' },
  'bullish ab=cd': { family: 'harmonic', bias: 'bull', entryRule: 'Buy reversal candle in PRZ D (BC 61.8-78.6% AB; CD 127.2-161.8% BC)', slRule: 'Below D extreme - ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / C level', trapNote: 'Do not limit-buy blindly if displacement blasts past 161.8% BC' },
  'bearish ab=cd': { family: 'harmonic', bias: 'bear', entryRule: 'Sell reversal candle in PRZ D (BC 61.8-78.6% AB; CD 127.2-161.8% BC)', slRule: 'Above D extreme + ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / C level', trapNote: 'Confirm bearish rejection + RSI/MACD exhaustion at D' },
  'bullish bat': { family: 'harmonic', bias: 'bull', entryRule: 'Buy PRZ D at 88.6% XA (B 38.2-50% XA) with rejection candle', slRule: 'Strictly below X point - ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / B-A swings', trapNote: 'Invalid if B exceeds 61.8% XA or price closes cleanly below X' },
  'bearish bat': { family: 'harmonic', bias: 'bear', entryRule: 'Sell PRZ D at 88.6% XA (B 38.2-50% XA) with rejection candle', slRule: 'Strictly above X point + ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / B-A swings', trapNote: 'Invalid if price closes cleanly above X' },
  'bullish butterfly': { family: 'harmonic', bias: 'bull', entryRule: 'Buy PRZ D at 127-161.8% ext of XA/AB (B 78.6% XA; BC 38.2-88.6% AB)', slRule: 'Below 161.8% XA extension / D extreme - ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / B level', trapNote: 'Extended D leg can overshoot in panic spikes — wait for reclaim close' },
  'bearish butterfly': { family: 'harmonic', bias: 'bear', entryRule: 'Sell PRZ D at 127-161.8% ext of XA/AB (B 78.6% XA; BC 38.2-88.6% AB)', slRule: 'Above 161.8% XA extension / D extreme + ATR buffer', tpRule: 'TP1 38.2% AD, TP2 61.8% AD / B level', trapNote: 'Wait for blow-off wick rejection before shorting extension' },
  'bullish crab': { family: 'harmonic', bias: 'bull', entryRule: 'Buy extreme PRZ D at 161.8% XA / 224-361.8% BC (B 38.2-61.8% XA)', slRule: 'Below D extreme / 161.8% XA + buffer (no clean X stop)', tpRule: 'TP1 38.2% CD, TP2 B/A swings', trapNote: 'Extreme extension: require candle close confirmation, never catch falling knife' },
  'bearish crab': { family: 'harmonic', bias: 'bear', entryRule: 'Sell extreme PRZ D at 161.8% XA / 224-361.8% BC (B 38.2-61.8% XA)', slRule: 'Above D extreme / 161.8% XA + buffer', tpRule: 'TP1 38.2% CD, TP2 B/A swings', trapNote: 'High-momentum blow-offs can stretch past 161.8% before snapping' },
  'bullish cypher': { family: 'harmonic', bias: 'bull', entryRule: 'Buy PRZ D at 78.6% XC (B 38.2-61.8% XA; C 127.2-141.4% XA)', slRule: 'Strictly below X point - ATR buffer', tpRule: 'TP1 38.2% CD, TP2 61.8% CD / A-B levels', trapNote: 'Strict ratio rule: C must stay inside 127.2-141.4% XA' },
  'bearish cypher': { family: 'harmonic', bias: 'bear', entryRule: 'Sell PRZ D at 78.6% XC (B 38.2-61.8% XA; C 127.2-141.4% XA)', slRule: 'Strictly above X point + ATR buffer', tpRule: 'TP1 38.2% CD, TP2 61.8% CD / A-B levels', trapNote: 'Strict ratio rule: invalid if price closes past X' },
  'bullish shark': { family: 'harmonic', bias: 'bull', entryRule: 'Buy reversal at C (88.6-113% OX; AB 113-161.8% XA; BC 161.8-224% XA)', slRule: 'Past 113% OX / D invalidation + ATR buffer', tpRule: 'TP1 50% BC, TP2 61.8% BC / A-B swings', trapNote: 'Fast mean-reversion leg; take partial profits aggressively at 50% BC' },
  'bearish shark': { family: 'harmonic', bias: 'bear', entryRule: 'Sell reversal at C (88.6-113% OX; AB 113-161.8% XA; BC 161.8-224% XA)', slRule: 'Past 113% OX / D invalidation + ATR buffer', tpRule: 'TP1 50% BC, TP2 61.8% BC / A-B swings', trapNote: 'Aggressive stop-run structure; wait for momentum turn' },
};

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
    title: 'Candlestick Pattern Confirmation (Dipprofit + HowToTrade Guides)',
    tags: ['candle', 'candlestick', 'engulfing', 'hammer', 'pin bar', 'shooting star', 'hanging man', 'doji', 'gravestone', 'dragonfly', 'doji star', 'spinning top', 'morning star', 'evening star', 'abandoned baby', 'piercing', 'dark cloud', 'marubozu', 'harami', 'inside bar', 'inside day', '3 bar', 'three bar', 'three white soldiers', 'three black crows', 'tweezer', 'three methods', 'gap three', 'window', 'separating line', 'trigger', 'confirmation'],
    rules: [
      'Context First: Candlestick signals are execution triggers ONLY at key locations (S/R, OB, IFVG, Demand/Supply, Trendline, Pattern Neckline/PRZ) — never mid-range noise.',
      'Reversal Singles & Pairs: Pin Bar / Hammer / Shooting Star (wick >= 2x body, tiny opposing wick; works as reversal or continuation), Gravestone/Dragonfly Doji, Bullish/Bearish Engulfing, Harami, Tweezer Top/Bottom (matching highs/lows at trend extreme), Abandoned Baby (gap-isolated doji).',
      '3-to-5 Bar Reversal & Momentum: Morning/Evening Star, Three Inside Up/Down (Harami + 3rd bar closes beyond bar-1 open), 5-bar Breakaway, Three White Soldiers (3 strong ascending bull closes), Three Black Crows (3 strong descending bear closes), 3-Bar Play (strong impulse bar + tight <=50% rest bar + breakout trigger bar).',
      'Continuation & Gap Candles: Marubozu (full-body momentum close), Rising/Falling Three Methods (5-bar pause inside bar-1 range), Upside/Downside Gap Three Methods, Rising/Falling Windows (unfilled gaps act as S/R), Separating Lines, Inside Bar / Inside Day (mother + baby compression breakout).',
      'Confirmation Rule: Wait for full candle CLOSE confirmation (never act on unclosed flat/forming tip bars); pair Doji/Spinning Top with breakout close + RSI/MACD/Fib confluence.',
    ],
  },
  {
    id: 'chart_patterns',
    title: 'Classical Reversal Patterns (HowToTrade 60-Page Guide)',
    tags: ['pattern', 'double top', 'double bottom', 'adam and eve', 'adam', 'eve', 'triple top', 'triple bottom', 'quadruple bottom', 'head and shoulders', 'inverse head', 'cup and handle', 'inverse cup', 'rounding bottom', 'rounding top', 'neckline', 'measured move', 'reversal', 'dow theory', 'false breakout', 'trap'],
    rules: [
      'Neckline Discipline: Double Top/Bottom, Adam & Eve (sharp V-spike + wide rounded U), Triple Top/Bottom, Quadruple Bottom (4 lows within ~2%), Head & Shoulders / Inverse H&S, and Cup & Handle ALL require a full candle CLOSE through the neckline/rim (conservative entry: pullback retest hold).',
      'Stop Loss & Invalidation: H&S / Inverse H&S SL strictly past Right Shoulder extreme; Double/Triple Top/Bottom SL past final peak/trough + ATR buffer; Cup & Handle SL below handle low (invalid if handle retraces >50% of cup).',
      'Measured Move Target: Project full vertical pattern height (Peak-to-Neckline, Head-to-Neckline, or Cup Depth) from the breakout point. Take partial TP1 at nearest S/R / Fib level.',
      'False Breakout & Volume Filter: Require volume expansion + MACD/RSI divergence confirmation; low-volume breaks straight into HTF liquidity/EQH/EQL often snap back inside.',
      'Cheat-Sheet 3-Step Discipline: (1) Match the pattern to the prior trend, (2) Confirm broader HTF market context (never short a weak reversal into strong HTF bull trend), (3) Confirm with volume — NEVER force a pattern to fit.',
    ],
  },
  {
    id: 'chart_patterns_continuation',
    title: 'Continuation, Wedge, Triangle & Channel Patterns (HowToTrade)',
    tags: ['flag', 'bull flag', 'bear flag', 'high tight flag', 'pennant', 'triangle', 'ascending triangle', 'descending triangle', 'symmetrical triangle', 'wedge', 'rising wedge', 'falling wedge', 'rectangle', 'channel', 'descending channel', 'ascending channel', 'broadening', 'trendline', 'continuation', 'breakout'],
    rules: [
      'Flags & Pennants: Require a strong flagpole impulse before tight counter-trend consolidation. Bull/Bear Flag = parallel channel; Pennant = converging mini-triangle. High Tight Flag requires shallow pullback (<=25% of strong pole). Project flagpole height from breakout.',
      'Triangles: Ascending (flat top, rising lows -> bull bias), Descending (flat bottom, falling highs -> bear bias), Symmetrical (bilateral -> NEVER guess direction before candle close break). Project widest base height; avoid late-apex breaks (>75% width).',
      'Wedges (Context Matters): Rising Wedge (converging upward lines) breaks down most often as bearish reversal/continuation; Falling Wedge (converging downward lines) breaks up as bullish reversal/continuation. Confirm with RSI/MACD divergence.',
      'Rectangles & Channels: Bullish/Bearish Rectangle = horizontal range (wait for breakout close or trade extremes with tight SL); Ascending/Descending Channel = trade with channel slope until a decisive boundary close signals reversal.',
    ],
  },
  {
    id: 'chart_patterns_structural',
    title: 'Structural, Cycle & Divergence Patterns (HowToTrade)',
    tags: ['diamond', 'island reversal', 'parabolic', 'wyckoff', 'accumulation', 'distribution', 'spring', 'upthrust', 'abc', 'correction', 'elliott', 'wave', 'divergence', 'regular divergence', 'hidden divergence', 'obv', 'cci', 'stochastic'],
    rules: [
      'Diamond Top/Bottom: Broadening swings followed by converging swings (rare major reversal). Enter on trendline break close; target full diamond vertical height.',
      'Island Reversal: Group of bars isolated by two opposing gaps (exhaustion gap + breakaway gap). Strong reversal signal with SL past island extreme.',
      'Parabolic Arc: Accelerating trend along a curved support line — high blow-off risk. Exit/reverse only on decisive curve breakdown close (SL past climax high).',
      'Wyckoff Accumulation / Distribution: Identify sideways Trading Range after markup/markdown; watch Spring (false breakdown stop-hunt below support) or Upthrust (false breakout above resistance) + rising volume SOS/SOW close break before entering.',
      'Simple ABC Correction & Divergence: Valid ABC needs >=10% pullback, wave B smallest, wave C not shortest. Regular divergence (RSI/MACD/Stoch/CCI/OBV) warns of reversal exhaustion; Hidden divergence confirms trend continuation.',
    ],
  },
  {
    id: 'chart_patterns_harmonic',
    title: 'Harmonic & Wolfe Wave Ratio Specs (HowToTrade Exact Ratios)',
    tags: ['harmonic', 'ab=cd', 'abcd', 'xabcd', 'bat', 'butterfly', 'crab', 'cypher', 'shark', 'gartley', 'three drives', 'wolfe', 'wolfe wave', 'prz', 'fibonacci', 'ratio', 'sweet zone'],
    rules: [
      'AB=CD: BC retraces 61.8%-78.6% of AB; CD extends 127.2%-161.8% of BC (matching AB length). Enter reversal candle at D; TP 38.2%-61.8% AD.',
      'Bat: B retraces 38.2%-50% of XA; D completes at 88.6% XA PRZ. Strict SL past X point.',
      'Butterfly: B retraces 78.6% of XA; BC retraces 38.2%-88.6% of AB; CD extends 127%-161.8% of AB/XA beyond X. Wait for rejection wick at extension.',
      'Crab: B retraces 38.2%-61.8% of XA; BC retraces 38.2%-88.6% of AB; extreme CD reaches 161.8% XA and 224%-361.8% BC. C never passes A; confirm turn before entry.',
      'Cypher: B retraces 38.2%-61.8% of XA; C extends 127.2%-141.4% of XA; enter D with strict SL beyond X.',
      'Shark: AB extends 113%-161.8% of XA; BC extends 161.8%-224% of XA; C sits at 88.6%-113% of OX. SL at 113% OX/D; TP 50%-61.8% BC.',
      'Three Drives & Wolfe Wave: Three Drives needs pullbacks at 61.8%-78.6% and drives extending 127.2%-161.8% with symmetrical timing. Wolfe Wave (5 converging points) targets the extended 1-4 Profit Line intersection.',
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
      'Stock Indicators Cheat-Sheet Confluence (7-Tool Matrix): Combine MA (trend/dynamic S&R), MACD (momentum), RSI (extremes/div), Bollinger Bands (volatility/squeeze), Fibonacci Retracements (pullback zones), OBV (volume accumulation/distribution), and Stochastic (range timing).',
    ],
  },
  {
    id: 'cheat_divergence',
    title: 'Divergence Cheat Sheet: Regular, Hidden & Exaggerated (RSI / MACD)',
    tags: ['divergence', 'regular divergence', 'hidden divergence', 'exaggerated', 'rsi divergence', 'macd divergence', 'oscillator', 'stochastic', 'cci', 'obv', 'exhaustion', 'continuation'],
    rules: [
      'Regular Bearish (Reversal SELL): Price makes Higher High (HH), oscillator (RSI/MACD/Stoch/CCI/OBV) makes Lower High (LH). Warns of upside exhaustion.',
      'Regular Bullish (Reversal BUY): Price makes Lower Low (LL), oscillator makes Higher Low (HL). Warns of downside exhaustion.',
      'Hidden Bearish (Continuation SELL): Price makes Lower High (LH), oscillator makes Higher High (HH) in a downtrend.',
      'Hidden Bullish (Continuation BUY): Price makes Higher Low (HL), oscillator makes Lower Low (LL) in an uptrend.',
      'Confirmation Rule: Divergence is CONFLUENCE, never a standalone entry. Always wait for the confirmation candle to CLOSE + Fib/S&R/OB/pattern alignment.',
    ],
  },
  {
    id: 'cheat_forex_corr',
    title: 'Forex Correlation Cheat Sheet: Risk Stacking & Hedging Matrix',
    tags: ['correlation', 'correlated', 'hedge', 'hedging', 'eurusd', 'gbpusd', 'audusd', 'nzdusd', 'usdjpy', 'gbpjpy', 'eurjpy', 'cadjpy', 'eurchf', 'dxy', 'usd', 'jpy', 'metals', 'xauusd', 'xagusd', 'portfolio', 'exposure'],
    rules: [
      'High Positive FX Pairs: AUDUSD <-> NZDUSD (tight commodity-FX tie), EURUSD <-> GBPUSD (Euro/UK tie), and JPY-cross cluster (EURJPY / GBPJPY / CADJPY / USDJPY / NZDJPY).',
      'Negative Correlation Example: EURCHF <-> EURJPY historically diverge; use correlation checks for hedging or catching laggard moves — never double up unknowingly.',
      'No Duplicate Leg Stacking: Going LONG EURUSD + LONG GBPUSD doubles SHORT_USD exposure; going LONG USDJPY + LONG GBPJPY doubles SHORT_JPY exposure. Keep max 1 same-dir Metals (XAU/XAG), max 1 same-dir JPY cross, max 2 same-dir USD legs.',
      'Divergence Between Correlated Pairs (SMT): When one correlated pair sweeps/breaks a swing high/low and its sister refuses, institutional liquidity divergence strengthens the setup.',
    ],
  },
  {
    id: 'cheat_options_greeks',
    title: 'Options Greeks & Strategies Cheat Sheet (ITM / ATM / OTM)',
    tags: ['option', 'options', 'greek', 'greeks', 'delta', 'gamma', 'theta', 'vega', 'rho', 'iv', 'implied volatility', 'expiry', 'call', 'put', 'itm', 'atm', 'otm', 'spread', 'straddle', 'iron condor', 'hedge', 'nifty', 'banknifty', 'sensex'],
    rules: [
      'Delta (Direction): Expected option price change per 1-point move in underlying (higher ITM, ~0.50 ATM, lower OTM).',
      'Gamma (Acceleration): Rate of change of Delta per 1-point move in underlying — spikes sharply near ATM close to expiry (pin/whipsaw risk!).',
      'Theta (Time Decay): Daily premium erosion as expiration approaches — hurts naked option buyers, favors defined-risk credit spreads.',
      'Vega (Volatility) & Rho (Rates): Vega measures sensitivity to 1% IV change (watch IV crush after earnings/events/RBI/Fed!); Rho measures sensitivity to interest-rate changes (mainly longer-dated contracts).',
      'Structure Rule: Prefer defined-risk spreads or hedging over naked directional bets when IV is elevated or expiry is imminent.',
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
    if (mod.id === 'candlesticks' && ((snap?.candle?.bias && snap.candle.bias !== 'neutral') || /inside|3-bar|three |tweezer|harami|pin bar/i.test(String(snap?.candle?.signal || '')))) sc += 2.5;
    // Live detected chart-pattern family boosts (HowToTrade 60-page corpus)
    const livePats = snap?.pat?.patterns || [];
    if (livePats.length) {
      const fams = new Set(livePats.slice(0, 2).map((p) => p.family || ''));
      const names = livePats.slice(0, 2).map((p) => String(p.type || '').toLowerCase()).join(' ');
      if (mod.id === 'chart_patterns' && (fams.has('reversal') || /double |triple |head and shoulders|cup and handle/.test(names))) sc += 4;
      if (mod.id === 'chart_patterns_continuation' && (fams.has('continuation') || fams.has('bilateral') || /flag|pennant|triangle|wedge|channel|rectangle|broadening/.test(names))) sc += 4;
      if (mod.id === 'chart_patterns_harmonic' && fams.has('harmonic')) sc += 5;
      if (mod.id === 'chart_patterns_structural' && (fams.has('structural') || /diamond|island|parabolic|wyckoff|abc/.test(names))) sc += 4;
    }
    if (mod.id === 'chart_patterns_structural' && snap?.div?.length) sc += 2;
    if (mod.id === 'cheat_divergence' && (snap?.div?.length || /diverg/.test(q))) sc += 4;
    if (mod.id === 'cheat_forex_corr' && (/mt5|fx|oanda|xau|xag|eurusd|gbpusd|audusd|nzdusd|usdjpy|gbpjpy|eurjpy/.test(sym) || /correl|hedge|jpy|usd leg|dxy|stack/.test(q))) sc += 3.5;
    if (mod.id === 'cheat_options_greeks' && /option|greek|delta|gamma|theta|vega|rho|implied vol|\biv\b|call|put|expiry|straddle|condor|spread/.test(q)) sc += 5;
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
    'RETRIEVED PLAYBOOK MODULES (Dipprofit + HowToTrade 60 Patterns & 10 Cheat Sheets + Tickertape — apply strictly):',
    ...modules.map((m) => `[${m.title}]\n${m.rules.map((r) => `- ${r}`).join('\n')}`),
  ].join('\n\n');
}
