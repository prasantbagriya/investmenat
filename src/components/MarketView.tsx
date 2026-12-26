import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Search, TrendingUp, TrendingDown, RefreshCw, AlertTriangle, ExternalLink } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import TradeExecutionModal from './TradeExecutionModal';
import { toUpstoxInstrumentKey } from '../services/upstoxApi';
import { fetchForexFactoryCalendar, ForexFactoryEvent, getImpactDetails, getCountryFlag, formatEventTime } from '../services/forexFactoryService';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const TV_FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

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
  lower_circuit_limit?: number;
  upper_circuit_limit?: number;
  source: string;
}

interface SearchHit {
  symbol: string;
  rawSymbol: string;
  name: string;
  exch: string;
}

const POPULAR_INSTRUMENTS = [
  { label: 'NIFTY 50', key: 'NSE_INDEX|Nifty 50', yahoo: '^NSEI', exch: 'NSE IDX' },
  { label: 'BANKNIFTY', key: 'NSE_INDEX|Nifty Bank', yahoo: '^NSEBANK', exch: 'NSE IDX' },
  { label: 'RELIANCE', key: 'NSE_EQ|INE002A01018', yahoo: 'RELIANCE.NS', exch: 'NSE' },
  { label: 'TCS', key: 'NSE_EQ|INE467B01029', yahoo: 'TCS.NS', exch: 'NSE' },
  { label: 'HDFCBANK', key: 'NSE_EQ|INE040A01034', yahoo: 'HDFCBANK.NS', exch: 'NSE' },
  { label: 'INFY', key: 'NSE_EQ|INE009A01021', yahoo: 'INFY.NS', exch: 'NSE' },
  { label: 'ICICIBANK', key: 'NSE_EQ|INE090A01021', yahoo: 'ICICIBANK.NS', exch: 'NSE' },
  { label: 'SBIN', key: 'NSE_EQ|INE062A01020', yahoo: 'SBIN.NS', exch: 'NSE' },
];

