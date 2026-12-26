import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, TrendingUp, TrendingDown, RefreshCw, AlertTriangle, ExternalLink } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import TradeExecutionModal from './TradeExecutionModal';
import { toUpstoxInstrumentKey } from '../services/upstoxApi';
import { getBinanceTicker24hr, getBinanceOpenInterest, getBinanceFundingRate } from '../services/binanceApi';
import { fetchForexFactoryCalendar, ForexFactoryEvent, getImpactDetails, getCountryFlag, formatEventTime } from '../services/forexFactoryService';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const TV_FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

type MarketGroup = 'india' | 'forex' | 'crypto' | 'global';

interface MarketInstrument {
  label: string;
  key: string;
  group: MarketGroup;
  exch: string;
  currency: string;
  yahoo?: string;
  binance?: string;
  newsRegion: string;
  isEquity?: boolean;
}

interface MarketQuote {
  instrument_token: string;
  symbol: string;
  name: string;
  last_price: number;
  net_change: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  currency: string;
  decimals: number;
  lower_circuit_limit?: number;
  upper_circuit_limit?: number;
  oi?: number;
  fundingRate?: number;
  source: string;
}

interface SearchHit {
  symbol: string;
  rawSymbol: string;
  name: string;
  exch: string;
}

const INSTRUMENTS: MarketInstrument[] = [
  // India (NSE)
  { label: 'NIFTY 50', key: 'NSE_INDEX|Nifty 50', group: 'india', exch: 'NSE IDX', currency: '₹', yahoo: '^NSEI', newsRegion: 'india' },
  { label: 'BANKNIFTY', key: 'NSE_INDEX|Nifty Bank', group: 'india', exch: 'NSE IDX', currency: '₹', yahoo: '^NSEBANK', newsRegion: 'india' },
  { label: 'RELIANCE', key: 'NSE_EQ|INE002A01018', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'RELIANCE.NS', newsRegion: 'india', isEquity: true },
  { label: 'TCS', key: 'NSE_EQ|INE467B01029', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'TCS.NS', newsRegion: 'india', isEquity: true },
  { label: 'HDFCBANK', key: 'NSE_EQ|INE040A01034', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'HDFCBANK.NS', newsRegion: 'india', isEquity: true },
  { label: 'INFY', key: 'NSE_EQ|INE009A01021', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'INFY.NS', newsRegion: 'india', isEquity: true },
  { label: 'ICICIBANK', key: 'NSE_EQ|INE090A01021', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'ICICIBANK.NS', newsRegion: 'india', isEquity: true },
  { label: 'SBIN', key: 'NSE_EQ|INE062A01020', group: 'india', exch: 'NSE', currency: '₹', yahoo: 'SBIN.NS', newsRegion: 'india', isEquity: true },
  // Forex / Metals / Oil
  { label: 'XAUUSD (Gold)', key: 'MT5:XAUUSD', group: 'forex', exch: 'COMEX', currency: '$', yahoo: 'GC=F', newsRegion: 'forex' },
  { label: 'XAGUSD (Silver)', key: 'MT5:XAGUSD', group: 'forex', exch: 'COMEX', currency: '$', yahoo: 'SI=F', newsRegion: 'forex' },
  { label: 'EURUSD', key: 'MT5:EURUSD', group: 'forex', exch: 'FX', currency: '', yahoo: 'EURUSD=X', newsRegion: 'forex' },
  { label: 'GBPUSD', key: 'MT5:GBPUSD', group: 'forex', exch: 'FX', currency: '', yahoo: 'GBPUSD=X', newsRegion: 'forex' },
  { label: 'USDJPY', key: 'MT5:USDJPY', group: 'forex', exch: 'FX', currency: '', yahoo: 'USDJPY=X', newsRegion: 'japan' },
  { label: 'GBPJPY', key: 'MT5:GBPJPY', group: 'forex', exch: 'FX', currency: '', yahoo: 'GBPJPY=X', newsRegion: 'forex' },
  { label: 'AUDUSD', key: 'MT5:AUDUSD', group: 'forex', exch: 'FX', currency: '', yahoo: 'AUDUSD=X', newsRegion: 'australia' },
  { label: 'USDINR', key: 'MT5:USDINR', group: 'forex', exch: 'FX', currency: '₹', yahoo: 'USDINR=X', newsRegion: 'india' },
  { label: 'USOIL (Crude)', key: 'MT5:USOIL', group: 'forex', exch: 'NYMEX', currency: '$', yahoo: 'CL=F', newsRegion: 'macro' },
  // Crypto (Binance)
  { label: 'BTCUSDT', key: 'BINANCE:BTCUSDT', group: 'crypto', exch: 'BINANCE', currency: '$', binance: 'BTCUSDT', newsRegion: 'crypto' },
  { label: 'ETHUSDT', key: 'BINANCE:ETHUSDT', group: 'crypto', exch: 'BINANCE', currency: '$', binance: 'ETHUSDT', newsRegion: 'crypto' },
  { label: 'SOLUSDT', key: 'BINANCE:SOLUSDT', group: 'crypto', exch: 'BINANCE', currency: '$', binance: 'SOLUSDT', newsRegion: 'crypto' },
  { label: 'BNBUSDT', key: 'BINANCE:BNBUSDT', group: 'crypto', exch: 'BINANCE', currency: '$', binance: 'BNBUSDT', newsRegion: 'crypto' },
  { label: 'XRPUSDT', key: 'BINANCE:XRPUSDT', group: 'crypto', exch: 'BINANCE', currency: '$', binance: 'XRPUSDT', newsRegion: 'crypto' },
  // US / Global Stocks & Indices
  { label: 'AAPL', key: 'US:AAPL', group: 'global', exch: 'NASDAQ', currency: '$', yahoo: 'AAPL', newsRegion: 'us', isEquity: true },
  { label: 'NVDA', key: 'US:NVDA', group: 'global', exch: 'NASDAQ', currency: '$', yahoo: 'NVDA', newsRegion: 'us', isEquity: true },
  { label: 'MSFT', key: 'US:MSFT', group: 'global', exch: 'NASDAQ', currency: '$', yahoo: 'MSFT', newsRegion: 'us', isEquity: true },
  { label: 'TSLA', key: 'US:TSLA', group: 'global', exch: 'NASDAQ', currency: '$', yahoo: 'TSLA', newsRegion: 'us', isEquity: true },
  { label: 'SPY (S&P 500)', key: 'US:SPY', group: 'global', exch: 'NYSE', currency: '$', yahoo: 'SPY', newsRegion: 'us' },
  { label: 'QQQ (Nasdaq)', key: 'US:QQQ', group: 'global', exch: 'NASDAQ', currency: '$', yahoo: 'QQQ', newsRegion: 'us' },
  { label: 'Nikkei 225', key: 'GLOBAL:^N225', group: 'global', exch: 'JPX', currency: '¥', yahoo: '^N225', newsRegion: 'japan' },
  { label: 'Hang Seng', key: 'GLOBAL:^HSI', group: 'global', exch: 'HKEX', currency: 'HK$', yahoo: '^HSI', newsRegion: 'china' },
  { label: 'FTSE 100', key: 'GLOBAL:^FTSE', group: 'global', exch: 'LSE', currency: '£', yahoo: '^FTSE', newsRegion: 'europe' },
  { label: 'DAX', key: 'GLOBAL:^GDAXI', group: 'global', exch: 'XETRA', currency: '€', yahoo: '^GDAXI', newsRegion: 'europe' },
  { label: 'ASX 200', key: 'GLOBAL:^AXJO', group: 'global', exch: 'ASX', currency: 'A$', yahoo: '^AXJO', newsRegion: 'australia' },
];

