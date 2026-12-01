import React, { memo, useEffect, useState, useMemo } from 'react';
import { ExternalLink, Clock, RefreshCw, Search, Filter, AlertCircle, Calendar, Newspaper } from 'lucide-react';
import { fetchForexFactoryCalendar, ForexFactoryEvent, getImpactDetails, getCountryFlag, formatEventTime } from '../../services/forexFactoryService';

interface NewsWidgetProps {
  theme?: 'light' | 'dark';
  instrumentKey?: string;
  compact?: boolean;
}

const NewsWidget = ({ theme = 'light', compact = false }: NewsWidgetProps) => {
  const [events, setEvents] = useState<ForexFactoryEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedImpact, setSelectedImpact] = useState<string>('all'); // 'all', 'high', 'medium', 'low'
  const [selectedCurrency, setSelectedCurrency] = useState<string>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'upcoming'>('all');

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchForexFactoryCalendar();
      if (!data || data.length === 0) {
        setError('No economic events currently available.');
      } else {
        setEvents(data);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch Forex Factory calendar');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // Auto refresh every 5 minutes
    const interval = setInterval(loadData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const currencies = useMemo(() => {
    const set = new Set<string>();
    events.forEach(e => {
      if (e.country) set.add(e.country.toUpperCase());
    });
    return Array.from(set).sort();
  }, [events]);

  const filteredEvents = useMemo(() => {
    return events.filter(e => {
      // Impact filter
      if (selectedImpact !== 'all') {
        const norm = (e.impact || '').toLowerCase();
        if (selectedImpact === 'high' && !norm.includes('high')) return false;
        if (selectedImpact === 'medium' && (!norm.includes('med') && !norm.includes('high'))) return false;
        if (selectedImpact === 'low' && !norm.includes('low')) return false;
      }

      // Currency filter
      if (selectedCurrency !== 'all' && e.country.toUpperCase() !== selectedCurrency.toUpperCase()) {
        return false;
      }

      // Time filter
      if (timeFilter !== 'all') {
        const { isToday, isPast } = formatEventTime(e.date);
        if (timeFilter === 'today' && !isToday) return false;
        if (timeFilter === 'upcoming' && isPast) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const titleMatch = (e.title || '').toLowerCase().includes(q);
        const countryMatch = (e.country || '').toLowerCase().includes(q);
        if (!titleMatch && !countryMatch) return false;
      }

      return true;
    });
  }, [events, selectedImpact, selectedCurrency, timeFilter, searchQuery]);

  if (isLoading && events.length === 0) {
    return (
      <div className="w-full h-full min-h-[350px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <RefreshCw className="animate-spin text-slate-700 w-7 h-7 mb-3" />
        <p className="text-xs text-slate-700 font-medium">Loading Economic Calendar & News...</p>
      </div>
    );
  }

  if (error && events.length === 0) {
    return (
      <div className="w-full h-full min-h-[250px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <AlertCircle size={32} className="text-amber-500 mb-2" />
        <p className="text-sm font-medium text-slate-700">{error}</p>
        <button
          onClick={loadData}
          className="mt-3 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className={`w-full h-full flex flex-col bg-white ${compact ? 'p-2' : 'p-4'}`}>
      {/* Header & Controls */}
      <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Newspaper size={18} className="text-slate-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            Economic Calendar & News
          </h3>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
            {filteredEvents.length} events
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Search box */}
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-600" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search event/currency..."
              className="pl-8 pr-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 w-36 sm:w-48"
            />
          </div>

          {/* Impact Filter */}
          <select
            value={selectedImpact}
            onChange={(e) => setSelectedImpact(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-slate-50 focus:bg-white focus:outline-none text-slate-700 font-medium"
          >
            <option value="all">All Impact</option>
            <option value="high">High Impact</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          {/* Currency Filter */}
          {currencies.length > 0 && (
            <select
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1 bg-slate-50 focus:bg-white focus:outline-none text-slate-700 font-medium"
            >
              <option value="all">All Currencies</option>
              {currencies.map(c => (
                <option key={c} value={c}>{getCountryFlag(c)} {c}</option>
              ))}
            </select>
          )}

          {/* Refresh button */}
          <button
            onClick={loadData}
            disabled={isLoading}
            className="p-1 hover:bg-slate-100 rounded-lg text-slate-700 hover:text-slate-700 transition-colors"
            title="Refresh"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Events List */}
      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 mt-2">
        {filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-slate-600">
            <Calendar size={28} className="mb-2 text-slate-700" />
            <p className="text-xs font-medium">No matching events found</p>
          </div>
        ) : (
          filteredEvents.map((event, idx) => {
            const impact = getImpactDetails(event.impact);
            const { dateLabel, timeLabel, isToday } = formatEventTime(event.date);
            const flag = getCountryFlag(event.country);

            return (
              <div
                key={idx}
                className="py-2.5 px-2 hover:bg-slate-50/80 rounded-lg transition-colors flex items-center justify-between gap-3 text-xs"
              >
                {/* Left: Flag, Currency, Time, Title */}
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="text-base shrink-0" title={event.country}>{flag}</span>
                  <span className="font-mono font-semibold text-slate-700 shrink-0 w-8">
                    {event.country}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-800 truncate" title={event.title}>
                      {event.title}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-600 mt-0.5">
                      <span className={isToday ? 'text-emerald-600 font-semibold' : ''}>
                        {dateLabel} {timeLabel}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Forecast / Previous / Actual & Impact Badge */}
                <div className="flex items-center gap-2.5 shrink-0">
                  {(event.actual || event.forecast || event.previous) && !compact && (
                    <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600">
                      {event.actual && (
                        <span className="font-semibold text-slate-900" title="Actual">
                          Act: {event.actual}
                        </span>
                      )}
                      {event.forecast && (
                        <span className="text-slate-700" title="Forecast">
                          F: {event.forecast}
                        </span>
                      )}
                      {event.previous && (
                        <span className="text-slate-600" title="Previous">
                          P: {event.previous}
                        </span>
                      )}
                    </div>
                  )}

                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border flex items-center gap-1 ${impact.badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${impact.dotClass}`} />
                    <span>{impact.label}</span>
                  </span>

                  {event.url && (
                    <a
                      href={event.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-slate-600 hover:text-slate-600 p-1"
                      title="View Details"
                    >
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default memo(NewsWidget);
