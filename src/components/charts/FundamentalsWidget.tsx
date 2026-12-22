import React, { memo, useEffect, useState } from 'react';
import { RefreshCw, TrendingUp, TrendingDown, Sparkles, ShieldCheck, AlertTriangle } from 'lucide-react';
import { getBinanceTicker24hr, getBinanceOpenInterest, getBinanceFundingRate } from '../../services/binanceApi';
import { clientChat } from '../../services/clientGemini';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

interface FundamentalsWidgetProps {
  instrumentKey: string;
}

const ISIN_TO_YAHOO: Record<string, { yahoo: string; name: string; exch: string; currency: string }> = {
  'INE002A01018': { yahoo: 'RELIANCE.NS', name: 'Reliance Industries Ltd', exch: 'NSE', currency: '₹' },
  'INE467B01029': { yahoo: 'TCS.NS', name: 'Tata Consultancy Services Ltd', exch: 'NSE', currency: '₹' },
  'INE009A01021': { yahoo: 'INFY.NS', name: 'Infosys Ltd', exch: 'NSE', currency: '₹' },
  'INE040A01034': { yahoo: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exch: 'NSE', currency: '₹' },
  'INE090A01021': { yahoo: 'ICICIBANK.NS', name: 'ICICI Bank Ltd', exch: 'NSE', currency: '₹' },
  'INE075A01022': { yahoo: 'WIPRO.NS', name: 'Wipro Ltd', exch: 'NSE', currency: '₹' },
  'INE062A01020': { yahoo: 'SBIN.NS', name: 'State Bank of India', exch: 'NSE', currency: '₹' },
  'INE296A01024': { yahoo: 'BAJFINANCE.NS', name: 'Bajaj Finance Ltd', exch: 'NSE', currency: '₹' },
  'INE397D01024': { yahoo: 'BHARTIARTL.NS', name: 'Bharti Airtel Ltd', exch: 'NSE', currency: '₹' },
  'INE018A01030': { yahoo: 'LT.NS', name: 'Larsen & Toubro Ltd', exch: 'NSE', currency: '₹' },
};

function resolveYahoo(rawKey: string): { yahoo: string; label: string; exch: string; currency: string; isCrypto: boolean } {
  const s = (rawKey || '').trim();
  const up = s.toUpperCase();
  if (up.startsWith('BINANCE:') || up.endsWith('USDT')) {
    const clean = up.replace('BINANCE:', '');
    return { yahoo: clean, label: clean, exch: 'BINANCE', currency: '$', isCrypto: true };
  }
  for (const [isin, meta] of Object.entries(ISIN_TO_YAHOO)) {
    if (up.includes(isin)) return { yahoo: meta.yahoo, label: meta.name, exch: meta.exch, currency: meta.currency, isCrypto: false };
  }
  if (up.includes('NIFTY BANK') || up.includes('BANKNIFTY')) return { yahoo: '^NSEBANK', label: 'Nifty Bank Index', exch: 'NSE', currency: '₹', isCrypto: false };
  if (up.includes('NIFTY')) return { yahoo: '^NSEI', label: 'Nifty 50 Index', exch: 'NSE', currency: '₹', isCrypto: false };
  if (up.includes('SENSEX')) return { yahoo: '^BSESN', label: 'BSE Sensex 30 Index', exch: 'BSE', currency: '₹', isCrypto: false };
  if (up.includes('XAU') || up.includes('GOLD')) return { yahoo: 'GC=F', label: 'Gold Futures (XAU/USD)', exch: 'COMEX', currency: '$', isCrypto: false };
  if (up.includes('XAG') || up.includes('SILVER')) return { yahoo: 'SI=F', label: 'Silver Futures (XAG/USD)', exch: 'COMEX', currency: '$', isCrypto: false };
  if (up.includes('EURUSD')) return { yahoo: 'EURUSD=X', label: 'EUR / USD', exch: 'FX', currency: '', isCrypto: false };
  const clean = up.replace(/^NSE:/, '').replace(/^BSE:/, '').replace(/^MT5:/, '').replace(/\|.*$/, '').trim();
  if (clean.includes('.') || clean.includes('=') || clean.startsWith('^')) {
    return { yahoo: clean, label: clean, exch: 'MKT', currency: clean.endsWith('.NS') || clean.endsWith('.BO') ? '₹' : '$', isCrypto: false };
  }
  return { yahoo: `${clean}.NS`, label: clean, exch: 'NSE', currency: '₹', isCrypto: false };
}

function calcSma(arr: number[], period: number): number | null {
  if (arr.length < period) return null;
  let sum = 0;
  for (let i = arr.length - period; i < arr.length; i++) sum += arr[i];
  return sum / period;
}

function calcRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

const FundamentalsWidget = ({ instrumentKey }: FundamentalsWidgetProps) => {
  const [cryptoData, setCryptoData] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [aiFaLoading, setAiFaLoading] = useState(false);
  const [aiFaReport, setAiFaReport] = useState('');
  const [aiFaErr, setAiFaErr] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const info = resolveYahoo(instrumentKey);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setIsLoading(true);
      setError(null);
      setMetrics(null);
      setCryptoData(null);
      try {
        if (info.isCrypto) {
          const [ticker, oi, funding] = await Promise.all([
            getBinanceTicker24hr(info.yahoo),
            getBinanceOpenInterest(info.yahoo).catch(() => null),
            getBinanceFundingRate(info.yahoo).catch(() => null),
          ]);
          if (active) setCryptoData({ ticker, oi, funding });
          return;
        }

        // Fetch real 1D historical bars & live price from Cloudflare Worker (open CORS, zero API key needed)
        const [histRes, qRes] = await Promise.all([
          fetch(`${CF_PROXY}/api/yahoo/history?symbol=${encodeURIComponent(info.yahoo)}&tf=1D`, { signal: AbortSignal.timeout(9000) }),
          fetch(`${CF_PROXY}/api/stock-price?symbol=${encodeURIComponent(info.yahoo)}`, { signal: AbortSignal.timeout(7000) }).catch(() => null),
        ]);
        const histJson = histRes.ok ? await histRes.json() : null;
        const qJson = qRes && qRes.ok ? await qRes.json() : null;
        const bars: any[] = histJson?.bars || [];
        if (!bars.length) throw new Error('Live market metrics unavailable for this symbol.');

        const closes = bars.map((b) => Number(b.close)).filter(Number.isFinite);
        const lastBar = bars[bars.length - 1];
        const prevBar = bars[bars.length - 2] || lastBar;
        const price = Number(qJson?.currentPrice || lastBar.close);
        const prevClose = Number(prevBar.close || price);
        const chg = price - prevClose;
        const chgp = qJson?.dayChangePercent != null ? Number(qJson.dayChangePercent) : (prevClose > 0 ? (chg / prevClose) * 100 : 0);

        const last252 = bars.slice(-252);
        const hi52 = Math.max(...last252.map((b) => Number(b.high)));
        const lo52 = Math.min(...last252.map((b) => Number(b.low)));
        const avgVol20 = calcSma(bars.map((b) => Number(b.volume || 0)), 20) || 0;
        const sma20 = calcSma(closes, 20);
        const sma50 = calcSma(closes, 50);
        const sma200 = calcSma(closes, 200);
        const rsi14 = calcRsi(closes, 14);

        const ret = (days: number) => {
          if (closes.length <= days) return null;
          const base = closes[closes.length - 1 - days];
          return base > 0 ? ((price - base) / base) * 100 : null;
        };

        // Annualized Volatility (20D daily log-returns * sqrt(252))
        const rets: number[] = [];
        for (let i = Math.max(1, closes.length - 30); i < closes.length; i++) {
          if (closes[i - 1] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
        }
        const mean = rets.reduce((s, x) => s + x, 0) / Math.max(1, rets.length);
        const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, rets.length);
        const annVol = Math.sqrt(variance) * Math.sqrt(252) * 100;

        if (active) {
          setMetrics({
            name: qJson?.longName || info.label,
            symbol: qJson?.symbol || info.yahoo,
            exch: info.exch,
            currency: info.currency,
            price,
            chg,
            chgp,
            dayHigh: lastBar.high,
            dayLow: lastBar.low,
            volume: lastBar.volume || 0,
            avgVol20,
            hi52,
            lo52,
            pos52: hi52 > lo52 ? ((price - lo52) / (hi52 - lo52)) * 100 : 50,
            sma20,
            sma50,
            sma200,
            rsi14,
            ret1m: ret(21),
            ret3m: ret(63),
            ret6m: ret(126),
            ret1y: ret(250),
            annVol,
            barsLoaded: bars.length,
          });
        }
      } catch (err: any) {
        if (active) setError(err.message || 'Failed to load metrics.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [info.yahoo, info.isCrypto]);

  if (isLoading) {
    return (
      <div className="w-full h-full min-h-[280px] bg-white flex flex-col items-center justify-center p-6">
        <RefreshCw className="animate-spin text-slate-900 w-7 h-7 mb-2" />
        <p className="text-xs text-slate-700 font-medium">Loading live profile & key metrics...</p>
      </div>
    );
  }

  if (info.isCrypto && cryptoData?.ticker) {
    const { ticker, oi, funding } = cryptoData;
    const isUp = parseFloat(ticker.priceChangePercent) >= 0;
    return (
      <div className="w-full bg-white p-4 space-y-4">
        <div className="border-b border-slate-200 pb-3">
          <p className="text-xs font-semibold text-slate-500">BINANCE · CRYPTO DERIVATIVES</p>
          <h2 className="text-xl font-bold text-slate-900 mt-0.5">{info.yahoo}</h2>
          <div className="flex items-baseline gap-3 mt-1">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              ${parseFloat(ticker.lastPrice).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
            <span className={`text-sm font-semibold ${isUp ? 'text-emerald-600' : 'text-rose-600'}`}>
              {isUp ? '+' : ''}{parseFloat(ticker.priceChangePercent).toFixed(2)}%
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><div className="text-slate-500">24h High</div><div className="font-bold text-slate-950 mt-0.5 font-mono">${parseFloat(ticker.highPrice).toLocaleString()}</div></div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><div className="text-slate-500">24h Low</div><div className="font-bold text-slate-950 mt-0.5 font-mono">${parseFloat(ticker.lowPrice).toLocaleString()}</div></div>
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><div className="text-slate-500">24h Volume (USDT)</div><div className="font-bold text-slate-950 mt-0.5 font-mono">${(parseFloat(ticker.quoteVolume) / 1e6).toFixed(2)}M</div></div>
          {oi && <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><div className="text-slate-500">Open Interest</div><div className="font-bold text-slate-950 mt-0.5 font-mono">{parseFloat(oi.openInterest).toLocaleString()}</div></div>}
          {funding && <div className="bg-slate-50 p-3 rounded-xl border border-slate-200"><div className="text-slate-500">Funding Rate</div><div className="font-bold text-slate-950 mt-0.5 font-mono">{(parseFloat(funding.lastFundingRate) * 100).toFixed(4)}%</div></div>}
        </div>
      </div>
    );
  }

  if (error || !metrics) {
    return (
      <div className="w-full min-h-[260px] bg-white p-6 flex flex-col items-center justify-center text-center">
        <h3 className="text-sm font-semibold text-slate-900">{info.label}</h3>
        <p className="text-xs text-slate-600 mt-1">{error || 'Metrics unavailable right now.'}</p>
      </div>
    );
  }

  const fmtP = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? 'N/A' : `${metrics.currency}${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const fmtRet = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? 'N/A' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;

  const isUp = metrics.chgp >= 0;
  const trendLabel = metrics.sma50 && metrics.sma200
    ? metrics.price > metrics.sma50 && metrics.sma50 > metrics.sma200
      ? 'Strong Uptrend (Above SMA 50/200)'
      : metrics.price < metrics.sma50 && metrics.sma50 < metrics.sma200
        ? 'Downtrend (Below SMA 50/200)'
        : 'Mixed / Consolidation'
    : 'N/A';

  return (
    <div className="w-full bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{metrics.exch} · {metrics.symbol} · Live Market Metrics</p>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-0.5">{metrics.name}</h2>
          <div className="flex items-baseline gap-2.5 mt-1">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-950">{fmtP(metrics.price)}</span>
            <span className={`inline-flex items-center gap-1 text-sm font-semibold ${isUp ? 'text-emerald-600' : 'text-rose-600'}`}>
              {isUp ? <TrendingUp size={15} /> : <TrendingDown size={15} />}
              {fmtRet(metrics.chgp)}
            </span>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-900 border border-slate-200">
          {trendLabel}
        </span>
      </div>

      {/* 52-Week Range Bar */}
      <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
        <div className="flex justify-between text-xs font-medium text-slate-600 mb-1.5">
          <span>52W Low: <b className="text-slate-900 font-mono">{fmtP(metrics.lo52)}</b></span>
          <span className="font-semibold text-slate-900">{metrics.pos52.toFixed(0)}% of 52W Range</span>
          <span>52W High: <b className="text-slate-900 font-mono">{fmtP(metrics.hi52)}</b></span>
        </div>
        <div className="relative h-2 bg-slate-200 rounded-full overflow-hidden">
          <div className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500 w-full opacity-70" />
          <div
            className="absolute top-0 bottom-0 w-1.5 bg-slate-950 rounded-full"
            style={{ left: `calc(${Math.max(2, Math.min(98, metrics.pos52))}% - 3px)` }}
          />
        </div>
      </div>

      {/* Key Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        {[
          { k: 'Day Range', v: `${fmtP(metrics.dayLow)} - ${fmtP(metrics.dayHigh)}` },
          { k: 'Volume (Last Bar)', v: metrics.volume > 0 ? metrics.volume.toLocaleString('en-IN') : 'Index (N/A)' },
          { k: '20D Avg Volume', v: metrics.avgVol20 > 0 ? Math.round(metrics.avgVol20).toLocaleString('en-IN') : 'Index (N/A)' },
          { k: 'Annualized Volatility', v: `${metrics.annVol.toFixed(1)}%` },
          { k: 'SMA 20', v: fmtP(metrics.sma20) },
          { k: 'SMA 50', v: fmtP(metrics.sma50) },
          { k: 'SMA 200', v: fmtP(metrics.sma200) },
          { k: 'RSI (14)', v: metrics.rsi14 != null ? metrics.rsi14.toFixed(1) : 'N/A' },
        ].map((m) => (
          <div key={m.k} className="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="text-slate-500 text-[11px]">{m.k}</div>
            <div className="font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">{m.v}</div>
          </div>
        ))}
      </div>

      {/* Returns Strip */}
      <div>
        <h4 className="text-xs font-semibold text-slate-900 mb-2">Historical Performance Returns ({metrics.barsLoaded} daily bars)</h4>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          {[
            { k: '1M Return', v: metrics.ret1m },
            { k: '3M Return', v: metrics.ret3m },
            { k: '6M Return', v: metrics.ret6m },
            { k: '1Y Return', v: metrics.ret1y },
          ].map((r) => (
            <div key={r.k} className="bg-white p-3 rounded-xl border border-slate-200 flex items-center justify-between">
              <span className="text-slate-600">{r.k}</span>
              <span className={`font-bold font-mono tabular-nums ${(r.v ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {fmtRet(r.v)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Step-by-Step Fundamental Framework (Tickertape + Asset-Specific) */}
      {(() => {
        const symUp = `${metrics.exch} ${metrics.symbol}`.toUpperCase();
        const isCryptoAsset = /BINANCE|BTC|ETH|SOL|USDT|XRP|DOGE|BNB/.test(symUp);
        const isFxAsset = /XAU|XAG|GC=F|SI=F|EURUSD|GBPUSD|USDJPY|AUDUSD|GBPJPY|=X/.test(symUp);
        const steps = isCryptoAsset
          ? [
            { t: '1. Tokenomics & Dilution', d: 'Check Market Cap vs FDV, circulating supply %, and upcoming token unlock schedule.' },
            { t: '2. Network & Revenue', d: 'Verify active addresses, TVL growth, real protocol fees vs token emissions.' },
            { t: '3. Derivatives Structure', d: 'Cross-check Open Interest + Price matrix, Funding crowding & liquidation heat.' },
            { t: '4. Macro & Flows', d: 'Track DXY, US rate policy, stablecoin net mints & spot ETF inflows/outflows.' },
          ]
          : isFxAsset
            ? [
              { t: '1. Central Bank Divergence', d: 'Compare policy rate paths (Fed / RBI / ECB / BoE / BoJ) driving primary trend.' },
              { t: '2. Macro Print Surprise', d: 'Watch CPI, PCE, NFP & GDP vs consensus on the Economic Calendar (Red Folder).' },
              { t: '3. Real Yields & DXY', d: 'Track US real yields & DXY direction (especially critical for Gold/XAU & Silver).' },
              { t: '4. Risk Sentiment & Carry', d: 'Assess geopolitical safe-haven bids, trade balance & swap/rollover cost.' },
            ]
            : [
              { t: '1. Macro / Economy', d: 'Check GDP, inflation, RBI/Fed interest rates, INR/USD & sector policy tailwinds.' },
              { t: '2. Industry (Porter 5 + PEST)', d: 'Assess rivalry, entry barriers, buyer/supplier power, substitutes & lifecycle.' },
              { t: '3. Qualitative & Moat', d: 'Business model scalability, brand/cost moat, governance, Annual Report & Investor Deck.' },
              { t: '4. 3 Financial Statements', d: '3–5Y P&L growth, Balance Sheet solvency & verify Operating Cash Flow (OCF) >= Net Profit.' },
              { t: '5. Key Ratios', d: 'ROE (check not debt-inflated!), ROCE, D/E ratio, P/E vs peers & P/B (banks/asset-heavy).' },
              { t: '6. Red Flags & SWOT', d: 'Check Promoter Pledging, falling promoter/FII/DII stake, receivables spike & auditor notes.' },
              { t: '7. Intrinsic Value + Timing', d: 'Demand margin of safety vs fair value, then time entry using SMA200/SMC structure.' },
            ];

        const runAiFa = async () => {
          setAiFaLoading(true);
          setAiFaErr('');
          try {
            const ctx = `ASSET: ${metrics.name} (${metrics.symbol}, ${metrics.exch})\nLIVE PRICE: ${fmtP(metrics.price)} (${fmtRet(metrics.chgp)})\n52W RANGE: ${fmtP(metrics.lo52)} - ${fmtP(metrics.hi52)} (${metrics.pos52.toFixed(0)}% position)\nTREND REGIME: ${trendLabel} | SMA20=${fmtP(metrics.sma20)}, SMA50=${fmtP(metrics.sma50)}, SMA200=${fmtP(metrics.sma200)}, RSI14=${metrics.rsi14?.toFixed(1) ?? 'N/A'}\nANN VOL: ${metrics.annVol.toFixed(1)}% | Vol=${metrics.volume} vs 20D Avg=${Math.round(metrics.avgVol20)}\nRETURNS: 1M=${fmtRet(metrics.ret1m)}, 3M=${fmtRet(metrics.ret3m)}, 6M=${fmtRet(metrics.ret6m)}, 1Y=${fmtRet(metrics.ret1y)}\nFRAMEWORK:\n${steps.map((s) => `- ${s.t}: ${s.d}`).join('\n')}`;
            const res = await clientChat(
              `Prepare a concise, honest Hinglish deep fundamental analysis brief for ${metrics.name} following the exact framework steps above. NEVER invent fake P/E, ROE, ROCE, or Promoter Pledging numbers — explicitly mark which filing metrics the user should verify on Tickertape/Screener, give clear Strengths/Risks/Red Flags to check, and finish with how the live price regime/52W/RSI supports or warns against entry.`,
              ctx
            );
            setAiFaReport(res.reply || '');
          } catch (e: any) {
            setAiFaErr(e?.message || 'AI fundamental report failed.');
          } finally {
            setAiFaLoading(false);
          }
        };

        return (
          <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                <ShieldCheck size={15} className="text-emerald-600" />
                {isCryptoAsset ? 'Crypto Fundamental & Tokenomics Checklist' : isFxAsset ? 'Macro & Central-Bank Fundamental Checklist' : 'Tickertape 7-Step Fundamental Checklist'}
              </div>
              <button
                type="button"
                onClick={runAiFa}
                disabled={aiFaLoading}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
              >
                <Sparkles size={12} /> {aiFaLoading ? 'Generating…' : 'AI Deep FA Report'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {steps.map((s) => (
                <div key={s.t} className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="text-[11px] font-bold text-slate-900">{s.t}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">{s.d}</div>
                </div>
              ))}
            </div>
            {!isCryptoAsset && !isFxAsset && (
              <div className="flex items-start gap-1.5 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                <span><b>Honesty Note:</b> Price/52W/SMA/RSI/Vol/Returns above are LIVE. Audited filing ratios (P/E, P/B, ROE, ROCE, D/E, OCF, Promoter Pledging) require Screener/Tickertape filings or a paid fundamentals API — never rely on guessed numbers.</span>
              </div>
            )}
            {aiFaErr && <div className="text-xs text-rose-600 font-medium">{aiFaErr}</div>}
            {aiFaReport && (
              <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs text-slate-800 leading-relaxed max-h-80 overflow-y-auto space-y-1">
                {aiFaReport.split(/\r?\n/).map((raw, i) => {
                  const line = raw.trim();
                  if (!line || /^[-*_]{3,}$/.test(line)) return null;
                  const hMatch = line.match(/^#{1,6}\s+(.*)$/);
                  const text = hMatch ? hMatch[1].replace(/\*\*/g, '') : line;
                  const parts = text.split(/(\*\*[^*]+\*\*)/g).map((p, j) =>
                    p.startsWith('**') && p.endsWith('**') ? <strong key={j} className="text-slate-950 font-semibold">{p.slice(2, -2)}</strong> : p
                  );
                  if (hMatch) return <h4 key={i} className="font-bold text-slate-950 pt-1">{parts}</h4>;
                  const bMatch = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+\.\s+(.*)$/);
                  if (bMatch) return <div key={i} className="pl-3 relative before:content-['•'] before:absolute before:left-0.5 before:text-slate-400">{parts}</div>;
                  return <p key={i}>{parts}</p>;
                })}
              </div>
            )}
          </div>
        );
      })()}

      <p className="text-[11px] text-slate-500">
        Powered by live Cloudflare Market Proxy (Yahoo Finance daily history) + Binance Futures stats for crypto.
      </p>
    </div>
  );
};

export default memo(FundamentalsWidget);
