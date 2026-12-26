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
  hideHeader?: boolean;
  externalSearch?: string;
  refreshSeq?: number;
  onMetaChange?: (meta: { regionLabel: string; count: number; loading: boolean }) => void;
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

function regionFromInstrument(key = ''): string {
  const k = String(key || '').toUpperCase();
  if (k.startsWith('BINANCE:')) return 'crypto';
  if (k.startsWith('MT5:') || k.startsWith('FX:') || k.startsWith('OANDA:')) return 'forex';
  if (k.startsWith('US:') || k.startsWith('NASDAQ:') || k.startsWith('NYSE:')) return 'us';
  if (k.startsWith('NSE') || k.startsWith('BSE')) return 'india';
  return 'all';
}

const NewsWidget = ({ instrumentKey = '', compact = false, hideHeader = false, externalSearch, refreshSeq = 0, onMetaChange }: NewsWidgetProps) => {
  const [region, setRegion] = useState(() => regionFromInstrument(instrumentKey));
  useEffect(() => {
    const next = regionFromInstrument(instrumentKey);
    if (next !== 'all') setRegion(next);
  }, [instrumentKey]);
  const [articles, setArticles] = useState<MarketHeadline[]>([]);
  const [sources, setSources] = useState<NewsSourceStatus[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const cacheRef = useRef<Map<string, RegionCacheEntry>>(new Map());
  const activeRegionRef = useRef('all');
  const lastRefreshSeqRef = useRef(0);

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

  useEffect(() => {
    if (refreshSeq > 0 && refreshSeq !== lastRefreshSeqRef.current) {
      lastRefreshSeqRef.current = refreshSeq;
      loadNews(activeRegionRef.current, true);
    }
  }, [refreshSeq, loadNews]);

  const effectiveSearch = externalSearch !== undefined ? externalSearch : searchQuery;
  const filtered = useMemo(() => {
    const q = effectiveSearch.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter((a) => `${a.title} ${a.description} ${a.source}`.toLowerCase().includes(q));
  }, [articles, effectiveSearch]);

  useEffect(() => {
    onMetaChange?.({
      regionLabel: REGION_LABEL[region] || 'All',
      count: filtered.length,
      loading: isLoading,
    });
  }, [region, filtered.length, isLoading, onMetaChange]);

  const liveSources = useMemo(() => sources.filter((s) => s.ok), [sources]);

  return (
    <div
      className={`w-full flex flex-col bg-white text-[#131722] ${compact ? 'p-2' : 'px-3 pb-3 pt-0 sm:px-4'}`}
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}
    >
      {!hideHeader && (
        <div className="py-2 border-b border-[#e0e3eb] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Newspaper size={15} className="text-[#131722] shrink-0" />
              <h3 className="text-[13px] font-semibold text-[#131722] truncate">
                {REGION_LABEL[region] || 'Global'} Market News
              </h3>
              <span className="shrink-0 text-[11px] tabular-nums px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#6a6d78] font-medium">
                {filtered.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => loadNews(region, true)}
              disabled={isLoading}
              className="sm:hidden p-1.5 hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer shrink-0"
              title="Refresh News"
            >
              <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
            </button>
          </div>
          {!compact && (
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-52">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6a6d78]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search headlines..."
                  className="w-full pl-8 pr-2.5 py-1.5 text-[12.5px] border border-[#e0e3eb] rounded-[6px] bg-white text-[#131722] placeholder-[#6a6d78] focus:border-[#2962ff] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => loadNews(region, true)}
                disabled={isLoading}
                className="hidden sm:inline-flex p-1.5 hover:bg-[#f0f3fa] border border-[#e0e3eb] rounded-[6px] text-[#131722] cursor-pointer shrink-0"
                title="Refresh News"
              >
                <RefreshCw size={13} className={isLoading ? 'animate-spin' : ''} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* TradingView Flat Underline Region Tabs */}
      <div className="flex gap-0 overflow-x-auto border-b border-[#e0e3eb] scrollbar-hide">
        {REGIONS.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => setRegion(r.id)}
            className={`shrink-0 whitespace-nowrap h-9 px-2.5 sm:px-3 text-[12.5px] sm:text-[13px] -mb-px border-b-2 transition-colors cursor-pointer ${
              region === r.id
                ? 'border-[#131722] text-[#131722] font-semibold'
                : 'border-transparent text-[#6a6d78] hover:text-[#131722]'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      {!compact && liveSources.length > 0 && (
        <div className="py-1.5 text-[11px] text-[#6a6d78] border-b border-[#e0e3eb] truncate">
          Live sources ({liveSources.length}): {liveSources.map((s) => s.name).join(' · ')}
        </div>
      )}

      {isLoading && articles.length === 0 ? (
        <div className="w-full min-h-[240px] flex flex-col items-center justify-center p-6 text-center">
          <RefreshCw className="animate-spin text-[#2962ff] w-5 h-5 mb-2.5" />
          <p className="text-[12.5px] text-[#6a6d78]">Loading live {REGION_LABEL[region]} news...</p>
        </div>
      ) : error && articles.length === 0 ? (
        <div className="w-full min-h-[220px] flex flex-col items-center justify-center p-6 text-center">
          <AlertCircle size={26} className="text-[#f59e0b] mb-2" />
          <p className="text-[13px] font-medium text-[#131722]">{error}</p>
          <button
            type="button"
            onClick={() => loadNews(region, true)}
            className="mt-3 px-3 py-1.5 bg-[#2962ff] hover:bg-[#1e53e5] text-white rounded-[6px] text-[12.5px] font-medium cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-[#e0e3eb] sm:overflow-y-auto sm:max-h-[70vh]">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-[#6a6d78]">
              <Newspaper size={24} className="mb-2 text-[#6a6d78]" />
              <p className="text-[12.5px]">No recent {REGION_LABEL[region]} headlines matched this search.</p>
            </div>
          ) : (
            filtered.map((item, idx) => (
              <a
                key={`${item.url || item.title}-${idx}`}
                href={item.url || '#'}
                target={item.url ? '_blank' : undefined}
                rel="noopener noreferrer"
                className="block py-2.5 px-1 sm:px-2 hover:bg-[#f0f3fa]/70 transition-colors group"
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-[13px] font-medium text-[#131722] group-hover:text-[#2962ff] leading-snug break-words">
                    {item.title}
                  </h4>
                  {item.url && <ExternalLink size={12} className="shrink-0 mt-1 text-[#6a6d78] group-hover:text-[#2962ff]" />}
                </div>
                {item.description && !compact && (
                  <p className="text-[12px] text-[#6a6d78] mt-1 line-clamp-2 leading-relaxed break-words">{item.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-[#6a6d78] tabular-nums">
                  {region === 'all' && item.region && REGION_CODE[item.region] && (
                    <span className="px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[#131722] text-[10px] font-medium">
                      {REGION_CODE[item.region]}
                    </span>
                  )}
                  <span className="font-medium text-[#131722]">{item.source}</span>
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
