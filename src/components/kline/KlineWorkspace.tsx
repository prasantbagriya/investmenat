import React, { useEffect, useState } from 'react';
import WatchlistSidebar from './WatchlistSidebar';
import BottomPanel from './BottomPanel';
import MwsChartTerminal from '../charts/MwsChartTerminal';

export default function KlineWorkspace() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [layoutType, setLayoutType] = useState<'1x1' | '2x1' | '1x2' | '2x2'>('1x1');
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isWatchlistCollapsed, setIsWatchlistCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' ? window.innerWidth < 768 : false);
  const [showWatchlist, setShowWatchlist] = useState(true);

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobile(mobile);
      setShowWatchlist(!mobile);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizingSidebar) return;
      const newWidth = window.innerWidth - e.clientX;
      if (newWidth > 200 && newWidth < 600) {
        setSidebarWidth(newWidth);
      }
    };
    const handleMouseUp = () => setIsResizingSidebar(false);
    if (isResizingSidebar) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingSidebar]);

  const cellCount = layoutType === '1x1' ? 1 : layoutType === '2x2' ? 4 : 2;

  return (
    <div
      className={`flex flex-col h-screen w-screen overflow-hidden ${
        theme === 'dark' ? 'bg-[#0f0f0f] text-[#dbdbdb]' : 'bg-white text-slate-900'
      }`}
    >
      <div className="flex flex-1 overflow-hidden relative">
        {/* MWS Chart Grid + Bottom Panel */}
        <div className="flex-1 flex flex-col relative overflow-hidden min-w-0">
          <div
            className={`flex-1 grid gap-[2px] min-h-0 ${
              theme === 'dark' ? 'bg-[#2a2e39]' : 'bg-slate-200'
            } ${
              layoutType === '2x1'
                ? 'grid-cols-2'
                : layoutType === '1x2'
                  ? 'grid-rows-2'
                  : layoutType === '2x2'
                    ? 'grid-cols-2 grid-rows-2'
                    : 'grid-cols-1'
            }`}
          >
            {Array.from({ length: cellCount }).map((_, idx) => (
              <div key={idx} className="relative w-full h-full overflow-hidden">
                <MwsChartTerminal
                  symbol={symbol}
                  onSymbolChange={setSymbol}
                  theme={theme}
                  onThemeChange={setTheme}
                  compact={idx > 0}
                  extraTopRight={
                    idx === 0 ? (
                      <div className="flex items-center gap-1 ml-1">
                        <select
                          value={layoutType}
                          onChange={(e) => setLayoutType(e.target.value as any)}
                          className={`text-xs px-1.5 h-6 rounded border outline-none cursor-pointer ${
                            theme === 'dark'
                              ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]'
                              : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                          title="Chart Grid Layout"
                        >
                          <option value="1x1">1x1</option>
                          <option value="2x1">2x1</option>
                          <option value="1x2">1x2</option>
                          <option value="2x2">2x2</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setShowWatchlist((v) => !v)}
                          className={`text-xs px-2 h-6 rounded border cursor-pointer ${
                            theme === 'dark'
                              ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]'
                              : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                        >
                          {showWatchlist ? 'Hide WL' : 'Watchlist'}
                        </button>
                      </div>
                    ) : null
                  }
                />
              </div>
            ))}
          </div>
          <BottomPanel theme={theme} activeSymbol={symbol} />
        </div>

        {/* Right Watchlist Sidebar */}
        {showWatchlist && (
          <div
            className={`flex-shrink-0 z-[60] absolute right-0 h-full md:relative md:h-auto md:block flex transition-all duration-300 ${
              theme === 'dark' ? 'bg-[#131722]' : 'bg-white'
            } ${isMobile ? 'shadow-2xl border-l border-slate-200' : ''}`}
            style={{ width: isMobile ? '100%' : isWatchlistCollapsed ? 50 : sidebarWidth }}
          >
            {!isWatchlistCollapsed && !isMobile && (
              <div
                className="w-1 h-full cursor-col-resize hover:bg-blue-500 absolute left-0 top-0 z-20"
                style={{ borderLeft: `1px solid ${theme === 'dark' ? '#2B2B36' : '#e0e3eb'}` }}
                onMouseDown={() => setIsResizingSidebar(true)}
              />
            )}
            <div className={`flex-1 w-full h-full overflow-hidden ${isMobile ? '' : 'ml-1'}`}>
              <WatchlistSidebar
                theme={theme}
                onSymbolSelect={setSymbol}
                activeSymbol={symbol}
                isCollapsed={isWatchlistCollapsed}
                onToggleCollapse={(tab) => {
                  if (tab === 'collapse') setIsWatchlistCollapsed(true);
                  else if (tab) setIsWatchlistCollapsed(false);
                  else setIsWatchlistCollapsed(!isWatchlistCollapsed);
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
