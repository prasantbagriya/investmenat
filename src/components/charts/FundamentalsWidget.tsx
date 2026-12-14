import React, { memo, useEffect, useState } from 'react';
import { getBinanceTicker24hr, getBinanceOpenInterest, getBinanceFundingRate } from '../../services/binanceApi';
import { getCompanyProfile, getIncomeStatement } from '../../services/fmpApi';
import { toYahooSymbol } from '../../chart-engine/dataAdapter';

interface FundamentalsWidgetProps {
  instrumentKey: string;
}

const FundamentalsWidget = ({ instrumentKey }: FundamentalsWidgetProps) => {
  const [cryptoData, setCryptoData] = useState<any>(null);
  const [isLoadingCrypto, setIsLoadingCrypto] = useState(false);
  const [stockProfile, setStockProfile] = useState<any>(null);
  const [incomeData, setIncomeData] = useState<any[]>([]);
  const [isLoadingStock, setIsLoadingStock] = useState(false);

  const getTVSymbol = (sym: string) => {
    let finalSym = sym.trim();
    if (!finalSym) return 'BSE:SENSEX';
    if (finalSym === 'NSE:NIFTY' || finalSym.includes('Nifty') || finalSym.includes('NIFTY 50')) return 'BSE:SENSEX';
    
    if (finalSym.includes(':')) {
      return finalSym;
    }
    
    if (finalSym.includes('|')) {
       if (finalSym.includes('002A01018')) return 'NSE:RELIANCE';
       if (finalSym.includes('467B01029')) return 'NSE:TCS';
       if (finalSym.includes('009A01021')) return 'NSE:INFY';
       if (finalSym.includes('040A01034')) return 'NSE:HDFCBANK';
       if (finalSym.includes('090A01021')) return 'NSE:ICICIBANK';
       if (finalSym.includes('075A01022')) return 'NSE:WIPRO';
       if (finalSym.includes('062A01020')) return 'NSE:SBIN';
       if (finalSym.includes('112A01023')) return 'NSE:BAJFINANCE';
       return 'BSE:SENSEX';
    }

    if (!finalSym.includes(':') && (finalSym.toUpperCase().endsWith('USDT') || finalSym.toUpperCase().endsWith('BTC') || finalSym.toUpperCase().endsWith('ETH'))) {
      return `BINANCE:${finalSym.toUpperCase()}`;
    }

    return `NSE:${finalSym.toUpperCase().replace(/\s+/g, '')}`;
  };

  const tvSymbol = getTVSymbol(instrumentKey);
  const isBinance = tvSymbol.startsWith('BINANCE:');
  const isUnsupported = !isBinance && (tvSymbol === 'NSE:NIFTY' || tvSymbol === 'BSE:SENSEX' || tvSymbol.includes('OANDA:') || tvSymbol.includes('FOREXCOM:'));

  useEffect(() => {
    if (isBinance) {
      const fetchCryptoData = async () => {
        setIsLoadingCrypto(true);
        try {
          const symbol = tvSymbol.replace('BINANCE:', '');
          const [ticker, oi, funding] = await Promise.all([
            getBinanceTicker24hr(symbol),
            getBinanceOpenInterest(symbol),
            getBinanceFundingRate(symbol)
          ]);
          setCryptoData({ ticker, oi, funding });
        } catch (error) {
          console.error("Error loading crypto fundamentals", error);
        } finally {
          setIsLoadingCrypto(false);
        }
      };
      fetchCryptoData();
      return;
    }

    if (isUnsupported) return;

    const fetchStockFundamentals = async () => {
      setIsLoadingStock(true);
      try {
        const ySym = toYahooSymbol(tvSymbol);
        const [prof, inc] = await Promise.all([
          getCompanyProfile(ySym),
          getIncomeStatement(ySym, 4),
        ]);
        setStockProfile(prof);
        setIncomeData(Array.isArray(inc) ? inc : []);
      } catch (err) {
        console.error('Error loading stock fundamentals', err);
      } finally {
        setIsLoadingStock(false);
      }
    };
    fetchStockFundamentals();
  }, [tvSymbol, isUnsupported, isBinance]);

  if (isBinance) {
    if (isLoadingCrypto) {
      return <div className="w-full h-full bg-white flex items-center justify-center p-6"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-slate-900"></div></div>;
    }
    
    if (!cryptoData?.ticker) {
      return <div className="w-full h-full bg-white flex items-center justify-center p-6 text-slate-900">Failed to load Crypto Metrics</div>;
    }

    const { ticker, oi, funding } = cryptoData;
    const priceChangeColor = parseFloat(ticker.priceChangePercent) >= 0 ? 'text-green-600' : 'text-red-600';

    return (
      <div className="w-full h-full bg-white flex flex-col overflow-y-auto custom-scrollbar">
        <div className="p-4 border-b border-slate-100 bg-slate-50/50">
          <h2 className="text-xl font-semibold text-slate-900">{tvSymbol.replace('BINANCE:', '')}</h2>
          <div className="flex items-baseline gap-3 mt-1">
            <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900">${parseFloat(ticker.lastPrice).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            <span className={`text-sm font-semibold ${priceChangeColor}`}>
              {parseFloat(ticker.priceChange) > 0 ? '+' : ''}{parseFloat(ticker.priceChange).toLocaleString()} ({parseFloat(ticker.priceChangePercent).toFixed(2)}%)
            </span>
          </div>
        </div>
        
        <div className="p-4 flex-1">
          <h3 className="text-xs font-semibold text-slate-900 capitalize mb-4">Crypto Metrics (24H)</h3>
          
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div className="text-xs text-slate-900 mb-1">24h High</div>
              <div className="font-semibold text-slate-950">${parseFloat(ticker.highPrice).toLocaleString()}</div>
            </div>
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div className="text-xs text-slate-900 mb-1">24h Low</div>
              <div className="font-semibold text-slate-950">${parseFloat(ticker.lowPrice).toLocaleString()}</div>
            </div>
            
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div className="text-xs text-slate-900 mb-1">24h Volume (Coin)</div>
              <div className="font-semibold text-slate-950">{parseFloat(ticker.volume).toLocaleString(undefined, { maximumFractionDigits: 0 })}</div>
            </div>
            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
              <div className="text-xs text-slate-900 mb-1">24h Volume (USDT)</div>
              <div className="font-semibold text-slate-950">${(parseFloat(ticker.quoteVolume) / 1000000).toFixed(2)}M</div>
            </div>
            
            {oi && (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 col-span-2">
                <div className="text-xs text-slate-900 mb-1">Open Interest (Futures)</div>
                <div className="font-semibold text-slate-950 flex justify-between">
                  <span>{parseFloat(oi.openInterest).toLocaleString()} {tvSymbol.replace('BINANCE:', '').replace('USDT', '')}</span>
                  <span className="text-slate-900 text-sm">~${(parseFloat(oi.openInterest) * parseFloat(ticker.lastPrice)).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </div>
              </div>
            )}
            
            {funding && (
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80 col-span-2">
                <div className="text-xs text-slate-900 mb-1">Current Funding Rate</div>
                <div className="font-semibold text-slate-950">
                  {(parseFloat(funding.lastFundingRate) * 100).toFixed(4)}%
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (isUnsupported) {
    return (
      <div className="w-full h-full bg-white p-6 flex flex-col items-center justify-center text-center">
        <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center mb-4 border border-slate-200">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 22h20"/><path d="M17 2v20"/><path d="M22 17H2"/><path d="M7 2v20"/><path d="M22 7H2"/></svg>
        </div>
        <h3 className="text-xl font-semibold text-slate-900 mb-2">Fundamentals Not Available</h3>
        <p className="text-slate-900 text-sm max-w-sm">
          Fundamental data (Balance Sheet, Income Statement, etc.) is only available for individual company stocks, not for market indices or forex.
        </p>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-white flex flex-col overflow-y-auto p-4 space-y-4">
      {isLoadingStock ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-7 w-7 border-b-2 border-slate-900" />
        </div>
      ) : stockProfile ? (
        <>
          <div className="border-b border-slate-200 pb-3">
            <h3 className="text-base font-semibold text-slate-900">{stockProfile.companyName || tvSymbol}</h3>
            <p className="text-xs text-slate-900 mt-0.5">{stockProfile.exchangeShortName || ''} • {stockProfile.sector || 'Equity'}</p>
            <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
              {stockProfile.currency || '₹'} {Number(stockProfile.price || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div className="text-slate-900">Market Cap</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {stockProfile.mktCap ? `${(stockProfile.mktCap / 1e7).toFixed(0)} Cr` : 'N/A'}
              </div>
            </div>
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div className="text-slate-900">52W Range</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">{stockProfile.range || 'N/A'}</div>
            </div>
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div className="text-slate-900">Beta</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">{stockProfile.beta ?? 'N/A'}</div>
            </div>
            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              <div className="text-slate-900">Avg Volume</div>
              <div className="font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                {stockProfile.volAvg ? Number(stockProfile.volAvg).toLocaleString() : 'N/A'}
              </div>
            </div>
          </div>
          {incomeData.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-2">Annual Income Summary</h4>
              <div className="space-y-1.5 text-xs">
                {incomeData.map((row: any, i: number) => (
                  <div key={i} className="flex justify-between p-2 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="font-medium text-slate-900">{row.date}</span>
                    <span className="font-mono tabular-nums text-slate-900">Rev: {row.revenue ? `${(row.revenue / 1e7).toFixed(0)} Cr` : 'N/A'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {stockProfile.description && (
            <p className="text-xs text-slate-900 leading-relaxed">{stockProfile.description}</p>
          )}
        </>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-center p-4">
          <h3 className="text-sm font-semibold text-slate-900">{tvSymbol}</h3>
          <p className="text-xs text-slate-900 mt-1">Company fundamentals are unavailable for this symbol right now.</p>
        </div>
      )}
    </div>
  );
};

export default memo(FundamentalsWidget);
