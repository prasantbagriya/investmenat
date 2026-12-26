import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { LineChart, BarChart2, Activity, PieChart, TrendingUp, Search, RefreshCw, Zap, Globe, AlertTriangle, ExternalLink, CheckCircle, ArrowLeft, List, Clock, LayoutGrid, Home, CalendarDays, Building2, Newspaper } from 'lucide-react';
import toast from 'react-hot-toast';
import OptionChainChart from './charts/OptionChainChart';
import PortfolioDonutChart from './charts/PortfolioDonutChart';
import MarketHeatmap from './charts/MarketHeatmap';
import PLChart from './charts/PLChart';
import type { Holding, ScheduledTask, UserSettings } from '../types';
import UpstoxOrderTicket from './UpstoxOrderTicket';
import FundamentalsWidget from './charts/FundamentalsWidget';
import EconomicCalendarWidget from './charts/EconomicCalendarWidget';
import NewsWidget from './charts/NewsWidget';
import { upstoxApi } from '../services/upstoxApi';
import { syncAllBrokerVaultsToLocal } from '../utils/brokerVaultSync';

type TabId = 'dashboard' | 'candlestick' | 'options' | 'portfolio' | 'heatmap' | 'pnl' | 'order' | 'fundamentals' | 'calendar' | 'news';

const TABS = [
  { id: 'candlestick' as TabId, label: 'Historical Chart', icon: LineChart, color: 'text-slate-900', desc: 'View detailed candlestick patterns and technical analysis.' },
  { id: 'fundamentals' as TabId, label: 'Fundamental Details', icon: Building2, color: 'text-slate-900', desc: 'View company profile, financials, and key metrics.' },
  { id: 'calendar' as TabId, label: 'Economic Calendar', icon: CalendarDays, color: 'text-slate-900', desc: 'Track global economic events and indicators.' },
  { id: 'news' as TabId, label: 'Market News', icon: Newspaper, color: 'text-slate-900', desc: 'Get the latest top stories and market news globally.' },
  { id: 'options' as TabId, label: 'Option Chain', icon: BarChart2, color: 'text-slate-900', desc: 'Analyze strike prices, open interest, and LTP for options.' },
  { id: 'order' as TabId, label: 'Order Execution', icon: Zap, color: 'text-slate-900', desc: 'Place buy and sell orders directly to your Upstox account.' },
  { id: 'portfolio' as TabId, label: 'Portfolio Analytics', icon: PieChart, color: 'text-slate-900', desc: 'Visualize your holdings distribution and exposure.' },
  { id: 'heatmap' as TabId, label: 'Market Heatmap', icon: Globe, color: 'text-slate-900', desc: 'Spot top gainers and losers in the market at a glance.' },
  { id: 'pnl' as TabId, label: 'P&L Tracker', icon: TrendingUp, color: 'text-slate-900', desc: 'Track your realized and unrealized profit & loss over time.' },
];

const POPULAR_STOCKS = [
  // India (NSE / BSE)
  { label: 'NIFTY 50', key: 'NSE_INDEX|Nifty 50', group: 'india', exch: 'NSE IDX' },
  { label: 'BANKNIFTY', key: 'NSE_INDEX|Nifty Bank', group: 'india', exch: 'NSE IDX' },
  { label: 'Reliance', key: 'NSE_EQ|INE002A01018', group: 'india', exch: 'NSE' },
  { label: 'TCS', key: 'NSE_EQ|INE467B01029', group: 'india', exch: 'NSE' },
  { label: 'Infosys', key: 'NSE_EQ|INE009A01021', group: 'india', exch: 'NSE' },
  { label: 'HDFC Bank', key: 'NSE_EQ|INE040A01034', group: 'india', exch: 'NSE' },
  { label: 'ICICI Bank', key: 'NSE_EQ|INE090A01021', group: 'india', exch: 'NSE' },
  { label: 'SBI', key: 'NSE_EQ|INE062A01020', group: 'india', exch: 'NSE' },
  // Forex / Gold / Oil
  { label: 'XAUUSD (Gold)', key: 'MT5:XAUUSD', group: 'forex', exch: 'COMEX' },
  { label: 'XAGUSD (Silver)', key: 'MT5:XAGUSD', group: 'forex', exch: 'COMEX' },
  { label: 'EURUSD', key: 'MT5:EURUSD', group: 'forex', exch: 'FX' },
  { label: 'GBPUSD', key: 'MT5:GBPUSD', group: 'forex', exch: 'FX' },
  { label: 'USDJPY', key: 'MT5:USDJPY', group: 'forex', exch: 'FX' },
  { label: 'GBPJPY', key: 'MT5:GBPJPY', group: 'forex', exch: 'FX' },
  { label: 'AUDUSD', key: 'MT5:AUDUSD', group: 'forex', exch: 'FX' },
  { label: 'USDINR', key: 'MT5:USDINR', group: 'forex', exch: 'FX' },
  { label: 'USOIL (Crude)', key: 'MT5:USOIL', group: 'forex', exch: 'NYMEX' },
  // Crypto (Binance)
  { label: 'BTCUSDT', key: 'BINANCE:BTCUSDT', group: 'crypto', exch: 'CRYPTO' },
  { label: 'ETHUSDT', key: 'BINANCE:ETHUSDT', group: 'crypto', exch: 'CRYPTO' },
  { label: 'SOLUSDT', key: 'BINANCE:SOLUSDT', group: 'crypto', exch: 'CRYPTO' },
  { label: 'BNBUSDT', key: 'BINANCE:BNBUSDT', group: 'crypto', exch: 'CRYPTO' },
  { label: 'XRPUSDT', key: 'BINANCE:XRPUSDT', group: 'crypto', exch: 'CRYPTO' },
  // US / Global Stocks & Indices
  { label: 'AAPL', key: 'US:AAPL', group: 'global', exch: 'NASDAQ' },
  { label: 'NVDA', key: 'US:NVDA', group: 'global', exch: 'NASDAQ' },
  { label: 'MSFT', key: 'US:MSFT', group: 'global', exch: 'NASDAQ' },
  { label: 'TSLA', key: 'US:TSLA', group: 'global', exch: 'NASDAQ' },
  { label: 'GOOGL', key: 'US:GOOGL', group: 'global', exch: 'NASDAQ' },
  { label: 'SPY (S&P 500)', key: 'US:SPY', group: 'global', exch: 'NYSE' },
  { label: 'QQQ (Nasdaq)', key: 'US:QQQ', group: 'global', exch: 'NASDAQ' },
  { label: 'Nikkei 225', key: 'GLOBAL:^N225', group: 'global', exch: 'JPX' },
  { label: 'Hang Seng', key: 'GLOBAL:^HSI', group: 'global', exch: 'HKEX' },
  { label: 'FTSE 100', key: 'GLOBAL:^FTSE', group: 'global', exch: 'LSE' },
  { label: 'DAX', key: 'GLOBAL:^GDAXI', group: 'global', exch: 'XETRA' },
  { label: 'ASX 200', key: 'GLOBAL:^AXJO', group: 'global', exch: 'ASX' },
];

const INTERVALS = ['1minute', '5minute', '15minute', '30minute', '1hour', 'day', 'week', 'month'];

// ─── Mock Data Generators ──────────────────────────────────────────
function generateMockCandlesticks() {
  const data: any[] = [];
  let base = 2900;
  let time = new Date('2024-03-01T09:15:00').getTime();
  for (let i = 0; i < 120; i++) {
    const open = base + (Math.random() - 0.5) * 15;
    const close = open + (Math.random() - 0.5) * 25;
    const high = Math.max(open, close) + Math.random() * 8;
    const low = Math.min(open, close) - Math.random() * 8;
    data.push([new Date(time).toISOString(), +open.toFixed(2), +high.toFixed(2), +low.toFixed(2), +close.toFixed(2), Math.floor(Math.random() * 200000), 0]);
    time += 60000;
    base = close;
  }
  return data;
}

