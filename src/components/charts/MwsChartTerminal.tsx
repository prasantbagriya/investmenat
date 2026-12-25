import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Search, BarChart2, Activity, Undo2, Redo2, Camera, Maximize2, Minimize2,
  Sun, Moon, RotateCcw, Magnet, Lock, Unlock, Eye, EyeOff, Trash2, ChevronDown, X, Plus, RefreshCw
} from 'lucide-react';
import { Chart } from '../../chart-engine/core/chart.js';
import { CHART_TYPES } from '../../chart-engine/core/series.js';
import { DrawingStore, DrawingManager } from '../../chart-engine/drawings/manager.js';
import { TOOL_GROUPS } from '../../chart-engine/drawings/tools.js';
import { toolIcon } from '../../chart-engine/drawings/icons.js';
import { INDICATORS, INDICATOR_GROUPS, computeIndicator } from '../../chart-engine/indicators/registry.js';
import { loadMwsBars, MwsBars, parseInstrumentMeta } from '../../chart-engine/dataAdapter';
import '../../chart-engine/chart-engine.css';

export interface MwsChartTerminalProps {
  symbol?: string;
  onSymbolChange?: (symbol: string) => void;
  theme?: 'light' | 'dark';
  onThemeChange?: (theme: 'light' | 'dark') => void;
  defaultTimeframe?: string;
  compact?: boolean;
  externalBars?: MwsBars | null;
  hideToolbar?: boolean;
  hideLeftBar?: boolean;
  className?: string;
  extraTopRight?: React.ReactNode;
}

const TIMEFRAMES = ['1m', '3m', '5m', '15m', '1h', '1D', '1W', '1M'];
const QUICK_RANGES = [
  { id: '1D', label: '1D', sec: 86400 },
  { id: '5D', label: '5D', sec: 5 * 86400 },
  { id: '1M', label: '1M', sec: 30 * 86400 },
  { id: '3M', label: '3M', sec: 90 * 86400 },
  { id: '6M', label: '6M', sec: 180 * 86400 },
  { id: '1Y', label: '1Y', sec: 365 * 86400 },
  { id: '5Y', label: '5Y', sec: 5 * 365 * 86400 },
  { id: 'All', label: 'All', sec: 0 },
];

const PRESET_SYMBOLS = [
  { symbol: 'NSE:NIFTY', name: 'Nifty 50 Index', exchange: 'NSE' },
  { symbol: 'BSE:SENSEX', name: 'BSE Sensex 30', exchange: 'BSE' },
  { symbol: 'NSE:BANKNIFTY', name: 'Nifty Bank Index', exchange: 'NSE' },
  { symbol: 'NSE:RELIANCE', name: 'Reliance Industries', exchange: 'NSE' },
  { symbol: 'NSE:TCS', name: 'Tata Consultancy Services', exchange: 'NSE' },
  { symbol: 'NSE:HDFCBANK', name: 'HDFC Bank Ltd', exchange: 'NSE' },
  { symbol: 'NSE:INFY', name: 'Infosys Ltd', exchange: 'NSE' },
  { symbol: 'NSE:ICICIBANK', name: 'ICICI Bank Ltd', exchange: 'NSE' },
  { symbol: 'NSE:SBIN', name: 'State Bank of India', exchange: 'NSE' },
  { symbol: 'BINANCE:BTCUSDT', name: 'Bitcoin / TetherUS', exchange: 'BINANCE' },
  { symbol: 'BINANCE:ETHUSDT', name: 'Ethereum / TetherUS', exchange: 'BINANCE' },
  { symbol: 'BINANCE:SOLUSDT', name: 'Solana / TetherUS', exchange: 'BINANCE' },
  { symbol: 'MT5:EURUSD', name: 'Euro / US Dollar', exchange: 'MT5' },
  { symbol: 'MT5:GBPUSD', name: 'British Pound / US Dollar', exchange: 'MT5' },
  { symbol: 'MT5:USDJPY', name: 'US Dollar / Japanese Yen', exchange: 'MT5' },
  { symbol: 'MT5:XAUUSD', name: 'Gold / US Dollar', exchange: 'MT5' },
  { symbol: 'MT5:AUDUSD', name: 'Australian Dollar / US Dollar', exchange: 'MT5' },
  { symbol: 'MT5:USDCAD', name: 'US Dollar / Canadian Dollar', exchange: 'MT5' },
  { symbol: 'MT5:GBPJPY', name: 'British Pound / Japanese Yen', exchange: 'MT5' },
];

