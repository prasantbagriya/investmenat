import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BarChart3, Search, X } from 'lucide-react';
import FundamentalsWidget from './charts/FundamentalsWidget';
import { syncAllBrokerVaultsToLocal } from '../utils/brokerVaultSync';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const TV_FONT = '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif';

const PRESET_SYMBOLS = [
  { label: 'NIFTY 50', key: 'NSE_INDEX|Nifty 50', exch: 'NSE IDX', group: 'india' },
  { label: 'Reliance', key: 'NSE_EQ|INE002A01018', exch: 'NSE', group: 'india' },
  { label: 'TCS', key: 'NSE_EQ|INE467B01029', exch: 'NSE', group: 'india' },
  { label: 'Infosys', key: 'NSE_EQ|INE009A01021', exch: 'NSE', group: 'india' },
  { label: 'HDFC Bank', key: 'NSE_EQ|INE040A01034', exch: 'NSE', group: 'india' },
  { label: 'ICICI Bank', key: 'NSE_EQ|INE090A01021', exch: 'NSE', group: 'india' },
  { label: 'SBI', key: 'NSE_EQ|INE062A01020', exch: 'NSE', group: 'india' },
  { label: 'XAUUSD (Gold)', key: 'MT5:XAUUSD', exch: 'COMEX', group: 'forex' },
  { label: 'XAGUSD (Silver)', key: 'MT5:XAGUSD', exch: 'COMEX', group: 'forex' },
  { label: 'EURUSD', key: 'MT5:EURUSD', exch: 'FX', group: 'forex' },
  { label: 'GBPUSD', key: 'MT5:GBPUSD', exch: 'FX', group: 'forex' },
  { label: 'USDJPY', key: 'MT5:USDJPY', exch: 'FX', group: 'forex' },
  { label: 'BTCUSDT', key: 'BINANCE:BTCUSDT', exch: 'CRYPTO', group: 'crypto' },
  { label: 'ETHUSDT', key: 'BINANCE:ETHUSDT', exch: 'CRYPTO', group: 'crypto' },
  { label: 'SOLUSDT', key: 'BINANCE:SOLUSDT', exch: 'CRYPTO', group: 'crypto' },
  { label: 'AAPL', key: 'US:AAPL', exch: 'NASDAQ', group: 'global' },
  { label: 'NVDA', key: 'US:NVDA', exch: 'NASDAQ', group: 'global' },
  { label: 'MSFT', key: 'US:MSFT', exch: 'NASDAQ', group: 'global' },
  { label: 'TSLA', key: 'US:TSLA', exch: 'NASDAQ', group: 'global' },
  { label: 'SPY (S&P 500)', key: 'US:SPY', exch: 'NYSE', group: 'global' },
];

type SearchGroup = 'all' | 'india' | 'forex' | 'crypto' | 'global';

