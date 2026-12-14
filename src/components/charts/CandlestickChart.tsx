import React, { useMemo } from 'react';
import MwsChartTerminal from './MwsChartTerminal';
import { rawArrayToMwsBars } from '../../chart-engine/dataAdapter';

interface CandlestickChartProps {
  data: any[]; // Array of [timestamp, open, high, low, close, volume, oi]
  instrumentName?: string;
  theme?: 'dark' | 'light';
}

const CandlestickChart: React.FC<CandlestickChartProps> = ({
  data,
  instrumentName = 'Instrument',
  theme = 'dark',
}) => {
  const bars = useMemo(() => rawArrayToMwsBars(data), [data]);

  if (!data || data.length === 0) {
    return (
      <div className="p-4 text-center text-slate-900 font-medium">
        No historical data available
      </div>
    );
  }

  return (
    <div className="w-full h-96 relative rounded-xl overflow-hidden">
      <MwsChartTerminal
        symbol={instrumentName}
        theme={theme}
        externalBars={bars}
        compact
        hideToolbar
      />
    </div>
  );
};

export default CandlestickChart;