const NEWS_REGION_TITLE: Record<string, string> = {
  india: 'India Market News',
  us: 'USA Market News',
  europe: 'UK / Europe News',
  japan: 'Japan Market News',
  china: 'China / HK News',
  australia: 'Australia Market News',
  forex: 'Forex & Gold News',
  crypto: 'Crypto Market News',
  macro: 'Macro & Oil News',
  all: 'Global Market News',
};

function safeUrl(raw: string): string {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function fmtMoney(val: number | undefined | null, currency: string): string {
  if (val == null || !Number.isFinite(val)) return '—';
  if (currency === '₹') {
    const cr = val / 1e7;
    if (Math.abs(cr) >= 100000) return `₹${(cr / 100000).toFixed(2)}L Cr`;
    return `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(cr) >= 100 ? 0 : 1 })} Cr`;
  }
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${currency || '$'}${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}${currency || '$'}${(abs / 1e9).toFixed(2)}B`;
  return `${sign}${currency || '$'}${(abs / 1e6).toFixed(1)}M`;
}

function fmtPx(val: number | undefined | null, currency: string, dec = 2): string {
  if (val == null || !Number.isFinite(val)) return '—';
  return `${currency}${val.toLocaleString(currency === '₹' ? 'en-IN' : 'en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function getNextThursday(): string {
  const d = new Date();
  const diff = (4 - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().split('T')[0];
}

function sma(arr: number[], period: number): number | null {
  if (arr.length < period) return null;
  let s = 0;
  for (let i = arr.length - period; i < arr.length; i++) s += arr[i];
  return s / period;
}

function calcRsi(closes: number[], period = 14): number | null {
  if (closes.length <= period) return null;
  let g = 0, l = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) g += d;
    else l -= d;
  }
  if (l === 0) return 100;
  return 100 - 100 / (1 + g / l);
}

export default function MarketView() {
  const [selected, setSelected] = useState<MarketInstrument>(INSTRUMENTS[0]);
  const [quoteData, setQuoteData] = useState<MarketQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [intradayBars, setIntradayBars] = useState<Array<{ time: string; close: number }>>([]);
  const [techSnap, setTechSnap] = useState<any | null>(null);
  const [faSummary, setFaSummary] = useState<any | null>(null);
  const [news, setNews] = useState<any[]>([]);
  const [ffEvents, setFfEvents] = useState<ForexFactoryEvent[]>([]);

  const [expiries, setExpiries] = useState<string[]>([]);
  const [expiryDate, setExpiryDate] = useState('');
  const [optionChainData, setOptionChainData] = useState<any[]>([]);
  const [loadingChain, setLoadingChain] = useState(false);
  const [chainNote, setChainNote] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [tradeModalOpen, setTradeModalOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchGroup, setSearchGroup] = useState<'all' | MarketGroup>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const authHeaders = useMemo((): HeadersInit => {
    const tok = (localStorage.getItem('upstox_access_token') || '').trim();
    return tok.length > 10 ? { Authorization: `Bearer ${tok}` } : {};
  }, []);

  const loadOptionChain = useCallback(async (key: string, exp: string) => {
    if (!key || !exp) return;
    setLoadingChain(true);
    setChainNote('');
    try {
      const res = await fetch(
        `${CF_PROXY}/api/upstox/option-chain?instrument_key=${encodeURIComponent(key)}&expiry_date=${encodeURIComponent(exp)}`,
        { headers: authHeaders, signal: AbortSignal.timeout(9000) }
      );
      const data = await res.json().catch(() => null);
      if (res.ok && Array.isArray(data?.data) && data.data.length > 0) {
        setOptionChainData(data.data);
      } else {
        setOptionChainData([]);
        setChainNote(data?.errors?.[0]?.message || data?.error || 'No option chain available for this expiry.');
      }
    } catch {
      setOptionChainData([]);
      setChainNote('Option chain request timed out.');
    } finally {
      setLoadingChain(false);
    }
  }, [authHeaders]);

  const loadAll = useCallback(async (ins: MarketInstrument) => {
    setLoadingQuote(true);
    setErrorMsg('');
    setFaSummary(null);
    setTechSnap(null);
    setIntradayBars([]);
    setOptionChainData([]);
    setChainNote('');

    const newsPromise = fetch(`${CF_PROXY}/api/news?region=${encodeURIComponent(ins.newsRegion || 'all')}&limit=10`, { signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);

    try {
      if (ins.group === 'crypto' && ins.binance) {
        const [tickerRes, oiRes, fundRes, klineRes, nj] = await Promise.allSettled([
          getBinanceTicker24hr(ins.binance),
          getBinanceOpenInterest(ins.binance).catch(() => null),
          getBinanceFundingRate(ins.binance).catch(() => null),
          fetch(`${CF_PROXY}/api/binance/api/v3/klines?symbol=${encodeURIComponent(ins.binance)}&interval=15m&limit=96`, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : [])),
          newsPromise,
        ]);

        if (tickerRes.status === 'fulfilled' && tickerRes.value?.lastPrice) {
          const t = tickerRes.value;
          const oi = oiRes.status === 'fulfilled' && oiRes.value?.openInterest ? Number(oiRes.value.openInterest) : undefined;
          const fr = fundRes.status === 'fulfilled' && fundRes.value?.lastFundingRate != null ? Number(fundRes.value.lastFundingRate) * 100 : undefined;
          const ltp = Number(t.lastPrice);
          const dec = ltp < 1 ? 4 : 2;
          setQuoteData({
            instrument_token: ins.key,
            symbol: ins.label,
            name: ins.label,
            last_price: ltp,
            net_change: Number(t.priceChange || 0),
            open: Number(t.openPrice || ltp),
            high: Number(t.highPrice || ltp),
            low: Number(t.lowPrice || ltp),
            close: Number(t.prevClosePrice || ltp),
            volume: Number(t.quoteVolume || 0),
            currency: '$',
            decimals: dec,
            oi,
            fundingRate: fr,
            source: 'Binance Live Proxy',
          });
        } else {
          setQuoteData(null);
          setErrorMsg(`Unable to load live Binance quote for ${ins.label}.`);
        }

        if (klineRes.status === 'fulfilled' && Array.isArray(klineRes.value) && klineRes.value.length > 0) {
          const ks = klineRes.value;
          setIntradayBars(
            ks.map((k: any) => ({
              time: new Date(Number(k[0])).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
              close: Number(k[4]),
            }))
          );
          const closes = ks.map((k: any) => Number(k[4]));
          setTechSnap({
            h52: Math.max(...ks.map((k: any) => Number(k[2]))),
            l52: Math.min(...ks.map((k: any) => Number(k[3]))),
            sma20: sma(closes, 20),
            sma50: sma(closes, 50),
            sma200: null,
            rsi14: calcRsi(closes, 14),
            ret1m: null,
            ret3m: null,
            ret6m: null,
            ret1y: null,
            label: '24h Intraday Technicals',
            rangeLabel: '24h Range',
            bars: ks.length,
          });
        }
        if (nj.status === 'fulfilled' && Array.isArray(nj.value?.articles)) setNews(nj.value.articles.slice(0, 6));
        return;
      }

      const isIndia = ins.group === 'india';
      const tasks: Promise<any>[] = [
        isIndia
          ? fetch(`${CF_PROXY}/api/upstox/market-quote?instrument_key=${encodeURIComponent(ins.key)}`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        isIndia
          ? fetch(`${CF_PROXY}/api/upstox/historical-data?instrument_key=${encodeURIComponent(ins.key)}&interval=1minute`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        isIndia
          ? fetch(`${CF_PROXY}/api/upstox/option-expiry?instrument_key=${encodeURIComponent(ins.key)}`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        ins.yahoo
          ? fetch(`${CF_PROXY}/api/yahoo/history?symbol=${encodeURIComponent(ins.yahoo)}&tf=1D`, { signal: AbortSignal.timeout(9000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        ins.isEquity && ins.yahoo
          ? fetch(`${CF_PROXY}/api/fundamentals?symbol=${encodeURIComponent(ins.yahoo)}`, { signal: AbortSignal.timeout(9000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          : Promise.resolve(null),
        newsPromise,
      ];

      const [upJson, histUpJson, expJson, yDailyJson, faJson, nj] = await Promise.all(tasks);

      const yBars: any[] = Array.isArray(yDailyJson?.bars) ? yDailyJson.bars : [];
      const yCloses = yBars.map((b) => Number(b.close)).filter(Number.isFinite);
      if (yBars.length > 0) {
        const last252 = yBars.slice(-252);
        const cur = Number(yCloses[yCloses.length - 1] || 0);
        const ret = (days: number) => {
          if (yCloses.length <= days) return null;
          const base = yCloses[yCloses.length - 1 - days];
          return base > 0 ? ((cur - base) / base) * 100 : null;
        };
        setTechSnap({
          h52: Math.max(...last252.map((b) => Number(b.high))),
          l52: Math.min(...last252.map((b) => Number(b.low))),
          sma20: sma(yCloses, 20),
          sma50: sma(yCloses, 50),
          sma200: sma(yCloses, 200),
          rsi14: calcRsi(yCloses, 14),
          ret1m: ret(21),
          ret3m: ret(63),
          ret6m: ret(126),
          ret1y: ret(250),
          label: 'Technical Snapshot & Returns (1D)',
          rangeLabel: '52-Week Range',
          bars: yBars.length,
        });
      }

      let gotQuote = false;
      const firstKey = upJson?.data ? Object.keys(upJson.data)[0] : '';
      if (firstKey) {
        const q = upJson.data[firstKey];
        const close = Number(q.ohlc?.close || q.last_price || 0);
        setQuoteData({
          instrument_token: q.instrument_token || ins.key,
          symbol: q.symbol || ins.label,
          name: ins.label,
          last_price: Number(q.last_price || 0),
          net_change: Number(q.net_change ?? (Number(q.last_price || 0) - close)),
          open: Number(q.ohlc?.open || 0),
          high: Number(q.ohlc?.high || 0),
          low: Number(q.ohlc?.low || 0),
          close,
          volume: Number(q.volume || 0),
          currency: ins.currency,
          decimals: 2,
          lower_circuit_limit: q.lower_circuit_limit,
          upper_circuit_limit: q.upper_circuit_limit,
          source: 'Upstox Live Proxy',
        });
        gotQuote = true;
      } else if (yBars.length > 0) {
        const last = yBars[yBars.length - 1];
        const prev = yBars[yBars.length - 2] || last;
        const ltp = Number(last.close || 0);
        const pc = Number(prev.close || ltp);
        const dec = ins.group === 'forex' && ins.currency === '' && ltp < 20 ? 4 : 2;
        setQuoteData({
          instrument_token: ins.yahoo || ins.key,
          symbol: ins.label,
          name: ins.label,
          last_price: ltp,
          net_change: ltp - pc,
          open: Number(last.open || ltp),
          high: Number(last.high || ltp),
          low: Number(last.low || ltp),
          close: pc,
          volume: Number(last.volume || 0),
          currency: ins.currency,
          decimals: dec,
          source: 'Cloud Market Proxy',
        });
        gotQuote = true;
      }

      if (!gotQuote) {
        setQuoteData(null);
        setErrorMsg(`No live quote found for ${ins.label}.`);
      }

      if (histUpJson?.data?.candles && Array.isArray(histUpJson.data.candles) && histUpJson.data.candles.length > 0) {
        setIntradayBars(
          histUpJson.data.candles.slice(0, 120).reverse().map((c: any) => ({
            time: new Date(c[0]).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            close: Number(c[4]),
          }))
        );
      } else if (yBars.length > 0) {
        setIntradayBars(
          yBars.slice(-90).map((b: any) => ({
            time: new Date(Number(b.timestamp) * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
            close: Number(b.close),
          }))
        );
      }

      if (Array.isArray(nj?.articles)) setNews(nj.articles.slice(0, 6));
      if (Array.isArray(faJson?.annual) && faJson.annual.length > 0) {
        setFaSummary({ row: faJson.annual[faJson.annual.length - 1], currency: faJson.currency || ins.currency });
      }

      if (isIndia) {
        const list = Array.isArray(expJson?.data) ? expJson.data : [];
        const dates: string[] = Array.from(
          new Set<string>(list.map((c: any) => String(c.expiry || '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
        ).sort();
        const nextExp = dates[0] || getNextThursday();
        setExpiries(dates.slice(0, 8));
        setExpiryDate(nextExp);
        loadOptionChain(ins.key, nextExp);
      } else {
        setExpiries([]);
      }
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load market data.');
    } finally {
      setLoadingQuote(false);
    }
  }, [authHeaders, loadOptionChain]);

  useEffect(() => {
    fetchForexFactoryCalendar().then((d) => setFfEvents(d || [])).catch(() => {});
    loadAll(selected);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    let active = true;
    const t = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const r = await fetch(`${CF_PROXY}/api/stock-search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) });
        const d = r.ok ? await r.json() : [];
        if (active && Array.isArray(d)) setSearchResults(d);
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(t); };
  }, [searchOpen, searchQuery]);

  const selectInstrument = (ins: MarketInstrument) => {
    setSelected(ins);
    setSearchOpen(false);
    loadAll(ins);
  };

  const isUp = (quoteData?.net_change ?? 0) >= 0;
  const chPct = quoteData?.close ? (quoteData.net_change / quoteData.close) * 100 : 0;
  const dayPos = quoteData && quoteData.high > quoteData.low
    ? ((quoteData.last_price - quoteData.low) / (quoteData.high - quoteData.low)) * 100
    : 50;

  const maxOi = useMemo(() => {
    let m = 1;
    for (const row of optionChainData) {
      const ceOi = Number(row.call_options?.market_data?.oi ?? row.ce?.oi ?? 0);
      const peOi = Number(row.put_options?.market_data?.oi ?? row.pe?.oi ?? 0);
      if (ceOi > m) m = ceOi;
      if (peOi > m) m = peOi;
    }
    return m;
  }, [optionChainData]);

  const dec = quoteData?.decimals ?? 2;
  const cur = quoteData?.currency ?? selected.currency;

  return (
    <div className="space-y-3 text-[#131722]" style={{ fontFamily: TV_FONT }}>
      {/* Multi-Market TradingView Header */}
      <div className="bg-white border border-[#e0e3eb] rounded-[6px] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[15px] font-semibold text-[#131722] truncate">Live Market Data</h1>
          <span className="text-[12px] text-[#6a6d78] truncate">· {selected.label}</span>
          <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78] text-[10.5px] font-medium shrink-0">
            {selected.exch}
          </span>
          {quoteData?.source && (
            <span className="hidden md:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#089981]/10 text-[#089981] text-[11px] font-medium shrink-0">
              {quoteData.source}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => { setSearchQuery(''); setSearchOpen(true); }}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[12.5px] font-medium text-[#131722] cursor-pointer"
          >
            <Search size={13} className="text-[#6a6d78]" />
            <span>{selected.label}</span>
          </button>
          <button
            type="button"
            onClick={() => loadAll(selected)}
            disabled={loadingQuote}
            className="h-8 w-8 inline-flex items-center justify-center bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer"
            title="Refresh live data"
          >
            <RefreshCw size={13} className={loadingQuote ? 'animate-spin' : ''} />
          </button>
          {quoteData && selected.group === 'india' && (
            <button
              type="button"
              onClick={() => setTradeModalOpen(true)}
              className="h-8 px-3 bg-[#2962ff] hover:bg-[#1e53e5] text-white rounded-[6px] text-[12.5px] font-medium cursor-pointer"
            >
              Trade
            </button>
          )}
        </div>
      </div>

      {/* Quick Cross-Market Strip */}
      <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-0.5">
        {['NIFTY 50', 'RELIANCE', 'XAUUSD (Gold)', 'EURUSD', 'BTCUSDT', 'ETHUSDT', 'AAPL', 'NVDA', 'SPY (S&P 500)', 'Nikkei 225'].map((lbl) => {
          const item = INSTRUMENTS.find((x) => x.label === lbl);
          if (!item) return null;
          const active = selected.key === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => selectInstrument(item)}
              className={`shrink-0 whitespace-nowrap h-7 px-2.5 rounded-[6px] text-[12px] border transition-colors cursor-pointer ${
                active ? 'bg-[#131722] text-white border-[#131722] font-medium' : 'bg-white text-[#6a6d78] border-[#e0e3eb] hover:text-[#131722] hover:bg-[#f0f3fa]'
              }`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="bg-[#f23645]/8 text-[#f23645] border border-[#f23645]/25 rounded-[6px] px-3 py-2 text-[12.5px] flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Live Quote, Chart, Session & Financials */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white border border-[#e0e3eb] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-3 border-b border-[#e0e3eb]">
              {loadingQuote && !quoteData ? (
                <div className="py-6 text-center text-[12.5px] text-[#6a6d78]">Loading live quote...</div>
              ) : quoteData ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#6a6d78]">
                    <span className="truncate">{selected.exch} · {quoteData.instrument_token}</span>
                    <span>{quoteData.source}</span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2 mt-1">
                    <span className="text-[26px] leading-tight font-semibold tabular-nums text-[#131722]">
                      {fmtPx(quoteData.last_price, cur, dec)}
                    </span>
                    <span className={`inline-flex items-center gap-0.5 text-[13px] font-medium tabular-nums ${isUp ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                      {isUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                      {isUp ? '+' : ''}{quoteData.net_change.toFixed(dec)} ({isUp ? '+' : ''}{chPct.toFixed(2)}%)
                    </span>
                  </div>

                  {intradayBars.length > 1 && (
                    <div className="h-[145px] mt-3 -mx-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={intradayBars}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e0e3eb" vertical={false} />
                          <XAxis dataKey="time" hide />
                          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#6a6d78' }} width={56} />
                          <Tooltip contentStyle={{ fontSize: 11, borderRadius: 6, borderColor: '#e0e3eb' }} />
                          <Area
                            type="monotone"
                            dataKey="close"
                            stroke={isUp ? '#089981' : '#f23645'}
                            fill={isUp ? '#089981' : '#f23645'}
                            fillOpacity={0.1}
                            strokeWidth={1.8}
                            dot={false}
                            isAnimationActive={false}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  {quoteData.high > quoteData.low && (
                    <div className="mt-3">
                      <div className="flex justify-between text-[11.5px] text-[#6a6d78] mb-1 tabular-nums">
                        <span>Low <b className="text-[#131722] font-medium">{fmtPx(quoteData.low, cur, dec)}</b></span>
                        <span>{selected.group === 'crypto' ? '24h Range' : 'Day Range'}</span>
                        <span>High <b className="text-[#131722] font-medium">{fmtPx(quoteData.high, cur, dec)}</b></span>
                      </div>
                      <div className="relative h-1 bg-[#e0e3eb] rounded-full">
                        <div className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full" style={{ width: `${Math.max(0, Math.min(100, dayPos))}%` }} />
                        <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white" style={{ left: `${Math.max(0, Math.min(100, dayPos))}%` }} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-6 text-center text-[12.5px] text-[#6a6d78]">Select a market symbol to load live data.</div>
              )}
            </div>

            {quoteData && (
              <div className="grid grid-cols-2 border-b border-[#e0e3eb] tabular-nums">
                {(selected.group === 'crypto'
                  ? [
                      ['24h Open', fmtPx(quoteData.open, cur, dec)],
                      ['24h Vol (USDT)', `$${(quoteData.volume / 1e6).toFixed(2)}M`],
                      ['Open Interest', quoteData.oi != null ? quoteData.oi.toLocaleString() : '—'],
                      ['Funding Rate', quoteData.fundingRate != null ? `${quoteData.fundingRate.toFixed(4)}%` : '—'],
                    ]
                  : [
                      ['Open', fmtPx(quoteData.open, cur, dec)],
                      ['Prev Close', fmtPx(quoteData.close, cur, dec)],
                      ['Volume', quoteData.volume ? quoteData.volume.toLocaleString('en-IN') : '—'],
                      ['Circuits (UC/LC)', quoteData.upper_circuit_limit ? `${quoteData.upper_circuit_limit} / ${quoteData.lower_circuit_limit ?? '—'}` : '—'],
                    ]
                ).map(([k, v]) => (
                  <div key={k} className="px-3.5 py-2 border-r even:border-r-0 border-t border-[#e0e3eb] first:border-t-0 [&:nth-child(2)]:border-t-0">
                    <div className="text-[11px] text-[#6a6d78]">{k}</div>
                    <div className="text-[13px] font-medium text-[#131722] mt-0.5 truncate">{v}</div>
                  </div>
                ))}
              </div>
            )}

            {faSummary?.row && (
              <div className="px-3.5 py-2.5 divide-y divide-[#e0e3eb] text-[12.5px] tabular-nums">
                <div className="pb-1.5 text-[12px] font-semibold text-[#131722]">
                  Audited Financials ({String(faSummary.row.date || '').slice(0, 4)})
                </div>
                {[
                  ['Revenue', fmtMoney(faSummary.row.revenue, faSummary.currency === 'INR' ? '₹' : '$')],
                  ['EBITDA', fmtMoney(faSummary.row.ebitda, faSummary.currency === 'INR' ? '₹' : '$')],
                  ['Net Profit', fmtMoney(faSummary.row.netIncome, faSummary.currency === 'INR' ? '₹' : '$')],
                  ['Operating CF', fmtMoney(faSummary.row.operatingCashFlow, faSummary.currency === 'INR' ? '₹' : '$')],
                  ['Free CF', fmtMoney(faSummary.row.freeCashFlow, faSummary.currency === 'INR' ? '₹' : '$')],
                  ['Total Debt', fmtMoney(faSummary.row.totalDebt, faSummary.currency === 'INR' ? '₹' : '$')],
                ].map(([k, v]) => (
                  <div key={k} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-[#6a6d78]">{k}</span>
                    <span className="font-medium text-[#131722]">{v}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Option Chain for India OR Technical Levels & Returns for Forex/Gold/Crypto/Global */}
        <div className="lg:col-span-8 bg-white border border-[#e0e3eb] rounded-[6px] flex flex-col overflow-hidden min-h-[420px]">
          {selected.group === 'india' ? (
            <>
              <div className="px-3.5 py-2.5 border-b border-[#e0e3eb] flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-[#131722]">Option Chain · {selected.label}</h2>
                <div className="flex items-center gap-1.5">
                  {expiries.length > 0 ? (
                    <select
                      value={expiryDate}
                      onChange={(e) => { setExpiryDate(e.target.value); loadOptionChain(selected.key, e.target.value); }}
                      className="h-8 px-2 bg-white border border-[#e0e3eb] rounded-[6px] text-[12px] text-[#131722] focus:border-[#2962ff] focus:outline-none tabular-nums"
                    >
                      {expiries.map((d) => <option key={d} value={d}>{d}</option>)}
                    </select>
                  ) : (
                    <input
                      type="date"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      className="h-8 px-2 bg-white border border-[#e0e3eb] rounded-[6px] text-[12px] text-[#131722] focus:border-[#2962ff] focus:outline-none tabular-nums"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => loadOptionChain(selected.key, expiryDate)}
                    disabled={loadingChain || !expiryDate}
                    className="h-8 px-3 bg-[#131722] hover:bg-[#1e222d] disabled:opacity-50 text-white rounded-[6px] text-[12px] font-medium cursor-pointer"
                  >
                    {loadingChain ? 'Loading...' : 'Fetch'}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto max-h-[500px]">
                <table className="w-full text-[12px] text-right border-collapse tabular-nums">
                  <thead className="sticky top-0 z-10 bg-white border-b border-[#e0e3eb]">
                    <tr className="text-[11px] font-semibold">
                      <th colSpan={4} className="py-1.5 px-2 text-center text-[#089981] border-r border-[#e0e3eb]">CALLS (CE)</th>
                      <th className="py-1.5 px-2 text-center bg-[#f0f3fa] text-[#131722] border-r border-[#e0e3eb]">STRIKE</th>
                      <th colSpan={4} className="py-1.5 px-2 text-center text-[#f23645]">PUTS (PE)</th>
                    </tr>
                    <tr className="text-[11px] font-normal text-[#6a6d78] border-t border-[#e0e3eb]">
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">OI</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">Vol</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">LTP</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">IV</th>
                      <th className="py-1.5 px-2 text-center bg-[#f0f3fa] text-[#131722] font-semibold border-r border-[#e0e3eb]">PRICE</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">IV</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">LTP</th>
                      <th className="py-1.5 px-2 border-r border-[#e0e3eb]">Vol</th>
                      <th className="py-1.5 px-2">OI</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e0e3eb]">
                    {optionChainData.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-12 px-4 text-center text-[12.5px] text-[#6a6d78]">
                          {loadingChain ? 'Loading live option chain...' : chainNote || 'No option chain data available for this symbol/expiry.'}
                        </td>
                      </tr>
                    ) : (
                      optionChainData.map((row: any, idx) => {
                        const ce = row.call_options || row.ce_quote || row.ce || {};
                        const pe = row.put_options || row.pe_quote || row.pe || {};
                        const ceMd = ce.market_data || ce;
                        const peMd = pe.market_data || pe;
                        const ceGr = ce.option_greeks || {};
                        const peGr = pe.option_greeks || {};
                        const strike = Number(row.strike_price || 0);
                        const ceOi = Number(ceMd.oi ?? ceMd.open_interest ?? 0);
                        const peOi = Number(peMd.oi ?? peMd.open_interest ?? 0);
                        const isAtm = quoteData && Math.abs(strike - quoteData.last_price) <= (quoteData.last_price > 10000 ? 50 : 15);
                        return (
                          <tr key={idx} className={`hover:bg-[#f0f3fa]/70 ${isAtm ? 'border-y border-[#2962ff]' : ''}`}>
                            <td className="py-1.5 px-2 relative border-r border-[#e0e3eb]">
                              <span className="absolute right-0 top-1 bottom-1 bg-[#f23645]/15 rounded-sm" style={{ width: `${Math.min(100, (ceOi / maxOi) * 100)}%` }} />
                              <span className="relative text-[#131722]">{ceOi ? ceOi.toLocaleString('en-IN') : '—'}</span>
                            </td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] text-[#6a6d78]">{ceMd.volume ? Number(ceMd.volume).toLocaleString('en-IN') : '—'}</td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] font-medium text-[#089981]">{ceMd.ltp != null ? Number(ceMd.ltp).toFixed(2) : '—'}</td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] text-[#6a6d78]">{ceGr.iv != null ? `${Number(ceGr.iv).toFixed(1)}` : '—'}</td>
                            <td className={`py-1.5 px-2 text-center font-semibold border-r border-[#e0e3eb] ${isAtm ? 'bg-[#2962ff] text-white' : 'bg-[#f0f3fa] text-[#131722]'}`}>{strike}</td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] text-[#6a6d78]">{peGr.iv != null ? `${Number(peGr.iv).toFixed(1)}` : '—'}</td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] font-medium text-[#f23645]">{peMd.ltp != null ? Number(peMd.ltp).toFixed(2) : '—'}</td>
                            <td className="py-1.5 px-2 border-r border-[#e0e3eb] text-[#6a6d78]">{peMd.volume ? Number(peMd.volume).toLocaleString('en-IN') : '—'}</td>
                            <td className="py-1.5 px-2 relative">
                              <span className="absolute left-0 top-1 bottom-1 bg-[#089981]/15 rounded-sm" style={{ width: `${Math.min(100, (peOi / maxOi) * 100)}%` }} />
                              <span className="relative text-[#131722]">{peOi ? peOi.toLocaleString('en-IN') : '—'}</span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="flex flex-col flex-1">
              <div className="px-3.5 py-2.5 border-b border-[#e0e3eb] flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[#131722]">{techSnap?.label || 'Technical Snapshot'} · {selected.label}</h2>
                <span className="text-[11px] text-[#6a6d78] tabular-nums">{techSnap?.bars ? `${techSnap.bars} bars` : selected.exch}</span>
              </div>
              {techSnap ? (
                <div className="p-3.5 space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-l border-[#e0e3eb]">
                    {[
                      [techSnap.rangeLabel === '24h Range' ? '24h High' : '52W High', fmtPx(techSnap.h52, cur, dec)],
                      [techSnap.rangeLabel === '24h Range' ? '24h Low' : '52W Low', fmtPx(techSnap.l52, cur, dec)],
                      ['SMA 20', fmtPx(techSnap.sma20, cur, dec)],
                      ['SMA 50', fmtPx(techSnap.sma50, cur, dec)],
                      ['SMA 200', fmtPx(techSnap.sma200, cur, dec)],
                      ['RSI (14)', techSnap.rsi14 != null ? techSnap.rsi14.toFixed(1) : '—'],
                      ['1M Return', techSnap.ret1m != null ? `${techSnap.ret1m >= 0 ? '+' : ''}${techSnap.ret1m.toFixed(2)}%` : '—'],
                      ['1Y Return', techSnap.ret1y != null ? `${techSnap.ret1y >= 0 ? '+' : ''}${techSnap.ret1y.toFixed(2)}%` : '—'],
                    ].map(([k, v]) => (
                      <div key={k} className="px-3 py-2.5 border-r border-b border-[#e0e3eb]">
                        <div className="text-[11.5px] text-[#6a6d78]">{k}</div>
                        <div className="text-[15px] font-medium text-[#131722] mt-0.5 tabular-nums">{v}</div>
                      </div>
                    ))}
                  </div>
                  {techSnap.h52 > techSnap.l52 && quoteData && (
                    <div>
                      <div className="flex justify-between text-[12px] text-[#6a6d78] mb-1 tabular-nums">
                        <span>Low <b className="text-[#131722] font-medium">{fmtPx(techSnap.l52, cur, dec)}</b></span>
                        <span className="text-[#131722] font-medium">{techSnap.rangeLabel}</span>
                        <span>High <b className="text-[#131722] font-medium">{fmtPx(techSnap.h52, cur, dec)}</b></span>
                      </div>
                      <div className="relative h-1.5 bg-[#e0e3eb] rounded-full">
                        {(() => {
                          const p = Math.max(0, Math.min(100, ((quoteData.last_price - techSnap.l52) / (techSnap.h52 - techSnap.l52)) * 100));
                          return (
                            <>
                              <div className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full" style={{ width: `${p}%` }} />
                              <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white" style={{ left: `${p}%` }} />
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-l border-[#e0e3eb]">
                    {[
                      ['1M', techSnap.ret1m],
                      ['3M', techSnap.ret3m],
                      ['6M', techSnap.ret6m],
                      ['1Y', techSnap.ret1y],
                    ].map(([lbl, val]: any) => (
                      <div key={lbl} className="px-3 py-2 border-r border-b border-[#e0e3eb]">
                        <div className="text-[11px] text-[#6a6d78]">{lbl} Perf</div>
                        <div className={`text-[14px] font-medium tabular-nums mt-0.5 ${val == null ? 'text-[#6a6d78]' : val >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                          {val == null ? '—' : `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-10 text-center text-[12.5px] text-[#6a6d78]">Loading technical levels...</div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Market-Matched Live News + Forex Factory Macro Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white border border-[#e0e3eb] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#e0e3eb] flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#131722]">{NEWS_REGION_TITLE[selected.newsRegion] || 'Global Market News'}</h3>
            <span className="text-[11px] text-[#6a6d78]">Multi-source live</span>
          </div>
          <div className="divide-y divide-[#e0e3eb] max-h-72 overflow-y-auto">
            {news.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[#6a6d78]">No recent headlines right now.</div>
            ) : (
              news.map((n, i) => {
                const href = safeUrl(n.url || n.link || '');
                return (
                  <a key={i} href={href || '#'} target={href ? '_blank' : undefined} rel="noopener noreferrer" className="block px-3.5 py-2.5 hover:bg-[#f0f3fa]/70 group">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-medium text-[#131722] group-hover:text-[#2962ff] leading-snug line-clamp-2">{n.title || n.headline}</p>
                      {href && <ExternalLink size={12} className="shrink-0 mt-1 text-[#6a6d78]" />}
                    </div>
                    <span className="text-[11px] text-[#6a6d78] mt-1 block">{n.source || 'Market News'}</span>
                  </a>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-white border border-[#e0e3eb] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#e0e3eb] flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#131722]">Macro Calendar (Forex Factory)</h3>
            <span className="text-[11px] text-[#6a6d78]">Weekly live</span>
          </div>
          <div className="divide-y divide-[#e0e3eb] max-h-72 overflow-y-auto">
            {ffEvents.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[#6a6d78]">No upcoming events found.</div>
            ) : (
              ffEvents.slice(0, 8).map((item, i) => {
                const impact = getImpactDetails(item.impact);
                const { timeLabel, dateLabel } = formatEventTime(item.date);
                const flag = getCountryFlag(item.country);
                const ffUrl = safeUrl(item.url || `https://www.forexfactory.com/calendar?day=${encodeURIComponent(item.date.split('T')[0] || '')}`);
                return (
                  <a key={i} href={ffUrl || '#'} target="_blank" rel="noopener noreferrer" className="block px-3.5 py-2 hover:bg-[#f0f3fa]/70">
                    <div className="flex items-center justify-between text-[11px] mb-0.5 tabular-nums">
                      <span className="flex items-center gap-1.5 font-medium text-[#131722]">
                        <span>{flag}</span>
                        <span>{item.country}</span>
                        <span className={`px-1.5 py-0.2 rounded text-[10px] border ${impact.badgeClass}`}>{item.impact}</span>
                      </span>
                      <span className="text-[#6a6d78]">{timeLabel || dateLabel}</span>
                    </div>
                    <p className="text-[12.5px] font-medium text-[#131722] line-clamp-1">{item.title}</p>
                    {(item.forecast || item.previous) && (
                      <div className="flex gap-3 text-[11px] text-[#6a6d78] mt-0.5 tabular-nums">
                        {item.forecast && <span>Forecast: <b className="text-[#131722] font-medium">{item.forecast}</b></span>}
                        {item.previous && <span>Prev: {item.previous}</span>}
                      </div>
                    )}
                  </a>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Multi-Market TradingView Symbol Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[120] bg-[#131722]/35 flex items-start justify-center pt-14 px-3"
          style={{ fontFamily: TV_FONT }}
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-[6px] border border-[#e0e3eb] overflow-hidden"
            style={{ boxShadow: '0 4px 24px rgba(19,23,34,0.18)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 px-3.5 h-12 border-b border-[#e0e3eb]">
              <Search size={17} className="text-[#6a6d78] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setSearchOpen(false); }}
                placeholder="Search India, Forex, Gold, Crypto, US/Global..."
                className="flex-1 text-[14px] text-[#131722] placeholder-[#6a6d78] focus:outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="px-2 py-1 text-[11px] font-medium text-[#6a6d78] border border-[#e0e3eb] hover:bg-[#f0f3fa] rounded-[4px] cursor-pointer"
              >
                ESC
              </button>
            </div>
            <div className="flex gap-0 px-2 overflow-x-auto border-b border-[#e0e3eb] scrollbar-hide">
              {([
                ['all', 'All'],
                ['india', 'India'],
                ['forex', 'Forex/Gold'],
                ['crypto', 'Crypto'],
                ['global', 'US/Global'],
              ] as const).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSearchGroup(id)}
                  className={`shrink-0 whitespace-nowrap h-8 px-2.5 text-[12px] -mb-px border-b-2 cursor-pointer ${
                    searchGroup === id ? 'border-[#131722] text-[#131722] font-semibold' : 'border-transparent text-[#6a6d78] hover:text-[#131722]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-[#e0e3eb]">
              {INSTRUMENTS.filter((p) =>
                (searchGroup === 'all' || p.group === searchGroup) &&
                (!searchQuery.trim() ||
                  p.label.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  p.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  p.exch.toLowerCase().includes(searchQuery.toLowerCase()))
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => selectInstrument(p)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#f0f3fa] cursor-pointer"
                >
                  <span className="text-[13.5px] font-medium text-[#131722]">{p.label}</span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78]">{p.exch}</span>
                </button>
              ))}
              {searchLoading && <div className="px-3.5 py-3 text-[12px] text-[#6a6d78] text-center">Searching live markets...</div>}
              {searchResults.map((r) => (
                <button
                  key={r.rawSymbol}
                  type="button"
                  onClick={() => {
                    const isIn = r.rawSymbol.endsWith('.NS') || r.rawSymbol.endsWith('.BO');
                    const uk = isIn ? (toUpstoxInstrumentKey(r.symbol) || `NSE_EQ|${r.symbol}`) : `US:${r.rawSymbol}`;
                    selectInstrument({
                      label: r.symbol,
                      key: uk,
                      group: isIn ? 'india' : 'global',
                      exch: r.exch,
                      currency: isIn ? '₹' : '$',
                      yahoo: r.rawSymbol,
                      newsRegion: isIn ? 'india' : 'us',
                      isEquity: true,
                    });
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#f0f3fa] cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[#131722] truncate">{r.symbol}</div>
                    <div className="text-[11.5px] text-[#6a6d78] truncate">{r.name}</div>
                  </div>
                  <span className="shrink-0 text-[10.5px] px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78]">{r.exch}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <TradeExecutionModal
        isOpen={tradeModalOpen}
        onClose={() => setTradeModalOpen(false)}
        symbol={quoteData?.symbol || selected.label}
        ltp={quoteData?.last_price}
      />
    </div>
  );
}