function generateMockOptionChain() {
  const data: any[] = [];
  let strike = 2800;
  for (let i = 0; i < 20; i++) {
    data.push({
      strike_price: strike,
      call_options: { market_data: { oi: Math.floor(Math.random() * 200000 + 10000), ltp: +(Math.random() * 150 + 5).toFixed(2) } },
      put_options: { market_data: { oi: Math.floor(Math.random() * 200000 + 10000), ltp: +(Math.random() * 150 + 5).toFixed(2) } }
    });
    strike += 20;
  }
  return data;
}

function generateMockHeatmapData() {
  return [
    { name: 'Reliance', change: 2.4, value: 80 }, { name: 'TCS', change: -0.8, value: 70 },
    { name: 'HDFC Bank', change: 1.2, value: 65 }, { name: 'Infosys', change: -2.1, value: 60 },
    { name: 'ICICI Bank', change: 3.1, value: 55 }, { name: 'SBI', change: -0.3, value: 50 },
    { name: 'Wipro', change: 0.9, value: 40 }, { name: 'Bajaj Finance', change: -3.5, value: 45 },
    { name: 'Maruti', change: 1.8, value: 35 }, { name: 'ONGC', change: -1.2, value: 30 },
    { name: 'Sun Pharma', change: 2.7, value: 38 }, { name: 'Adani Ports', change: -0.5, value: 28 },
    { name: 'HUL', change: 0.4, value: 42 }, { name: 'Nestle', change: -1.9, value: 25 },
    { name: 'Titan', change: 4.2, value: 32 }, { name: 'LTI', change: -2.8, value: 22 },
    { name: 'M&M', change: 1.5, value: 36 }, { name: 'UltraTech', change: -0.7, value: 29 },
  ];
}

function generateMockPLData() {
  const months = ['Oct 23', 'Nov 23', 'Dec 23', 'Jan 24', 'Feb 24', 'Mar 24', 'Apr 24', 'May 24', 'Jun 24'];
  return months.map(m => ({
    date: m,
    realized: (Math.random() - 0.35) * 20000,
    unrealized: (Math.random() - 0.4) * 10000
  }));
}

function generateMockPortfolio() {
  return [
    { name: 'Reliance Industries', currentValue: 85000, type: 'Large Cap' },
    { name: 'HDFC Bank', currentValue: 72000, type: 'Large Cap' },
    { name: 'TCS', currentValue: 65000, type: 'Large Cap' },
    { name: 'SBI Small Cap Fund', currentValue: 48000, type: 'Mutual Fund' },
    { name: 'Nifty 50 ETF', currentValue: 55000, type: 'ETF' },
    { name: 'Infosys', currentValue: 38000, type: 'Large Cap' },
    { name: 'Axis Small Cap', currentValue: 29000, type: 'Mutual Fund' },
    { name: 'ICICI Bank', currentValue: 41000, type: 'Large Cap' },
  ];
}

interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: 'greater_than' | 'less_than';
  active: boolean;
}

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

