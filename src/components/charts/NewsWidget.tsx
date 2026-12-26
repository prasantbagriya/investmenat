import React, { memo, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { ExternalLink, RefreshCw, Search, Newspaper, AlertCircle } from 'lucide-react';

interface MarketHeadline {
  title: string;
  description: string;
  source: string;
  url: string;
  publishedAt: string;
  region?: string;
  provider?: string;
}

interface NewsSourceStatus {
  id: string;
  name: string;
  ok: boolean;
  count: number;
  note?: string;
}

interface RegionCacheEntry {
  articles: MarketHeadline[];
  sources: NewsSourceStatus[];
  fetchedAt: number;
}

interface NewsWidgetProps {
  theme?: 'light' | 'dark';
  instrumentKey?: string;
  compact?: boolean;
}

const NEWS_API = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev/api/news';

const REGIONS = [
  { id: 'all', label: 'All', code: 'GL' },
  { id: 'india', label: 'India', code: 'IN' },
  { id: 'us', label: 'USA', code: 'US' },
  { id: 'europe', label: 'UK / Europe', code: 'EU' },
  { id: 'japan', label: 'Japan', code: 'JP' },
  { id: 'china', label: 'China / HK', code: 'CN' },
  { id: 'australia', label: 'Australia', code: 'AU' },
  { id: 'forex', label: 'Forex / Gold', code: 'FX' },
  { id: 'crypto', label: 'Crypto', code: 'CR' },
  { id: 'macro', label: 'Macro / Oil', code: 'MC' },
];

const REGION_CODE: Record<string, string> = Object.fromEntries(REGIONS.map((r) => [r.id, r.code]));
const REGION_LABEL: Record<string, string> = Object.fromEntries(REGIONS.map((r) => [r.id, r.label]));

function safeUrl(raw: string): string {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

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
  const [region, setRegion] = useState('all');
  const [articles, setArticles] = useState<MarketHeadline[]>([]);
  const [sources, setSources] = useState<NewsSourceStatus[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const cacheRef = useRef<Map<string, RegionCacheEntry>>(new Map());
  const activeRegionRef = useRef('all');

  useEffect(() => {
    activeRegionRef.current = region;
  }, [region]);

  const loadNews = useCallback(async (targetRegion: string, force = false) => {
    const cached = cacheRef.current.get(targetRegion);
    if (!force && cached && Date.now() - cached.fetchedAt < 3 * 60 * 1000) {
      setArticles(cached.articles);
      setSources(cached.sources);
      setError(null);
      setIsLoading(false);
      return;
    }

    if (cached) {
      setArticles(cached.articles);
      setSources(cached.sources);
    } else {
      setArticles([]);
      setSources([]);
    }
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(`${NEWS_API}?region=${encodeURIComponent(targetRegion)}&limit=60`, {
        signal: AbortSignal.timeout(10000),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data?.articles) || data.articles.length === 0) {
        if (!cached) {
          throw new Error(data?.error || `No live ${REGION_LABEL[targetRegion] || ''} headlines returned (HTTP ${res.status}).`);
        }
        return;
      }

      const cleanArticles: MarketHeadline[] = data.articles
        .map((x: any) => ({
          title: String(x.title || '').trim(),
          description: String(x.description || '').trim(),
          source: String(x.source || 'Market Feed').trim(),
          url: safeUrl(String(x.url || '')),
          publishedAt: String(x.publishedAt || '').trim(),
          region: String(x.region || targetRegion).trim(),
          provider: String(x.provider || '').trim(),
        }))
        .filter((x: MarketHeadline) => x.title);

      const cleanSources: NewsSourceStatus[] = Array.isArray(data.sources) ? data.sources : [];
      cacheRef.current.set(targetRegion, {
        articles: cleanArticles,
        sources: cleanSources,
        fetchedAt: Date.now(),
      });

      if (activeRegionRef.current === targetRegion) {
        setArticles(cleanArticles);
        setSources(cleanSources);
        setError(null);
      }
    } catch (err: any) {
      if (activeRegionRef.current === targetRegion && !cached) {
        setError(err?.message || 'Unable to load live market news.');
      }
    } finally {
      if (activeRegionRef.current === targetRegion) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    loadNews(region, false);
    const id = setInterval(() => loadNews(activeRegionRef.current, true), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, [region, loadNews]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter((a) => `${a.title} ${a.description} ${a.source}`.toLowerCase().includes(q));
  }, [articles, searchQuery]);

  const liveSources = useMemo(() => sources.filter((s) => s.ok), [sources]);

  return (
    <div className={`w-full flex flex-col bg-white rounded-xl ${compact ? 'p-2' : 'p-2.5 sm:p-4'}`}>
      <div className="pb-2.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Newspaper size={17} className="text-slate-900 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 truncate">
              {REGION_LABEL[region] || 'Global'} Market News
            </h3>
            <span className="shrink-0 text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-medium">
              {filtered.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => loadNews(region, true)}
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
              type="button"
              onClick={() => loadNews(region, true)}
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
        {REGIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRegion(r.id)}
            className={`shrink-0 whitespace-nowrap px-3 py-1.5 sm:py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
              region === r.id
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {!compact && liveSources.length > 0 && (
        <div className="py-1.5 px-0.5 text-[11px] text-slate-500 border-b border-slate-100 truncate">
          Live sources ({liveSources.length}): {liveSources.map((s) => s.name).join(' · ')}
        </div>
      )}

      {isLoading && articles.length === 0 ? (
        <div className="w-full min-h-[240px] flex flex-col items-center justify-center p-6 text-center">
          <RefreshCw className="animate-spin text-slate-900 w-6 h-6 mb-2.5" />
          <p className="text-xs text-slate-700 font-medium">Loading live {REGION_LABEL[region]} news from multiple sources...</p>
        </div>
      ) : error && articles.length === 0 ? (
        <div className="w-full min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
          <AlertCircle size={28} className="text-amber-500 mb-2" />
          <p className="text-sm font-medium text-slate-900">{error}</p>
          <button
            type="button"
            onClick={() => loadNews(region, true)}
            className="mt-3 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-slate-100 mt-1 sm:overflow-y-auto sm:max-h-[65vh]">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-slate-600">
              <Newspaper size={28} className="mb-2 text-slate-400" />
              <p className="text-xs font-medium">No recent {REGION_LABEL[region]} headlines matched this search.</p>
            </div>
          ) : (
            filtered.map((item, idx) => (
              <a
                key={`${item.url || item.title}-${idx}`}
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
                  {region === 'all' && item.region && REGION_CODE[item.region] && (
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                      {REGION_CODE[item.region]}
                    </span>
                  )}
                  <span className="font-semibold text-slate-700">{item.source}</span>
                  {item.publishedAt && <span>· {fmtIst(item.publishedAt)}</span>}
                </div>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export default memo(NewsWidget);
