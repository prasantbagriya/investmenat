import React, { memo, useState } from 'react';
import { LayoutGrid, X, Plus } from 'lucide-react';
import FundamentalsWidget from './FundamentalsWidget';
import EconomicCalendarWidget from './EconomicCalendarWidget';
import NewsWidget from './NewsWidget';
import MwsChartTerminal from './MwsChartTerminal';

interface AdvancedChartWidgetProps {
  data?: any[];
  symbol?: string;
  theme?: 'light' | 'dark';
  chartLayout?: string;
  onLayoutChange?: (layout: string) => void;
  isPrimary?: boolean;
  watchlistSymbols?: string[];
  onAddWatchlistSymbol?: (symbol: string) => void;
  onRemoveWatchlistSymbol?: (symbol: string) => void;
  widgetId?: string;
  onSymbolChange?: (symbol: string) => void;
}

const normalizeSymbol = (sym: string) => {
  const finalSym = sym?.trim() || '';
  if (!finalSym) return 'BSE:SENSEX';
  if (finalSym === 'NSE:NIFTY' || finalSym.toLowerCase().includes('nifty')) {
    if (finalSym.toLowerCase().includes('bank')) return 'NSE:BANKNIFTY';
    return 'NSE:NIFTY';
  }
  if (finalSym.toLowerCase().includes('sensex')) return 'BSE:SENSEX';
  if (finalSym.includes(':')) return finalSym;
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
  if (
    finalSym.toUpperCase().endsWith('USDT') ||
    finalSym.toUpperCase().endsWith('BTC') ||
    finalSym.toUpperCase().endsWith('ETH')
  ) {
    return `BINANCE:${finalSym.toUpperCase()}`;
  }
  return `NSE:${finalSym.toUpperCase().replace(/\s+/g, '')}`;
};

