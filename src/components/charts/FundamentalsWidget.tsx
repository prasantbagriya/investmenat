import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  LineChart,
  Line,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  Cell,
} from 'recharts';
import {
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { getBinanceTicker24hr, getBinanceOpenInterest, getBinanceFundingRate } from '../../services/binanceApi';
import { clientChat } from '../../services/clientGemini';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

interface FundamentalsWidgetProps {
  instrumentKey: string;
}

type SubTab = 'overview' | 'pnl' | 'balance' | 'cashflow' | 'ai';

interface FinancialRow {
  date: string;
  revenue?: number;
  grossProfit?: number;
  operatingIncome?: number;
  ebitda?: number;
  pretaxIncome?: number;
  taxProvision?: number;
  netIncome?: number;
  interestExpense?: number;
  operatingCashFlow?: number;
  capex?: number;
  freeCashFlow?: number;
  totalAssets?: number;
  currentAssets?: number;
  totalLiabilities?: number;
  currentLiabilities?: number;
  totalDebt?: number;
  cash?: number;
  netDebt?: number;
  equity?: number;
  shares?: number;
}

const ISIN_TO_YAHOO: Record<string, { yahoo: string; name: string; exch: string; currency: string }> = {
  INE002A01018: { yahoo: 'RELIANCE.NS', name: 'Reliance Industries Ltd', exch: 'NSE', currency: '₹' },
  INE467B01029: { yahoo: 'TCS.NS', name: 'Tata Consultancy Services Ltd', exch: 'NSE', currency: '₹' },
  INE009A01021: { yahoo: 'INFY.NS', name: 'Infosys Ltd', exch: 'NSE', currency: '₹' },
  INE040A01034: { yahoo: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exch: 'NSE', currency: '₹' },
  INE090A01021: { yahoo: 'ICICIBANK.NS', name: 'ICICI Bank Ltd', exch: 'NSE', currency: '₹' },
  INE075A01022: { yahoo: 'WIPRO.NS', name: 'Wipro Ltd', exch: 'NSE', currency: '₹' },
  INE062A01020: { yahoo: 'SBIN.NS', name: 'State Bank of India', exch: 'NSE', currency: '₹' },
  INE296A01024: { yahoo: 'BAJFINANCE.NS', name: 'Bajaj Finance Ltd', exch: 'NSE', currency: '₹' },
  INE397D01024: { yahoo: 'BHARTIARTL.NS', name: 'Bharti Airtel Ltd', exch: 'NSE', currency: '₹' },
  INE018A01030: { yahoo: 'LT.NS', name: 'Larsen & Toubro Ltd', exch: 'NSE', currency: '₹' },
};

const FX_PAIRS = new Set([
  'EURUSD', 'GBPUSD', 'USDJPY', 'GBPJPY', 'AUDUSD', 'NZDUSD', 'USDCAD', 'USDCHF', 'EURJPY', 'EURGBP', 'AUDJPY', 'USDINR', 'EURINR', 'GBPINR',
]);

const GLOBAL_EQUITIES = new Set([
  'AAPL', 'MSFT', 'NVDA', 'TSLA', 'GOOGL', 'GOOG', 'AMZN', 'META', 'NFLX', 'AMD', 'INTC', 'AVGO', 'SPY', 'QQQ', 'DIA', 'IWM', 'GLD', 'SLV', 'BABA', 'TSM',
]);

function resolveYahoo(rawKey: string) {
  const up = (rawKey || '').trim().toUpperCase();
  const bare = up.replace(/^(BINANCE|CRYPTO|MUDREX|MT5|OANDA|FX|TVC|NSE|BSE|US|GLOBAL):/, '').replace(/[\/\-_ ]/g, '').replace(/\|.*$/, '').replace(/\.P$/, '');
  if (up.startsWith('BINANCE:') || up.startsWith('CRYPTO:') || up.startsWith('MUDREX:') || bare.endsWith('USDT') || bare.endsWith('BUSD') || bare.endsWith('USDC')) {
    const clean = bare.replace(/USD$/, 'USDT');
    const isMetal = clean.startsWith('XAU') || clean.startsWith('XAG');
    if (isMetal && up.startsWith('MUDREX:')) {
      return { yahoo: clean.startsWith('XAU') ? 'GC=F' : 'SI=F', label: clean.startsWith('XAU') ? 'Gold (XAU/USD)' : 'Silver (XAG/USD)', exch: 'COMEX', currency: '$', isCrypto: false, isIndex: true };
    }
    return { yahoo: clean, label: clean, exch: 'BINANCE', currency: '$', isCrypto: true, isIndex: false };
  }
  for (const [isin, meta] of Object.entries(ISIN_TO_YAHOO)) {
    if (up.includes(isin)) return { yahoo: meta.yahoo, label: meta.name, exch: meta.exch, currency: meta.currency, isCrypto: false, isIndex: false };
  }
  if (up.includes('NIFTY BANK') || up.includes('BANKNIFTY')) return { yahoo: '^NSEBANK', label: 'Nifty Bank Index', exch: 'NSE', currency: '₹', isCrypto: false, isIndex: true };
  if (up.includes('NIFTY')) return { yahoo: '^NSEI', label: 'Nifty 50 Index', exch: 'NSE', currency: '₹', isCrypto: false, isIndex: true };
  if (up.includes('SENSEX')) return { yahoo: '^BSESN', label: 'BSE Sensex 30 Index', exch: 'BSE', currency: '₹', isCrypto: false, isIndex: true };
  if (up.includes('XAU') || up.includes('GOLD')) return { yahoo: 'GC=F', label: 'Gold Futures (XAU/USD)', exch: 'COMEX', currency: '$', isCrypto: false, isIndex: true };
  if (up.includes('XAG') || up.includes('SILVER')) return { yahoo: 'SI=F', label: 'Silver Futures (XAG/USD)', exch: 'COMEX', currency: '$', isCrypto: false, isIndex: true };
  if (up.includes('USOIL') || up.includes('CRUDE') || up.includes('WTI')) return { yahoo: 'CL=F', label: 'WTI Crude Oil Futures', exch: 'NYMEX', currency: '$', isCrypto: false, isIndex: true };
  if (up.startsWith('US:') || up.startsWith('GLOBAL:') || GLOBAL_EQUITIES.has(bare)) {
    const sym = up.replace(/^(US|GLOBAL):/, '').trim();
    return { yahoo: sym, label: sym, exch: sym.startsWith('^') ? 'INDEX' : 'US', currency: '$', isCrypto: false, isIndex: sym.startsWith('^') || sym === 'SPY' || sym === 'QQQ' || sym === 'DIA' || sym === 'IWM' };
  }
  if (FX_PAIRS.has(bare)) {
    const label = `${bare.slice(0, 3)} / ${bare.slice(3, 6)}`;
    const cur = bare.endsWith('INR') ? '₹' : '';
    return { yahoo: `${bare}=X`, label, exch: 'FX', currency: cur, isCrypto: false, isIndex: true };
  }
  const clean = up.replace(/^NSE:/, '').replace(/^BSE:/, '').replace(/^MT5:/, '').replace(/\|.*$/, '').trim();
  if (clean.includes('.') || clean.includes('=') || clean.startsWith('^')) {
    const cur = clean.endsWith('.NS') || clean.endsWith('.BO') ? '₹' : clean.includes('=X') ? '' : clean === '^N225' ? '¥' : clean === '^HSI' ? 'HK$' : clean === '^FTSE' ? '£' : clean === '^GDAXI' ? '€' : clean === '^AXJO' ? 'A$' : '$';
    return { yahoo: clean, label: clean, exch: clean.endsWith('.NS') ? 'NSE' : clean.endsWith('.BO') ? 'BSE' : clean.startsWith('^') ? 'INDEX' : 'MKT', currency: cur, isCrypto: false, isIndex: clean.startsWith('^') || clean.includes('=') };
  }
  return { yahoo: `${clean}.NS`, label: clean, exch: 'NSE', currency: '₹', isCrypto: false, isIndex: false };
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
  return 100 - 100 / (1 + gains / losses);
}

function fyLabel(dateStr: string): string {
  const y = Number(dateStr.slice(0, 4));
  const m = Number(dateStr.slice(5, 7));
  if (!y) return dateStr;
  return m <= 3 ? `FY${String(y).slice(-2)}` : `FY${String(y + 1).slice(-2)}`;
}

function qLabel(dateStr: string): string {
  const y = dateStr.slice(2, 4);
  const m = Number(dateStr.slice(5, 7));
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] || '';
  return `${mon}'${y}`;
}

