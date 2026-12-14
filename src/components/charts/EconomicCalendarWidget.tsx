import React, { memo } from 'react';
import NewsWidget from './NewsWidget';

const EconomicCalendarWidget = ({ theme = 'light' }: { theme?: 'light' | 'dark' }) => {
  return (
    <div className="w-full h-full relative overflow-hidden bg-white flex flex-col">
      <div className="flex-1 overflow-hidden relative">
        <NewsWidget theme={theme} />
      </div>
    </div>
  );
};

export default memo(EconomicCalendarWidget);
