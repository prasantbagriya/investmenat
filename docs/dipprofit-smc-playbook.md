# InvestMant — Distilled Dipprofit SMC / ICT / IFVG Trading Playbook

Structured execution rules extracted from public educational guides at `https://www.dipprofit.com/` and implemented directly inside [smc.js](file:///e:/Apps/inv---0/public/mws-charts/js/quant/smc.js), [ai.js](file:///e:/Apps/inv---0/public/mws-charts/js/app/panels/ai.js), and [clientGemini.ts](file:///e:/Apps/inv---0/src/services/clientGemini.ts).

## Core Institutional Concepts Implemented
1. **Market Structure (`BOS` & `CHoCH`):** Confirmed swing HH/HL vs LH/LL structure breaks.
2. **Order Blocks (OB):** Last opposing candle before a strong displacement impulse (`>= 1.15 * ATR`).
3. **Fair Value Gaps (FVG):** Unmitigated 3-candle price imbalances (`low[i] > high[i-2]` or `high[i] < low[i-2]`).
4. **Inverse Fair Value Gaps (IFVG):** A prior FVG broken by a **full candle CLOSE** (never wick alone) flips polarity (support ↔ resistance). Entry: breakout close or zone retest. Stop strictly **outside** the zone.
5. **Balanced Price Range (BPR):** Overlap of an opposing Bullish FVG and Bearish FVG — high-probability institutional magnet.
6. **Volume Imbalance (VI):** Gap between consecutive candle bodies even if wicks touch.
7. **Mitigation / Breaker Blocks:** Failed Order Blocks closed through cleanly, flipping role for retest entries.
8. **Liquidity Pools & Sweeps (`BSL`/`SSL`/`EQH`/`EQL`):** Equal highs/lows and wick stop-hunts closing back inside.
9. **Inducement (`IDM`):** Minor internal swing sitting in front of a valid Order Block that lures early retail entries before institutions sweep it.
10. **Premium / Discount / Equilibrium (`50%`) / OTE (`61.8%–78.6%`):** Buy in Discount (`<45%`), sell in Premium (`>55%`).
11. **Session Killzones & Silver Bullet Windows:** Asian Range, London Killzone & Silver Bullet, NY Killzone & AM Silver Bullet, NSE Opening/Closing Power Hours.
12. **Cross-Asset SMT Divergence:** Correlated swing non-confirmation (`NIFTY ↔ BANKNIFTY`, `EURUSD ↔ GBPUSD`, `XAUUSD ↔ XAGUSD`, `BTCUSDT ↔ ETHUSDT`).
13. **Candlestick Entry Triggers:** Bullish/Bearish Engulfing, Pin Bar/Hammer, Shooting Star, Doji.
14. **9-Step SMC Checklist + 1% Risk Rule:** Evaluates all conditions, flags mixed/news-risk setups as `WAIT`, computes `R:R` and breakeven win rate (`1 / (1 + R:R)`).