function fmtMoneyCompact(val: number | null | undefined, currency: string): string {
  if (val == null || !Number.isFinite(val)) return '—';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(val);
  if (currency === '₹') {
    const cr = abs / 1e7;
    if (cr >= 100000) return `${sign}₹${(cr / 100000).toFixed(2)}L Cr`;
    return `${sign}₹${cr.toLocaleString('en-IN', { maximumFractionDigits: cr >= 100 ? 0 : 1 })} Cr`;
  }
  if (abs >= 1e12) return `${sign}${currency}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${currency}${(abs / 1e9).toFixed(2)}B`;
  return `${sign}${currency}${(abs / 1e6).toFixed(1)}M`;
}

function toChartUnit(val: number | undefined, currency: string): number {
  if (val == null || !Number.isFinite(val)) return 0;
  return currency === '₹' ? Math.round(val / 1e7) : Number((val / 1e6).toFixed(1));
}

function fmtPct(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function fmtRatio(v: number | null | undefined, suffix = ''): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v.toFixed(2)}${suffix}`;
}

const FundamentalsWidget = ({ instrumentKey }: FundamentalsWidgetProps) => {
  const [subTab, setSubTab] = useState<SubTab>('overview');
  const [pnlMode, setPnlMode] = useState<'annual' | 'quarterly'>('annual');
  const [cryptoData, setCryptoData] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [priceSeries, setPriceSeries] = useState<any[]>([]);
  const [financials, setFinancials] = useState<{ annual: FinancialRow[]; quarterly: FinancialRow[]; currency: string; source: string } | null>(null);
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
      setPriceSeries([]);
      setFinancials(null);
      setCryptoData(null);
      setAiFaReport('');
      setAiFaErr('');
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

        const [histRes, qRes, faRes] = await Promise.all([
          fetch(`${CF_PROXY}/api/yahoo/history?symbol=${encodeURIComponent(info.yahoo)}&tf=1D`, { signal: AbortSignal.timeout(10000) }),
          fetch(`${CF_PROXY}/api/stock-price?symbol=${encodeURIComponent(info.yahoo)}`, { signal: AbortSignal.timeout(7000) }).catch(() => null),
          info.isIndex
            ? Promise.resolve(null)
            : fetch(`${CF_PROXY}/api/fundamentals?symbol=${encodeURIComponent(info.yahoo)}`, { signal: AbortSignal.timeout(12000) }).catch(() => null),
        ]);

        const histJson = histRes.ok ? await histRes.json() : null;
        const qJson = qRes && qRes.ok ? await qRes.json() : null;
        const faJson = faRes && faRes.ok ? await faRes.json() : null;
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

        const rets: number[] = [];
        for (let i = Math.max(1, closes.length - 30); i < closes.length; i++) {
          if (closes[i - 1] > 0) rets.push(Math.log(closes[i] / closes[i - 1]));
        }
        const mean = rets.reduce((s, x) => s + x, 0) / Math.max(1, rets.length);
        const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, rets.length);
        const annVol = Math.sqrt(variance) * Math.sqrt(252) * 100;

        // Build 1Y chart series with rolling SMA20/50/200 (sampled every 2nd bar for crisp speed)
        const startIdx = Math.max(0, bars.length - 252);
        const series: any[] = [];
        for (let i = startIdx; i < bars.length; i++) {
          if (i !== bars.length - 1 && (i - startIdx) % 2 !== 0) continue;
          const b = bars[i];
          const dt = new Date(Number(b.timestamp) * 1000);
          const lbl = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
          const sl20 = i >= 19 ? calcSma(closes.slice(0, i + 1), 20) : null;
          const sl50 = i >= 49 ? calcSma(closes.slice(0, i + 1), 50) : null;
          const sl200 = i >= 199 ? calcSma(closes.slice(0, i + 1), 200) : null;
          series.push({
            date: lbl,
            close: Number(Number(b.close).toFixed(2)),
            sma20: sl20 != null ? Number(sl20.toFixed(2)) : null,
            sma50: sl50 != null ? Number(sl50.toFixed(2)) : null,
            sma200: sl200 != null ? Number(sl200.toFixed(2)) : null,
          });
        }

        if (active) {
          setMetrics({
            name: qJson?.longName || info.label,
            symbol: qJson?.symbol || info.yahoo,
            exch: info.exch,
            currency: info.currency,
            price,
            open: Number(lastBar.open || price),
            prevClose,
            chg,
            chgp,
            dayHigh: Number(lastBar.high || price),
            dayLow: Number(lastBar.low || price),
            dayPos: Number(lastBar.high) > Number(lastBar.low) ? ((price - Number(lastBar.low)) / (Number(lastBar.high) - Number(lastBar.low))) * 100 : 50,
            volume: lastBar.volume || 0,
            avgVol20,
            hi52,
            lo52,
            fromHi52: hi52 > 0 ? ((price / hi52) - 1) * 100 : null,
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
          setPriceSeries(series);
          if (faJson && (Array.isArray(faJson.annual) || Array.isArray(faJson.quarterly))) {
            setFinancials({
              annual: faJson.annual || [],
              quarterly: faJson.quarterly || [],
              currency: faJson.currency || (info.currency === '₹' ? 'INR' : 'USD'),
              source: faJson.source || 'Yahoo Finance Audited Filings',
            });
          }
        }
      } catch (err: any) {
        if (active) setError(err?.message || 'Failed to load fundamentals.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [info.yahoo, info.isCrypto, info.isIndex]);

  const latestAnnual = useMemo(() => {
    const arr = financials?.annual || [];
    return arr.length ? arr[arr.length - 1] : null;
  }, [financials]);

  const computed = useMemo(() => {
    if (!metrics || !latestAnnual) return null;
    const shares = latestAnnual.shares || null;
    const equity = latestAnnual.equity || null;
    const netIncome = latestAnnual.netIncome ?? null;
    const ebit = latestAnnual.operatingIncome ?? null;
    const ebitda = latestAnnual.ebitda ?? null;
    const rev = latestAnnual.revenue ?? null;
    const debt = latestAnnual.totalDebt ?? null;
    const cash = latestAnnual.cash ?? null;
    const netDebt = latestAnnual.netDebt ?? (debt != null && cash != null ? debt - cash : null);
    const assets = latestAnnual.totalAssets ?? null;
    const curAssets = latestAnnual.currentAssets ?? null;
    const curLiab = latestAnnual.currentLiabilities ?? null;
    const ocf = latestAnnual.operatingCashFlow ?? null;
    const fcf = latestAnnual.freeCashFlow ?? null;
    const intExp = latestAnnual.interestExpense ?? null;

    const mcap = shares ? metrics.price * shares : null;
    const eps = shares && netIncome != null ? netIncome / shares : null;
    const bvps = shares && equity ? equity / shares : null;
    const pe = eps && eps > 0 ? metrics.price / eps : null;
    const pb = bvps && bvps > 0 ? metrics.price / bvps : null;
    const roe = equity && netIncome != null ? (netIncome / equity) * 100 : null;
    const capEmp = assets && curLiab ? assets - curLiab : null;
    const roce = capEmp && capEmp > 0 && ebit != null ? (ebit / capEmp) * 100 : null;
    const de = equity && debt != null ? debt / equity : null;
    const currentRatio = curAssets != null && curLiab && curLiab > 0 ? curAssets / curLiab : null;
    const netMargin = rev && netIncome != null ? (netIncome / rev) * 100 : null;
    const opMargin = rev && ebit != null ? (ebit / rev) * 100 : null;
    const ocfToPat = netIncome && netIncome > 0 && ocf != null ? ocf / netIncome : null;
    const fcfYield = mcap && fcf != null ? (fcf / mcap) * 100 : null;
    const ev = mcap != null && netDebt != null ? mcap + netDebt : null;
    const evEbitda = ev != null && ebitda && ebitda > 0 ? ev / ebitda : null;
    const intCov = intExp && intExp > 0 && ebit != null ? ebit / intExp : null;

    return { mcap, eps, bvps, pe, pb, roe, roce, de, currentRatio, netMargin, opMargin, ocfToPat, fcfYield, ev, evEbitda, intCov, fy: fyLabel(latestAnnual.date) };
  }, [metrics, latestAnnual]);

  if (isLoading) {
    return (
      <div
        className="w-full min-h-[340px] bg-white flex flex-col items-center justify-center p-6"
        style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
      >
        <RefreshCw className="animate-spin text-[#2962ff] w-5 h-5 mb-2" />
        <p className="text-[12.5px] text-[#6a6d78]">Loading live prices, ratios &amp; statements...</p>
      </div>
    );
  }

  if (info.isCrypto && cryptoData?.ticker) {
    const { ticker, oi, funding } = cryptoData;
    const isUp = parseFloat(ticker.priceChangePercent) >= 0;
    const last = parseFloat(ticker.lastPrice);
    const hi24 = parseFloat(ticker.highPrice);
    const lo24 = parseFloat(ticker.lowPrice);
    const pos24 = hi24 > lo24 ? ((last - lo24) / (hi24 - lo24)) * 100 : 50;
    return (
      <div
        className="w-full bg-white p-3 sm:p-4 space-y-4 text-[#131722]"
        style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
      >
        <div className="border-b border-[#e0e3eb] pb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[12px] text-[#6a6d78]"><b className="font-medium text-[#131722]">BINANCE</b> · Crypto Derivatives</p>
            <h2 className="text-[20px] font-semibold text-[#131722] mt-0.5">{info.yahoo}</h2>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[26px] leading-none font-semibold tabular-nums text-[#131722]">
              ${last.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: last < 1 ? 4 : 2 })}
            </span>
            <span className={`text-[13px] font-medium tabular-nums ${isUp ? 'text-[#089981]' : 'text-[#f23645]'}`}>
              {isUp ? '+' : ''}{parseFloat(ticker.priceChangePercent).toFixed(2)}%
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 border-t border-l border-[#e0e3eb]">
          {[
            ['24h Open', `$${parseFloat(ticker.openPrice || ticker.lastPrice).toLocaleString()}`],
            ['24h High', `$${hi24.toLocaleString()}`],
            ['24h Low', `$${lo24.toLocaleString()}`],
            ['24h Vol (USDT)', `$${(parseFloat(ticker.quoteVolume) / 1e6).toFixed(2)}M`],
            ['Trades (24h)', Number(ticker.count || 0).toLocaleString()],
            ['Weighted Avg', `$${parseFloat(ticker.weightedAvgPrice || ticker.lastPrice).toLocaleString()}`],
            ['Open Interest', oi ? parseFloat(oi.openInterest).toLocaleString() : '—'],
            ['Funding Rate', funding ? `${(parseFloat(funding.lastFundingRate) * 100).toFixed(4)}%` : '—'],
            ['Bid Price', ticker.bidPrice ? `$${parseFloat(ticker.bidPrice).toLocaleString()}` : '—'],
            ['Ask Price', ticker.askPrice ? `$${parseFloat(ticker.askPrice).toLocaleString()}` : '—'],
          ].map(([k, v]) => (
            <div key={k} className="px-3 py-2.5 border-r border-b border-[#e0e3eb] hover:bg-[#f0f3fa]/50">
              <div className="text-[12px] text-[#6a6d78]">{k}</div>
              <div className="text-[15px] font-medium text-[#131722] mt-0.5 tabular-nums">{v}</div>
            </div>
          ))}
        </div>
        <div className="px-1 py-1">
          <div className="flex justify-between text-[12px] text-[#6a6d78] mb-1.5 tabular-nums">
            <span>24h Low <b className="text-[#131722] font-medium">${lo24.toLocaleString()}</b></span>
            <span className="text-[#131722] font-medium">{pos24.toFixed(0)}% of 24h range</span>
            <span>24h High <b className="text-[#131722] font-medium">${hi24.toLocaleString()}</b></span>
          </div>
          <div className="relative h-1 bg-[#e0e3eb] rounded-full">
            <div className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full" style={{ width: `${Math.max(0, Math.min(100, pos24))}%` }} />
            <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white" style={{ left: `${Math.max(0, Math.min(100, pos24))}%` }} />
          </div>
        </div>
      </div>
    );
  }

  if (error || !metrics) {
    return (
      <div
        className="w-full min-h-[260px] bg-white p-6 flex flex-col items-center justify-center text-center"
        style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
      >
        <h3 className="text-[14px] font-semibold text-[#131722]">{info.label}</h3>
        <p className="text-[12.5px] text-[#6a6d78] mt-1">{error || 'Fundamentals unavailable right now.'}</p>
      </div>
    );
  }

  const cur = metrics.currency || '';
  const priceDec = cur === '' && metrics.price < 10 ? 4 : 2;
  const unitLabel = cur === '₹' ? '₹ Cr' : `${cur || '$'}M`;
  const fmtP = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) ? '—' : `${cur}${v.toLocaleString(cur === '₹' ? 'en-IN' : 'en-US', { minimumFractionDigits: priceDec === 4 ? 4 : 0, maximumFractionDigits: priceDec })}`;
  const fmtVol = (v: number | null | undefined) => {
    if (!v || !Number.isFinite(v)) return '—';
    if (v >= 1e7) return `${(v / 1e7).toFixed(2)} Cr`;
    if (v >= 1e5) return `${(v / 1e5).toFixed(2)} L`;
    return Math.round(v).toLocaleString('en-IN');
  };

  const isUp = metrics.chgp >= 0;
  const trendLabel = metrics.sma50 && metrics.sma200
    ? metrics.price > metrics.sma50 && metrics.sma50 > metrics.sma200
      ? 'Uptrend'
      : metrics.price < metrics.sma50 && metrics.sma50 < metrics.sma200
        ? 'Downtrend'
        : 'Sideways'
    : 'Neutral';

  const annualRows = financials?.annual || [];
  const quarterlyRows = financials?.quarterly || [];
  const hasFilings = annualRows.length > 0;

  const pnlChartData = (pnlMode === 'annual' ? annualRows : quarterlyRows).map((r) => ({
    period: pnlMode === 'annual' ? fyLabel(r.date) : qLabel(r.date),
    Revenue: toChartUnit(r.revenue, cur),
    EBIT: toChartUnit(r.operatingIncome, cur),
    NetProfit: toChartUnit(r.netIncome, cur),
    GrossMargin: r.revenue && r.grossProfit != null ? Number(((r.grossProfit / r.revenue) * 100).toFixed(1)) : null,
    OpMargin: r.revenue && r.operatingIncome != null ? Number(((r.operatingIncome / r.revenue) * 100).toFixed(1)) : null,
    NetMargin: r.revenue && r.netIncome != null ? Number(((r.netIncome / r.revenue) * 100).toFixed(1)) : null,
    raw: r,
  }));

  const balanceChartData = annualRows.map((r) => ({
    period: fyLabel(r.date),
    Assets: toChartUnit(r.totalAssets, cur),
    Liabilities: toChartUnit(r.totalLiabilities, cur),
    Equity: toChartUnit(r.equity, cur),
    Debt: toChartUnit(r.totalDebt, cur),
    Cash: toChartUnit(r.cash, cur),
    NetDebt: toChartUnit(r.netDebt, cur),
    raw: r,
  }));

  const cashFlowChartData = annualRows.map((r) => ({
    period: fyLabel(r.date),
    OCF: toChartUnit(r.operatingCashFlow, cur),
    CapEx: toChartUnit(r.capex != null ? Math.abs(r.capex) : undefined, cur),
    FCF: toChartUnit(r.freeCashFlow, cur),
    NetProfit: toChartUnit(r.netIncome, cur),
    raw: r,
  }));

  const returnsChartData = [
    { label: '1M', value: metrics.ret1m != null ? Number(metrics.ret1m.toFixed(2)) : 0 },
    { label: '3M', value: metrics.ret3m != null ? Number(metrics.ret3m.toFixed(2)) : 0 },
    { label: '6M', value: metrics.ret6m != null ? Number(metrics.ret6m.toFixed(2)) : 0 },
    { label: '1Y', value: metrics.ret1y != null ? Number(metrics.ret1y.toFixed(2)) : 0 },
  ];

  const healthChecks = [
    {
      label: 'Cash Quality (OCF / PAT)',
      val: computed?.ocfToPat != null ? `${computed.ocfToPat.toFixed(2)}x` : '—',
      state: computed?.ocfToPat == null ? 'na' : computed.ocfToPat >= 1 ? 'pass' : computed.ocfToPat >= 0.7 ? 'warn' : 'fail',
      hint: 'Healthy businesses convert profit into real operating cash (≥ 1.0x).',
    },
    {
      label: 'Return on Equity (ROE)',
      val: computed?.roe != null ? `${computed.roe.toFixed(1)}%` : '—',
      state: computed?.roe == null ? 'na' : computed.roe >= 12 ? 'pass' : computed.roe >= 8 ? 'warn' : 'fail',
      hint: 'Net Income / Stockholders Equity (latest FY).',
    },
    {
      label: 'Debt / Equity',
      val: computed?.de != null ? `${computed.de.toFixed(2)}x` : '—',
      state: computed?.de == null ? 'na' : computed.de <= 0.7 ? 'pass' : computed.de <= 1.5 ? 'warn' : 'fail',
      hint: 'Lower leverage reduces interest-rate risk (banks naturally run higher D/E).',
    },
    {
      label: 'Liquidity (Current Ratio)',
      val: computed?.currentRatio != null ? `${computed.currentRatio.toFixed(2)}x` : '—',
      state: computed?.currentRatio == null ? 'na' : computed.currentRatio >= 1.2 ? 'pass' : computed.currentRatio >= 0.9 ? 'warn' : 'fail',
      hint: 'Current Assets / Current Liabilities.',
    },
    {
      label: 'Price vs SMA 200',
      val: metrics.sma200 ? fmtP(metrics.sma200) : '—',
      state: !metrics.sma200 ? 'na' : metrics.price >= metrics.sma200 ? 'pass' : 'fail',
      hint: 'Long-term technical regime alignment.',
    },
  ];

  const runAiFa = async () => {
    setAiFaLoading(true);
    setAiFaErr('');
    try {
      const fySummary = annualRows.map((r) =>
        `${fyLabel(r.date)}: Rev=${fmtMoneyCompact(r.revenue, cur)}, EBIT=${fmtMoneyCompact(r.operatingIncome, cur)}, PAT=${fmtMoneyCompact(r.netIncome, cur)}, OCF=${fmtMoneyCompact(r.operatingCashFlow, cur)}, FCF=${fmtMoneyCompact(r.freeCashFlow, cur)}, Assets=${fmtMoneyCompact(r.totalAssets, cur)}, Debt=${fmtMoneyCompact(r.totalDebt, cur)}, Cash=${fmtMoneyCompact(r.cash, cur)}, Equity=${fmtMoneyCompact(r.equity, cur)}`
      ).join('\n');
      const ctx = [
        `ASSET: ${metrics.name} (${metrics.symbol}, ${metrics.exch})`,
        `LIVE PRICE: ${fmtP(metrics.price)} (${fmtPct(metrics.chgp)}) | 52W: ${fmtP(metrics.lo52)} - ${fmtP(metrics.hi52)} (${metrics.pos52.toFixed(0)}%)`,
        `TECH: Trend=${trendLabel}, SMA20=${fmtP(metrics.sma20)}, SMA50=${fmtP(metrics.sma50)}, SMA200=${fmtP(metrics.sma200)}, RSI14=${metrics.rsi14?.toFixed(1) ?? 'N/A'}, Vol=${metrics.annVol.toFixed(1)}%`,
        `VALUATION (${computed?.fy || 'latest'}): MCap=${fmtMoneyCompact(computed?.mcap, cur)}, P/E=${fmtRatio(computed?.pe)}, P/B=${fmtRatio(computed?.pb)}, EV/EBITDA=${fmtRatio(computed?.evEbitda)}, EPS=${fmtP(computed?.eps)}, BVPS=${fmtP(computed?.bvps)}, ROE=${fmtPct(computed?.roe)}, ROCE=${fmtPct(computed?.roce)}, D/E=${fmtRatio(computed?.de)}, CurrentRatio=${fmtRatio(computed?.currentRatio)}, OCF/PAT=${fmtRatio(computed?.ocfToPat, 'x')}, FCFYield=${fmtPct(computed?.fcfYield)}`,
        fySummary ? `AUDITED ANNUAL STATEMENTS:\n${fySummary}` : 'No corporate statements available (index/commodity/FX).',
      ].join('\n');
      const res = await clientChat(
        `Write a crisp, institutional Hinglish fundamental research report strictly grounded in the audited FY numbers and live price above. Cover: (1) Valuation Verdict (cheap/fair/expensive vs growth), (2) Earnings & Cash Flow Quality (OCF vs PAT trend), (3) Balance Sheet Strength & Debt, (4) What still needs Screener/NSE check (Promoter pledging, FII/DII, auditor notes), and (5) Price timing vs SMA200 & RSI. NEVER invent missing numbers.`,
        ctx
      );
      setAiFaReport(res.reply || '');
    } catch (e: any) {
      setAiFaErr(e?.message || 'AI report failed');
    } finally {
      setAiFaLoading(false);
    }
  };

  return (
    <div
      className="w-full bg-white p-3 sm:p-4 space-y-4 text-[#131722]"
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
    >
      {/* TradingView-Style Flat Symbol Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-3 border-b border-[#e0e3eb]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-[#6a6d78]">
            <span className="font-medium text-[#131722]">{metrics.exch}</span>
            <span>·</span>
            <span>{metrics.symbol}</span>
            {computed?.fy && (
              <>
                <span>·</span>
                <span>Audited {computed.fy}</span>
              </>
            )}
          </div>
          <h2 className="text-[18px] sm:text-[20px] font-semibold text-[#131722] tracking-[-0.01em] mt-0.5 truncate">{metrics.name}</h2>
        </div>

        <div className="flex flex-wrap items-baseline gap-2.5 shrink-0">
          <span className="text-[26px] leading-none font-semibold tabular-nums text-[#131722]">{fmtP(metrics.price)}</span>
          <span className={`inline-flex items-center gap-0.5 text-[13px] font-medium tabular-nums ${isUp ? 'text-[#089981]' : 'text-[#f23645]'}`}>
            {isUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
            {fmtPct(metrics.chgp)}
          </span>
          <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${
            trendLabel === 'Uptrend'
              ? 'bg-[#089981]/10 text-[#089981]'
              : trendLabel === 'Downtrend'
                ? 'bg-[#f23645]/10 text-[#f23645]'
                : 'bg-[#f0f3fa] text-[#6a6d78]'
          }`}>
            {trendLabel}
          </span>
        </div>
      </div>

      {/* TradingView Flat Hairline Metric Strip (Valuation for equities; Live Market Metrics for FX/Indices/Commodities) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 border-t border-l border-[#e0e3eb]">
        {(hasFilings
          ? [
              { k: 'Market Cap', v: fmtMoneyCompact(computed?.mcap, cur) },
              { k: 'P/E Ratio', v: fmtRatio(computed?.pe, 'x') },
              { k: 'P/B Ratio', v: fmtRatio(computed?.pb, 'x') },
              { k: 'EV / EBITDA', v: fmtRatio(computed?.evEbitda, 'x') },
              { k: `EPS (${computed?.fy || 'FY'})`, v: fmtP(computed?.eps) },
              { k: 'ROE', v: computed?.roe != null ? `${computed.roe.toFixed(1)}%` : '—' },
              { k: 'ROCE', v: computed?.roce != null ? `${computed.roce.toFixed(1)}%` : '—' },
              { k: 'Debt / Equity', v: fmtRatio(computed?.de, 'x') },
              { k: 'Net Margin', v: computed?.netMargin != null ? `${computed.netMargin.toFixed(1)}%` : '—' },
              { k: 'OCF / Profit', v: fmtRatio(computed?.ocfToPat, 'x') },
            ]
          : [
              { k: 'Open', v: fmtP(metrics.open) },
              { k: 'Day High', v: fmtP(metrics.dayHigh) },
              { k: 'Day Low', v: fmtP(metrics.dayLow) },
              { k: 'Prev Close', v: fmtP(metrics.prevClose) },
              { k: 'Volume', v: fmtVol(metrics.volume) },
              { k: '52W High', v: fmtP(metrics.hi52) },
              { k: '52W Low', v: fmtP(metrics.lo52) },
              { k: 'From 52W High', v: fmtPct(metrics.fromHi52) },
              { k: 'RSI (14)', v: metrics.rsi14 != null ? metrics.rsi14.toFixed(1) : '—' },
              { k: 'Volatility (Ann.)', v: `${metrics.annVol.toFixed(1)}%` },
            ]
        ).map((item) => (
          <div key={item.k} className="px-3 py-2.5 border-r border-b border-[#e0e3eb] bg-white hover:bg-[#f0f3fa]/50 transition-colors min-w-0">
            <div className="text-[12px] text-[#6a6d78] truncate">{item.k}</div>
            <div className="text-[16px] leading-6 font-medium tabular-nums text-[#131722] mt-0.5 truncate">{item.v}</div>
          </div>
        ))}
      </div>

      {/* TradingView Day Range & 52-Week Range Bars */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 px-1 py-1">
        <div>
          <div className="flex justify-between items-center text-[12px] text-[#6a6d78] mb-1.5 tabular-nums">
            <span>Day Low <b className="text-[#131722] font-medium">{fmtP(metrics.dayLow)}</b></span>
            <span className="text-[#131722] font-medium">Day Range · {metrics.dayPos.toFixed(0)}%</span>
            <span>Day High <b className="text-[#131722] font-medium">{fmtP(metrics.dayHigh)}</b></span>
          </div>
          <div className="relative h-1 bg-[#e0e3eb] rounded-full">
            <div
              className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full"
              style={{ width: `${Math.max(0, Math.min(100, metrics.dayPos))}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white"
              style={{ left: `${Math.max(0, Math.min(100, metrics.dayPos))}%` }}
            />
          </div>
        </div>
        <div>
          <div className="flex justify-between items-center text-[12px] text-[#6a6d78] mb-1.5 tabular-nums">
            <span>52W Low <b className="text-[#131722] font-medium">{fmtP(metrics.lo52)}</b></span>
            <span className="text-[#131722] font-medium">52W Range · {metrics.pos52.toFixed(0)}%</span>
            <span>52W High <b className="text-[#131722] font-medium">{fmtP(metrics.hi52)}</b></span>
          </div>
          <div className="relative h-1 bg-[#e0e3eb] rounded-full">
            <div
              className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full"
              style={{ width: `${Math.max(0, Math.min(100, metrics.pos52))}%` }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white"
              style={{ left: `${Math.max(0, Math.min(100, metrics.pos52))}%` }}
            />
          </div>
        </div>
      </div>

      {/* TradingView Underline Sub-Tabs (tvp-tabs) */}
      <div className="flex gap-0 overflow-x-auto border-b border-[#e0e3eb] scrollbar-hide">
        {([
          ['overview', 'Overview'],
          ['pnl', 'P&L & Growth'],
          ['balance', 'Balance Sheet'],
          ['cashflow', 'Cash Flow'],
          ['ai', 'AI Deep FA'],
        ] as [SubTab, string][]).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={`shrink-0 whitespace-nowrap h-9 px-3 text-[13px] -mb-px border-b-2 transition-colors cursor-pointer ${
              subTab === id
                ? 'border-[#131722] text-[#131722] font-semibold'
                : 'border-transparent text-[#6a6d78] hover:text-[#131722]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-md border border-[#e0e3eb] p-3.5 bg-white">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-900">1-Year Price vs Moving Averages</h3>
              <span className="text-[11px] text-slate-500 tabular-nums">{metrics.barsLoaded} daily bars</span>
            </div>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={priceSeries}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e0e3eb" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#6a6d78' }} minTickGap={24} />
                  <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#6a6d78' }} width={56} />
                  <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6, borderColor: '#e0e3eb' }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area type="monotone" dataKey="close" name="Close" stroke="#2962ff" fill="#2962ff" fillOpacity={0.08} strokeWidth={1.8} dot={false} />
                  <Line type="monotone" dataKey="sma20" name="SMA 20" stroke="#089981" strokeWidth={1.2} dot={false} />
                  <Line type="monotone" dataKey="sma50" name="SMA 50" stroke="#f59e0b" strokeWidth={1.2} dot={false} />
                  <Line type="monotone" dataKey="sma200" name="SMA 200" stroke="#f23645" strokeWidth={1.4} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-md border border-[#e0e3eb] p-3.5 bg-white">
              <h3 className="text-xs font-semibold text-slate-900 mb-2">Returns (%)</h3>
              <div className="h-[130px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={returnsChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={40} />
                    <ReferenceLine y={0} stroke="#94a3b8" />
                    <Tooltip formatter={(v: any) => [`${v}%`, 'Return']} contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                      {returnsChartData.map((d, idx) => (
                        <Cell key={idx} fill={d.value >= 0 ? '#089981' : '#f23645'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-md border border-[#e0e3eb] p-3.5 bg-white space-y-2">
              <h3 className="text-xs font-semibold text-[#131722]">Health Scorecard</h3>
              {healthChecks.map((hc) => (
                <div key={hc.label} className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[#e0e3eb] last:border-0" title={hc.hint}>
                  <span className="flex items-center gap-1.5 text-[#6a6d78] min-w-0 truncate">
                    {hc.state === 'pass' ? <CheckCircle2 size={13} className="text-[#089981] shrink-0" />
                      : hc.state === 'warn' ? <AlertTriangle size={13} className="text-[#f59e0b] shrink-0" />
                        : hc.state === 'fail' ? <XCircle size={13} className="text-[#f23645] shrink-0" />
                          : <span className="w-3 h-3 rounded-full bg-[#e0e3eb] shrink-0" />}
                    <span className="truncate">{hc.label}</span>
                  </span>
                  <span className="font-medium tabular-nums text-[#131722] shrink-0">{hc.val}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Complete Symbol Details Grid (Session · Technicals & Returns · Key Ratios & FY Snapshot) */}
          <div className="lg:col-span-3 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-md border border-[#e0e3eb] bg-white">
              <div className="px-3.5 py-2 border-b border-[#e0e3eb] text-[12px] font-semibold text-[#131722]">Session &amp; Liquidity</div>
              <div className="divide-y divide-[#e0e3eb] text-[12.5px] tabular-nums">
                {[
                  ['Open', fmtP(metrics.open)],
                  ['Day High', fmtP(metrics.dayHigh)],
                  ['Day Low', fmtP(metrics.dayLow)],
                  ['Previous Close', fmtP(metrics.prevClose)],
                  ['Volume', fmtVol(metrics.volume)],
                  ['20D Avg Volume', fmtVol(metrics.avgVol20)],
                  ['Volatility (Ann.)', `${metrics.annVol.toFixed(1)}%`],
                  ['From 52W High', fmtPct(metrics.fromHi52)],
                ].map(([k, v]) => (
                  <div key={k} className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#6a6d78]">{k}</span>
                    <span className="font-medium text-[#131722]">{v}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-md border border-[#e0e3eb] bg-white">
              <div className="px-3.5 py-2 border-b border-[#e0e3eb] text-[12px] font-semibold text-[#131722]">Technicals &amp; Returns</div>
              <div className="divide-y divide-[#e0e3eb] text-[12.5px] tabular-nums">
                <div className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                  <span className="text-[#6a6d78]">Trend (SMA 50/200)</span>
                  <span className={`font-medium ${trendLabel === 'Uptrend' ? 'text-[#089981]' : trendLabel === 'Downtrend' ? 'text-[#f23645]' : 'text-[#131722]'}`}>{trendLabel}</span>
                </div>
                {[
                  ['RSI (14)', metrics.rsi14 != null ? metrics.rsi14.toFixed(1) : '—'],
                  ['SMA 20', fmtP(metrics.sma20)],
                  ['SMA 50', fmtP(metrics.sma50)],
                  ['SMA 200', fmtP(metrics.sma200)],
                ].map(([k, v]) => (
                  <div key={k} className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#6a6d78]">{k}</span>
                    <span className="font-medium text-[#131722]">{v}</span>
                  </div>
                ))}
                {[
                  ['1M Return', metrics.ret1m],
                  ['3M Return', metrics.ret3m],
                  ['6M Return', metrics.ret6m],
                  ['1Y Return', metrics.ret1y],
                ].map(([k, v]: any) => (
                  <div key={k} className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#6a6d78]">{k}</span>
                    <span className={`font-medium ${v == null ? 'text-[#6a6d78]' : v >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>{fmtPct(v)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-md border border-[#e0e3eb] bg-white">
              <div className="px-3.5 py-2 border-b border-[#e0e3eb] text-[12px] font-semibold text-[#131722]">
                {hasFilings ? `Key Ratios & ${computed?.fy || 'Latest FY'}` : 'Instrument Details'}
              </div>
              <div className="divide-y divide-[#e0e3eb] text-[12.5px] tabular-nums">
                {(hasFilings
                  ? [
                      ['Enterprise Value', fmtMoneyCompact(computed?.ev, cur)],
                      ['Book Value / Share', fmtP(computed?.bvps)],
                      ['Operating Margin', computed?.opMargin != null ? `${computed.opMargin.toFixed(1)}%` : '—'],
                      ['Current Ratio', fmtRatio(computed?.currentRatio, 'x')],
                      ['Interest Coverage', fmtRatio(computed?.intCov, 'x')],
                      ['FCF Yield', fmtPct(computed?.fcfYield)],
                      ['Revenue', fmtMoneyCompact(latestAnnual?.revenue, cur)],
                      ['EBITDA', fmtMoneyCompact(latestAnnual?.ebitda, cur)],
                      ['Net Profit', fmtMoneyCompact(latestAnnual?.netIncome, cur)],
                      ['Operating Cash Flow', fmtMoneyCompact(latestAnnual?.operatingCashFlow, cur)],
                      ['Free Cash Flow', fmtMoneyCompact(latestAnnual?.freeCashFlow, cur)],
                      ['Total Debt / Cash', `${fmtMoneyCompact(latestAnnual?.totalDebt, cur)} / ${fmtMoneyCompact(latestAnnual?.cash, cur)}`],
                    ]
                  : [
                      ['Instrument', metrics.name],
                      ['Ticker', metrics.symbol],
                      ['Exchange', metrics.exch],
                      ['Bars Loaded', `${metrics.barsLoaded} daily bars`],
                      ['Currency', cur || 'FX Quote'],
                    ]
                ).map(([k, v]) => (
                  <div key={k} className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#6a6d78]">{k}</span>
                    <span className="font-medium text-[#131722] text-right truncate">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: P&L & GROWTH */}
      {subTab === 'pnl' && (
        !hasFilings ? (
          <div className="p-8 text-center text-xs text-slate-600 border border-[#e0e3eb] rounded-md bg-slate-50">
            Corporate P&amp;L statements are not available for indices/commodities/FX. Select a stock (e.g. Reliance, TCS, Infosys, HDFC Bank).
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">Income Statement ({unitLabel})</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                <button type="button" onClick={() => setPnlMode('annual')} className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${pnlMode === 'annual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>Annual</button>
                <button type="button" onClick={() => setPnlMode('quarterly')} className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${pnlMode === 'quarterly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}>Quarterly</button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Revenue, Operating Profit &amp; Net Profit ({unitLabel})</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pnlChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={58} />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Revenue" fill="#2962ff" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="EBIT" fill="#6a6d78" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="NetProfit" name="Net Profit" fill="#089981" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Profitability Margins (%)</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={pnlChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={44} />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line type="monotone" dataKey="GrossMargin" name="Gross %" stroke="#6a6d78" strokeWidth={2} />
                      <Line type="monotone" dataKey="OpMargin" name="Operating %" stroke="#2962ff" strokeWidth={2} />
                      <Line type="monotone" dataKey="NetMargin" name="Net %" stroke="#089981" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#e0e3eb] rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#f0f3fa]/70 border-b border-[#e0e3eb] text-[#6a6d78]">
                  <tr>
                    <th className="p-2.5 font-semibold">Metric</th>
                    {pnlChartData.map((d) => <th key={d.period} className="p-2.5 font-semibold text-right tabular-nums">{d.period}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e3eb] tabular-nums">
                  {[
                    ['Revenue', (r: FinancialRow) => fmtMoneyCompact(r.revenue, cur)],
                    ['Gross Profit', (r: FinancialRow) => fmtMoneyCompact(r.grossProfit, cur)],
                    ['Operating Profit', (r: FinancialRow) => fmtMoneyCompact(r.operatingIncome, cur)],
                    ['EBITDA', (r: FinancialRow) => fmtMoneyCompact(r.ebitda, cur)],
                    ['Net Profit', (r: FinancialRow) => fmtMoneyCompact(r.netIncome, cur)],
                    ['Interest Expense', (r: FinancialRow) => fmtMoneyCompact(r.interestExpense, cur)],
                  ].map(([lbl, fn]: any) => (
                    <tr key={lbl} className="hover:bg-slate-50/60">
                      <td className="p-2.5 font-medium text-[#131722]">{lbl}</td>
                      {pnlChartData.map((d) => <td key={d.period} className="p-2.5 text-right text-slate-900">{fn(d.raw)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* TAB 3: BALANCE SHEET */}
      {subTab === 'balance' && (
        !hasFilings ? (
          <div className="p-8 text-center text-xs text-slate-600 border border-[#e0e3eb] rounded-md bg-slate-50">
            Balance sheet filings are only available for corporate equities.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Total Assets vs Liabilities vs Equity ({unitLabel})</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={balanceChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={58} />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Assets" fill="#2962ff" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Liabilities" fill="#f23645" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Equity" fill="#089981" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Total Debt vs Cash vs Net Debt ({unitLabel})</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={balanceChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={58} />
                      <ReferenceLine y={0} stroke="#94a3b8" />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Debt" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Cash" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="NetDebt" name="Net Debt" fill="#64748b" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#e0e3eb] rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#f0f3fa]/70 border-b border-[#e0e3eb] text-[#6a6d78]">
                  <tr>
                    <th className="p-2.5 font-semibold">Balance Sheet Item</th>
                    {balanceChartData.map((d) => <th key={d.period} className="p-2.5 font-semibold text-right tabular-nums">{d.period}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e3eb] tabular-nums">
                  {[
                    ['Total Assets', (r: FinancialRow) => fmtMoneyCompact(r.totalAssets, cur)],
                    ['Current Assets', (r: FinancialRow) => fmtMoneyCompact(r.currentAssets, cur)],
                    ['Total Liabilities', (r: FinancialRow) => fmtMoneyCompact(r.totalLiabilities, cur)],
                    ['Current Liabilities', (r: FinancialRow) => fmtMoneyCompact(r.currentLiabilities, cur)],
                    ['Shareholders Equity', (r: FinancialRow) => fmtMoneyCompact(r.equity, cur)],
                    ['Total Debt', (r: FinancialRow) => fmtMoneyCompact(r.totalDebt, cur)],
                    ['Cash & Equivalents', (r: FinancialRow) => fmtMoneyCompact(r.cash, cur)],
                    ['Net Debt', (r: FinancialRow) => fmtMoneyCompact(r.netDebt, cur)],
                    ['Book Value / Share', (r: FinancialRow) => r.equity && r.shares ? fmtP(r.equity / r.shares) : '—'],
                  ].map(([lbl, fn]: any) => (
                    <tr key={lbl} className="hover:bg-slate-50/60">
                      <td className="p-2.5 font-medium text-[#131722]">{lbl}</td>
                      {balanceChartData.map((d) => <td key={d.period} className="p-2.5 text-right text-slate-900">{fn(d.raw)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* TAB 4: CASH FLOW */}
      {subTab === 'cashflow' && (
        !hasFilings ? (
          <div className="p-8 text-center text-xs text-slate-600 border border-[#e0e3eb] rounded-md bg-slate-50">
            Cash flow statements are only available for corporate equities.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Operating CF vs CapEx vs Free CF ({unitLabel})</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cashFlowChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={58} />
                      <ReferenceLine y={0} stroke="#94a3b8" />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="OCF" name="Operating CF" fill="#2962ff" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="CapEx" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="FCF" name="Free CF" fill="#089981" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="rounded-md border border-[#e0e3eb] p-3.5">
                <h4 className="text-xs font-semibold text-slate-900 mb-2">Earnings Quality: Operating CF vs Net Profit ({unitLabel})</h4>
                <div className="h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cashFlowChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#64748b' }} width={58} />
                      <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="OCF" name="Operating Cash Flow" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="NetProfit" name="Net Profit" fill="#64748b" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-[#e0e3eb] rounded-md">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#f0f3fa]/70 border-b border-[#e0e3eb] text-[#6a6d78]">
                  <tr>
                    <th className="p-2.5 font-semibold">Cash Flow Item</th>
                    {cashFlowChartData.map((d) => <th key={d.period} className="p-2.5 font-semibold text-right tabular-nums">{d.period}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e0e3eb] tabular-nums">
                  {[
                    ['Operating Cash Flow', (r: FinancialRow) => fmtMoneyCompact(r.operatingCashFlow, cur)],
                    ['Capital Expenditure', (r: FinancialRow) => fmtMoneyCompact(r.capex, cur)],
                    ['Free Cash Flow', (r: FinancialRow) => fmtMoneyCompact(r.freeCashFlow, cur)],
                    ['OCF / Net Profit', (r: FinancialRow) => r.netIncome && r.netIncome > 0 && r.operatingCashFlow != null ? `${(r.operatingCashFlow / r.netIncome).toFixed(2)}x` : '—'],
                  ].map(([lbl, fn]: any) => (
                    <tr key={lbl} className="hover:bg-slate-50/60">
                      <td className="p-2.5 font-medium text-[#131722]">{lbl}</td>
                      {cashFlowChartData.map((d) => <td key={d.period} className="p-2.5 text-right text-slate-900">{fn(d.raw)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* TAB 5: AI DEEP FA */}
      {subTab === 'ai' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#e0e3eb] bg-slate-50 p-3.5">
            <div>
              <h4 className="text-xs font-semibold text-slate-900">AI Fundamental Analysis (Grounded in Audited FY Filings)</h4>
              <p className="text-[11px] text-slate-600 mt-0.5">Feeds real P&amp;L, Balance Sheet, Cash Flow, P/E, P/B, ROE, ROCE, D/E &amp; live trend into Gemini AI.</p>
            </div>
            <button
              type="button"
              onClick={runAiFa}
              disabled={aiFaLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-xl text-xs font-medium cursor-pointer"
            >
              <Sparkles size={14} />
              {aiFaLoading ? 'Analyzing...' : 'Generate Deep FA Report'}
            </button>
          </div>
          {aiFaErr && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">{aiFaErr}</div>}
          {aiFaReport && (
            <div className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap bg-white border border-[#e0e3eb] rounded-md p-4">
              {aiFaReport}
            </div>
          )}
        </div>
      )}

      {/* Single Calm Source Line */}
      <div className="text-[11px] text-[#6a6d78] pt-2 border-t border-[#e0e3eb] flex flex-wrap items-center justify-between gap-2">
        <span>Data: Cloudflare Market Proxy · Yahoo Finance Daily Bars &amp; Audited Timeseries Filings{computed?.fy ? ` (${computed.fy})` : ''}.</span>
        <span>Promoter pledging &amp; auditor notes require NSE/Screener filing check.</span>
      </div>
    </div>
  );
};

export default memo(FundamentalsWidget);
