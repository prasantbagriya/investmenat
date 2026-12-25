import React, { useMemo, useState } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { TreemapChart } from 'echarts/charts';
import { TitleComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { Sparkles, Send, BarChart3, LayoutGrid, Table2, RefreshCw } from 'lucide-react';
import { clientChat } from '../../services/clientGemini';
import { fetchForexFactoryCalendar } from '../../services/forexFactoryService';

echarts.use([TreemapChart, TitleComponent, TooltipComponent, CanvasRenderer]);

export interface HeatmapStock {
  name: string;
  symbol?: string;
  group?: 'india' | 'forex' | 'futures' | 'crypto';
  tag?: string;
  price?: number;
  high?: number;
  low?: number;
  change: number;
  value?: number;
}

interface MarketHeatmapProps {
  stocks: HeatmapStock[];
  title?: string;
  theme?: 'dark' | 'light';
  onOpenChartHeatmap?: () => void;
  onRefresh?: () => void;
  isLoading?: boolean;
}

const GROUPS = [
  { id: 'all', label: 'All Markets' },
  { id: 'india', label: 'India (NSE)' },
  { id: 'forex', label: 'Forex / Gold' },
  { id: 'futures', label: 'Mudrex Futures' },
  { id: 'crypto', label: 'Crypto (Spot)' },
] as const;

const renderInlineMd = (txt: string) => {
  const parts = txt.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i} className="font-semibold text-slate-950">{p.slice(2, -2)}</strong> : p
  );
};

const renderAiReply = (md: string) =>
  md.split(/\r?\n/).map((raw, i) => {
    const line = raw.trim();
    if (!line || /^[-*_]{3,}$/.test(line)) return null;
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) return <h4 key={i} className="font-bold text-slate-950 mt-2 mb-1 text-xs">{renderInlineMd(h[1].replace(/\*\*/g, ''))}</h4>;
    const b = line.match(/^[-*•]\s+(.*)$/) || line.match(/^\d+\.\s+(.*)$/);
    if (b) return <div key={i} className="pl-3 relative before:content-['•'] before:absolute before:left-0.5 before:text-slate-400 mb-0.5">{renderInlineMd(b[1])}</div>;
    return <p key={i} className="mb-1">{renderInlineMd(line)}</p>;
  });

const fmtPx = (p?: number) => {
  if (!p || !Number.isFinite(p)) return '—';
  if (p < 10) return p.toFixed(4);
  if (p < 200) return p.toFixed(2);
  return p.toLocaleString('en-IN', { maximumFractionDigits: 2 });
};

const rangePos = (s: HeatmapStock) => {
  if (!s.price || !s.high || !s.low || s.high <= s.low) return 50;
  return Math.max(0, Math.min(100, Math.round(((s.price - s.low) / (s.high - s.low)) * 100)));
};