const IstClock = React.memo(function IstClock() {
  const [istClock, setIstClock] = useState('');
  useEffect(() => {
    const updateClock = () => {
      if (document.hidden) return;
      const s = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }).format(new Date());
      setIstClock(`${s} UTC+5:30`);
    };
    updateClock();
    const id = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(id);
  }, []);
  return <span className="hidden sm:inline font-mono tabular-nums text-[11px] opacity-80">{istClock}</span>;
});

export default function MwsChartTerminal({
  symbol: propSymbol = 'NSE:NIFTY',
  onSymbolChange,
  theme: propTheme = 'light',
  onThemeChange,
  defaultTimeframe = '1D',
  compact = false,
  externalBars = null,
  hideToolbar = false,
  hideLeftBar = false,
  className = '',
  extraTopRight,
}: MwsChartTerminalProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<any>(null);
  const storeRef = useRef<any>(null);
  const dmRef = useRef<any>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const reqIdRef = useRef(0);

  const [symbol, setSymbol] = useState(propSymbol);
  const [timeframe, setTimeframe] = useState(defaultTimeframe);
  const [theme, setTheme] = useState<'light' | 'dark'>(propTheme);
  const [chartType, setChartType] = useState('candles');
  const [activeTool, setActiveTool] = useState('cursor');
  const [openGroupMenu, setOpenGroupMenu] = useState<string | null>(null);
  const [magnetOn, setMagnetOn] = useState(false);
  const [lockedAll, setLockedAll] = useState(false);
  const [hiddenDrawings, setHiddenDrawings] = useState(false);
  const [logScale, setLogScale] = useState(false);
  const [scaleMode, setScaleMode] = useState<'normal' | 'percent'>('normal');
  const [autoScale, setAutoScale] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dataSource, setDataSource] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modals / Popovers
  const [showSymbolModal, setShowSymbolModal] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState('');
  const [showTypeMenu, setShowTypeMenu] = useState(false);
  const [showIndModal, setShowIndModal] = useState(false);
  const [indGroup, setIndGroup] = useState<string>('All');
  const [indQuery, setIndQuery] = useState('');
  const [activeIndicators, setActiveIndicators] = useState<Array<{ id: string; key: string; name: string }>>([]);

  // Sync external props
  useEffect(() => {
    setSymbol(propSymbol);
  }, [propSymbol]);

  useEffect(() => {
    setTheme(propTheme);
  }, [propTheme]);

  // Initialize Chart + DrawingManager once
  useEffect(() => {
    if (!hostRef.current) return;

    const store = new DrawingStore([]);
    try {
      const saved = localStorage.getItem(`mws_drawings_v1`);
      if (saved) store.replaceAll(JSON.parse(saved));
    } catch {
      // ignore
    }

    const chart: any = new Chart(hostRef.current, {
      settings: {
        theme: propTheme,
        type: 'candles',
        showVolume: true,
        priceLine: true,
        countdown: true,
        hiLo: true,
        watermark: true,
      },
    });
    chart.computeFn = (def: any, bars: any, inputs: any, ctx: any) =>
      computeIndicator(def.id, bars, inputs, ctx);

    const dm = new DrawingManager(chart, store);
    dm.on('tool', (t: string) => setActiveTool(t));

    const persistDrawings = () => {
      try {
        localStorage.setItem(`mws_drawings_v1`, JSON.stringify(store.list));
      } catch {
        // ignore
      }
    };
    store.on('change', persistDrawings);

    chart.on('legend', (act: string, id: string) => {
      if (act === 'remove' && id) {
        chart.removeIndicator(id);
        setActiveIndicators((prev) => prev.filter((x) => x.id !== id));
      } else if (act === 'toggle' && id) {
        const inst = chart.indicators.get(id);
        if (inst) chart.updateIndicator(id, null, null, !inst.visible);
      }
    });

    chartRef.current = chart;
    storeRef.current = store;
    dmRef.current = dm;

    return () => {
      if (unsubRef.current) {
        unsubRef.current();
        unsubRef.current = null;
      }
      dm.destroy();
      chart.destroy();
      chartRef.current = null;
      dmRef.current = null;
      storeRef.current = null;
    };
  }, []);

  // Apply theme changes dynamically
  useEffect(() => {
    const ch = chartRef.current;
    if (!ch) return;
    ch.settings.theme = theme;
    ch.invalidate();
  }, [theme]);

  // Load data whenever symbol, timeframe, or externalBars changes
  const fetchAndSetData = useCallback(async () => {
    const ch = chartRef.current;
    if (!ch) return;
    const myReq = ++reqIdRef.current;

    if (unsubRef.current) {
      unsubRef.current();
      unsubRef.current = null;
    }

    if (externalBars) {
      const meta = parseInstrumentMeta(symbol, timeframe);
      ch.setData(externalBars, { ...meta, reset: true, fit: true });
      setDataSource('Feed');
      setErrorMsg(externalBars.time.length === 0 ? 'No bars available' : null);
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const { bars, meta, unsubscribe, source } = await loadMwsBars(symbol, timeframe, (tickBar) => {
        if (chartRef.current && reqIdRef.current === myReq) {
          chartRef.current.upsertBar(tickBar);
        }
      });
      if (reqIdRef.current !== myReq) {
        unsubscribe?.();
        return;
      }
      unsubRef.current = unsubscribe;
      setDataSource(source);
      if (bars.time.length > 0) {
        ch.setData(bars, { ...meta, reset: true, fit: true });
      } else {
        ch.setData(bars, { ...meta, reset: true });
        setErrorMsg(`No historical bars returned for ${symbol}`);
      }
    } catch (e: any) {
      if (reqIdRef.current === myReq) {
        setErrorMsg(e?.message || 'Failed to load chart data');
      }
    } finally {
      if (reqIdRef.current === myReq) {
        setLoading(false);
      }
    }
  }, [symbol, timeframe, externalBars]);

  useEffect(() => {
    fetchAndSetData();
  }, [fetchAndSetData]);

  // Actions
  const handleSelectSymbol = (newSym: string) => {
    const cleaned = newSym.trim().toUpperCase();
    if (!cleaned) return;
    setSymbol(cleaned);
    onSymbolChange?.(cleaned);
    setShowSymbolModal(false);
    setSymbolQuery('');
  };

  const handleChartType = (typeId: string) => {
    setChartType(typeId);
    chartRef.current?.setType(typeId);
    setShowTypeMenu(false);
  };

  const handleAddIndicator = (key: string) => {
    const def = (INDICATORS as any)[key];
    if (!def || !chartRef.current) return;
    const id = chartRef.current.addIndicator(def);
    setActiveIndicators((prev) => [...prev, { id, key, name: def.name }]);
    setShowIndModal(false);
  };

  const handleRemoveIndicator = (id: string) => {
    chartRef.current?.removeIndicator(id);
    setActiveIndicators((prev) => prev.filter((x) => x.id !== id));
  };

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    onThemeChange?.(next);
  };

  const handleScreenshot = () => {
    const ch = chartRef.current;
    if (!ch || !ch.cv) return;
    const url = ch.cv.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${symbol.replace(/[:|]/g, '_')}_${timeframe}.png`;
    a.click();
  };

  const handleFullscreen = () => {
    if (!rootRef.current) return;
    if (!document.fullscreenElement) {
      rootRef.current.requestFullscreen?.().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen?.().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const handleSelectTool = (toolId: string) => {
    dmRef.current?.setTool(toolId);
    setActiveTool(toolId);
    setOpenGroupMenu(null);
  };

  const toggleMagnet = () => {
    const next = !magnetOn;
    setMagnetOn(next);
    if (dmRef.current) dmRef.current.magnet = next;
  };

  const toggleLockAll = () => {
    const next = !lockedAll;
    setLockedAll(next);
    if (dmRef.current) dmRef.current.locked = next;
  };

  const toggleHideDrawings = () => {
    const next = !hiddenDrawings;
    setHiddenDrawings(next);
    if (chartRef.current) {
      chartRef.current.hiddenDrawings = next;
      chartRef.current.invalidate();
    }
  };

  const clearAllDrawings = () => {
    if (!storeRef.current) return;
    const key = chartRef.current?.meta?.instrument?.key;
    storeRef.current.replaceAll(storeRef.current.list.filter((d: any) => d.symbol !== key));
  };

  const toggleLogScale = () => {
    const next = !logScale;
    setLogScale(next);
    if (chartRef.current) {
      chartRef.current.settings.logScale = next;
      chartRef.current.invalidate();
    }
  };

  const togglePercentScale = () => {
    const next = scaleMode === 'percent' ? 'normal' : 'percent';
    setScaleMode(next);
    if (chartRef.current) {
      chartRef.current.settings.scaleMode = next;
      chartRef.current.invalidate();
    }
  };

  const toggleAutoScale = () => {
    const next = !autoScale;
    setAutoScale(next);
    if (chartRef.current && chartRef.current.mainPane) {
      chartRef.current.mainPane.auto = next;
      chartRef.current.invalidate();
    }
  };

  const handleQuickRange = (sec: number) => {
    const ch = chartRef.current;
    if (!ch || !ch.n) return;
    if (sec === 0) {
      ch.fit();
      return;
    }
    const lastT = ch.disp.time[ch.n - 1];
    const fromT = lastT - sec;
    let startIdx = 0;
    for (let i = 0; i < ch.n; i++) {
      if (ch.disp.time[i] >= fromT) {
        startIdx = i;
        break;
      }
    }
    const count = Math.max(10, ch.n - startIdx);
    const plotW = ch.plotW || 600;
    ch.view.spacing = Math.max(0.5, Math.min(80, plotW / (count + ch.settings.rightOffset)));
    ch.view.end = ch.n - 1 + ch.settings.rightOffset;
    ch.follow = true;
    ch.invalidate();
  };

  const isDark = theme === 'dark';
  const filteredIndicators = Object.entries(INDICATORS as Record<string, any>).filter(([, def]) => {
    const matchGroup = indGroup === 'All' || def.group === indGroup;
    const matchQ = !indQuery.trim() || def.name.toLowerCase().includes(indQuery.toLowerCase());
    return matchGroup && matchQ;
  });

  const filteredPresets = PRESET_SYMBOLS.filter(
    (p) =>
      !symbolQuery.trim() ||
      p.symbol.toLowerCase().includes(symbolQuery.toLowerCase()) ||
      p.name.toLowerCase().includes(symbolQuery.toLowerCase())
  );

  return (
    <div
      ref={rootRef}
      data-mws-theme={theme}
      className={`mws-chart-scope flex flex-col w-full h-full overflow-hidden border ${
        isDark ? 'bg-[#0f0f0f] text-[#dbdbdb] border-[#2a2e39]' : 'bg-white text-slate-900 border-slate-200'
      } ${className}`}
    >
      {/* Top Toolbar */}
      {!hideToolbar && (
        <div
          className={`flex items-center justify-between gap-1 px-2 h-9 border-b shrink-0 overflow-x-auto scrollbar-hide ${
            isDark ? 'bg-[#0f0f0f] border-[#2a2e39]' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center gap-1 min-w-0">
            {/* Symbol Button */}
            <button
              type="button"
              onClick={() => setShowSymbolModal(true)}
              className={`flex items-center gap-1.5 px-2.5 h-7 rounded-md text-xs font-semibold border cursor-pointer transition-colors shrink-0 ${
                isDark
                  ? 'bg-[#1e1e1e] border-[#2a2e39] text-white hover:bg-[#2a2e39]'
                  : 'bg-slate-50 border-slate-200 text-slate-900 hover:bg-slate-100'
              }`}
              title="Change Symbol"
            >
              <Search size={12} />
              <span className="truncate max-w-[130px]">{symbol}</span>
            </button>

            <div className={`w-px h-4 mx-0.5 shrink-0 ${isDark ? 'bg-[#2a2e39]' : 'bg-slate-200'}`} />

            {/* Timeframes */}
            <div className="flex items-center gap-0.5 shrink-0">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2 h-7 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    timeframe === tf
                      ? isDark
                        ? 'bg-[#2962ff] text-white'
                        : 'bg-slate-900 text-white'
                      : isDark
                        ? 'text-[#b2b5be] hover:bg-[#2a2a2a]'
                        : 'text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {!compact && (
              <>
                <div className={`w-px h-4 mx-0.5 shrink-0 ${isDark ? 'bg-[#2a2e39]' : 'bg-slate-200'}`} />

                {/* Chart Type Selector */}
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowTypeMenu((v) => !v)}
                    className={`flex items-center gap-1 px-2 h-7 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                      isDark ? 'hover:bg-[#2a2a2a] text-[#dbdbdb]' : 'hover:bg-slate-100 text-slate-900'
                    }`}
                    title="Chart Type"
                  >
                    <BarChart2 size={14} />
                    <span className="hidden md:inline capitalize">{chartType}</span>
                    <ChevronDown size={12} />
                  </button>
                  {showTypeMenu && (
                    <div
                      className={`absolute left-0 top-8 z-50 w-52 max-h-72 overflow-y-auto rounded-lg shadow-xl border py-1 ${
                        isDark ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      {CHART_TYPES.filter((t: any) => !t.disabled).map((t: any) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleChartType(t.id)}
                          className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between cursor-pointer ${
                            chartType === t.id
                              ? isDark
                                ? 'bg-[#2962ff]/20 text-[#5b8cff] font-semibold'
                                : 'bg-slate-100 text-slate-900 font-semibold'
                              : isDark
                                ? 'hover:bg-[#2a2a2a]'
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <span>{t.name}</span>
                          {t.synthetic && <span className="text-[10px] opacity-60">Synthetic</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Indicators Button */}
                <button
                  type="button"
                  onClick={() => setShowIndModal(true)}
                  className={`flex items-center gap-1 px-2 h-7 rounded-md text-xs font-medium cursor-pointer transition-colors shrink-0 ${
                    isDark ? 'hover:bg-[#2a2a2a] text-[#dbdbdb]' : 'hover:bg-slate-100 text-slate-900'
                  }`}
                  title="Indicators"
                >
                  <Activity size={14} />
                  <span className="hidden sm:inline">Indicators</span>
                  {activeIndicators.length > 0 && (
                    <span className="px-1.5 py-0.2 text-[10px] rounded-full bg-blue-600 text-white">
                      {activeIndicators.length}
                    </span>
                  )}
                </button>
              </>
            )}
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {dataSource && (
              <span
                className={`hidden lg:inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                  dataSource.includes('Live')
                    ? 'bg-emerald-500/15 text-emerald-600'
                    : isDark
                      ? 'bg-[#2a2a2a] text-[#b2b5be]'
                      : 'bg-slate-100 text-slate-900'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${dataSource.includes('Live') ? 'bg-emerald-500 animate-pulse' : 'bg-blue-500'}`} />
                {dataSource}
              </span>
            )}

            <button
              type="button"
              onClick={fetchAndSetData}
              className={`p-1.5 rounded-md cursor-pointer ${isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'}`}
              title="Refresh Data"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>

            {!compact && (
              <>
                <button
                  type="button"
                  onClick={() => chartRef.current?.fit()}
                  className={`p-1.5 rounded-md cursor-pointer ${isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'}`}
                  title="Reset / Fit View"
                >
                  <RotateCcw size={13} />
                </button>
                <button
                  type="button"
                  onClick={toggleLogScale}
                  className={`px-1.5 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                    logScale
                      ? 'bg-blue-600 text-white'
                      : isDark
                        ? 'hover:bg-[#2a2a2a] text-[#b2b5be]'
                        : 'hover:bg-slate-100 text-slate-900'
                  }`}
                  title="Logarithmic Scale"
                >
                  LOG
                </button>
                <button
                  type="button"
                  onClick={handleScreenshot}
                  className={`p-1.5 rounded-md cursor-pointer ${isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'}`}
                  title="Save Screenshot"
                >
                  <Camera size={13} />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleToggleTheme}
              className={`p-1.5 rounded-md cursor-pointer ${isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'}`}
              title="Toggle Chart Theme"
            >
              {isDark ? <Sun size={13} /> : <Moon size={13} />}
            </button>

            {!compact && (
              <button
                type="button"
                onClick={handleFullscreen}
                className={`p-1.5 rounded-md cursor-pointer ${isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'}`}
                title="Fullscreen"
              >
                {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
              </button>
            )}

            {extraTopRight}
          </div>
        </div>
      )}

      {/* Body: Left Drawing Toolbar + Chart Canvas */}
      <div className="flex flex-1 min-h-0 relative">
        {!compact && !hideLeftBar && (
          <div
            className={`w-10 shrink-0 border-r flex flex-col items-center py-1 gap-0.5 select-none z-20 ${
              isDark ? 'bg-[#0f0f0f] border-[#2a2e39]' : 'bg-white border-slate-200'
            }`}
          >
            {TOOL_GROUPS.map((grp: any) => {
              const firstTool = grp.items[0]?.id || 'cursor';
              const activeInGroup = grp.items.find((i: any) => i.id === activeTool);
              const displayId = activeInGroup ? activeInGroup.id : firstTool;
              return (
                <div key={grp.id} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      if (openGroupMenu === grp.id) {
                        setOpenGroupMenu(null);
                      } else {
                        handleSelectTool(displayId);
                        setOpenGroupMenu(grp.id);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setOpenGroupMenu(openGroupMenu === grp.id ? null : grp.id);
                    }}
                    title={grp.name}
                    className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer transition-colors ${
                      activeInGroup
                        ? isDark
                          ? 'bg-[#2962ff]/25 text-[#5b8cff]'
                          : 'bg-blue-50 text-blue-600'
                        : isDark
                          ? 'text-[#b2b5be] hover:bg-[#2a2a2a]'
                          : 'text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <span
                      className="w-5 h-5 flex items-center justify-center [&>svg]:w-5 [&>svg]:h-5"
                      dangerouslySetInnerHTML={{ __html: toolIcon(displayId) }}
                    />
                  </button>

                  {openGroupMenu === grp.id && (
                    <div
                      className={`absolute left-9 top-0 z-50 w-52 max-h-72 overflow-y-auto rounded-lg shadow-xl border py-1 ${
                        isDark ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]' : 'bg-white border-slate-200 text-slate-900'
                      }`}
                    >
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase opacity-60">{grp.name}</div>
                      {grp.items.map((item: any) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleSelectTool(item.id)}
                          className={`w-full text-left px-2.5 py-1.5 text-xs flex items-center gap-2 cursor-pointer ${
                            activeTool === item.id
                              ? isDark
                                ? 'bg-[#2962ff]/20 text-[#5b8cff] font-semibold'
                                : 'bg-blue-50 text-blue-600 font-semibold'
                              : isDark
                                ? 'hover:bg-[#2a2a2a]'
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className="w-4 h-4 flex items-center justify-center [&>svg]:w-4 [&>svg]:h-4 shrink-0"
                            dangerouslySetInnerHTML={{ __html: toolIcon(item.id) }}
                          />
                          <span className="truncate">{item.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            <div className={`w-6 h-px my-1 ${isDark ? 'bg-[#2a2e39]' : 'bg-slate-200'}`} />

            <button
              type="button"
              onClick={toggleMagnet}
              title="Magnet Mode (Snap to OHLC)"
              className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer ${
                magnetOn
                  ? 'bg-blue-600 text-white'
                  : isDark
                    ? 'text-[#b2b5be] hover:bg-[#2a2a2a]'
                    : 'text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Magnet size={14} />
            </button>
            <button
              type="button"
              onClick={toggleLockAll}
              title={lockedAll ? 'Unlock Drawings' : 'Lock All Drawings'}
              className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer ${
                lockedAll
                  ? 'bg-amber-500 text-white'
                  : isDark
                    ? 'text-[#b2b5be] hover:bg-[#2a2a2a]'
                    : 'text-slate-900 hover:bg-slate-100'
              }`}
            >
              {lockedAll ? <Lock size={14} /> : <Unlock size={14} />}
            </button>
            <button
              type="button"
              onClick={toggleHideDrawings}
              title={hiddenDrawings ? 'Show Drawings' : 'Hide Drawings'}
              className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer ${
                hiddenDrawings
                  ? 'bg-blue-600 text-white'
                  : isDark
                    ? 'text-[#b2b5be] hover:bg-[#2a2a2a]'
                    : 'text-slate-900 hover:bg-slate-100'
              }`}
            >
              {hiddenDrawings ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
            <button
              type="button"
              onClick={clearAllDrawings}
              title="Remove All Drawings"
              className={`w-8 h-8 rounded flex items-center justify-center cursor-pointer text-rose-500 ${
                isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-rose-50'
              }`}
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {/* MWS Canvas Host */}
        <div
          className="flex-1 relative min-w-0 min-h-0"
          onClick={() => {
            if (openGroupMenu) setOpenGroupMenu(null);
            if (showTypeMenu) setShowTypeMenu(false);
          }}
        >
          <div ref={hostRef} className="w-full h-full relative" />

          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/10 pointer-events-none z-10">
              <div className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium shadow">
                Loading {symbol}...
              </div>
            </div>
          )}

          {errorMsg && !loading && (
            <div className="absolute bottom-10 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-lg bg-rose-600/90 text-white text-xs font-medium shadow z-10">
              {errorMsg}
            </div>
          )}
        </div>
      </div>

      {/* MWS Bottom Range & Scale Bar */}
      {!compact && !hideToolbar && (
        <div
          className={`flex items-center justify-between px-2 h-8 border-t text-xs shrink-0 select-none ${
            isDark ? 'bg-[#0f0f0f] border-[#2a2e39] text-[#b2b5be]' : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-0.5 overflow-x-auto scrollbar-hide">
            {QUICK_RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => handleQuickRange(r.sec)}
                className={`px-2 h-6 rounded text-xs font-medium cursor-pointer transition-colors ${
                  isDark ? 'hover:bg-[#2a2a2a] text-[#dbdbdb]' : 'hover:bg-slate-100 text-slate-900'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <IstClock />
            <div className={`w-px h-3.5 ${isDark ? 'bg-[#2a2e39]' : 'bg-slate-200'}`} />
            <button
              type="button"
              onClick={togglePercentScale}
              className={`px-1.5 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                scaleMode === 'percent' ? 'bg-blue-600 text-white' : isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
              }`}
              title="Percentage Scale"
            >
              %
            </button>
            <button
              type="button"
              onClick={toggleLogScale}
              className={`px-1.5 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                logScale ? 'bg-blue-600 text-white' : isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
              }`}
              title="Logarithmic Scale"
            >
              log
            </button>
            <button
              type="button"
              onClick={toggleAutoScale}
              className={`px-1.5 h-6 rounded text-[11px] font-semibold cursor-pointer ${
                autoScale ? 'bg-blue-600 text-white' : isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
              }`}
              title="Auto Scale"
            >
              auto
            </button>
          </div>
        </div>
      )}

      {/* Symbol Search Modal */}
      {showSymbolModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowSymbolModal(false)}>
          <div
            className={`w-full max-w-md rounded-xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]' : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`flex items-center gap-2 px-3 py-2.5 border-b ${isDark ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
              <Search size={16} />
              <input
                type="text"
                autoFocus
                value={symbolQuery}
                onChange={(e) => setSymbolQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && symbolQuery.trim()) {
                    handleSelectSymbol(symbolQuery);
                  }
                }}
                placeholder="Type symbol (e.g. NSE:RELIANCE, BTCUSDT) & press Enter"
                className="flex-1 bg-transparent outline-none text-sm"
              />
              <button type="button" onClick={() => setShowSymbolModal(false)} className="p-1 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto p-1">
              {symbolQuery.trim() && (
                <button
                  type="button"
                  onClick={() => handleSelectSymbol(symbolQuery)}
                  className="w-full text-left px-3 py-2 rounded-lg text-xs font-semibold text-blue-600 hover:bg-blue-50 cursor-pointer flex items-center justify-between"
                >
                  <span>Load "{symbolQuery.toUpperCase()}"</span>
                  <span>Enter ↵</span>
                </button>
              )}
              {filteredPresets.map((p) => (
                <button
                  key={p.symbol}
                  type="button"
                  onClick={() => handleSelectSymbol(p.symbol)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between cursor-pointer ${
                    isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                  }`}
                >
                  <div>
                    <div className="font-semibold">{p.symbol}</div>
                    <div className="opacity-70 text-[11px]">{p.name}</div>
                  </div>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-500/15">{p.exchange}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Indicators Modal */}
      {showIndModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setShowIndModal(false)}>
          <div
            className={`w-full max-w-lg rounded-xl border shadow-2xl overflow-hidden flex flex-col max-h-[80vh] ${
              isDark ? 'bg-[#1e1e1e] border-[#2a2e39] text-[#dbdbdb]' : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`flex items-center justify-between px-4 py-3 border-b ${isDark ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
              <span className="font-semibold text-sm">MWS Built-in Indicators ({Object.keys(INDICATORS).length})</span>
              <button type="button" onClick={() => setShowIndModal(false)} className="p-1 cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className={`p-2 border-b flex items-center gap-2 ${isDark ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
              <Search size={14} />
              <input
                type="text"
                autoFocus
                value={indQuery}
                onChange={(e) => setIndQuery(e.target.value)}
                placeholder="Search indicators (RSI, EMA, MACD, Supertrend...)"
                className="flex-1 bg-transparent outline-none text-xs"
              />
            </div>
            {activeIndicators.length > 0 && (
              <div className={`px-3 py-2 border-b flex flex-wrap gap-1.5 ${isDark ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
                {activeIndicators.map((ind) => (
                  <span
                    key={ind.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-blue-600/15 text-blue-600 font-medium"
                  >
                    {ind.name}
                    <button type="button" onClick={() => handleRemoveIndicator(ind.id)} className="cursor-pointer hover:text-rose-600">
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-1 min-h-0">
              <div className={`w-36 border-r p-1.5 overflow-y-auto shrink-0 ${isDark ? 'border-[#2a2e39]' : 'border-slate-200'}`}>
                {['All', ...INDICATOR_GROUPS].map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setIndGroup(g)}
                    className={`w-full text-left px-2 py-1.5 rounded text-xs cursor-pointer ${
                      indGroup === g
                        ? 'bg-blue-600 text-white font-medium'
                        : isDark
                          ? 'hover:bg-[#2a2a2a]'
                          : 'hover:bg-slate-100'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-1.5">
                {filteredIndicators.map(([key, def]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleAddIndicator(key)}
                    className={`w-full text-left px-3 py-2 rounded text-xs flex items-center justify-between cursor-pointer ${
                      isDark ? 'hover:bg-[#2a2a2a]' : 'hover:bg-slate-100'
                    }`}
                  >
                    <div>
                      <div className="font-medium">{def.name}</div>
                      <div className="text-[10px] opacity-60">{def.group}</div>
                    </div>
                    <Plus size={14} className="opacity-60" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
