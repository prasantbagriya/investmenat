import React, { memo, useEffect, useState, useMemo } from 'react';
import { ExternalLink, RefreshCw, Search, Newspaper, AlertCircle } from 'lucide-react';

interface MarketHeadline {
  title: string;
  description: string;
  source: string;
  url: string;
  publishedAt: string;
}

interface NewsWidgetProps {
  theme?: 'light' | 'dark';
  instrumentKey?: string;
  compact?: boolean;
}

const CATS = [
  { id: 'all', label: 'All' },
  { id: 'macro', label: 'Macro / Fed' },
  { id: 'forex', label: 'Forex / Gold' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'india', label: 'India' },
];

const CAT_RX: Record<string, RegExp> = {
  macro: /\b(fed|fomc|inflation|cpi|pce|gdp|nfp|payroll|rate|central bank|treasury|bond|oil|opec|tariff|economy|jobs|recession|ai)\b/i,
  forex: /\b(eur|usd|gbp|jpy|yen|dollar|pound|euro|gold|xau|silver|forex|fx|boj|ecb|boe|currency)\b/i,
  crypto: /\b(bitcoin|btc|ethereum|eth|crypto|solana|xrp|binance|defi|token|blockchain|coin)\b/i,
  india: /\b(india|nifty|sensex|rbi|rupee|inr|mumbai|nse|bse|sebi|reliance|hdfc|infosys|tcs)\b/i,
};

function fmtIst(ts: string) {
  try {
    const ms = Date.parse(ts || '');
    if (!Number.isFinite(ms)) return '';
    return (
      new Date(ms).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }) + ' IST'
    );
  } catch {
    return '';
  }
}

const NewsWidget = ({ compact = false }: NewsWidgetProps) => {
  const [articles, setArticles] = useState<MarketHeadline[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadNews = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('https://biquote.io/api/news/market?limit=45', {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const arr = await res.json();
      if (!Array.isArray(arr) || arr.length === 0) {
        setError('No live market headlines returned right now.');
        setArticles([]);
      } else {
        setArticles(
          arr
            .map((x: any) => ({
              title: String(x.title || x.headline || '').trim(),
              description: String(x.description || x.summary || '').trim(),
              source: String(x.source || x.publisher || 'Market Feed').trim(),
              url: String(x.url || x.link || '').trim(),
              publishedAt: String(x.publishedAt || x.pubDate || x.date || '').trim(),
            }))
            .filter((x) => x.title)
        );
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load live market news.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadNews();
    const id = setInterval(loadNews, 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const filtered = useMemo(() => {
    return articles.filter((a) => {
      const text = `${a.title} ${a.description} ${a.source}`;
      if (category !== 'all' && CAT_RX[category] && !CAT_RX[category].test(text)) return false;
      if (searchQuery.trim() && !text.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      return true;
    });
  }, [articles, category, searchQuery]);

  if (isLoading && articles.length === 0) {
    return (
      <div className="w-full h-full min-h-[280px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <RefreshCw className="animate-spin text-slate-900 w-7 h-7 mb-3" />
        <p className="text-xs text-slate-900 font-medium">Loading live global market news...</p>
      </div>
    );
  }

  if (error && articles.length === 0) {
    return (
      <div className="w-full h-full min-h-[240px] flex flex-col items-center justify-center bg-white p-6 text-center">
        <AlertCircle size={30} className="text-amber-500 mb-2" />
        <p className="text-sm font-medium text-slate-900">{error}</p>
        <button onClick={loadNews} className="mt-3 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium cursor-pointer">
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className={`w-full flex flex-col bg-white rounded-xl ${compact ? 'p-2' : 'p-2.5 sm:p-4'}`}>
      <div className="pb-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Newspaper size={17} className="text-slate-900 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 truncate">Live Market News</h3>
            <span className="shrink-0 text-[11px] font-mono px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
              {filtered.length}
            </span>
          </div>
          <button
            onClick={loadNews}
            disabled={isLoading}
            className="sm:hidden p-1.5 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-900 cursor-pointer shrink-0"
            title="Refresh News"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
        {!compact && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-52">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search headlines..."
                className="w-full pl-8 pr-2.5 py-2 sm:py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              onClick={loadNews}
              disabled={isLoading}
              className="hidden sm:inline-flex p-1.5 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-900 cursor-pointer shrink-0"
              title="Refresh News"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-1.5 overflow-x-auto py-2 border-b border-slate-100 scrollbar-hide -mx-0.5 px-0.5">
        {CATS.map((c) => {
          const cnt = c.id === 'all' ? articles.length : articles.filter((a) => CAT_RX[c.id]?.test(`${a.title} ${a.description} ${a.source}`)).length;
          return (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`shrink-0 whitespace-nowrap px-3 py-1.5 sm:py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                category === c.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {c.label} ({cnt})
            </button>
          );
        })}
      </div>

      <div className="flex-1 divide-y divide-slate-100 mt-1 sm:overflow-y-auto sm:max-h-[68vh]">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-slate-600">
            <Newspaper size={28} className="mb-2 text-slate-400" />
            <p className="text-xs font-medium">No recent headlines matched this filter right now.</p>
          </div>
        ) : (
          filtered.map((item, idx) => (
            <a
              key={`${item.title}-${idx}`}
              href={item.url || '#'}
              target={item.url ? '_blank' : undefined}
              rel="noopener noreferrer"
              className="block py-3 px-1 sm:px-2 hover:bg-slate-50 rounded-lg transition-colors group"
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-[13px] sm:text-sm font-semibold text-slate-950 group-hover:text-blue-700 leading-snug break-words">
                  {item.title}
                </h4>
                {item.url && <ExternalLink size={13} className="shrink-0 mt-1 text-slate-400 group-hover:text-blue-600" />}
              </div>
              {item.description && !compact && (
                <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed break-words">{item.description}</p>
              )}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1.5 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">{item.source}</span>
                {item.publishedAt && <span>· {fmtIst(item.publishedAt)}</span>}
              </div>
            </a>
          ))
        )}
      </div>
    </div>
  );
};

export default memo(NewsWidget);
