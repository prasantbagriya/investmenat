import React, { useEffect, useState } from 'react';
import { proxyFetch } from '../utils/proxyFetch';
import { ArrowLeft, Maximize, Minimize, RefreshCw, Activity, TrendingUp, TrendingDown } from 'lucide-react';
import { motion } from 'motion/react';
import MwsChartTerminal from './charts/MwsChartTerminal';
import { rawArrayToMwsBars, MwsBars } from '../chart-engine/dataAdapter';
import { toUpstoxInstrumentKey } from '../services/upstoxApi';

export default function StockTerminal() {
  const upstoxToken = localStorage.getItem('upstox_access_token');
  const [symbol, setSymbol] = useState('NSE_EQ|INE002A01018'); // Reliance by default
  const [inputSymbol, setInputSymbol] = useState('NSE_EQ|INE002A01018');
  const [bars, setBars] = useState<MwsBars | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fundamentals, setFundamentals] = useState<any>(null);
  const [quote, setQuote] = useState<any>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const loadChartData = async () => {
    if (!upstoxToken || !symbol) return;
    const resolvedKey = toUpstoxInstrumentKey(symbol) || symbol;
    setLoading(true);
    setError(null);
    try {
      const toDate = new Date().toISOString().slice(0, 10);
      const fromDate = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);
      const res = await proxyFetch(`/api/upstox/historical-data?instrument_key=${encodeURIComponent(resolvedKey)}&interval=day&to_date=${toDate}&from_date=${fromDate}`, {
        headers: { 'Authorization': `Bearer ${upstoxToken}` }
      });
      const data = await res.json();
      
      if (data.status === 'error' || data.errors) {
        setError(data.errors?.[0]?.message || data.error || 'Failed to fetch data');
        setLoading(false);
        return;
      }
      
      if (data.data && data.data.candles) {
        setBars(rawArrayToMwsBars(data.data.candles));
      } else {
        throw new Error("No chart data available for this symbol.");
      }

      // Fetch fundamentals and quote in parallel
      const [fundRes, quoteRes] = await Promise.all([
        proxyFetch(`/api/upstox/fundamentals?symbol=${encodeURIComponent(resolvedKey)}`, { headers: { 'Authorization': `Bearer ${upstoxToken}` } }),
        proxyFetch(`/api/upstox/market-quote?symbol=${encodeURIComponent(resolvedKey)}`, { headers: { 'Authorization': `Bearer ${upstoxToken}` } })
      ]);

      if (fundRes.ok) {
        const fData = await fundRes.json();
        if (fData.data) {
           // Get the first key's data
           const key = Object.keys(fData.data)[0];
           setFundamentals(fData.data[key]);
        }
      }
      if (quoteRes.ok) {
        const qData = await quoteRes.json();
        if (qData.data) {
           const key = Object.keys(qData.data)[0];
           setQuote(qData.data[key]);
        }
      }

    } catch (err: any) {
      console.error(err);
      setError(err.message || 'Failed to load chart data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (upstoxToken) {
      loadChartData();
    }
  }, [upstoxToken, symbol]);

  const toggleFullscreen = () => {
    const elem = document.documentElement;
    if (!document.fullscreenElement) {
      elem.requestFullscreen().then(() => setIsFullscreen(true)).catch(err => {
        console.error(`Error attempting to enable full-screen mode: ${err.message}`);
      });
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false));
    }
  };

  return (
    <div className={`flex flex-col ${isFullscreen ? 'fixed inset-0 z-50 bg-slate-50' : 'h-[calc(100vh-80px)] overflow-y-auto'}`}>
      {/* Header bar */}
      <div className="bg-white border-b border-slate-200/80 px-4 py-3 flex flex-col md:flex-row items-start md:items-center justify-between shadow-xs gap-3">
        <div className="flex flex-wrap items-center gap-2 md:gap-4 w-full md:w-auto">
          <div className="flex items-center gap-2">
            <Activity className="text-slate-900" size={24} />
            <h1 className="font-semibold text-slate-900 tracking-tight text-lg md:text-xl">Stock Terminal</h1>
          </div>
          
          <div className="hidden md:block h-6 w-px bg-slate-200 mx-2"></div>
          
          <form 
            onSubmit={(e) => { e.preventDefault(); setSymbol(inputSymbol); }}
            className="flex items-center flex-1 w-full md:w-auto mt-2 md:mt-0"
          >
            <input 
              type="text" 
              value={inputSymbol}
              onChange={(e) => setInputSymbol(e.target.value)}
              placeholder="e.g. NSE_EQ|INE002A01018"
              className="bg-slate-100 border border-slate-200 rounded-l-xl px-3 py-2 text-sm w-full md:w-64 focus:outline-none focus:border-slate-400 font-medium"
            />
            <button type="submit" className="bg-slate-900 text-white px-4 py-2 rounded-r-xl font-medium text-sm hover:bg-slate-800 active:bg-slate-950 transition-colors cursor-pointer shadow-xs">
              Load
            </button>
          </form>
          
          {loading && <span className="text-xs text-slate-900 font-medium animate-pulse flex items-center gap-1"><RefreshCw size={12} className="animate-spin text-slate-950" /> Loading data...</span>}
          {error && <span className="text-xs text-rose-500 font-bold">{error}</span>}
        </div>
        
        <div className="flex items-center justify-between w-full md:w-auto gap-4 mt-2 md:mt-0">
          {quote && (
            <div className="text-right mr-4">
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums flex items-center gap-2">
                ₹{quote.last_price?.toLocaleString('en-IN', {minimumFractionDigits: 2})}
                <span className={`text-xs font-bold flex items-center ${quote.net_change >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {quote.net_change >= 0 ? <TrendingUp size={14} className="mr-0.5" /> : <TrendingDown size={14} className="mr-0.5" />}
                  {quote.net_change > 0 ? '+' : ''}{quote.net_change}
                </span>
              </div>
            </div>
          )}
          <button 
            onClick={toggleFullscreen}
            className="p-2 text-slate-900 hover:text-slate-900 hover:bg-slate-100 rounded-xl border border-slate-200/80 shadow-xs transition-all cursor-pointer"
            title="Toggle Fullscreen"
          >
            {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row flex-1 overflow-auto md:overflow-hidden">
        {/* Chart Area */}
        <div className="flex-1 bg-white relative min-h-[350px] md:min-h-0">
          <MwsChartTerminal
            symbol={symbol}
            onSymbolChange={(s) => { setSymbol(s); setInputSymbol(s); }}
            externalBars={bars}
            theme="light"
          />
        </div>

        {/* Fundamentals Sidebar */}
        <div className="w-full md:w-80 bg-slate-50 md:border-l border-slate-200 overflow-y-auto flex flex-col shadow-inner">
          <div className="p-4 border-b border-slate-200 bg-white sticky top-0 z-10">
            <h2 className="text-xs font-medium text-slate-900 capitalize mb-1">Company Overview</h2>
            <h3 className="font-semibold text-slate-900 break-all text-sm leading-tight">
              {fundamentals?.company_name || symbol.split('|')[1]}
            </h3>
          </div>
          
          <div className="p-4 space-y-6">
            {fundamentals ? (
              <>
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 capitalize mb-2">Valuation Metrics</h4>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <p className="text-xs text-slate-900 font-medium mb-0.5">P/E Ratio</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.pe ? fundamentals.pe.toFixed(2) : 'N/A'}</p>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <p className="text-xs text-slate-900 font-medium mb-0.5">P/B Ratio</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.pb ? fundamentals.pb.toFixed(2) : 'N/A'}</p>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <p className="text-xs text-slate-900 font-medium mb-0.5">Dividend Yield</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.dividend_yield ? fundamentals.dividend_yield.toFixed(2) + '%' : 'N/A'}</p>
                    </div>
                    <div className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-xs">
                      <p className="text-xs text-slate-900 font-medium mb-0.5">EPS (TTM)</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.eps_ttm ? '₹' + fundamentals.eps_ttm.toFixed(2) : 'N/A'}</p>
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-900 capitalize mb-2">52 Week Range</h4>
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200/80 shadow-xs">
                    <div className="flex justify-between items-center mb-2">
                      <div>
                        <p className="text-xs text-slate-900 font-medium">52W Low</p>
                        <p className="font-mono tabular-nums font-semibold text-rose-600">₹{fundamentals.fifty_two_week_low}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-900 font-medium">52W High</p>
                        <p className="font-mono tabular-nums font-semibold text-emerald-600">₹{fundamentals.fifty_two_week_high}</p>
                      </div>
                    </div>
                    {quote?.last_price && fundamentals.fifty_two_week_low && fundamentals.fifty_two_week_high && (
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden relative">
                        <div 
                          className="absolute h-full bg-slate-900 rounded-full" 
                          style={{
                            left: '0%', 
                            width: `${Math.max(0, Math.min(100, ((quote.last_price - fundamentals.fifty_two_week_low) / (fundamentals.fifty_two_week_high - fundamentals.fifty_two_week_low)) * 100))}%`
                          }} 
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-slate-900 capitalize mb-2">Financials</h4>
                  <div className="bg-white rounded-xl border border-slate-200/80 shadow-xs overflow-hidden text-xs">
                    <div className="flex justify-between p-2 border-b border-slate-100">
                      <span className="text-slate-900 font-medium">Market Cap</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.mcap ? `₹${(fundamentals.mcap / 10000000).toFixed(2)} Cr` : 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2 border-b border-slate-100">
                      <span className="text-slate-900 font-medium">ROE</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.roe ? fundamentals.roe.toFixed(2) + '%' : 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2 border-b border-slate-100">
                      <span className="text-slate-900 font-medium">ROCE</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.roce ? fundamentals.roce.toFixed(2) + '%' : 'N/A'}</span>
                    </div>
                    <div className="flex justify-between p-2">
                      <span className="text-slate-900 font-medium">Book Value</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">{fundamentals.book_value ? `₹${fundamentals.book_value.toFixed(2)}` : 'N/A'}</span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center text-slate-900 text-xs py-8">
                {loading ? 'Loading fundamentals...' : 'No fundamentals data available.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
