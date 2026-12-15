import React, { useState, useEffect } from 'react';
import { Search, TrendingUp, TrendingDown, ArrowLeftRight, BarChart3, Clock, AlertTriangle } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { motion, AnimatePresence } from 'motion/react';
import TradeExecutionModal from './TradeExecutionModal';
import { proxyFetch } from '../utils/proxyFetch';
import { toUpstoxInstrumentKey } from '../services/upstoxApi';
import { fetchForexFactoryCalendar, ForexFactoryEvent, getImpactDetails, getCountryFlag, formatEventTime } from '../services/forexFactoryService';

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
  lower_circuit_limit: number;
  upper_circuit_limit: number;
}

export default function MarketView() {
  const [searchQuery, setSearchQuery] = useState('');
  const [instrumentKey, setInstrumentKey] = useState('NSE_INDEX|Nifty 50');
  const [quoteData, setQuoteData] = useState<MarketQuote | null>(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [ffEvents, setFfEvents] = useState<ForexFactoryEvent[]>([]);
  
  const [news, setNews] = useState<any[]>([]);
  const [fundamentals, setFundamentals] = useState<any | null>(null);
  const [historicalData, setHistoricalData] = useState<any[]>([]);
  const [loadingExtra, setLoadingExtra] = useState(false);
  
  const [expiryDate, setExpiryDate] = useState('');
  const [optionChainData, setOptionChainData] = useState<any[]>([]);
  const [loadingChain, setLoadingChain] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [tradeModalOpen, setTradeModalOpen] = useState(false);

  const upstoxToken = localStorage.getItem('upstox_access_token');

  const fetchQuote = async (key: string) => {
    if (!upstoxToken) {
      setErrorMsg("Please connect Upstox first in the Broker Connect tab.");
      return;
    }
    setLoadingQuote(true);
    setErrorMsg('');
    try {
      const res = await proxyFetch(`/api/upstox/market-quote?symbol=${encodeURIComponent(key)}`, {
        headers: { 'Authorization': `Bearer ${upstoxToken}` }
      });
      const data = await res.json();
      if (data.data) {
        const itemKeys = Object.keys(data.data);
        if (itemKeys.length > 0) {
          const q = data.data[itemKeys[0]];
          setQuoteData({
            instrument_token: q.instrument_token,
            symbol: q.symbol,
            name: q.symbol,
            last_price: q.last_price,
            net_change: q.net_change,
            open: q.ohlc?.open,
            high: q.ohlc?.high,
            low: q.ohlc?.low,
            close: q.ohlc?.close,
            volume: q.volume,
            lower_circuit_limit: q.lower_circuit_limit,
            upper_circuit_limit: q.upper_circuit_limit
          });
        } else {
          setErrorMsg("Symbol not found.");
        }
      } else {
        throw new Error(data.error || "Failed to fetch quote");
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setLoadingQuote(false);
    }
  };

  const fetchOptionChain = async () => {
    if (!upstoxToken || !instrumentKey || !expiryDate) return;
    setLoadingChain(true);
    try {
      const res = await proxyFetch(`/api/upstox/option-chain?instrument_key=${encodeURIComponent(instrumentKey)}&expiry_date=${encodeURIComponent(expiryDate)}`, {
        headers: { 'Authorization': `Bearer ${upstoxToken}` }
      });
      const data = await res.json();
      if (data.data) {
        setOptionChainData(data.data);
      } else {
        throw new Error(data.error || "Failed to fetch option chain");
      }
    } catch (err: any) {
      console.error(err);
      setErrorMsg(err.message);
    } finally {
      setLoadingChain(false);
    }
  };

  const fetchNewsAndFundamentals = async (key: string) => {
    if (!upstoxToken) return;
    setLoadingExtra(true);
    try {
      const [newsRes, fundRes, histRes] = await Promise.all([
        proxyFetch(`/api/upstox/news?symbol=${encodeURIComponent(key)}`, { headers: { 'Authorization': `Bearer ${upstoxToken}` } }),
        proxyFetch(`/api/upstox/fundamentals?symbol=${encodeURIComponent(key)}`, { headers: { 'Authorization': `Bearer ${upstoxToken}` } }),
        proxyFetch(`/api/upstox/historical-data?instrument_key=${encodeURIComponent(key)}`, { headers: { 'Authorization': `Bearer ${upstoxToken}` } })
      ]);

      if (newsRes.ok) {
        const nData = await newsRes.json();
        setNews(nData.data || []);
      }
      if (fundRes.ok) {
        const fData = await fundRes.json();
        setFundamentals(fData.data || null);
      }
      if (histRes.ok) {
        const hData = await histRes.json();
        if (hData.data && hData.data.candles) {
          // Format candles for Recharts
          const formatted = hData.data.candles.reverse().map((c: any) => ({
            time: new Date(c[0]).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
            close: c[4]
          }));
          setHistoricalData(formatted);
        } else {
          setHistoricalData([]);
        }
      }
    } catch (err) {
      console.error("Failed to fetch news/fundamentals:", err);
    } finally {
      setLoadingExtra(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      const key = toUpstoxInstrumentKey(searchQuery) || (searchQuery.includes('|') ? searchQuery : `NSE_EQ|${searchQuery.toUpperCase()}`);
      setInstrumentKey(key);
      fetchQuote(key);
      fetchNewsAndFundamentals(key);
    }
  };

  useEffect(() => {
    fetchForexFactoryCalendar().then(data => setFfEvents(data || []));
  }, []);

  useEffect(() => {
    if (upstoxToken && instrumentKey) {
      fetchQuote(instrumentKey);
      fetchNewsAndFundamentals(instrumentKey);
    }
  }, []);

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Header */}
      <div className="bg-white rounded-2xl p-5 sm:p-6 border border-slate-200/80 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="text-slate-900" size={28} />
            <h1 className="text-2xl font-semibold text-slate-900 tracking-tight font-display">Live Market Data</h1>
          </div>
          <p className="text-xs text-slate-900 font-medium mt-1 ml-9">
            Powered by Upstox API. Real-time quotes and Option Chain.
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 text-rose-600 border border-rose-200 rounded-xl p-3 text-xs flex items-center gap-2">
          <AlertTriangle size={16} />
          {errorMsg}
        </div>
      )}

      {/* Main Container */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        
        {/* Left Panel - Quote Search & Details */}
        <div className="lg:col-span-1 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5">
            <form onSubmit={handleSearch} className="flex flex-col gap-2">
              <label className="text-xs font-medium text-slate-900">Search Instrument Key</label>
              <div className="flex bg-slate-50/60 border border-slate-200 rounded-xl overflow-hidden focus-within:border-slate-400 focus-within:ring-1 focus-within:ring-slate-400">
                <input
                  type="text"
                  placeholder="e.g. NSE_EQ|RELIANCE or NSE_INDEX|Nifty 50"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="bg-transparent flex-1 p-2 text-xs outline-none"
                />
                <button type="submit" className="bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white px-3.5 py-2 rounded-r-xl font-medium transition-all cursor-pointer shadow-xs">
                  <Search size={14} />
                </button>
              </div>
              <p className="text-xs text-slate-900">Prefix with NSE_EQ| or NSE_INDEX|</p>
            </form>

            <div className="mt-4 pt-4 border-t border-slate-100">
              {loadingQuote ? (
                <div className="text-center text-slate-900 py-4"><span className="animate-pulse">Fetching live quote...</span></div>
              ) : quoteData ? (
                <div className="space-y-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="font-semibold text-slate-900 text-base">{quoteData.symbol}</h2>
                      <p className="text-xs text-slate-900 font-mono tabular-nums break-all">{quoteData.instrument_token}</p>
                    </div>
                  </div>
                  
                  <div>
                    <div className="text-3xl font-semibold font-mono tabular-nums text-slate-950">
                      ₹{quoteData.last_price?.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                    <div className={`text-xs font-medium flex items-center gap-1 ${quoteData.net_change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {quoteData.net_change >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                      {quoteData.net_change >= 0 ? '+' : ''}{quoteData.net_change?.toFixed(2)}
                      <span className="text-slate-900 font-normal">
                        ({((quoteData.net_change / quoteData.close) * 100).toFixed(2)}%)
                      </span>
                    </div>
                  </div>

                  {historicalData.length > 0 && (
                    <div className="h-32 mt-2 -ml-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={historicalData}>
                          <XAxis dataKey="time" hide />
                          <YAxis domain={['auto', 'auto']} hide />
                          <Tooltip 
                            contentStyle={{ fontSize: '10px', borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                            labelStyle={{ color: '#64748b', marginBottom: '2px' }}
                            itemStyle={{ color: '#0f172a', fontWeight: 'bold' }}
                          />
                          <Line 
                            type="monotone" 
                            dataKey="close" 
                            stroke={quoteData.net_change >= 0 ? '#10b981' : '#f43f5e'} 
                            strokeWidth={2} 
                            dot={false}
                            isAnimationActive={false}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-50">
                    <div className="bg-slate-50/70 p-2 rounded-xl border border-slate-200/60">
                      <div className="text-slate-900 font-medium capitalize text-xs">Open</div>
                      <div className="font-mono tabular-nums text-slate-900 font-semibold text-xs">{quoteData.open?.toFixed(2)}</div>
                    </div>
                    <div className="bg-slate-50/70 p-2 rounded-xl border border-slate-200/60">
                      <div className="text-slate-900 font-medium capitalize text-xs">High</div>
                      <div className="font-mono tabular-nums text-slate-900 font-semibold text-xs">{quoteData.high?.toFixed(2)}</div>
                    </div>
                    <div className="bg-slate-50/70 p-2 rounded-xl border border-slate-200/60">
                      <div className="text-slate-900 font-medium capitalize text-xs">Low</div>
                      <div className="font-mono tabular-nums text-slate-900 font-semibold text-xs">{quoteData.low?.toFixed(2)}</div>
                    </div>
                    <div className="bg-slate-50/70 p-2 rounded-xl border border-slate-200/60">
                      <div className="text-slate-900 font-medium capitalize text-xs">Prev Close</div>
                      <div className="font-mono tabular-nums text-slate-900 font-semibold text-xs">{quoteData.close?.toFixed(2)}</div>
                    </div>
                  </div>

                  <div className="pt-2">
                    <button
                      onClick={() => setTradeModalOpen(true)}
                      className="w-full bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-white font-medium text-sm py-2.5 rounded-xl transition-all shadow-xs cursor-pointer"
                    >
                      EXECUTE TRADE
                    </button>
                  </div>

                  {/* Fundamentals */}
                  {fundamentals && (
                    <div className="mt-4 p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/80">
                      <h3 className="text-xs font-semibold text-slate-900 mb-2">Fundamentals</h3>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <span className="text-slate-900">Market Cap:</span>
                          <span className="font-medium ml-1 text-slate-900">{fundamentals.market_cap ? `₹${fundamentals.market_cap}Cr` : '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-900">P/E Ratio:</span>
                          <span className="font-medium ml-1 text-slate-900">{fundamentals.pe || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-900">52W High:</span>
                          <span className="font-medium ml-1 text-emerald-600">{fundamentals.high_52_week || '-'}</span>
                        </div>
                        <div>
                          <span className="text-slate-900">52W Low:</span>
                          <span className="font-medium ml-1 text-rose-600">{fundamentals.low_52_week || '-'}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* News */}
                  {news && news.length > 0 && (
                    <div className="mt-4 space-y-2">
                      <h3 className="text-xs font-semibold text-slate-900">Latest News</h3>
                      <div className="space-y-2 max-h-48 overflow-y-auto pr-1 scrollbar-thin">
                        {news.slice(0, 5).map((n, i) => (
                          <a key={i} href={n.link || '#'} target="_blank" rel="noreferrer" className="block p-2.5 bg-slate-50/60 hover:bg-slate-100/80 rounded-xl border border-slate-200/60 transition-all">
                            <p className="text-xs font-medium text-slate-900 line-clamp-2">{n.headline || n.title}</p>
                            <span className="text-xs text-slate-900 mt-1 block">{n.source || 'Market News'}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Forex Factory Live Economic News */}
                  <div className="mt-4 space-y-2 border-t border-slate-150 pt-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                        Forex Factory Economic News
                      </h3>
                      <span className="text-[10px] text-slate-900 font-mono">Live</span>
                    </div>
                    {ffEvents.length === 0 ? (
                      <p className="text-[11px] text-slate-900 py-1">No upcoming events found.</p>
                    ) : (
                      <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1 scrollbar-thin divide-y divide-slate-100">
                        {ffEvents.slice(0, 6).map((item, i) => {
                          const impact = getImpactDetails(item.impact);
                          const { timeLabel, dateLabel } = formatEventTime(item.date);
                          const flag = getCountryFlag(item.country);
                          const ffUrl = item.url || `https://www.forexfactory.com/calendar?day=${encodeURIComponent(item.date.split('T')[0] || '')}`;
                          return (
                            <a
                              key={i}
                              href={ffUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="block p-2 bg-slate-50/80 hover:bg-slate-100/80 rounded-lg border border-slate-200/60 transition-colors"
                            >
                              <div className="flex items-center justify-between text-[11px] mb-1">
                                <span className="flex items-center gap-1 font-semibold text-slate-950">
                                  <span>{flag}</span>
                                  <span>{item.country}</span>
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-medium border ${impact.badgeClass}`}>
                                    {item.impact}
                                  </span>
                                </span>
                                <span className="font-mono text-slate-900 text-[10px] tabular-nums">{timeLabel || dateLabel}</span>
                              </div>
                              <p className="text-xs font-medium text-slate-950 line-clamp-2 leading-snug">{item.title}</p>
                              {(item.forecast || item.previous) && (
                                <div className="flex items-center gap-2 mt-1 text-[10px] font-mono tabular-nums text-slate-900">
                                  {item.forecast && <span>Exp: <strong className="text-slate-900">{item.forecast}</strong></span>}
                                  {item.previous && <span>Prev: {item.previous}</span>}
                                </div>
                              )}
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center text-slate-900 text-xs py-4">No quote loaded</div>
              )}
            </div>
          </div>
        </div>

        {/* Right Panel - Option Chain */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 overflow-hidden flex flex-col h-[520px]">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 mb-3">
              <h3 className="font-semibold text-sm text-slate-900 flex items-center gap-1.5">
                <ArrowLeftRight size={16} className="text-slate-900" />
                Option Chain
              </h3>
              <div className="flex gap-2 w-full sm:w-auto">
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="bg-slate-50/80 border border-slate-200 text-xs p-2 rounded-xl focus:border-slate-400 focus:ring-1 focus:ring-slate-400 outline-none flex-1 font-medium font-mono tabular-nums text-slate-950"
                />
                <button
                  onClick={fetchOptionChain}
                  disabled={loadingChain || !expiryDate || !instrumentKey}
                  className="bg-slate-900 hover:bg-slate-800 active:bg-slate-950 disabled:opacity-50 text-white font-medium text-xs px-3.5 py-2 rounded-xl cursor-pointer transition-all shadow-xs"
                >
                  {loadingChain ? 'Loading...' : 'Fetch Chain'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto border border-slate-200/80 rounded-xl">
              <table className="w-full text-xs text-center border-collapse">
                <thead className="sticky top-0 bg-slate-100 z-10 shadow-xs">
                  <tr>
                    <th colSpan={4} className="p-1 border-b border-r border-slate-200 text-emerald-700 font-semibold">CALLS (CE)</th>
                    <th className="p-1 border-b border-r border-slate-200 bg-slate-200/50">STRIKE</th>
                    <th colSpan={4} className="p-1 border-b border-slate-200 text-rose-700 font-semibold">PUTS (PE)</th>
                  </tr>
                  <tr className="bg-slate-50 text-slate-900 font-medium">
                    <th className="p-1.5 border-r border-b border-slate-200">OI</th>
                    <th className="p-1.5 border-r border-b border-slate-200">Vol</th>
                    <th className="p-1.5 border-r border-b border-slate-200">LTP</th>
                    <th className="p-1.5 border-r border-b border-slate-200">Chng</th>
                    
                    <th className="p-1.5 border-r border-b border-slate-200 font-semibold text-slate-950 bg-slate-200/50">PRICE</th>
                    
                    <th className="p-1.5 border-r border-b border-slate-200">Chng</th>
                    <th className="p-1.5 border-r border-b border-slate-200">LTP</th>
                    <th className="p-1.5 border-r border-b border-slate-200">Vol</th>
                    <th className="p-1.5 border-b border-slate-200">OI</th>
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {!Array.isArray(optionChainData) || optionChainData.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-slate-900">
                        {expiryDate ? "No chain data found for this expiry." : "Select expiry date and fetch."}
                      </td>
                    </tr>
                  ) : (
                    optionChainData.map((row: any, idx) => {
                      const ce = row.call_options || row.ce_quote || row.ce;
                      const pe = row.put_options || row.pe_quote || row.pe;
                      const strike = row.strike_price;
                      
                      const getVal = (opt: any, field1: string, field2: string) => {
                        if (!opt) return null;
                        if (opt.market_data && opt.market_data[field1] !== undefined) return opt.market_data[field1];
                        if (opt.market_data && opt.market_data[field2] !== undefined) return opt.market_data[field2];
                        if (opt[field1] !== undefined) return opt[field1];
                        if (opt[field2] !== undefined) return opt[field2];
                        return null;
                      };

                      const ceOI = getVal(ce, 'oi', 'open_interest') ?? '-';
                      const ceVol = getVal(ce, 'volume', 'traded_volume') ?? '-';
                      const ceLtp = getVal(ce, 'ltp', 'last_price') ?? '-';
                      const ceChg = getVal(ce, 'net_change', 'change') ?? 0;

                      const peOI = getVal(pe, 'oi', 'open_interest') ?? '-';
                      const peVol = getVal(pe, 'volume', 'traded_volume') ?? '-';
                      const peLtp = getVal(pe, 'ltp', 'last_price') ?? '-';
                      const peChg = getVal(pe, 'net_change', 'change') ?? 0;

                      return (
                        <tr key={idx} className="hover:bg-slate-100/30 border-b border-slate-100 font-mono tabular-nums">
                          <td className="p-1 border-r border-slate-100">{ceOI}</td>
                          <td className="p-1 border-r border-slate-100">{ceVol}</td>
                          <td className="p-1 border-r border-slate-100 font-semibold text-emerald-600 bg-emerald-50/10">{ceLtp}</td>
                          <td className={`p-1 border-r border-slate-200 ${Number(ceChg) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            {Number(ceChg).toFixed(2)}
                          </td>
                          
                          <td className="p-1 border-r border-slate-200 font-semibold text-slate-950 bg-slate-50">{strike}</td>
                          
                          <td className={`p-1 border-r border-slate-100 ${Number(peChg) >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                            {Number(peChg).toFixed(2)}
                          </td>
                          <td className="p-1 border-r border-slate-100 font-semibold text-rose-600 bg-rose-50/10">{peLtp}</td>
                          <td className="p-1 border-r border-slate-100">{peVol}</td>
                          <td className="p-1">{peOI}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <TradeExecutionModal 
        isOpen={tradeModalOpen} 
        onClose={() => setTradeModalOpen(false)} 
        symbol={quoteData?.symbol || 'UNKNOWN'}
        ltp={quoteData?.last_price}
      />
    </div>
  );
}