const HEATMAP_SYMBOLS: Array<{ label: string; group: 'india' | 'forex' | 'futures' | 'crypto'; tag: string; yahoo?: string; mudrex?: string; binance?: string }> = [
  // India (NSE / BSE)
  { label: 'NIFTY 50', group: 'india', tag: 'IN', yahoo: '^NSEI' },
  { label: 'BANKNIFTY', group: 'india', tag: 'IN', yahoo: '^NSEBANK' },
  { label: 'SENSEX', group: 'india', tag: 'IN', yahoo: '^BSESN' },
  { label: 'Reliance', group: 'india', tag: 'IN', yahoo: 'RELIANCE.NS' },
  { label: 'HDFC Bank', group: 'india', tag: 'IN', yahoo: 'HDFCBANK.NS' },
  { label: 'ICICI Bank', group: 'india', tag: 'IN', yahoo: 'ICICIBANK.NS' },
  { label: 'Infosys', group: 'india', tag: 'IN', yahoo: 'INFY.NS' },
  { label: 'TCS', group: 'india', tag: 'IN', yahoo: 'TCS.NS' },
  { label: 'SBI', group: 'india', tag: 'IN', yahoo: 'SBIN.NS' },
  { label: 'Bharti Airtel', group: 'india', tag: 'IN', yahoo: 'BHARTIARTL.NS' },
  { label: 'L&T', group: 'india', tag: 'IN', yahoo: 'LT.NS' },
  // Forex & Gold (Global FX)
  { label: 'XAUUSD', group: 'forex', tag: 'FX', yahoo: 'GC=F' },
  { label: 'XAGUSD', group: 'forex', tag: 'FX', yahoo: 'SI=F' },
  { label: 'EURUSD', group: 'forex', tag: 'FX', yahoo: 'EURUSD=X' },
  { label: 'GBPUSD', group: 'forex', tag: 'FX', yahoo: 'GBPUSD=X' },
  { label: 'USDJPY', group: 'forex', tag: 'FX', yahoo: 'USDJPY=X' },
  { label: 'AUDUSD', group: 'forex', tag: 'FX', yahoo: 'AUDUSD=X' },
  { label: 'GBPJPY', group: 'forex', tag: 'FX', yahoo: 'GBPJPY=X' },
  // Mudrex Perpetual Futures (Live 24/7 direct CORS)
  { label: 'BTCUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'BTC/USDT' },
  { label: 'ETHUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'ETH/USDT' },
  { label: 'SOLUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'SOL/USDT' },
  { label: 'XAUUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAU/USDT' },
  { label: 'XAGUSDT.P', group: 'futures', tag: 'FUT', mudrex: 'XAG/USDT' },
  { label: 'NVDA.P', group: 'futures', tag: 'FUT', mudrex: 'NVDA/USDT' },
  { label: 'TSLA.P', group: 'futures', tag: 'FUT', mudrex: 'TSLA/USDT' },
  // Crypto Spot (Binance direct CORS)
  { label: 'BTCUSDT', group: 'crypto', tag: 'CR', binance: 'BTCUSDT' },
  { label: 'ETHUSDT', group: 'crypto', tag: 'CR', binance: 'ETHUSDT' },
  { label: 'SOLUSDT', group: 'crypto', tag: 'CR', binance: 'SOLUSDT' },
  { label: 'BNBUSDT', group: 'crypto', tag: 'CR', binance: 'BNBUSDT' },
  { label: 'XRPUSDT', group: 'crypto', tag: 'CR', binance: 'XRPUSDT' },
];

function getNextThursday(): string {
  const d = new Date();
  const diff = (4 - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().split('T')[0];
}

function upstoxKeyToYahoo(key: string): string {
  const u = (key || '').toUpperCase();
  if (u.includes('NIFTY BANK') || u.includes('BANKNIFTY')) return '^NSEBANK';
  if (u.includes('NIFTY')) return '^NSEI';
  if (u.includes('SENSEX')) return '^BSESN';
  if (u.includes('002A01018')) return 'RELIANCE.NS';
  if (u.includes('467B01029')) return 'TCS.NS';
  if (u.includes('009A01021')) return 'INFY.NS';
  if (u.includes('040A01034')) return 'HDFCBANK.NS';
  if (u.includes('090A01021')) return 'ICICIBANK.NS';
  if (u.includes('075A01022')) return 'WIPRO.NS';
  if (u.includes('062A01020')) return 'SBIN.NS';
  if (u.includes('112A01023')) return 'BAJFINANCE.NS';
  const clean = u.replace(/^NSE:/, '').replace(/^BSE:/, '').replace(/^.*\|/, '').trim();
  return clean.includes('.') || clean.startsWith('^') ? clean : `${clean}.NS`;
}

function generateIllustrativeChain(spotPrice: number) {
  const step = spotPrice > 10000 ? 100 : spotPrice > 2000 ? 50 : 20;
  const atm = Math.round(spotPrice / step) * step;
  const rows: any[] = [];
  for (let i = -8; i <= 8; i++) {
    const strike = atm + i * step;
    const dist = Math.abs(strike - spotPrice);
    const callIntr = Math.max(0, spotPrice - strike);
    const putIntr = Math.max(0, strike - spotPrice);
    const tv = Math.max(5, Math.round(step * 0.45 * Math.exp(-dist / (step * 4))));
    rows.push({
      strike_price: strike,
      call_options: { market_data: { oi: 0, ltp: +(callIntr + tv).toFixed(2) } },
      put_options: { market_data: { oi: 0, ltp: +(putIntr + tv).toFixed(2) } },
    });
  }
  return rows;
}

interface ResearchTerminalProps {
  userSettings?: UserSettings | null;
  onUpdateSettings?: (settings: Partial<UserSettings>) => void;
  livePrices?: any;
  holdings?: Holding[];
}

export default function ResearchTerminal({ userSettings, onUpdateSettings, livePrices = {}, holdings = [] }: ResearchTerminalProps) {
  const navigate = useNavigate();
  const [activeTab, setActiveTabState] = useState<TabId>(() => {
    try {
      const saved = sessionStorage.getItem('mws_research_active_tab') as TabId | null;
      if (saved && ['dashboard', 'candlestick', 'options', 'portfolio', 'heatmap', 'fundamentals', 'pnl', 'calendar', 'news', 'order'].includes(saved)) {
        return saved;
      }
    } catch {}
    return 'dashboard';
  });
  const setActiveTab = useCallback((tab: TabId) => {
    setActiveTabState(tab);
    try { sessionStorage.setItem('mws_research_active_tab', tab); } catch {}
  }, []);
  const didMountSettingsRef = useRef(false);

  useEffect(() => {
    const t = import.meta.env.VITE_META_API_TOKEN;
    const id = import.meta.env.VITE_META_ACCOUNT_ID;
    if (t && !localStorage.getItem('mws_metaapi_token')) localStorage.setItem('mws_metaapi_token', t);
    if (id && !localStorage.getItem('mws_metaapi_account_id')) localStorage.setItem('mws_metaapi_account_id', id);
  }, []);
  const [historicalData, setHistoricalData] = useState<any[]>([]);
  const [optionChainData, setOptionChainData] = useState<any[]>([]);
  const [portfolioData, setPortfolioData] = useState<any[]>([]);
  const [heatmapData, setHeatmapData] = useState<any[]>([]);
  const [plData, setPlData] = useState<any[]>([]);
  const [marketQuote, setMarketQuote] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isMock, setIsMock] = useState(false);
  const [instrumentKey, setInstrumentKey] = useState(userSettings?.researchTerminal?.lastInstrumentKey || 'NSE_EQ|INE002A01018'); // Reliance by default
  const [inputKey, setInputKey] = useState(userSettings?.researchTerminal?.lastInputKey || 'NSE_EQ|INE002A01018');
  const [interval, setIntervalVal] = useState('day');
  const [expiryDate, setExpiryDate] = useState(() => getNextThursday());
  const [orderPrefill, setOrderPrefill] = useState<string>('');
  const [dataBadge, setDataBadge] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [symbolSearchQuery, setSymbolSearchQuery] = useState('');
  const [symbolSearchGroup, setSymbolSearchGroup] = useState<'all' | 'india' | 'forex' | 'crypto' | 'global'>('all');
  const [symbolSearchResults, setSymbolSearchResults] = useState<Array<{ symbol: string; rawSymbol: string; name: string; exch: string }>>([]);
  const [symbolSearchLoading, setSymbolSearchLoading] = useState(false);
  const [showNewsSidebar, setShowNewsSidebar] = useState(false);
  const [newsMeta, setNewsMeta] = useState<{ regionLabel: string; count: number; loading: boolean }>({ regionLabel: 'All', count: 0, loading: false });
  const [newsSearch, setNewsSearch] = useState('');
  const [newsSearchOpen, setNewsSearchOpen] = useState(false);
  const [newsRefreshSeq, setNewsRefreshSeq] = useState(0);

  useEffect(() => {
    if (!showSearchDropdown) return;
    const q = symbolSearchQuery.trim();
    if (q.length < 2) {
      setSymbolSearchResults([]);
      setSymbolSearchLoading(false);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setSymbolSearchLoading(true);
      try {
        const res = await fetch(`${CF_PROXY}/api/stock-search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) });
        const data = res.ok ? await res.json() : [];
        if (active && Array.isArray(data)) setSymbolSearchResults(data);
      } catch {
        if (active) setSymbolSearchResults([]);
      } finally {
        if (active) setSymbolSearchLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [showSearchDropdown, symbolSearchQuery]);

  // New States for Multi-Chart & Watchlist
  const [chartLayout, setChartLayout] = useState<'1' | 'split-v' | 'split-h' | 'grid-4' | 'grid-8'>('1');
  const [chartSymbols, setChartSymbols] = useState<string[]>(() => {
    if (userSettings?.researchTerminal?.tvChartSymbolsV3) {
      return userSettings.researchTerminal.tvChartSymbolsV3;
    }
    return [
      'TVC:GOLD', // Default to Gold
      'NSE_EQ|INE040A01034', // HDFC Bank
      'NSE_EQ|INE467B01029', // TCS
      'NSE_EQ|INE009A01021', // Infosys
      'NSE_EQ|INE090A01021', // ICICI Bank
      'NSE_EQ|INE062A01020', // SBI
      'NSE_EQ|INE075A01022', // Wipro
      'NSE_EQ|INE112A01023'  // Bajaj Finance
    ];
  });
  const [activeChartIndex, setActiveChartIndex] = useState<number>(0);
  const [activeSidebar, setActiveSidebar] = useState<'watchlist' | 'alerts' | 'layout' | null>('watchlist');
  const [heatmapView, setHeatmapView] = useState<'matrix' | 'overview'>('matrix');

  useEffect(() => {
    const syncVaultAndNotify = async () => {
      const res = await syncAllBrokerVaultsToLocal();
      const iframes = document.querySelectorAll('iframe[src*="/mws-charts/"]');
      iframes.forEach((f) => {
        try {
          (f as HTMLIFrameElement).contentWindow?.postMessage(
            { type: 'INVESTMANT_BROKER_VAULT_SYNCED', ok: res.ok, meta: res.meta, restored: res.restored },
            window.location.origin,
          );
        } catch {}
      });
    };
    syncVaultAndNotify();

    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'INVESTMANT_OPEN_CHART_SYMBOL' && ev.data?.key) {
        setActiveTab('candlestick');
      } else if (ev.data?.type === 'INVESTMANT_OPEN_BROKERS') {
        const b = String(ev.data?.broker || '').trim().toLowerCase();
        const valid = ['upstox', 'groww', 'angel', 'dhan', 'zerodha', 'binance'];
        navigate(valid.includes(b) ? `/brokers?tab=${b}` : '/brokers');
      } else if (ev.data?.type === 'INVESTMANT_SYNC_BROKER_VAULT') {
        syncVaultAndNotify();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const [sidebarWidth, setSidebarWidth] = useState(256); // Default 64px * 4 = 256px
  const isDraggingSidebar = useRef(false);

  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('tv_price_alerts') || '[]');
    } catch { return []; }
  });
  
  const [tvWatchlistSymbols, setTvWatchlistSymbols] = useState<string[]>(() => {
    if (userSettings?.researchTerminal?.tvNativeWatchlist) {
      return userSettings.researchTerminal.tvNativeWatchlist;
    }
    try {
      const saved = localStorage.getItem('tv_native_watchlist');
      if (saved) return JSON.parse(saved);
    } catch {}
    return ['OANDA:XAUUSD'];
  });

  // Re-sync if userSettings change from cloud
  useEffect(() => {
    if (userSettings?.researchTerminal) {
      if (userSettings.researchTerminal.tvNativeWatchlist) {
        setTvWatchlistSymbols(userSettings.researchTerminal.tvNativeWatchlist);
      }
      if (userSettings.researchTerminal.tvChartSymbolsV3) {
        setChartSymbols(userSettings.researchTerminal.tvChartSymbolsV3);
      }
    }
  }, [userSettings?.researchTerminal]);

  // Save watchlist to local storage or Firebase
  useEffect(() => {
    if (!didMountSettingsRef.current) {
      didMountSettingsRef.current = true;
      return;
    }
    if (onUpdateSettings) {
      onUpdateSettings({
        researchTerminal: {
          ...(userSettings?.researchTerminal || {}),
          tvNativeWatchlist: tvWatchlistSymbols
        }
      });
    } else {
      localStorage.setItem('tv_native_watchlist', JSON.stringify(tvWatchlistSymbols));
    }
  }, [tvWatchlistSymbols]);

  // Save chart symbols and instrument key to local storage or Firebase
  useEffect(() => {
    if (onUpdateSettings) {
      onUpdateSettings({
        researchTerminal: {
          ...(userSettings?.researchTerminal || {}),
          tvChartSymbolsV3: chartSymbols
        }
      });
    } else {
      localStorage.setItem('tv_chart_symbols_v3', JSON.stringify(chartSymbols));
    }
  }, [chartSymbols]);

  useEffect(() => {
    if (onUpdateSettings) {
      onUpdateSettings({
        researchTerminal: {
          ...(userSettings?.researchTerminal || {}),
          lastInstrumentKey: instrumentKey
        }
      });
    } else {
      localStorage.setItem('last_instrument_key', instrumentKey);
    }
  }, [instrumentKey]);

  useEffect(() => {
    if (onUpdateSettings) {
      onUpdateSettings({
        researchTerminal: {
          ...(userSettings?.researchTerminal || {}),
          lastInputKey: inputKey
        }
      });
    } else {
      localStorage.setItem('last_input_key', inputKey);
    }
  }, [inputKey]);

  // Sidebar Resizing Logic
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingSidebar.current) return;
      // e.clientX is from the left. The sidebar is on the right.
      // So width is window.innerWidth - e.clientX - 45px (for the thin right toolbar)
      const newWidth = window.innerWidth - e.clientX - 45;
      if (newWidth >= 200 && newWidth <= 800) {
        setSidebarWidth(newWidth);
      }
    };

    const handleMouseUp = () => {
      isDraggingSidebar.current = false;
      document.body.style.cursor = 'default';
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  // Polling Alerts against Live Prices
  useEffect(() => {
    if (!livePrices || Object.keys(livePrices).length === 0) return;
    
    let alertsTriggered = false;
    const updatedAlerts = alerts.map(alertItem => {
      if (!alertItem.active) return alertItem;
      
      const currentPriceObj = livePrices[alertItem.symbol];
      if (!currentPriceObj || !currentPriceObj.ltp) return alertItem;
      
      const currentPrice = currentPriceObj.ltp;
      let triggered = false;
      
      if (alertItem.condition === 'greater_than' && currentPrice >= alertItem.targetPrice) triggered = true;
      if (alertItem.condition === 'less_than' && currentPrice <= alertItem.targetPrice) triggered = true;
      
      if (triggered) {
        alertsTriggered = true;
        // Trigger browser notification or custom toast
        toast.error(`PRICE ALERT: ${alertItem.symbol} has crossed your target of ₹${alertItem.targetPrice}! (Current: ₹${currentPrice})`);
        return { ...alertItem, active: false };
      }
      return alertItem;
    });
    
    if (alertsTriggered) {
      setAlerts(updatedAlerts);
    }
  }, [livePrices, alerts]);

  // Check if real Upstox token is available
  const token = localStorage.getItem('upstox_access_token') || '';
  const isConnected = token.length > 10;

  // ─── Fetch Live Data ────────────────────────────────────────────  // ✨ Fetch Live Data ✨
  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setIsMock(false);
    setErrorMsg(null);
    setMarketQuote(null);

    try {
      // Try live market quote (uses personal token if set, else Worker 1-year read-only Analytics token)
      try {
        const resQuote = await upstoxApi.getMarketQuote(instrumentKey, token);
        const qData = resQuote?.data;
        const matchedQ = qData ? (qData[instrumentKey] || Object.values(qData)[0]) : null;
        if (matchedQ) setMarketQuote(matchedQ);
      } catch (err) {
        if (isConnected) console.error('Market Quote Error', err);
      }

      if (activeTab === 'candlestick') {
        setDataBadge('Live · MWS Charts');
        setIsMock(false);
      }

      else if (activeTab === 'options') {
        try {
          const res = await upstoxApi.getOptionChain(instrumentKey, expiryDate, token);
          const chainData = res?.data;
          if (Array.isArray(chainData) && chainData.length > 0) {
            setOptionChainData(chainData);
            setDataBadge('Live · Upstox Option Chain');
            setIsMock(false);
          } else if (!isConnected) {
            throw new Error('No live option chain for selected expiry');
          } else {
            setOptionChainData([]);
            setDataBadge('Live · Upstox Option Chain (Empty)');
            setIsMock(false);
          }
        } catch (err: any) {
          if (!isConnected) {
            let spot = 0;
            try {
              const ySym = upstoxKeyToYahoo(instrumentKey);
              const r = await fetch(`${CF_PROXY}/api/stock-price?symbol=${encodeURIComponent(ySym)}`, { signal: AbortSignal.timeout(6000) });
              if (r.ok) {
                const j = await r.json();
                spot = Number(j?.currentPrice || 0);
              }
            } catch {}
            if (spot > 0) {
              setOptionChainData(generateIllustrativeChain(spot));
              setDataBadge(`Live Spot ${spot.toLocaleString('en-IN')} · Connect Upstox or pick expiry`);
              setIsMock(true);
            } else {
              setOptionChainData([]);
              setDataBadge('Select valid expiry date');
              setIsMock(false);
            }
          } else {
            setOptionChainData([]);
            setIsMock(false);
            setErrorMsg(`Option Chain Error: ${err.message}`);
          }
        }
      }

      else if (activeTab === 'portfolio') {
        if (isConnected) {
          try {
            const res = await upstoxApi.getHoldings(token);
            const uHoldings = res?.data;
            if (uHoldings && uHoldings.length > 0) {
              setPortfolioData(uHoldings.map((h: any) => ({
                name: h.trading_symbol || h.instrument_token,
                currentValue: Number(h.last_price || 0) * Number(h.quantity || 0),
                type: h.exchange === 'NSE' ? 'Equity' : (h.exchange || 'Equity'),
              })));
              setDataBadge('Live · Upstox Holdings');
              setIsMock(false);
              return;
            }
          } catch (err: any) {
            setErrorMsg(`Portfolio Error: ${err.message}`);
          }
        }
        // Fallback to real InvestMant holdings from Firestore/App
        if (holdings && holdings.length > 0) {
          const mapped = holdings.map((h) => {
            const lp = (h.symbol && livePrices?.[h.symbol]?.currentPrice) || h.buyPrice || 0;
            return {
              name: h.name || h.symbol || h.type,
              currentValue: Number(lp) * Number(h.quantity || 0),
              type: h.assetClass || h.type || 'Equity',
            };
          }).filter((x) => x.currentValue > 0);
          setPortfolioData(mapped);
          setDataBadge('Live · InvestMant Portfolio');
          setIsMock(false);
        } else {
          setPortfolioData([]);
          setDataBadge('No Holdings Yet');
          setIsMock(false);
        }
      }

      else if (activeTab === 'heatmap') {
        // Always load ALL 30 live assets across India (NSE), Forex/Gold, Mudrex Futures & Crypto Spot!
        try {
          const liveRows: any[] = [];
          const yahooItems = HEATMAP_SYMBOLS.filter((x) => x.yahoo);
          const mudrexItems = HEATMAP_SYMBOLS.filter((x) => x.mudrex);
          const binanceItems = HEATMAP_SYMBOLS.filter((x) => x.binance);

          await Promise.allSettled([
            // 1. India NSE + Forex/Gold via Cloudflare Worker
            Promise.allSettled(
              yahooItems.map(async (item) => {
                const r = await fetch(`${CF_PROXY}/api/stock-price?symbol=${encodeURIComponent(item.yahoo!)}`, { signal: AbortSignal.timeout(7000) });
                if (!r.ok) return null;
                const j = await r.json();
                const chg = Number(j?.dayChangePercent ?? 0);
                return {
                  name: item.label,
                  symbol: item.yahoo,
                  group: item.group,
                  tag: item.tag,
                  price: Number(j?.currentPrice ?? 0),
                  high: Number(j?.dayHigh ?? j?.high ?? 0),
                  low: Number(j?.dayLow ?? j?.low ?? 0),
                  change: Number.isFinite(chg) ? chg : 0,
                  value: Math.max(25, Math.abs(chg) * 22 + 30),
                };
              })
            ).then((res) => {
              for (const x of res) if (x.status === 'fulfilled' && x.value) liveRows.push(x.value);
            }),
            // 2. Mudrex Perpetual Futures (single direct CORS batch call!)
            (async () => {
              const end = Math.floor(Date.now() / 1000);
              const start = end - 4 * 86400;
              const qs = new URLSearchParams({
                assets: mudrexItems.map((m) => m.mudrex!).join(','),
                aggregation: '1d',
                start_time: String(start),
                end_time: String(end),
              });
              const r = await fetch(`https://trade.mudrex.com/fapi/v1/price/kline?${qs.toString()}`, { signal: AbortSignal.timeout(7000) });
              if (!r.ok) return;
              const j = await r.json();
              const ticks = j?.data?.asset_ticks || {};
              for (const item of mudrexItems) {
                const rows = ticks[item.mudrex!.toLowerCase()];
                if (!Array.isArray(rows) || !rows.length) continue;
                const last = rows[rows.length - 1];
                const prev = rows.length > 1 ? rows[rows.length - 2] : last;
                const ltp = Number(last[4] || 0);
                const prevClose = Number(prev[4] || ltp);
                const chg = prevClose > 0 ? ((ltp - prevClose) / prevClose) * 100 : 0;
                liveRows.push({
                  name: item.label,
                  symbol: item.mudrex,
                  group: item.group,
                  tag: item.tag,
                  price: ltp,
                  high: Number(last[2] || ltp),
                  low: Number(last[3] || ltp),
                  change: Number(chg.toFixed(2)),
                  value: Math.max(25, Math.abs(chg) * 22 + 30),
                });
              }
            })(),
            // 3. Binance Crypto Spot (single batch call!)
            (async () => {
              const syms = JSON.stringify(binanceItems.map((b) => b.binance!));
              const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(syms)}`, { signal: AbortSignal.timeout(7000) });
              if (!r.ok) return;
              const arr = await r.json();
              if (!Array.isArray(arr)) return;
              for (const t of arr) {
                const item = binanceItems.find((b) => b.binance === t.symbol);
                if (!item) continue;
                const chg = Number(t.priceChangePercent || 0);
                liveRows.push({
                  name: item.label,
                  symbol: item.binance,
                  group: item.group,
                  tag: item.tag,
                  price: Number(t.lastPrice || 0),
                  high: Number(t.highPrice || 0),
                  low: Number(t.lowPrice || 0),
                  change: Number(chg.toFixed(2)),
                  value: Math.max(25, Math.abs(chg) * 22 + 30),
                });
              }
            })(),
          ]);

          setHeatmapData(liveRows);
          setDataBadge(`Live · ${liveRows.length}/${HEATMAP_SYMBOLS.length} Markets`);
          setIsMock(false);
        } catch (err: any) {
          setHeatmapData([]);
          setErrorMsg(`Market Heatmap Error: ${err.message}`);
        }
      }

      else if (activeTab === 'pnl') {
        if (isConnected) {
          try {
            const res = await upstoxApi.getTradePnl(token, 'EQ', '2526');
            const list = res?.data?.trade_wise_profit_and_loss || [];
            if (list.length > 0) {
              const monthly: Record<string, number> = {};
              list.forEach((t: any) => {
                const month = t.scrip_open_date?.substring(0, 7) || 'Unknown';
                monthly[month] = (monthly[month] || 0) + (t.realized_pnl || 0);
              });
              setPlData(Object.entries(monthly).map(([date, realized]) => ({ date, realized, unrealized: 0 })));
              setDataBadge('Live · Upstox Trade P&L');
              setIsMock(false);
              return;
            }
          } catch (err: any) {
            setErrorMsg(`Trade P&L Error: ${err.message}`);
          }
        }
        // Fallback: compute REAL Unrealized P&L from InvestMant Holdings
        if (holdings && holdings.length > 0) {
          const byAsset: Record<string, number> = {};
          holdings.forEach((h) => {
            const lp = (h.symbol && livePrices?.[h.symbol]?.currentPrice) || h.buyPrice || 0;
            const pnl = (Number(lp) - Number(h.buyPrice || 0)) * Number(h.quantity || 0);
            const bucket = h.buyDate ? h.buyDate.slice(0, 7) : (h.assetClass || 'Holdings');
            byAsset[bucket] = (byAsset[bucket] || 0) + pnl;
          });
          setPlData(Object.entries(byAsset).sort().map(([date, unrealized]) => ({ date, realized: 0, unrealized })));
          setDataBadge('Live · Holdings Unrealized P&L');
          setIsMock(false);
        } else {
          setPlData([]);
          setDataBadge('No Trades / Holdings Yet');
          setIsMock(false);
        }
      } else {
        setDataBadge(activeTab === 'fundamentals' || activeTab === 'calendar' || activeTab === 'news' ? 'Live' : '');
      }
    } finally {
      setIsLoading(false);
    }
  }, [activeTab, instrumentKey, interval, token, expiryDate, isConnected, holdings, livePrices]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleLoad = (e: React.FormEvent) => {
    e.preventDefault();
    const input = inputKey.trim();
    // Try to resolve friendly names to Upstox keys
    const match = POPULAR_STOCKS.find(s => 
      s.label.toLowerCase() === input.toLowerCase() || 
      s.key === input ||
      s.label.toLowerCase().includes(input.toLowerCase())
    );
    
    if (match) {
      setInstrumentKey(match.key);
      setInputKey(match.label); // Keep friendly name in the box
    } else {
      setInstrumentKey(input);
    }
  };

  const activeTabDef = TABS.find(t => t.id === activeTab) || TABS[0];
  const stockLabel =
    POPULAR_STOCKS.find(s => s.key === instrumentKey)?.label ||
    instrumentKey.split('|')[1] ||
    instrumentKey.split(':')[1] ||
    instrumentKey;
  const shortTabLabel: Record<TabId, string> = {
    dashboard: 'Hub',
    candlestick: 'Chart',
    fundamentals: 'Fundamentals',
    calendar: 'Calendar',
    news: 'News',
    options: 'Options',
    order: 'Order',
    portfolio: 'Portfolio',
    heatmap: 'Heatmap',
    pnl: 'P&L',
  };

  return (
    <div className={activeTab === 'candlestick' ? 'h-[100dvh] w-full bg-[#0f0f0f] overflow-hidden' : 'min-h-screen bg-slate-50 flex flex-col pb-12'}>

      {activeTab === 'dashboard' ? (
        <div className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2 min-w-0">
              <button
                onClick={() => window.dispatchEvent(new Event('open-nav-drawer'))}
                className="p-2 bg-white text-slate-800 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer shrink-0"
                title="Navigation"
              >
                <List size={16} />
              </button>
              <button
                onClick={() => navigate('/')}
                className="inline-flex items-center gap-1.5 px-2.5 py-2 bg-white text-slate-800 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium cursor-pointer shrink-0"
              >
                <Home size={14} />
                <span className="hidden sm:inline">Home</span>
              </button>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 pl-1 truncate">Research</h2>
            </div>
            <a
              href="#/brokers"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 shrink-0"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
              <span>{isConnected ? 'Upstox Live' : 'Brokers'}</span>
            </a>
          </div>

          {/* Clean compact launcher grid — no fluffy description paragraphs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className="bg-white px-3.5 py-3.5 rounded-xl border border-slate-200 hover:border-slate-400 hover:bg-slate-50/70 transition-colors flex items-center gap-2.5 text-left group cursor-pointer"
              >
                <span className="p-2 rounded-lg bg-slate-100 text-slate-800 group-hover:bg-slate-900 group-hover:text-white transition-colors shrink-0">
                  <tab.icon size={16} />
                </span>
                <span className="text-xs sm:text-sm font-medium text-slate-900 truncate">{shortTabLabel[tab.id]}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
        {/* Slim single-symbol quote strip (only on Options / Order Execution) */}
        {marketQuote && (activeTab === 'options' || activeTab === 'order') && (
          <div className="mx-2 mt-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 flex flex-wrap gap-5 items-center text-xs">
            <div className="flex items-baseline gap-1.5">
              <span className="text-slate-500 font-medium">LTP</span>
              <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">₹{marketQuote.last_price}</span>
            </div>
            <div className={`flex items-baseline gap-1.5 ${marketQuote.net_change > 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              <span className="text-slate-500 font-medium">CHG</span>
              <span className="font-semibold font-mono tabular-nums">
                {marketQuote.net_change > 0 ? '+' : ''}{marketQuote.net_change} ({marketQuote.net_change > 0 ? '+' : ''}{((marketQuote.net_change / (marketQuote.last_price - marketQuote.net_change)) * 100).toFixed(2)}%)
              </span>
            </div>
            <div className="hidden sm:flex items-baseline gap-1.5">
              <span className="text-slate-500 font-medium">VOL</span>
              <span className="font-semibold font-mono tabular-nums text-slate-900">{marketQuote.volume?.toLocaleString() || 0}</span>
            </div>
            <div className="hidden md:flex items-baseline gap-1.5">
              <span className="text-slate-500 font-medium">OI</span>
              <span className="font-semibold font-mono tabular-nums text-slate-900">{marketQuote.oi?.toLocaleString() || 0}</span>
            </div>
          </div>
        )}

        <div className={activeTab === 'candlestick' ? 'fixed inset-0 z-[100] bg-[#0f0f0f] w-full h-[100dvh] flex flex-col overflow-hidden' : 'flex-1 w-full px-1.5 sm:px-2 mt-1.5 mb-2 flex flex-col'}>
        <div className={activeTab === 'candlestick' ? 'h-full flex flex-col bg-transparent overflow-hidden' : 'flex-1 bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col'}>
          {activeTab !== 'candlestick' && (
            <div className="bg-white border-b border-[#e0e3eb]" style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}>
              <div className="flex items-center justify-between gap-2 px-3 h-11">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    onClick={() => window.dispatchEvent(new Event('open-nav-drawer'))}
                    className="p-1.5 bg-white rounded-[6px] border border-[#e0e3eb] text-[#131722] hover:bg-[#f0f3fa] cursor-pointer shrink-0"
                    title="Global Navigation"
                  >
                    <List size={15} />
                  </button>
                  <h3 className="font-semibold text-[#131722] text-[14px] leading-tight flex items-center gap-1.5 truncate">
                    {activeTab === 'news' ? (
                      <>
                        <Newspaper size={14} className="text-[#131722] shrink-0 hidden sm:inline-block" />
                        <span className="truncate">{newsMeta.regionLabel} Market News</span>
                        <span className="shrink-0 text-[11px] tabular-nums px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78] font-medium">
                          {newsMeta.count}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="truncate">{shortTabLabel[activeTab]}</span>
                        {(activeTab === 'options' || activeTab === 'fundamentals') && (
                          <span className="text-[12px] text-[#6a6d78] tabular-nums font-normal hidden sm:inline">{stockLabel}</span>
                        )}
                      </>
                    )}
                  </h3>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeTab === 'heatmap' && (
                    <>
                      <div className="inline-flex rounded-[6px] border border-[#e0e3eb] bg-[#f0f3fa] p-0.5">
                        <button
                          type="button"
                          onClick={() => setHeatmapView('matrix')}
                          className={`px-2 py-1 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer ${heatmapView === 'matrix' ? 'bg-white text-[#131722]' : 'text-[#6a6d78] hover:text-[#131722]'}`}
                        >
                          Multi-Param
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeatmapView('overview')}
                          className={`px-2 py-1 rounded-[4px] text-[12px] font-medium transition-colors cursor-pointer ${heatmapView === 'overview' ? 'bg-white text-[#131722]' : 'text-[#6a6d78] hover:text-[#131722]'}`}
                        >
                          Overview
                        </button>
                      </div>
                      {heatmapView === 'overview' && (
                        <button
                          type="button"
                          onClick={fetchData}
                          className="p-1.5 bg-white border border-[#e0e3eb] rounded-[6px] text-[#131722] hover:bg-[#f0f3fa] cursor-pointer"
                          title="Refresh Live Heatmap"
                        >
                          <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
                        </button>
                      )}
                    </>
                  )}

                  {activeTab === 'news' && (
                    <>
                      <div className="relative hidden sm:flex items-center">
                        <Search size={13} className="absolute left-2.5 text-[#6a6d78]" />
                        <input
                          type="text"
                          value={newsSearch}
                          onChange={(e) => setNewsSearch(e.target.value)}
                          placeholder="Search headlines..."
                          className="w-48 pl-8 pr-2.5 py-1 text-[12.5px] border border-[#e0e3eb] rounded-[6px] bg-white text-[#131722] placeholder-[#6a6d78] focus:border-[#2962ff] focus:outline-none"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setNewsSearchOpen((v) => !v)}
                        className={`sm:hidden p-1.5 border rounded-[6px] cursor-pointer shrink-0 ${newsSearchOpen ? 'bg-[#f0f3fa] border-[#2962ff] text-[#2962ff]' : 'bg-white border-[#e0e3eb] text-[#131722]'}`}
                        title="Search headlines"
                      >
                        <Search size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewsRefreshSeq((s) => s + 1)}
                        disabled={newsMeta.loading}
                        className="p-1.5 bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer shrink-0"
                        title="Refresh News"
                      >
                        <RefreshCw size={13} className={newsMeta.loading ? 'animate-spin' : ''} />
                      </button>
                    </>
                  )}

                  {(activeTab === 'options' || activeTab === 'fundamentals') && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSymbolSearchQuery('');
                          setShowSearchDropdown(true);
                        }}
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[12.5px] font-medium text-[#131722] cursor-pointer transition-colors"
                        title="Search stock or index"
                      >
                        <Search size={13} className="text-[#6a6d78]" />
                        <span>{stockLabel}</span>
                      </button>
                      {activeTab === 'options' && (
                        <input
                          type="date"
                          value={expiryDate}
                          onChange={e => setExpiryDate(e.target.value)}
                          className="h-7 px-2 bg-white border border-[#e0e3eb] rounded-[6px] text-[11.5px] focus:border-[#2962ff] focus:outline-none text-[#131722] tabular-nums w-[112px] cursor-pointer"
                          title="Expiry Date"
                        />
                      )}
                      <button
                        type="button"
                        onClick={fetchData}
                        className="h-7 w-7 inline-flex items-center justify-center bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer shrink-0"
                        title="Refresh"
                      >
                        <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
                      </button>
                    </>
                  )}

                  {isConnected && (activeTab === 'options' || activeTab === 'order') && (
                    <button
                      onClick={() => { localStorage.removeItem('upstox_access_token'); window.location.reload(); }}
                      className="text-[12px] font-medium bg-white text-[#f23645] px-2.5 h-7 rounded-[6px] border border-[#f23645]/30 hover:bg-[#f23645]/10 cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </div>

              {activeTab === 'news' && newsSearchOpen && (
                <div className="sm:hidden px-3 pb-2">
                  <div className="relative flex items-center">
                    <Search size={13} className="absolute left-2.5 text-[#6a6d78]" />
                    <input
                      type="text"
                      autoFocus
                      value={newsSearch}
                      onChange={(e) => setNewsSearch(e.target.value)}
                      placeholder="Search headlines..."
                      className="w-full pl-8 pr-3 py-1.5 text-[13px] border border-[#e0e3eb] rounded-[6px] bg-white text-[#131722] placeholder-[#6a6d78] focus:border-[#2962ff] focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

        {/* Tool Content Wrapper */}
        <div className="flex-1 flex w-full h-full min-h-0 overflow-hidden">
          <div className={`flex-1 flex flex-col min-w-0 ${activeTab === 'candlestick' ? 'h-full bg-slate-100' : 'bg-slate-50/30 p-0 sm:p-2'}`}>
          {activeTab === 'candlestick' && (
            <div className="flex-1 flex w-full h-full relative">
                <button 
                  onClick={() => setActiveTab('dashboard')} 
                  style={{ bottom: '104px' }}
                  className="fixed right-2 sm:bottom-4 sm:right-auto sm:left-2 z-[110] p-1.5 sm:p-2 bg-white/90 hover:bg-white rounded-xl shadow-xs border border-slate-200 text-slate-900 transition-all flex items-center justify-center cursor-pointer"
                  title="Back to Dashboard"
                >
                  <ArrowLeft size={16} />
                </button>
                {/* Exact MWS Charts App */}
                <div className="flex-1 flex flex-col h-full bg-[#0f0f0f] overflow-hidden relative">
                  <iframe
                    src="/mws-charts/index.html?v=57"
                    title="MWS Charts"
                    className="w-full h-full border-0 block"
                    allow="fullscreen"
                  />
                </div>
             </div>
          )}
          {activeTab === 'options' && (
            <div className="flex-1 flex flex-col h-full w-full relative">
              {errorMsg ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white/50 m-4 rounded-xl border border-red-100">
                  <AlertTriangle size={32} className="text-red-400 mb-3" />
                  <p className="text-sm font-semibold text-slate-950">{errorMsg}</p>
                  <p className="text-xs text-slate-900 mt-2 max-w-md">Try checking if the selected Expiry Date is a valid F&O expiry (like Thursday), or try clicking 'Disconnect Upstox' to reconnect.</p>
                </div>
              ) : optionChainData.length === 0 && !isLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-white/50 m-4 rounded-xl border border-slate-200">
                  <div className="text-slate-900 mb-2"><BarChart2 size={32} /></div>
                  <p className="text-sm font-semibold text-slate-900">No Option Chain Data Found</p>
                  <p className="text-xs text-slate-900 mt-1 max-w-sm">Please ensure the selected date ({expiryDate}) is a valid expiry day for this symbol. Options only expire on specific days (like Thursdays for Nifty).</p>
                </div>
              ) : (
                <>
                  {isMock && (
                    <div className="mx-2 mb-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
                      <span>Showing reference strikes around live spot ({dataBadge}). Connect Upstox for live OI/LTP.</span>
                      <a href="#/brokers" className="shrink-0 px-2.5 py-1 bg-slate-900 text-white rounded-lg font-medium">Connect</a>
                    </div>
                  )}
                  <OptionChainChart
                    data={optionChainData}
                    theme="light"
                    onSelectOrder={(side, strike) => {
                      setOrderPrefill(`${stockLabel} ${strike} ${side}`);
                      setActiveTab('order');
                    }}
                  />
                </>
              )}
            </div>
          )}
          {activeTab === 'portfolio' && (
            <PortfolioDonutChart holdings={portfolioData} theme="light" />
          )}
          {activeTab === 'heatmap' && (
            heatmapView === 'matrix' ? (
              <div className="w-full h-[calc(100dvh-112px)] min-h-[480px] bg-white overflow-hidden">
                <iframe
                  src="/mws-charts/index.html?v=57&panel=heatmap"
                  title="Multi-Param Heatmap"
                  className="w-full h-full border-0 block"
                />
              </div>
            ) : isLoading && heatmapData.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 gap-2 text-slate-700 text-xs">
                <RefreshCw size={22} className="animate-spin" />
                Loading live market quotes across 30 assets (India · Forex · Mudrex Futures · Crypto)...
              </div>
            ) : (
              <MarketHeatmap
                stocks={heatmapData}
                title="Global & Indian Multi-Market Heatmap"
                theme="light"
                onOpenChartHeatmap={() => setHeatmapView('matrix')}
                onRefresh={fetchData}
                isLoading={isLoading}
              />
            )
          )}
          {activeTab === 'pnl' && (
            <PLChart data={plData} theme="light" />
          )}

          {activeTab === 'calendar' && (
             <div className="flex-1 w-full relative min-h-[calc(100dvh-190px)]">
                <EconomicCalendarWidget theme="light" />
             </div>
          )}
          {activeTab === 'news' && (
             <div className="flex-1 w-full relative min-h-[calc(100dvh-140px)]">
                <NewsWidget
                  theme="light"
                  instrumentKey={instrumentKey}
                  hideHeader={true}
                  externalSearch={newsSearch}
                  refreshSeq={newsRefreshSeq}
                  onMetaChange={setNewsMeta}
                />
             </div>
          )}
          {activeTab === 'fundamentals' && (
             <div className="flex-1 w-full relative min-h-[calc(100vh-200px)]">
                <FundamentalsWidget instrumentKey={instrumentKey} />
             </div>
          )}
          {activeTab === 'order' && (
             <div className="flex justify-center items-center w-full min-h-[500px] py-6 px-2">
                <UpstoxOrderTicket initialSymbol={orderPrefill || instrumentKey} />
             </div>
          )}
        </div>

        {/* News Sidebar */}
        {showNewsSidebar && (
          <div className="w-[350px] border-l border-slate-200 bg-white shadow-xl z-20 flex flex-col h-full overflow-hidden shrink-0">
            <div className="p-3 border-b border-slate-100 bg-slate-50 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2"><Newspaper size={16} className="text-slate-900"/> Live News</h3>
              <button onClick={() => setShowNewsSidebar(false)} className="text-slate-900 hover:text-slate-800 p-1 hover:bg-slate-200 rounded-xl font-medium text-xs">X</button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <NewsWidget theme="light" instrumentKey={instrumentKey} compact={true} />
            </div>
          </div>
        )}
      </div>

      {/* Heatmap Stats */}
        {activeTab === 'heatmap' && heatmapView === 'overview' && heatmapData.length > 0 && (
          <div className="grid grid-cols-3 gap-3 mt-4">
            {[
              { label: 'Gainers', value: heatmapData.filter(s => s.change > 0).length, color: 'text-emerald-600', bg: 'bg-emerald-50' },
              { label: 'Losers', value: heatmapData.filter(s => s.change < 0).length, color: 'text-rose-600', bg: 'bg-rose-50' },
              { label: 'Unchanged', value: heatmapData.filter(s => s.change === 0).length, color: 'text-slate-900', bg: 'bg-slate-50' },
            ].map(stat => (
              <div key={stat.label} className={`${stat.bg} rounded-xl p-4 text-center border border-slate-100`}>
                <div className={`text-2xl font-semibold ${stat.color}`}>{stat.value}</div>
                <div className="text-xs font-medium text-slate-900 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
        )}
        </div>
      </div>
      </>
    )}

    {/* TradingView-Style Symbol Search Modal */}
    {showSearchDropdown && (activeTab === 'options' || activeTab === 'fundamentals') && (
      <div
        className="fixed inset-0 z-[120] bg-[#131722]/35 flex items-start justify-center pt-14 px-3"
        style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
        onClick={() => setShowSearchDropdown(false)}
      >
        <div
          className="w-full max-w-lg bg-white rounded-[6px] border border-[#e0e3eb] overflow-hidden"
          style={{ boxShadow: '0 4px 24px rgba(19,23,34,0.18)' }}
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center gap-2.5 px-3.5 h-12 border-b border-[#e0e3eb]">
            <Search size={17} className="text-[#6a6d78] shrink-0" />
            <input
              type="text"
              autoFocus
              value={symbolSearchQuery}
              onChange={e => setSymbolSearchQuery(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setShowSearchDropdown(false); }}
              placeholder="Search symbol (TCS, INFY, RELIANCE, AAPL)..."
              className="flex-1 text-[14px] text-[#131722] placeholder-[#6a6d78] focus:outline-none bg-transparent"
            />
            <button
              type="button"
              onClick={() => setShowSearchDropdown(false)}
              className="px-2 py-1 text-[11px] font-medium text-[#6a6d78] border border-[#e0e3eb] hover:bg-[#f0f3fa] hover:text-[#131722] rounded-[4px] cursor-pointer"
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
                onClick={() => setSymbolSearchGroup(id)}
                className={`shrink-0 whitespace-nowrap h-8 px-2.5 text-[12px] -mb-px border-b-2 cursor-pointer ${
                  symbolSearchGroup === id ? 'border-[#131722] text-[#131722] font-semibold' : 'border-transparent text-[#6a6d78] hover:text-[#131722]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-[#e0e3eb]">
            {POPULAR_STOCKS.filter(s =>
              (symbolSearchGroup === 'all' || s.group === symbolSearchGroup) &&
              (!symbolSearchQuery.trim() ||
                s.label.toLowerCase().includes(symbolSearchQuery.toLowerCase()) ||
                s.key.toLowerCase().includes(symbolSearchQuery.toLowerCase()) ||
                s.exch.toLowerCase().includes(symbolSearchQuery.toLowerCase()))
            ).map(s => (
              <button
                key={s.key}
                type="button"
                onClick={() => {
                  setInputKey(s.label);
                  setInstrumentKey(s.key);
                  const newCharts = [...chartSymbols];
                  newCharts[activeChartIndex] = s.key;
                  setChartSymbols(newCharts);
                  setShowSearchDropdown(false);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[#f0f3fa] transition-colors cursor-pointer"
              >
                <span className="text-[13.5px] font-medium text-[#131722]">{s.label}</span>
                <span className="text-[11px] text-[#6a6d78] px-1.5 py-0.5 rounded bg-[#f0f3fa]">{s.exch}</span>
              </button>
            ))}
            {symbolSearchLoading && (
              <div className="px-3.5 py-3 text-[12px] text-[#6a6d78] text-center">Searching live markets...</div>
            )}
            {symbolSearchResults.map(r => (
              <button
                key={r.rawSymbol}
                type="button"
                onClick={() => {
                  const cleanKey = r.rawSymbol.endsWith('.NS') ? `NSE:${r.symbol}` : r.rawSymbol.endsWith('.BO') ? `BSE:${r.symbol}` : `US:${r.rawSymbol}`;
                  setInputKey(r.symbol);
                  setInstrumentKey(cleanKey);
                  const newCharts = [...chartSymbols];
                  newCharts[activeChartIndex] = cleanKey;
                  setChartSymbols(newCharts);
                  setShowSearchDropdown(false);
                }}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#f0f3fa] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-medium text-[#131722] truncate">{r.symbol}</div>
                  <div className="text-[11.5px] text-[#6a6d78] truncate">{r.name}</div>
                </div>
                <span className="shrink-0 text-[10.5px] px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78]">{r.exch}</span>
              </button>
            ))}
            {symbolSearchQuery.trim().length >= 2 && !symbolSearchLoading && symbolSearchResults.length === 0 &&
              POPULAR_STOCKS.filter(s => s.label.toLowerCase().includes(symbolSearchQuery.toLowerCase())).length === 0 && (
              <div className="px-3.5 py-4 text-[12.5px] text-[#6a6d78] text-center">No matching symbols found.</div>
            )}
          </div>
        </div>
      </div>
    )}

    {/* TradingView-Style Single-Line Bottom Navigation Bar (responsive mobile swipe + desktop flat underline) */}
    {activeTab !== 'candlestick' && (
      <nav
        aria-label="Research workspace tabs"
        style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
        className="fixed bottom-0 left-0 right-0 z-40 h-10 bg-white border-t border-[#e0e3eb] px-1.5 sm:px-2 flex items-stretch gap-0 overflow-x-auto scrollbar-hide pb-[env(safe-area-inset-bottom,0px)]"
      >
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 text-[12.5px] sm:text-[13px] border-t-2 -mt-px transition-colors cursor-pointer ${
            activeTab === 'dashboard'
              ? 'border-[#2962ff] text-[#131722] font-semibold'
              : 'border-transparent text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa]'
          }`}
        >
          <LayoutGrid size={13} className="shrink-0" />
          <span>Hub</span>
        </button>
        <div className="w-px h-5 bg-[#e0e3eb] self-center shrink-0 mx-1" />
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2.5 text-[12.5px] sm:text-[13px] border-t-2 -mt-px transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#2962ff] text-[#131722] font-semibold'
                : 'border-transparent text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa]'
            }`}
          >
            <tab.icon size={13} className="shrink-0 hidden sm:inline-block" />
            <span>{shortTabLabel[tab.id]}</span>
          </button>
        ))}
        <div className="flex-1 min-w-2" />
        <a
          href="#/brokers"
          className="shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 text-[12.5px] sm:text-[13px] text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa] border-t-2 border-transparent -mt-px"
        >
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isConnected ? 'bg-[#089981]' : 'bg-[#6a6d78]'}`} />
          <span>Brokers</span>
        </a>
      </nav>
    )}
    </div>
  );
}
