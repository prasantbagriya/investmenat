import React, { memo, useEffect, useState, useMemo } from 'react';
import { ExternalLink, RefreshCw, Search, AlertCircle, Calendar, Bell } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  fetchForexFactoryCalendar,
  ForexFactoryEvent,
  getImpactDetails,
  getCountryFlag,
  formatEventTime,
} from '../../services/forexFactoryService';

const EconomicCalendarWidget = ({ theme = 'light' }: { theme?: 'light' | 'dark' }) => {
  const [events, setEvents] = useState<ForexFactoryEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedImpact, setSelectedImpact] = useState<string>('all');
  const [selectedCurrency, setSelectedCurrency] = useState<string>('all');
  const [timeFilter, setTimeFilter] = useState<'all' | 'today' | 'upcoming'>('all');

  const loadData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchForexFactoryCalendar();
      if (!data || data.length === 0) {
        // Direct BiQuote fallback if proxy temporarily unreachable
        const bqRes = await fetch('https://biquote.io/api/calendar/upcoming?limit=40');
        if (bqRes.ok) {
          const arr = await bqRes.json();
          if (Array.isArray(arr) && arr.length > 0) {
            setEvents(
              arr.map((e: any) => ({
                title: e.name || e.title || 'Economic Event',
                country: String(e.currency || e.countryCode || 'GLB').toUpperCase(),
                date: e.time || e.date || new Date().toISOString(),
                impact: String(e.importance || e.impact || 'Low'),
                forecast: e.forecast ?? e.consensus ?? '',
                previous: e.previous ?? '',
                actual: e.actual ?? '',
              }))
            );
            return;
          }
        }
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
    const id = setInterval(loadData, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const enableAlerts = async () => {
    if (typeof Notification === 'undefined') {
      toast.success('In-app Red Folder alerts active!');
      return;
    }
    const p = await Notification.requestPermission();
    if (p === 'granted') {
      toast.success('Red Folder alerts enabled!');
    } else {
      toast('In-app toast alerts remain active.', { icon: 'ℹ️' });
    }
  };

  const currencies = useMemo(() => {
    const s = new Set<string>();
    events.forEach((e) => {
      if (e.country) s.add(e.country.toUpperCase());
    });
    return Array.from(s).sort();
  }, [events]);

  const highCount = useMemo(
    () => events.filter((e) => (e.impact || '').toLowerCase().includes('high')).length,
    [events]
  );

  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      if (selectedImpact !== 'all') {
        const norm = (e.impact || '').toLowerCase();
        if (selectedImpact === 'high' && !norm.includes('high')) return false;
        if (selectedImpact === 'medium' && !norm.includes('med')) return false;
        if (selectedImpact === 'low' && !norm.includes('low')) return false;
      }
      if (selectedCurrency !== 'all' && (e.country || '').toUpperCase() !== selectedCurrency.toUpperCase()) {
        return false;
      }
      if (timeFilter !== 'all') {
        const { isToday, isPast } = formatEventTime(e.date);
        if (timeFilter === 'today' && !isToday) return false;
        if (timeFilter === 'upcoming' && isPast) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (
          !(e.title || '').toLowerCase().includes(q) &&
          !(e.country || '').toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [events, selectedImpact, selectedCurrency, timeFilter, searchQuery]);

  if (isLoading && events.length === 0) {
    return (
      <div className="w-full h-full min-h-[320px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <RefreshCw className="animate-spin text-slate-900 w-7 h-7 mb-3" />
        <p className="text-xs text-slate-900 font-medium">Loading live Forex Factory calendar...</p>
      </div>
    );
  }

  if (error && events.length === 0) {
    return (
      <div className="w-full h-full min-h-[260px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <AlertCircle size={32} className="text-amber-500 mb-2" />
        <p className="text-sm font-medium text-slate-900">{error}</p>
        <button
          onClick={loadData}
          className="mt-3 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium hover:bg-slate-800 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col bg-white p-3 sm:p-4">
      <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Calendar size={18} className="text-slate-900" />
          <h3 className="text-sm font-semibold text-slate-900">Forex Factory Economic Calendar</h3>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-900 font-medium">
            {filteredEvents.length} events
          </span>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
            {highCount} Red Folder
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search event/currency..."
              className="pl-8 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none w-36 sm:w-44"
            />
          </div>
          <select
            value={selectedImpact}
            onChange={(e) => setSelectedImpact(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50 text-slate-900 font-medium"
          >
            <option value="all">All Impact</option>
            <option value="high">Red Folder (High)</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as any)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50 text-slate-900 font-medium"
          >
            <option value="all">This Week</option>
            <option value="today">Today</option>
            <option value="upcoming">Upcoming</option>
          </select>
          {currencies.length > 0 && (
            <select
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-slate-50 text-slate-900 font-medium"
            >
              <option value="all">All Currencies</option>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {getCountryFlag(c)} {c}
                </option>
              ))}
            </select>
          )}
          <button
            onClick={enableAlerts}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-medium hover:bg-rose-700 cursor-pointer"
            title="Enable browser alerts for High-Impact events"
          >
            <Bell size={12} /> Alerts
          </button>
          <button
            onClick={loadData}
            disabled={isLoading}
            className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-900 cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-slate-100 mt-2 max-h-[68vh]">
        {filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-10 text-center text-slate-600">
            <Calendar size={28} className="mb-2 text-slate-400" />
            <p className="text-xs font-medium">No matching events found for the active filters.</p>
          </div>
        ) : (
          filteredEvents.map((event, idx) => {
            const impact = getImpactDetails(event.impact);
            const { dateLabel, timeLabel, isToday, isPast } = formatEventTime(event.date);
            const flag = getCountryFlag(event.country);
            return (
              <div
                key={`${event.country}-${event.title}-${idx}`}
                className={`py-2.5 px-2 hover:bg-slate-50 rounded-lg transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${isPast ? 'opacity-65' : ''}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="text-base shrink-0">{flag}</span>
                  <span className="font-mono font-semibold text-slate-900 shrink-0 w-9">{event.country}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-950 truncate">{event.title}</p>
                    <span className={`text-[11px] ${isToday ? 'text-emerald-600 font-semibold' : 'text-slate-600'}`}>
                      {dateLabel} · {timeLabel}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0 pl-11 sm:pl-0">
                  {(event.actual || event.forecast || event.previous) && (
                    <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-700">
                      {event.actual && <span className="font-bold text-slate-900">Act: {event.actual}</span>}
                      {event.forecast && <span>Fcst: {event.forecast}</span>}
                      {event.previous && <span>Prev: {event.previous}</span>}
                    </div>
                  )}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border flex items-center gap-1 ${impact.badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${impact.dotClass}`} />
                    {impact.label}
                  </span>
                  {event.url && (
                    <a href={event.url} target="_blank" rel="noopener noreferrer" className="text-slate-500 hover:text-slate-900 p-1">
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

export default memo(EconomicCalendarWidget);
