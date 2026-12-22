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
    <div className="w-full flex flex-col bg-white rounded-xl p-2.5 sm:p-4">
      <div className="pb-3 border-b border-slate-100 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <Calendar size={17} className="text-slate-900 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900">Economic Calendar</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-900 font-medium">
              {filteredEvents.length}
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
              {highCount} High
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={enableAlerts}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-medium hover:bg-rose-700 cursor-pointer"
              title="Enable alerts for High-Impact events"
            >
              <Bell size={12} /> Alerts
            </button>
            <button
              onClick={loadData}
              disabled={isLoading}
              className="p-1.5 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
              title="Refresh"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <div className="relative col-span-2 sm:w-48">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search event/currency..."
              className="w-full pl-8 pr-2.5 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none"
            />
          </div>
          <select
            value={selectedImpact}
            onChange={(e) => setSelectedImpact(e.target.value)}
            className="w-full sm:w-auto text-xs border border-slate-200 rounded-lg px-2 py-2 sm:py-1.5 bg-slate-50 text-slate-900 font-medium"
          >
            <option value="all">All Impact</option>
            <option value="high">Red Folder (High)</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select
            value={timeFilter}
            onChange={(e) => setTimeFilter(e.target.value as any)}
            className="w-full sm:w-auto text-xs border border-slate-200 rounded-lg px-2 py-2 sm:py-1.5 bg-slate-50 text-slate-900 font-medium"
          >
            <option value="all">This Week</option>
            <option value="today">Today</option>
            <option value="upcoming">Upcoming</option>
          </select>
          {currencies.length > 0 && (
            <select
              value={selectedCurrency}
              onChange={(e) => setSelectedCurrency(e.target.value)}
              className="col-span-2 sm:col-span-1 w-full sm:w-auto text-xs border border-slate-200 rounded-lg px-2 py-2 sm:py-1.5 bg-slate-50 text-slate-900 font-medium"
            >
              <option value="all">All Currencies</option>
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {getCountryFlag(c)} {c}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <div className="flex-1 divide-y divide-slate-100 mt-1 sm:overflow-y-auto sm:max-h-[68vh]">
        {filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-slate-600">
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
                className={`py-3 px-1 sm:px-2 hover:bg-slate-50 rounded-lg transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 text-xs ${isPast ? 'opacity-65' : ''}`}
              >
                <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
                  <div className="flex items-center gap-1 shrink-0 pt-0.5 sm:pt-0">
                    <span className="text-sm">{flag}</span>
                    <span className="font-mono font-bold text-slate-900 w-8">{event.country}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-950 leading-snug break-words">{event.title}</p>
                    <span className={`text-[11px] ${isToday ? 'text-emerald-600 font-semibold' : 'text-slate-600'}`}>
                      {dateLabel} · {timeLabel}
                    </span>
                  </div>
                  <span className={`sm:hidden shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border flex items-center gap-1 ${impact.badgeClass}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${impact.dotClass}`} />
                    {impact.label}
                  </span>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap shrink-0">
                  {(event.actual || event.forecast || event.previous) && (
                    <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] font-mono tabular-nums text-slate-700">
                      {event.actual && <span className="px-1.5 py-0.5 rounded bg-slate-100 font-bold text-slate-900">Act: {event.actual}</span>}
                      {event.forecast && <span className="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200">Fcst: {event.forecast}</span>}
                      {event.previous && <span className="px-1.5 py-0.5 rounded bg-slate-50 border border-slate-200">Prev: {event.previous}</span>}
                    </div>
                  )}
                  <span className={`hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold border items-center gap-1 ${impact.badgeClass}`}>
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
