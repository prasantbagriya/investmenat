import React, { memo } from 'react';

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

const AdvancedChartWidget = ({
  symbol = 'NSE:99926000',
  theme = 'dark',
}: AdvancedChartWidgetProps) => {
  const src = `/mws-charts/index.html?symbol=${encodeURIComponent(symbol)}&theme=${encodeURIComponent(theme)}`;

  return (
    <div className="w-full h-full overflow-hidden relative bg-[#0f0f0f]">
      <iframe
        src={src}
        title="MWS Charts"
        className="w-full h-full border-0 block"
        allow="fullscreen"
      />
    </div>
  );
};

export default memo(AdvancedChartWidget);