function safeUrl(raw: string): string {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function upstoxToYahoo(key: string): string {
  const hit = POPULAR_INSTRUMENTS.find((x) => x.key === key);
  if (hit) return hit.yahoo;
  const up = key.toUpperCase();
  if (up.includes('NIFTY BANK') || up.includes('BANKNIFTY')) return '^NSEBANK';
  if (up.includes('NIFTY')) return '^NSEI';
  if (up.includes('SENSEX')) return '^BSESN';
  const bare = up.replace(/^.*\|/, '').replace(/^NSE:|^BSE:/, '').trim();
  if (!bare || /^INE[0-9A-Z]+$/.test(bare)) return '';
  return bare.includes('.') || bare.startsWith('^') ? bare : `${bare}.NS`;
}

function fmtCompactInr(val: number | undefined | null): string {
  if (val == null || !Number.isFinite(val)) return '—';
  const cr = val / 1e7;
  if (Math.abs(cr) >= 100000) return `₹${(cr / 100000).toFixed(2)}L Cr`;
  return `₹${cr.toLocaleString('en-IN', { maximumFractionDigits: Math.abs(cr) >= 100 ? 0 : 1 })} Cr`;
}

function getNextThursday(): string {
  const d = new Date();
  const diff = (4 - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().split('T')[0];
}

export default function MarketView() {
  const [instrumentKey, setInstrumentKey] = useState('NSE_INDEX|Nifty 50');
  const [displayLabel, setDisplayLabel] = useState('NIFTY 50');
  const [quoteData, setQuoteData] = useState<MarketQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [intradayBars, setIntradayBars] = useState<Array<{ time: string; close: number }>>([]);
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

  // TradingView-style Symbol Search Modal
  const [searchOpen, setSearchOpen] = useState(false);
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

  const loadAll = useCallback(async (key: string, label: string) => {
    setLoadingQuote(true);
    setErrorMsg('');
    setFaSummary(null);
    setIntradayBars([]);
    setOptionChainData([]);
    setChainNote('');

    const yahooSym = upstoxToYahoo(key);

    try {
      const [upRes, histUpRes, expRes, newsRes, faRes] = await Promise.allSettled([
        fetch(`${CF_PROXY}/api/upstox/market-quote?instrument_key=${encodeURIComponent(key)}`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }),
        fetch(`${CF_PROXY}/api/upstox/historical-data?instrument_key=${encodeURIComponent(key)}&interval=1minute`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }),
        fetch(`${CF_PROXY}/api/upstox/option-expiry?instrument_key=${encodeURIComponent(key)}`, { headers: authHeaders, signal: AbortSignal.timeout(8000) }),
        fetch(`${CF_PROXY}/api/news?region=india&limit=10`, { signal: AbortSignal.timeout(8000) }),
        yahooSym && !yahooSym.startsWith('^')
          ? fetch(`${CF_PROXY}/api/fundamentals?symbol=${encodeURIComponent(yahooSym)}`, { signal: AbortSignal.timeout(9000) })
          : Promise.resolve(null),
      ]);

      let gotQuote = false;
      if (upRes.status === 'fulfilled' && upRes.value.ok) {
        const j = await upRes.value.json().catch(() => null);
        const firstKey = j?.data ? Object.keys(j.data)[0] : '';
        if (firstKey) {
          const q = j.data[firstKey];
          const close = Number(q.ohlc?.close || q.last_price || 0);
          setQuoteData({
            instrument_token: q.instrument_token || key,
            symbol: q.symbol || label,
            name: label,
            last_price: Number(q.last_price || 0),
            net_change: Number(q.net_change ?? (Number(q.last_price || 0) - close)),
            open: Number(q.ohlc?.open || 0),
            high: Number(q.ohlc?.high || 0),
            low: Number(q.ohlc?.low || 0),
            close,
            volume: Number(q.volume || 0),
            lower_circuit_limit: q.lower_circuit_limit,
            upper_circuit_limit: q.upper_circuit_limit,
            source: 'Upstox Live Proxy',
          });
          gotQuote = true;
        }
      }

      if (!gotQuote && yahooSym) {
        const yRes = await fetch(`${CF_PROXY}/api/yahoo/history?symbol=${encodeURIComponent(yahooSym)}&tf=5m`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
        const yJson = yRes && yRes.ok ? await yRes.json().catch(() => null) : null;
        const bars = Array.isArray(yJson?.bars) ? yJson.bars : [];
        if (bars.length > 0) {
          const last = bars[bars.length - 1];
          const prev = bars[bars.length - 2] || last;
          const ltp = Number(last.close || 0);
          const pc = Number(prev.close || ltp);
          setQuoteData({
            instrument_token: key,
            symbol: label,
            name: label,
            last_price: ltp,
            net_change: ltp - pc,
            open: Number(last.open || ltp),
            high: Number(last.high || ltp),
            low: Number(last.low || ltp),
            close: pc,
            volume: Number(last.volume || 0),
            source: 'Cloud Market Proxy',
          });
          setIntradayBars(
            bars.slice(-75).map((b: any) => ({
              time: new Date(Number(b.timestamp) * 1000).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
              close: Number(Number(b.close).toFixed(2)),
            }))
          );
          gotQuote = true;
        }
      }

      if (!gotQuote) {
        setQuoteData(null);
        setErrorMsg(`No live quote found for ${label}. Try another NSE/Index symbol.`);
      }

      if (histUpRes.status === 'fulfilled' && histUpRes.value.ok) {
        const hj = await histUpRes.value.json().catch(() => null);
        const candles = hj?.data?.candles;
        if (Array.isArray(candles) && candles.length > 0) {
          const pts = candles.slice(0, 120).reverse().map((c: any) => ({
            time: new Date(c[0]).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            close: Number(c[4]),
          }));
          setIntradayBars(pts);
        }
      }

      if (newsRes.status === 'fulfilled' && newsRes.value.ok) {
        const nj = await newsRes.value.json().catch(() => null);
        if (Array.isArray(nj?.articles)) setNews(nj.articles.slice(0, 6));
      }

      if (faRes.status === 'fulfilled' && faRes.value && faRes.value.ok) {
        const fj = await faRes.value.json().catch(() => null);
        if (Array.isArray(fj?.annual) && fj.annual.length > 0) {
          setFaSummary(fj.annual[fj.annual.length - 1]);
        }
      }

      // Extract distinct upcoming expiries from Upstox option contracts
      let nextExp = '';
      if (expRes.status === 'fulfilled' && expRes.value.ok) {
        const ej = await expRes.value.json().catch(() => null);
        const list = Array.isArray(ej?.data) ? ej.data : [];
        const dates: string[] = Array.from(
          new Set<string>(list.map((c: any) => String(c.expiry || '')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
        ).sort();
        if (dates.length > 0) {
          setExpiries(dates.slice(0, 8));
          nextExp = dates[0];
        }
      }
      if (!nextExp) {
        setExpiries([]);
        nextExp = getNextThursday();
      }
      setExpiryDate(nextExp);
      loadOptionChain(key, nextExp);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load market data.');
    } finally {
      setLoadingQuote(false);
    }
  }, [authHeaders, loadOptionChain]);

  useEffect(() => {
    fetchForexFactoryCalendar().then((d) => setFfEvents(d || [])).catch(() => {});
    loadAll(instrumentKey, displayLabel);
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

  const selectInstrument = (key: string, label: string) => {
    setInstrumentKey(key);
    setDisplayLabel(label);
    setSearchOpen(false);
    loadAll(key, label);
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

  return (
    <div className="space-y-3 text-[#131722]" style={{ fontFamily: TV_FONT }}>
      {/* TradingView Single-Row Header */}
      <div className="bg-white border border-[#e0e3eb] rounded-[6px] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h1 className="text-[15px] font-semibold text-[#131722] truncate">Live Market Data</h1>
          <span className="text-[12px] text-[#6a6d78] truncate">· {displayLabel}</span>
          {quoteData?.source && (
            <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#089981]/10 text-[#089981] text-[11px] font-medium shrink-0">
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
            <span>{displayLabel}</span>
          </button>
          <button
            type="button"
            onClick={() => loadAll(instrumentKey, displayLabel)}
            disabled={loadingQuote}
            className="h-8 w-8 inline-flex items-center justify-center bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer"
            title="Refresh live data"
          >
            <RefreshCw size={13} className={loadingQuote ? 'animate-spin' : ''} />
          </button>
          {quoteData && (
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

      {errorMsg && (
        <div className="bg-[#f23645]/8 text-[#f23645] border border-[#f23645]/25 rounded-[6px] px-3 py-2 text-[12.5px] flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Live Quote, Chart, Session & Fundamentals */}
        <div className="lg:col-span-4 space-y-3">
          <div className="bg-white border border-[#e0e3eb] rounded-[6px] overflow-hidden">
            <div className="px-3.5 py-3 border-b border-[#e0e3eb]">
              {loadingQuote && !quoteData ? (
                <div className="py-6 text-center text-[12.5px] text-[#6a6d78]">Loading live quote...</div>
              ) : quoteData ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-[#6a6d78]">
                    <span className="truncate">{quoteData.instrument_token}</span>
                    <span>{quoteData.source}</span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2 mt-1">
                    <span className="text-[26px] leading-tight font-semibold tabular-nums text-[#131722]">
                      ₹{quoteData.last_price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    <span className={`inline-flex items-center gap-0.5 text-[13px] font-medium tabular-nums ${isUp ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                      {isUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                      {isUp ? '+' : ''}{quoteData.net_change.toFixed(2)} ({isUp ? '+' : ''}{chPct.toFixed(2)}%)
                    </span>
                  </div>

                  {intradayBars.length > 1 && (
                    <div className="h-[140px] mt-3 -mx-1">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={intradayBars}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e0e3eb" vertical={false} />
                          <XAxis dataKey="time" hide />
                          <YAxis domain={['auto', 'auto']} tick={{ fontSize: 10, fill: '#6a6d78' }} width={52} />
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
                        <span>Low <b className="text-[#131722] font-medium">{quoteData.low.toFixed(2)}</b></span>
                        <span>Day Range</span>
                        <span>High <b className="text-[#131722] font-medium">{quoteData.high.toFixed(2)}</b></span>
                      </div>
                      <div className="relative h-1 bg-[#e0e3eb] rounded-full">
                        <div className="absolute top-0 bottom-0 left-0 bg-[#2962ff] rounded-full" style={{ width: `${Math.max(0, Math.min(100, dayPos))}%` }} />
                        <div className="absolute top-1/2 -translate-y-1/2 w-2.5 h-2.5 -ml-[5px] rounded-full bg-[#131722] border-2 border-white" style={{ left: `${Math.max(0, Math.min(100, dayPos))}%` }} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-6 text-center text-[12.5px] text-[#6a6d78]">Select a symbol to load quote.</div>
              )}
            </div>

            {quoteData && (
              <div className="grid grid-cols-2 border-b border-[#e0e3eb] tabular-nums">
                {[
                  ['Open', quoteData.open ? `₹${quoteData.open.toFixed(2)}` : '—'],
                  ['Prev Close', quoteData.close ? `₹${quoteData.close.toFixed(2)}` : '—'],
                  ['Volume', quoteData.volume ? quoteData.volume.toLocaleString('en-IN') : '—'],
                  ['Upper / Lower', quoteData.upper_circuit_limit ? `${quoteData.upper_circuit_limit} / ${quoteData.lower_circuit_limit ?? '—'}` : '—'],
                ].map(([k, v]) => (
                  <div key={k} className="px-3.5 py-2 border-r even:border-r-0 border-t border-[#e0e3eb] first:border-t-0 [&:nth-child(2)]:border-t-0">
                    <div className="text-[11px] text-[#6a6d78]">{k}</div>
                    <div className="text-[13px] font-medium text-[#131722] mt-0.5 truncate">{v}</div>
                  </div>
                ))}
              </div>
            )}

            {faSummary && (
              <div className="px-3.5 py-2.5 divide-y divide-[#e0e3eb] text-[12.5px] tabular-nums">
                <div className="pb-1.5 text-[12px] font-semibold text-[#131722]">
                  Audited Financials ({String(faSummary.date || '').slice(0, 4)})
                </div>
                {[
                  ['Revenue', fmtCompactInr(faSummary.revenue)],
                  ['EBITDA', fmtCompactInr(faSummary.ebitda)],
                  ['Net Profit', fmtCompactInr(faSummary.netIncome)],
                  ['Operating CF', fmtCompactInr(faSummary.operatingCashFlow)],
                  ['Free CF', fmtCompactInr(faSummary.freeCashFlow)],
                  ['Total Debt', fmtCompactInr(faSummary.totalDebt)],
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

        {/* Right: Live Option Chain (Auto-Expiry) */}
        <div className="lg:col-span-8 bg-white border border-[#e0e3eb] rounded-[6px] flex flex-col overflow-hidden min-h-[460px]">
          <div className="px-3.5 py-2.5 border-b border-[#e0e3eb] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#131722]">Option Chain · {displayLabel}</h2>
            <div className="flex items-center gap-1.5">
              {expiries.length > 0 ? (
                <select
                  value={expiryDate}
                  onChange={(e) => { setExpiryDate(e.target.value); loadOptionChain(instrumentKey, e.target.value); }}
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
                onClick={() => loadOptionChain(instrumentKey, expiryDate)}
                disabled={loadingChain || !expiryDate}
                className="h-8 px-3 bg-[#131722] hover:bg-[#1e222d] disabled:opacity-50 text-white rounded-[6px] text-[12px] font-medium cursor-pointer"
              >
                {loadingChain ? 'Loading...' : 'Fetch'}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto max-h-[520px]">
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
        </div>
      </div>

      {/* Bottom Row: Live India News + Forex Factory Macro Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="bg-white border border-[#e0e3eb] rounded-[6px] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#e0e3eb] flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#131722]">India Market News</h3>
            <span className="text-[11px] text-[#6a6d78]">Upstox · ET · Mint · BS</span>
          </div>
          <div className="divide-y divide-[#e0e3eb] max-h-72 overflow-y-auto">
            {news.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[#6a6d78]">No recent India headlines right now.</div>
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

      {/* TradingView-Style Symbol Search Modal */}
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
                placeholder="Search NSE stock or index (RELIANCE, TCS, NIFTY)..."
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
            <div className="max-h-80 overflow-y-auto divide-y divide-[#e0e3eb]">
              {POPULAR_INSTRUMENTS.filter((p) =>
                !searchQuery.trim() || p.label.toLowerCase().includes(searchQuery.toLowerCase()) || p.key.toLowerCase().includes(searchQuery.toLowerCase())
              ).map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => selectInstrument(p.key, p.label)}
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
                    const uk = toUpstoxInstrumentKey(r.symbol) || `NSE_EQ|${r.symbol}`;
                    selectInstrument(uk, r.symbol);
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
        symbol={quoteData?.symbol || displayLabel}
        ltp={quoteData?.last_price}
      />
    </div>
  );
}
