import { useState, useEffect, useCallback } from 'react';
import { Holding, WatchlistItem } from '../types';
import { fetchStockPrice, fetchMutualFundNav } from '../utils/financeHelpers';
import { getBinanceTicker24hr, getBinanceSymbol } from '../services/binanceApi';

export interface LivePriceData {
  currentPrice: number;
  dayChange: number;
  name: string;
}

export function useLivePrices(holdings: Holding[], watchlist: WatchlistItem[]) {
  const [livePrices, setLivePrices] = useState<Record<string, LivePriceData>>({});
  const [loadingPrices, setLoadingPrices] = useState(false);

  const refreshPrices = useCallback(async () => {
    setLoadingPrices(true);
    const prices: Record<string, LivePriceData> = {};
    
    // Unique stocks
    const stockSymbols = new Set<string>();
    holdings.forEach(h => { if (h.type === 'stock' && h.symbol) stockSymbols.add(h.symbol); });
    watchlist.forEach(w => { if (w.type === 'stock' && w.symbol) stockSymbols.add(w.symbol); });

    // Unique MFs
    const mfSchemes = new Set<string>();
    holdings.forEach(h => { if (h.type === 'mf' && h.schemeCode) mfSchemes.add(h.schemeCode); });
    watchlist.forEach(w => { if (w.type === 'mf' && w.schemeCode) mfSchemes.add(w.schemeCode); });

    // Unique Crypto
    const cryptoAssets = new Set<string>();
    holdings.forEach(h => { if (h.type === 'crypto' && h.name) cryptoAssets.add(h.name); });
    watchlist.forEach(w => { if (w.type === 'crypto' && w.name) cryptoAssets.add(w.name); });

    try {
      const stockPromises = Array.from(stockSymbols).map(async sym => {
        try {
          const info = await fetchStockPrice(sym);
          if (info && info.currentPrice > 0) {
            prices[`stock_${sym}`] = {
              currentPrice: info.currentPrice,
              dayChange: info.dayChangePercent,
              name: info.longName
            };
          }
        } catch (e) {
          console.warn(`Failed to fetch stock price for ${sym}:`, e);
        }
      });

      const mfPromises = Array.from(mfSchemes).map(async code => {
        try {
          const info = await fetchMutualFundNav(code);
          if (info && info.currentNav > 0) {
            prices[`mf_${code}`] = {
              currentPrice: info.currentNav,
              dayChange: 0, // MFAPI usually doesn't provide day change easily in the same call
              name: info.fundName
            };
          }
        } catch (e) {
          console.warn(`Failed to fetch mutual fund NAV for ${code}:`, e);
        }
      });

      const cryptoPromises = Array.from(cryptoAssets).map(async asset => {
        try {
          const upper = String(asset).trim().toUpperCase();
          if (upper === 'INR') {
            prices[`crypto_${asset}`] = {
              currentPrice: 1, // 1 INR === 1 INR (previously erroneously pegged to USD/INR!)
              dayChange: 0,
              name: asset
            };
            return;
          }
          if (upper === 'USDT' || upper === 'USDC' || upper === 'BUSD' || upper === 'FDUSD') {
            prices[`crypto_${asset}`] = {
              currentPrice: 88, // approximate USD/INR peg for USD stablecoins
              dayChange: 0,
              name: asset
            };
            return;
          }
          
          const info = await getBinanceTicker24hr(getBinanceSymbol(upper));
          if (info && info.lastPrice) {
            prices[`crypto_${asset}`] = {
              currentPrice: parseFloat(info.lastPrice) * 88,
              dayChange: parseFloat(info.priceChangePercent) || 0,
              name: asset
            };
          }
        } catch (e) {
          console.warn(`Failed to fetch crypto price for ${asset}:`, e);
        }
      });

      await Promise.allSettled([...stockPromises, ...mfPromises, ...cryptoPromises]);
      setLivePrices(prices);
    } catch (err) {
      console.error("Error updating portfolio prices:", err);
    } finally {
      setLoadingPrices(false);
    }
  }, [holdings, watchlist]);

  // Fetch prices initially and when holdings/watchlist dependencies change
  useEffect(() => {
    refreshPrices();
    
    // Auto-refresh every 15 seconds to keep prices continuously live
    const interval = setInterval(() => {
      refreshPrices();
    }, 15 * 1000);
    
    return () => clearInterval(interval);
  }, [refreshPrices]);

  return { livePrices, refreshPrices, loadingPrices };
}