const AdvancedChartWidget = ({
  symbol = 'BSE:SENSEX',
  theme: propTheme = 'light',
  chartLayout = '1',
  onLayoutChange,
  isPrimary = true,
  watchlistSymbols = [],
  onAddWatchlistSymbol,
  onRemoveWatchlistSymbol,
  onSymbolChange,
}: AdvancedChartWidgetProps) => {
  const [theme, setTheme] = useState<'light' | 'dark'>(propTheme);
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);
  const [showWatchlistMenu, setShowWatchlistMenu] = useState(false);
  const [activeSidePanel, setActiveSidePanel] = useState<'news' | 'fundamentals' | 'calendar' | null>(null);
  const [newSymbol, setNewSymbol] = useState('');

  React.useEffect(() => {
    setTheme(propTheme);
  }, [propTheme]);

  const activeSymbol = normalizeSymbol(symbol);

  return (
    <div className="w-full h-full rounded-none overflow-hidden relative group flex">
      <div className="flex-1 min-w-0 h-full relative">
        <MwsChartTerminal
          symbol={activeSymbol}
          onSymbolChange={onSymbolChange}
          theme={theme}
          onThemeChange={setTheme}
          compact={!isPrimary}
          extraTopRight={
            isPrimary ? (
              <div className="flex items-center gap-0.5 ml-1">
                {onLayoutChange && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowLayoutMenu(!showLayoutMenu);
                      setShowWatchlistMenu(false);
                    }}
                    className={`p-1.5 rounded-md cursor-pointer ${
                      showLayoutMenu ? 'bg-blue-600 text-white' : theme === 'dark' ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                    }`}
                    title="Chart Layout"
                  >
                    <LayoutGrid size={13} />
                  </button>
                )}
                {onAddWatchlistSymbol && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowWatchlistMenu(!showWatchlistMenu);
                      setShowLayoutMenu(false);
                      setActiveSidePanel(null);
                    }}
                    className={`p-1.5 rounded-md cursor-pointer ${
                      showWatchlistMenu ? 'bg-blue-600 text-white' : theme === 'dark' ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                    }`}
                    title="Watchlist"
                  >
                    <Plus size={13} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveSidePanel(activeSidePanel === 'news' ? null : 'news');
                    setShowWatchlistMenu(false);
                    setShowLayoutMenu(false);
                  }}
                  className={`px-1.5 h-6 rounded text-[11px] font-medium cursor-pointer ${
                    activeSidePanel === 'news' ? 'bg-blue-600 text-white' : theme === 'dark' ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                  }`}
                  title="Market News"
                >
                  News
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSidePanel(activeSidePanel === 'calendar' ? null : 'calendar');
                    setShowWatchlistMenu(false);
                    setShowLayoutMenu(false);
                  }}
                  className={`px-1.5 h-6 rounded text-[11px] font-medium cursor-pointer ${
                    activeSidePanel === 'calendar' ? 'bg-blue-600 text-white' : theme === 'dark' ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                  }`}
                  title="Economic Calendar"
                >
                  Events
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSidePanel(activeSidePanel === 'fundamentals' ? null : 'fundamentals');
                    setShowWatchlistMenu(false);
                    setShowLayoutMenu(false);
                  }}
                  className={`px-1.5 h-6 rounded text-[11px] font-medium cursor-pointer ${
                    activeSidePanel === 'fundamentals' ? 'bg-blue-600 text-white' : theme === 'dark' ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                  }`}
                  title="Fundamentals"
                >
                  Info
                </button>
              </div>
            ) : null
          }
        />
      </div>

      {/* Layout Grid Dropdown */}
      {showLayoutMenu && onLayoutChange && (
        <div className="absolute top-10 right-2 z-50 bg-white shadow-lg border border-slate-200 rounded-xl p-2 grid grid-cols-3 gap-2">
          <button
            onClick={() => { onLayoutChange('1'); setShowLayoutMenu(false); }}
            className={`p-3 border rounded-xl flex justify-center items-center cursor-pointer ${chartLayout === '1' ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
            title="1 Chart"
          >
            <div className="w-6 h-6 border-2 border-slate-500 rounded-sm" />
          </button>
          <button
            onClick={() => { onLayoutChange('split-v'); setShowLayoutMenu(false); }}
            className={`p-3 border rounded-xl flex justify-center items-center cursor-pointer ${chartLayout === 'split-v' ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
            title="2 Charts (Vertical)"
          >
            <div className="w-6 h-6 flex gap-1"><div className="flex-1 border-2 border-slate-500 rounded-sm" /><div className="flex-1 border-2 border-slate-500 rounded-sm" /></div>
          </button>
          <button
            onClick={() => { onLayoutChange('split-h'); setShowLayoutMenu(false); }}
            className={`p-3 border rounded-xl flex justify-center items-center cursor-pointer ${chartLayout === 'split-h' ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
            title="2 Charts (Horizontal)"
          >
            <div className="w-6 h-6 flex flex-col gap-1"><div className="flex-1 border-2 border-slate-500 rounded-sm" /><div className="flex-1 border-2 border-slate-500 rounded-sm" /></div>
          </button>
          <button
            onClick={() => { onLayoutChange('grid-4'); setShowLayoutMenu(false); }}
            className={`p-3 border rounded-xl flex justify-center items-center cursor-pointer ${chartLayout === 'grid-4' ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
            title="4 Charts"
          >
            <div className="w-6 h-6 grid grid-cols-2 gap-1"><div className="border-2 border-slate-500 rounded-sm" /><div className="border-2 border-slate-500 rounded-sm" /><div className="border-2 border-slate-500 rounded-sm" /><div className="border-2 border-slate-500 rounded-sm" /></div>
          </button>
          <button
            onClick={() => { onLayoutChange('grid-8'); setShowLayoutMenu(false); }}
            className={`p-3 border rounded-xl flex justify-center items-center cursor-pointer ${chartLayout === 'grid-8' ? 'border-slate-900 bg-slate-100 text-slate-900' : 'border-slate-200 hover:border-slate-300'}`}
            title="8 Charts"
          >
            <div className="w-6 h-6 grid grid-cols-4 grid-rows-2 gap-[2px]">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="border-[1.5px] border-slate-500 rounded-[1px]" />
              ))}
            </div>
          </button>
        </div>
      )}

      {/* Watchlist Edit Modal */}
      {showWatchlistMenu && onAddWatchlistSymbol && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]">
          <div className={`w-[500px] max-w-[95%] flex flex-col shadow-xl rounded-2xl border ${theme === 'dark' ? 'bg-[#1e222d] border-[#434651] text-[#d1d4dc]' : 'bg-white border-slate-200 text-slate-900'}`}>
            <div className={`flex justify-between items-center px-5 py-3.5 border-b ${theme === 'dark' ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
              <h4 className="text-base font-semibold m-0">Watchlist Manager</h4>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onAddWatchlistSymbol(activeSymbol)}
                  className="text-xs px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-900 cursor-pointer"
                >
                  + Add {activeSymbol}
                </button>
                <button onClick={() => setShowWatchlistMenu(false)} className="p-1 rounded-xl hover:bg-slate-100 cursor-pointer">
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="p-4 flex gap-2">
              <input
                type="text"
                value={newSymbol}
                onChange={(e) => setNewSymbol(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newSymbol) {
                    onAddWatchlistSymbol(newSymbol);
                    setNewSymbol('');
                  }
                }}
                placeholder="Type symbol (e.g. NSE:TCS)"
                className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-xl outline-none"
              />
              <button
                onClick={() => {
                  if (newSymbol) {
                    onAddWatchlistSymbol(newSymbol);
                    setNewSymbol('');
                  }
                }}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl text-sm font-medium cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto px-4 pb-4 space-y-1">
              {watchlistSymbols.length === 0 ? (
                <div className="text-center text-sm text-slate-900 py-6">No symbols in watchlist.</div>
              ) : (
                watchlistSymbols.map((sym) => (
                  <div key={sym} className="flex justify-between items-center px-3 py-2 rounded-xl hover:bg-slate-100">
                    <button
                      onClick={() => {
                        onSymbolChange?.(sym);
                        setShowWatchlistMenu(false);
                      }}
                      className="font-semibold text-sm text-left flex-1 cursor-pointer"
                    >
                      {sym}
                    </button>
                    {onRemoveWatchlistSymbol && (
                      <button
                        onClick={() => onRemoveWatchlistSymbol(sym)}
                        className="p-1 rounded-lg hover:bg-rose-50 text-rose-600 cursor-pointer"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active Side Panel */}
      {activeSidePanel && (
        <div className={`w-[360px] shrink-0 border-l flex flex-col ${theme === 'dark' ? 'bg-[#131722] border-[#2b2b43]' : 'bg-white border-slate-200'}`}>
          <div className={`flex items-center justify-between p-3 border-b ${theme === 'dark' ? 'border-[#2b2b43] bg-[#1e222d]' : 'border-slate-200 bg-slate-50'}`}>
            <h3 className={`font-bold text-sm ${theme === 'dark' ? 'text-slate-200' : 'text-slate-900'}`}>
              {activeSidePanel === 'news' ? 'Market News' : activeSidePanel === 'calendar' ? 'Economic Calendar' : 'Fundamental Details'}
            </h3>
            <button onClick={() => setActiveSidePanel(null)} className="p-1 rounded-lg hover:bg-slate-200 cursor-pointer">
              <X size={16} />
            </button>
          </div>
          <div className="flex-1 overflow-hidden relative">
            {activeSidePanel === 'news' && <NewsWidget theme={theme} />}
            {activeSidePanel === 'calendar' && <EconomicCalendarWidget theme={theme} />}
            {activeSidePanel === 'fundamentals' && <FundamentalsWidget instrumentKey={activeSymbol} />}
          </div>
        </div>
      )}
    </div>
  );
};

export default memo(AdvancedChartWidget);