export default function StockTerminal() {
  const navigate = useNavigate();
  const [showFundamentals, setShowFundamentals] = useState(false);
  const [faSymbol, setFaSymbol] = useState('NSE_EQ|INE002A01018');
  const [faLabel, setFaLabel] = useState('Reliance');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchGroup, setSearchGroup] = useState<SearchGroup>('all');
  const [searchResults, setSearchResults] = useState<Array<{ symbol: string; rawSymbol: string; name: string; exch: string }>>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [mwsRightOpen, setMwsRightOpen] = useState(false);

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
      if (ev.data?.type === 'INVESTMANT_OPEN_BROKERS') {
        const b = String(ev.data?.broker || '').trim().toLowerCase();
        const valid = ['upstox', 'groww', 'angel', 'dhan', 'zerodha', 'binance'];
        navigate(valid.includes(b) ? `/brokers?tab=${b}` : '/brokers');
      } else if (ev.data?.type === 'INVESTMANT_SYNC_BROKER_VAULT') {
        syncVaultAndNotify();
      } else if (ev.data?.type === 'INVESTMANT_OVERLAY_STATE') {
        setMwsRightOpen(Boolean(ev.data?.rightOpen));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [navigate]);

  useEffect(() => {
    if (!searchOpen) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      try {
        const res = await fetch(`${CF_PROXY}/api/stock-search?q=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(6000) });
        const data = res.ok ? await res.json() : [];
        if (active && Array.isArray(data)) setSearchResults(data);
      } catch {
        if (active) setSearchResults([]);
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [searchOpen, searchQuery]);

  const pickSymbol = (key: string, label: string) => {
    setFaSymbol(key);
    setFaLabel(label);
    setSearchOpen(false);
    setSearchQuery('');
  };

  const filteredPresets = PRESET_SYMBOLS.filter((s) => {
    const grpOk = searchGroup === 'all' || s.group === searchGroup;
    const q = searchQuery.trim().toLowerCase();
    return grpOk && (!q || s.label.toLowerCase().includes(q) || s.key.toLowerCase().includes(q) || s.exch.toLowerCase().includes(q));
  });

  return (
    <div className="fixed inset-0 z-[100] w-full h-[100dvh] bg-[#0f0f0f] flex overflow-hidden">
      {/* Live MWS Charts Trading Terminal */}
      <div className="flex-1 h-full min-w-0 relative bg-[#0f0f0f]">
        <iframe
          src="/mws-charts/index.html?v=62"
          title="Stock Terminal — Live Trading Charts"
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />

        {/* Quiet corner controls: Back + Fundamentals drawer toggle (hidden on mobile while a chart right panel is open) */}
        <div className={`fixed right-2 bottom-[104px] sm:bottom-4 sm:right-auto sm:left-2 z-[110] flex-col sm:flex-row items-center gap-1.5 ${mwsRightOpen ? 'hidden sm:flex' : 'flex'}`}>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="p-2 bg-[#1a1a1a]/90 hover:bg-[#262626] text-slate-200 rounded-lg border border-white/10 transition-colors cursor-pointer"
            title="Back to Home"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            type="button"
            onClick={() => setShowFundamentals((v) => !v)}
            className={`px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showFundamentals
                ? 'bg-slate-100 text-slate-900 border-white'
                : 'bg-[#1a1a1a]/90 hover:bg-[#262626] text-slate-200 border-white/10'
            }`}
            title="Toggle Audited Fundamentals Drawer"
          >
            <BarChart3 size={14} />
            <span className="hidden sm:inline">Financials</span>
          </button>
        </div>
      </div>

      {/* Slide-Over Audited Financials Drawer with TradingView-style Search */}
      {showFundamentals && (
        <aside
          className="fixed inset-0 sm:static sm:w-[460px] lg:w-[540px] h-full bg-white border-l border-[#e0e3eb] z-[120] flex flex-col overflow-hidden shrink-0"
          style={{ fontFamily: TV_FONT }}
        >
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#e0e3eb] bg-white shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13px] font-semibold text-[#131722] truncate">Fundamentals</span>
              <span className="text-[12px] text-[#6a6d78] truncate">· {faLabel}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setSearchOpen(true); }}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 bg-white hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[12.5px] font-medium text-[#131722] cursor-pointer"
              >
                <Search size={13} className="text-[#6a6d78]" />
                <span>Search</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFundamentals(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-[6px] text-[#6a6d78] hover:bg-[#f0f3fa] hover:text-[#131722] cursor-pointer shrink-0"
                title="Close Financials"
                aria-label="Close Financials"
              >
                <X size={16} />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            <FundamentalsWidget instrumentKey={faSymbol} />
          </div>
        </aside>
      )}

      {/* Multi-Market Symbol Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-[140] bg-black/40 flex items-start justify-center pt-16 sm:pt-20 px-3"
          onClick={() => setSearchOpen(false)}
          style={{ fontFamily: TV_FONT }}
        >
          <div
            className="w-full max-w-lg bg-white rounded-[8px] border border-[#e0e3eb] shadow-lg overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#e0e3eb]">
              <Search size={15} className="text-[#6a6d78] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search symbol (RELIANCE, XAUUSD, BTCUSDT, AAPL)"
                className="flex-1 text-[13.5px] text-[#131722] placeholder:text-[#6a6d78] outline-none bg-transparent"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="p-1 rounded text-[#6a6d78] hover:bg-[#f0f3fa] cursor-pointer"
                aria-label="Close search"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex items-center gap-1 px-3 py-1.5 border-b border-[#e0e3eb] overflow-x-auto scrollbar-hide">
              {([
                ['all', 'All'],
                ['india', 'India'],
                ['forex', 'Forex/Gold'],
                ['crypto', 'Crypto'],
                ['global', 'US/Global'],
              ] as Array<[SearchGroup, string]>).map(([id, lbl]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSearchGroup(id)}
                  className={`shrink-0 px-2.5 py-1 rounded-[5px] text-[12px] cursor-pointer transition-colors ${
                    searchGroup === id ? 'bg-[#131722] text-white font-medium' : 'text-[#6a6d78] hover:bg-[#f0f3fa] hover:text-[#131722]'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[#e0e3eb]">
              {searchLoading && (
                <div className="px-3 py-4 text-[12.5px] text-[#6a6d78] text-center">Searching...</div>
              )}

              {!searchLoading && searchQuery.trim().length >= 2 && searchResults.map((r) => {
                const raw = String(r.rawSymbol || r.symbol || '').toUpperCase();
                const isNse = raw.endsWith('.NS') || raw.endsWith('.BO') || r.exch === 'NSE' || r.exch === 'BSE';
                const key = isNse ? `NSE:${raw.replace(/\.(NS|BO)$/, '')}` : raw.includes('-USD') ? `BINANCE:${raw.replace('-USD', 'USDT')}` : raw.includes('=X') ? `MT5:${raw.replace('=X', '')}` : `GLOBAL:${raw}`;
                return (
                  <button
                    key={`${r.symbol}-${r.exch}`}
                    type="button"
                    onClick={() => pickSymbol(key, r.rawSymbol || r.symbol)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#f0f3fa] cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#131722] truncate">{r.rawSymbol || r.symbol}</div>
                      <div className="text-[11.5px] text-[#6a6d78] truncate">{r.name}</div>
                    </div>
                    <span className="shrink-0 text-[11px] text-[#6a6d78] font-medium">{r.exch}</span>
                  </button>
                );
              })}

              {filteredPresets.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => pickSymbol(s.key, s.label)}
                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[#f0f3fa] cursor-pointer"
                >
                  <span className="text-[13px] font-medium text-[#131722] truncate">{s.label}</span>
                  <span className="shrink-0 text-[11px] text-[#6a6d78] font-medium">{s.exch}</span>
                </button>
              ))}

              {!searchLoading && searchResults.length === 0 && filteredPresets.length === 0 && (
                <div className="px-3 py-6 text-[12.5px] text-[#6a6d78] text-center">No matching symbols</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