const signalFor = (s: HeatmapStock) => {
  const rp = rangePos(s);
  if (s.change >= 1.5 && rp >= 65) return { label: 'BULL MOM', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' };
  if (s.change <= -1.5 && rp <= 35) return { label: 'BEAR MOM', cls: 'bg-rose-100 text-rose-800 border-rose-200' };
  if (s.change >= 0.4) return { label: 'UP BIAS', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (s.change <= -0.4) return { label: 'DOWN BIAS', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  return { label: 'RANGE', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
};

const MarketHeatmap: React.FC<MarketHeatmapProps> = ({
  stocks,
  title = 'Live Multi-Market Heatmap',
  theme = 'light',
  onOpenChartHeatmap,
  onRefresh,
  isLoading = false,
}) => {
  const [group, setGroup] = useState<string>('all');
  const [view, setView] = useState<'treemap' | 'matrix'>('treemap');
  const [aiQ, setAiQ] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiReply, setAiReply] = useState('');
  const [aiErr, setAiErr] = useState('');

  const filtered = useMemo(() => {
    const base = group === 'all' ? stocks : stocks.filter((s) => (s.group || 'india') === group);
    return [...base].sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  }, [stocks, group]);

  const counts = useMemo(() => {
    const g = filtered.filter((s) => s.change > 0.01).length;
    const l = filtered.filter((s) => s.change < -0.01).length;
    return { g, l, u: filtered.length - g - l };
  }, [filtered]);

  const topByMarket = useMemo(() => {
    const pick = (grp: string, tag: string) => {
      const list = stocks.filter((s) => s.group === grp);
      if (!list.length) return null;
      const top = [...list].sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
      return { tag, ...top };
    };
    return [
      pick('india', 'IN'),
      pick('forex', 'FX'),
      pick('futures', 'FUT'),
      pick('crypto', 'CR'),
    ].filter(Boolean) as Array<HeatmapStock & { tag: string }>;
  }, [stocks]);

  const options = useMemo(() => {
    const textColor = theme === 'dark' ? '#e2e8f0' : '#0f172a';
    const data = filtered.map((s) => ({
      name: s.name,
      value: [s.value || Math.abs(s.change) * 14 + 24, s.change],
      tag: s.tag || '',
      price: s.price,
      label: {
        show: true,
        formatter: (params: any) => {
          const ch = params.data.value[1];
          const tg = params.data.tag ? ` [${params.data.tag}]` : '';
          return `{name|${params.name}${tg}}\n{change|${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%}`;
        },
        rich: {
          name: { fontSize: 10.5, fontWeight: 'bold', color: '#fff' },
          change: { fontSize: 10, color: 'rgba(255,255,255,0.9)' },
        },
      },
      itemStyle: {
        color:
          s.change >= 3 ? '#047857'
            : s.change >= 1 ? '#10b981'
              : s.change >= 0 ? '#34d399'
                : s.change >= -1 ? '#f87171'
                  : s.change >= -3 ? '#ef4444'
                    : '#b91c1c',
        borderColor: theme === 'dark' ? '#0f172a' : '#f8fafc',
        borderWidth: 2,
        borderRadius: 6,
      },
    }));

    return {
      backgroundColor: 'transparent',
      title: {
        text: `${title} (${filtered.length})`,
        textStyle: { color: textColor, fontSize: 12.5, fontWeight: 'bold' },
        left: 0,
        top: 0,
      },
      tooltip: {
        formatter: (params: any) => {
          const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
          const ch = Number(params.data.value[1]) || 0;
          const px = params.data.price ? `<br/>Price: <b>${esc(fmtPx(params.data.price))}</b>` : '';
          return `<b>${esc(params.name)}</b> ${params.data.tag ? `(${esc(params.data.tag)})` : ''}${px}<br/>Change: <b style="color:${ch >= 0 ? '#10b981' : '#ef4444'}">${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%</b>`;
        },
      },
      series: [
        {
          type: 'treemap',
          top: 26,
          bottom: 4,
          left: 0,
          right: 0,
          data,
          roam: false,
          nodeClick: false,
          visibleMin: 10,
          breadcrumb: { show: false },
          itemStyle: { borderColor: theme === 'dark' ? '#0f172a' : '#f8fafc', borderWidth: 1, gapWidth: 2 },
          levels: [{ itemStyle: { borderWidth: 0, gapWidth: 3 } }],
        },
      ],
    };
  }, [filtered, title, theme]);

  const askHeatmapAi = async (preset?: string) => {
    const q = (preset || aiQ).trim();
    if (!q || !stocks.length) return;
    setAiLoading(true);
    setAiErr('');
    try {
      const ff = await fetchForexFactoryCalendar().catch(() => []);
      const highs = (ff || []).filter((e) => /high/i.test(e.impact || '')).slice(0, 6);
      const snapshot = stocks
        .map((s) => `${s.name} [${s.tag || s.group || 'MKT'}]: Price=${fmtPx(s.price)}, Chg=${s.change >= 0 ? '+' : ''}${s.change.toFixed(2)}%, DayRangePos=${rangePos(s)}%, Bias=${signalFor(s).label}`)
        .join('\n');
      const newsCtx = highs.length
        ? `\nUPCOMING RED-FOLDER EVENTS:\n${highs.map((e) => `- [${e.country}] ${e.title} @ ${e.date}`).join('\n')}`
        : '';
      const ctx = `LIVE MULTI-MARKET HEATMAP (${stocks.length} ASSETS across India NSE, Forex/Gold, Mudrex Futures, Crypto Spot):\n${snapshot}${newsCtx}`;
      const res = await clientChat(
        `${q}\n\nReply concisely in clean Hinglish with exact asset names, % changes, best top 2-3 opportunities (India/Forex/Futures/Crypto), risk/news warnings, and actionable next check.`,
        ctx
      );
      setAiReply(res.reply || 'No AI response received.');
      if (!preset) setAiQ('');
    } catch (e: any) {
      setAiErr(e?.message || 'AI scanner request failed.');
    } finally {
      setAiLoading(false);
    }
  };

  if (!stocks || stocks.length === 0) {
    return <div className="flex items-center justify-center h-64 text-slate-900 text-sm">No market data</div>;
  }

  return (
    <div className="w-full flex flex-col gap-3 p-2.5 sm:p-4 bg-white rounded-xl">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">{counts.g} Gainers</span>
          <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">{counts.l} Losers</span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{counts.u} Flat</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setView('treemap')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${view === 'treemap' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
          >
            <LayoutGrid size={12} /> Treemap
          </button>
          <button
            type="button"
            onClick={() => setView('matrix')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${view === 'matrix' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'}`}
          >
            <Table2 size={12} /> Matrix
          </button>
          {onOpenChartHeatmap && (
            <button
              type="button"
              onClick={onOpenChartHeatmap}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
            >
              <BarChart3 size={12} /> 8-Param Chart Map
            </button>
          )}
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-800 hover:bg-slate-50 cursor-pointer"
              title="Refresh all markets"
            >
              <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            </button>
          )}
        </div>
      </div>

      {/* Market Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
        {GROUPS.map((g) => {
          const n = g.id === 'all' ? stocks.length : stocks.filter((s) => (s.group || 'india') === g.id).length;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroup(g.id)}
              className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${group === g.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}
            >
              {g.label} ({n})
            </button>
          );
        })}
      </div>

      {/* Top Mover Per Market */}
      {topByMarket.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {topByMarket.map((t) => (
            <div
              key={t.tag + t.name}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 ${t.change >= 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}
            >
              <span className="font-mono text-[10px] opacity-75">{t.tag}</span>
              <span>{t.name}</span>
              <span className="font-mono">{t.change >= 0 ? '+' : ''}{t.change.toFixed(2)}%</span>
            </div>
          ))}
        </div>
      )}

      {/* Main Heatmap / Matrix */}
      {view === 'treemap' ? (
        <div className="w-full">
          <ReactEChartsCore echarts={echarts} option={options} style={{ height: '320px', width: '100%' }} />
        </div>
      ) : (
        <div className="w-full overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs text-left min-w-[520px]">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 font-semibold">Asset</th>
                <th className="py-2 px-2 font-semibold">Market</th>
                <th className="py-2 px-2 font-semibold text-right">Price</th>
                <th className="py-2 px-2 font-semibold text-right">Chg %</th>
                <th className="py-2 px-2 font-semibold text-right">Day Pos</th>
                <th className="py-2 px-3 font-semibold text-right">Bias</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((s) => {
                const sig = signalFor(s);
                return (
                  <tr key={`${s.group}-${s.name}`} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-semibold text-slate-900">{s.name}</td>
                    <td className="py-2 px-2">
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{s.tag || s.group || 'MKT'}</span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-800">{fmtPx(s.price)}</td>
                    <td className={`py-2 px-2 text-right font-mono font-bold ${s.change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {s.change >= 0 ? '+' : ''}{s.change.toFixed(2)}%
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-slate-600">{rangePos(s)}%</td>
                    <td className="py-2 px-3 text-right">
                      <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sig.cls}`}>{sig.label}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Connected AI Multi-Market Scanner Chat */}
      <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Sparkles size={14} className="text-indigo-600" />
            Ask AI Across All {stocks.length} Live Markets
          </div>
          <span className="text-[10px] text-slate-500">Uses live heatmap + Forex Factory Red-Folder events</span>
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
          {[
            'Best setup right now across all markets?',
            'Compare India NSE vs Forex/Gold vs Crypto',
            'Top bullish & bearish momentum picks',
          ].map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => askHeatmapAi(p)}
              disabled={aiLoading}
              className="shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-indigo-50 hover:border-indigo-200 cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            askHeatmapAi();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={aiQ}
            onChange={(e) => setAiQ(e.target.value)}
            placeholder="Ask AI: e.g. Gold ya BTC me kis me kaam karein?"
            className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-indigo-400"
          />
          <button
            type="submit"
            disabled={aiLoading || !aiQ.trim()}
            className="shrink-0 inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <Send size={12} /> {aiLoading ? 'Analyzing…' : 'Ask AI'}
          </button>
        </form>
        {aiErr && <div className="text-xs text-rose-600 font-medium">{aiErr}</div>}
        {aiReply && (
          <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs text-slate-800 leading-relaxed max-h-72 overflow-y-auto">
            {renderAiReply(aiReply)}
          </div>
        )}
      </div>
    </div>
  );
};

export default MarketHeatmap;
