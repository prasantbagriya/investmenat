import React, { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { TooltipComponent, LegendComponent, GridComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, LineChart, TooltipComponent, LegendComponent, GridComponent, CanvasRenderer]);

interface PLDataPoint {
  date: string;   // 'YYYY-MM' or 'YYYY-MM-DD'
  realized: number;
  unrealized?: number;
}

interface PLChartProps {
  data: PLDataPoint[];
  theme?: 'dark' | 'light';
}

const PLChart: React.FC<PLChartProps> = ({ data, theme = 'light' }) => {
  const options = useMemo(() => {
    const textColor = theme === 'dark' ? '#e2e8f0' : '#1e293b';
    const gridColor = theme === 'dark' ? '#1e293b' : '#f1f5f9';
    const subText = theme === 'dark' ? '#94a3b8' : '#64748b';

    const dates = data.map(d => d.date);
    const realized = data.map(d => d.realized);
    const unrealized = data.map(d => d.unrealized ?? 0);

    // Running cumulative P&L
    const cumulative = realized.reduce((acc: number[], val, i) => {
      acc.push((acc[i - 1] || 0) + val);
      return acc;
    }, []);

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        formatter: (params: any[]) => {
          const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
          let s = `<b>${esc(params[0]?.axisValue)}</b><br/>`;
          params.forEach(p => {
            const val = Number(p.value) || 0;
            const sign = val >= 0 ? '+' : '';
            const color = val >= 0 ? '#10b981' : '#ef4444';
            s += `${p.marker} ${esc(p.seriesName)}: <b style="color:${color}">${sign}₹${Math.abs(val).toLocaleString('en-IN')}</b><br/>`;
          });
          return s;
        }
      },
      legend: {
        data: ['Realized P&L', 'Unrealized P&L', 'Cumulative'],
        bottom: 0,
        textStyle: { color: subText, fontSize: 11 }
      },
      grid: { left: '3%', right: '4%', bottom: '15%', containLabel: true },
      xAxis: {
        type: 'category',
        data: dates,
        axisLabel: { color: subText, fontSize: 10 },
        axisLine: { lineStyle: { color: gridColor } }
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: subText,
          fontSize: 10,
          formatter: (val: number) => val >= 0 ? `+₹${(val/1000).toFixed(0)}k` : `-₹${(Math.abs(val)/1000).toFixed(0)}k`
        },
        splitLine: { lineStyle: { color: gridColor } }
      },
      series: [
        {
          name: 'Realized P&L',
          type: 'bar',
          data: realized.map(v => ({
            value: v,
            itemStyle: { color: v >= 0 ? '#10b981' : '#ef4444', borderRadius: [4, 4, 0, 0] }
          })),
          barMaxWidth: 30
        },
        {
          name: 'Unrealized P&L',
          type: 'bar',
          data: unrealized.map(v => ({
            value: v,
            itemStyle: { color: v >= 0 ? '#6366f1' : '#f59e0b', borderRadius: [4, 4, 0, 0], opacity: 0.7 }
          })),
          barMaxWidth: 30,
          stack: 'unrealized'
        },
        {
          name: 'Cumulative',
          type: 'line',
          data: cumulative,
          smooth: true,
          symbol: 'circle',
          symbolSize: 5,
          lineStyle: { width: 2, color: '#f59e0b' },
          itemStyle: { color: '#f59e0b' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(245, 158, 11, 0.3)' },
                { offset: 1, color: 'rgba(245, 158, 11, 0.02)' }
              ]
            }
          }
        }
      ]
    };
  }, [data, theme]);

  if (!data || data.length === 0) {
    return <div className="flex items-center justify-center h-64 text-slate-900 text-sm">No P&L data available</div>;
  }

  const totalRealized = data.reduce((s, d) => s + (d.realized || 0), 0);
  const totalUnrealized = data.reduce((s, d) => s + (d.unrealized || 0), 0);
  const net = totalRealized + totalUnrealized;

  return (
    <div className="w-full space-y-3 p-2">
      <div className="grid grid-cols-3 gap-2.5">
        {[
          { k: 'Realized P&L', v: totalRealized },
          { k: 'Unrealized P&L', v: totalUnrealized },
          { k: 'Net P&L', v: net },
        ].map((c) => (
          <div key={c.k} className="bg-white border border-slate-200 rounded-xl p-3 text-center">
            <div className="text-[11px] font-medium text-slate-500">{c.k}</div>
            <div className={`text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5 ${c.v >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {c.v >= 0 ? '+' : '-'}₹{Math.abs(Math.round(c.v)).toLocaleString('en-IN')}
            </div>
          </div>
        ))}
      </div>
      <ReactEChartsCore
        echarts={echarts}
        option={options}
        style={{ height: '320px', width: '100%' }}
      />
    </div>
  );
};

export default PLChart;
