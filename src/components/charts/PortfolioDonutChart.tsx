import React, { useMemo } from 'react';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { PieChart } from 'echarts/charts';
import { TooltipComponent, LegendComponent, GraphicComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([PieChart, TooltipComponent, LegendComponent, GraphicComponent, CanvasRenderer]);

interface PortfolioDonutChartProps {
  holdings: { name: string; currentValue: number; type?: string }[];
  theme?: 'dark' | 'light';
}

const COLORS = [
  '#6366f1', '#10b981', '#f59e0b', '#ef4444', '#3b82f6',
  '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#84cc16'
];

const PortfolioDonutChart: React.FC<PortfolioDonutChartProps> = ({ holdings, theme = 'light' }) => {
  const options = useMemo(() => {
    // Group by type (Equity, MF, ETF, etc.)
    const groups: Record<string, number> = {};
    holdings.forEach(h => {
      const key = h.type || 'Equity';
      groups[key] = (groups[key] || 0) + (h.currentValue || 0);
    });

    const data = Object.entries(groups).map(([name, value], i) => ({
      name,
      value: parseFloat(value.toFixed(2)),
      itemStyle: { color: COLORS[i % COLORS.length] }
    }));

    const total = data.reduce((sum, d) => sum + d.value, 0);
    const textColor = theme === 'dark' ? '#e2e8f0' : '#1e293b';
    const subTextColor = theme === 'dark' ? '#94a3b8' : '#64748b';

    return {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
          const val = Number(params.value) || 0;
          const pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
          return `<b>${esc(params.name)}</b><br/>₹${val.toLocaleString('en-IN')}<br/><b>${pct}%</b>`;
        }
      },
      legend: {
        orient: 'horizontal',
        bottom: 4,
        left: 'center',
        textStyle: { color: subTextColor, fontSize: 11, fontWeight: 'bold' },
        itemWidth: 10,
        itemHeight: 10
      },
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: '36%',
          style: {
            text: total >= 100000 ? `₹${(total / 100000).toFixed(2)}L` : `₹${Math.round(total).toLocaleString('en-IN')}`,
            textAlign: 'center',
            fill: textColor,
            fontSize: 17,
            fontWeight: 'bold'
          }
        },
        {
          type: 'text',
          left: 'center',
          top: '46%',
          style: {
            text: 'Portfolio Value',
            textAlign: 'center',
            fill: subTextColor,
            fontSize: 11
          }
        }
      ],
      series: [
        {
          name: 'Portfolio',
          type: 'pie',
          radius: ['48%', '70%'],
          center: ['50%', '41%'],
          avoidLabelOverlap: false,
          itemStyle: { borderRadius: 6, borderColor: theme === 'dark' ? '#1e293b' : '#f8fafc', borderWidth: 2 },
          label: { show: false },
          emphasis: {
            label: { show: true, fontSize: 12, fontWeight: 'bold', color: textColor },
            itemStyle: { shadowBlur: 10, shadowOffsetX: 0, shadowColor: 'rgba(0,0,0,0.3)' }
          },
          data
        }
      ]
    };
  }, [holdings, theme]);

  if (!holdings || holdings.length === 0) {
    return <div className="flex items-center justify-center h-64 text-slate-900 text-sm">No portfolio data</div>;
  }

  return (
    <div className="w-full space-y-3 p-2">
      <ReactEChartsCore
        echarts={echarts}
        option={options}
        style={{ height: '300px', width: '100%' }}
      />
      <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
            <tr>
              <th className="text-left px-3 py-2 font-semibold">Holding</th>
              <th className="text-left px-3 py-2 font-semibold">Category</th>
              <th className="text-right px-3 py-2 font-semibold">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {holdings.map((h, i) => (
              <tr key={i} className="hover:bg-slate-50">
                <td className="px-3 py-2 font-semibold text-slate-900">{h.name}</td>
                <td className="px-3 py-2 text-slate-600">{h.type || 'Equity'}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900">₹{Math.round(h.currentValue || 0).toLocaleString('en-IN')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PortfolioDonutChart;
