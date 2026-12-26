// Multi-country, multi-source live market news aggregator for investmant-market-proxy.
// Combines Upstox News API (India, via server UPSTOX_ANALYTICS_TOKEN when permitted),
// Yahoo Finance News, BiQuote Market News, and verified 3rd-party RSS feeds
// (Economic Times Markets/Economy, LiveMint, Business Standard, CNBC US/Europe/Asia,
// MarketWatch, BBC Business, SCMP Business, ABC Australia, FXStreet, CoinTelegraph, Decrypt).
// Edge-cached 10 minutes fresh + 6h stale fallback so rate limits never break the UI.

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

export const ALLOWED_NEWS_REGIONS = new Set([
  'all', 'india', 'us', 'europe', 'japan', 'china', 'australia', 'forex', 'crypto', 'macro',
]);

const INDIA_UPSTOX_KEYS = [
  'NSE_EQ|INE002A01018', // RELIANCE
  'NSE_EQ|INE040A01034', // HDFCBANK
  'NSE_EQ|INE467B01029', // TCS
  'NSE_EQ|INE009A01021', // INFY
  'NSE_EQ|INE090A01021', // ICICIBANK
  'NSE_EQ|INE062A01020', // SBIN
  'NSE_EQ|INE075A01022', // WIPRO
  'NSE_EQ|INE397D01024', // BHARTIARTL
  'NSE_EQ|INE018A01030', // LT
  'NSE_EQ|INE154A01025', // ITC
  'NSE_EQ|INE423A01024', // ADANIENT
  'NSE_EQ|INE296A01024', // BAJFINANCE
].join(',');

const CRYPTO_RX = /\b(bitcoin|btc|ethereum|eth|crypto|solana|sol|xrp|binance|defi|token|blockchain|coin|stablecoin|web3|altcoin)\b/i;
const MACRO_RX = /\b(fed|fomc|inflation|cpi|pce|gdp|nfp|payroll|rate|central bank|treasury|bond|oil|opec|tariff|economy|jobs|recession|rbi|ecb|boj|boe|pboc|rba|yield)\b/i;
const FX_RX = /\b(eur|usd|gbp|jpy|yen|dollar|pound|euro|gold|xau|silver|xag|forex|fx|boj|ecb|boe|currency|rupee|inr|aud)\b/i;

function jsonResp(data, status = 200, cacheSeconds = 0, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
      ...extraHeaders,
    },
  });
}

export function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

export function decodeHtmlEntities(input) {
  return String(input || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#039;/gi, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;|&mdash;/gi, '-');
}

function stripTags(raw) {
  const decoded = decodeHtmlEntities(raw);
  return decoded.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
}

function extractTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = re.exec(block);
  return m ? m[1] : '';
}

function extractAtomLink(block) {
  const m = /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  return m ? m[1] : extractTag(block, 'link');
}

function toIsoDate(raw) {
  const s = stripTags(raw);
  if (!s) return '';
  const num = Number(s);
  if (Number.isFinite(num) && num > 1e12) return new Date(num).toISOString();
  if (Number.isFinite(num) && num > 1e9 && num < 1e11) return new Date(num * 1000).toISOString();
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

export function parseRssXml(xml, { source, provider, region, maxItems = 20 }) {
  const text = String(xml || '');
  const itemMatches = text.match(/<item\b[\s\S]*?<\/item>/gi) || text.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
  const out = [];
  for (const rawBlock of itemMatches) {
    if (out.length >= maxItems) break;
    const rawTitle = extractTag(rawBlock, 'title');
    let title = stripTags(rawTitle);
    if (!title) continue;

    const rawSource = stripTags(extractTag(rawBlock, 'source'));
    let itemSource = rawSource || source;
    if (rawSource && title.endsWith(` - ${rawSource}`)) {
      title = title.slice(0, -(` - ${rawSource}`.length)).trim();
    }

    const url = sanitizeHttpUrl(stripTags(extractAtomLink(rawBlock)));
    const descRaw = extractTag(rawBlock, 'description') || extractTag(rawBlock, 'summary') || extractTag(rawBlock, 'content:encoded');
    let description = stripTags(descRaw);
    // Google News descriptions often just repeat the title + publisher; drop redundant text.
    if (provider.startsWith('gnews_') && description.length < title.length + 25) {
      description = '';
    }
    if (description.length > 260) description = `${description.slice(0, 257).trim()}...`;

    const publishedAt = toIsoDate(
      extractTag(rawBlock, 'pubDate') || extractTag(rawBlock, 'published') || extractTag(rawBlock, 'updated') || extractTag(rawBlock, 'dc:date'),
    );

    out.push({ title, description, source: itemSource, url, publishedAt, region, provider });
  }
  return out;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

async function fetchRss(id, name, rssUrl, region, maxItems = 18) {
  const res = await fetch(rssUrl, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const articles = parseRssXml(xml, { source: name, provider: id, region, maxItems });
  return { id, name, ok: articles.length > 0, count: articles.length, articles };
}

async function fetchBiQuote(limit = 35, filterRx = null, region = 'forex') {
  const res = await fetch(`https://biquote.io/api/news/market?limit=${limit}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const arr = await res.json();
  if (!Array.isArray(arr)) return { id: 'biquote', name: 'BiQuote', ok: false, count: 0, articles: [] };
  const mapped = arr
    .map((x) => ({
      title: stripTags(x.title || x.headline || ''),
      description: stripTags(x.description || x.summary || '').slice(0, 260),
      source: stripTags(x.source || x.publisher || 'BiQuote') || 'BiQuote',
      url: sanitizeHttpUrl(x.url || x.link || ''),
      publishedAt: toIsoDate(x.publishedAt || x.pubDate || x.date || ''),
      region,
      provider: 'biquote',
    }))
    .filter((x) => x.title && (!filterRx || filterRx.test(`${x.title} ${x.description} ${x.source}`)));
  return { id: 'biquote', name: 'BiQuote', ok: mapped.length > 0, count: mapped.length, articles: mapped };
}

async function fetchYahooSearchNews(query, region, maxItems = 10) {
  const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&newsCount=${maxItems}&quotesCount=0`;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data?.news) ? data.news : [];
  const articles = list
    .map((x) => ({
      title: stripTags(x.title || ''),
      description: stripTags(x.summary || '').slice(0, 260),
      source: stripTags(x.publisher || 'Yahoo Finance') || 'Yahoo Finance',
      url: sanitizeHttpUrl(x.link || ''),
      publishedAt: toIsoDate(x.providerPublishTime || ''),
      region,
      provider: 'yahoo',
    }))
    .filter((x) => x.title);
  return { id: `yahoo_${query}`, name: 'Yahoo Finance', ok: articles.length > 0, count: articles.length, articles };
}

async function fetchUpstoxMarketNews(env, instrumentKeys = INDIA_UPSTOX_KEYS) {
  const token = String(env?.UPSTOX_ANALYTICS_TOKEN || '').trim();
  if (!token) {
    return { id: 'upstox', name: 'Upstox News', ok: false, count: 0, note: 'UPSTOX_ANALYTICS_TOKEN not set', articles: [] };
  }
  const url = `https://api.upstox.com/v2/news?category=instrument_keys&instrument_keys=${encodeURIComponent(instrumentKeys)}&page_number=1&page_size=25`;
  const res = await fetch(url, {
    headers: {
      'Api-Version': '2.0',
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
    signal: AbortSignal.timeout(6500),
  });
  if (!res.ok) {
    return { id: 'upstox', name: 'Upstox News', ok: false, count: 0, note: `HTTP ${res.status}`, articles: [] };
  }
  const json = await res.json().catch(() => null);
  const byKey = json?.data && typeof json.data === 'object' ? json.data : {};
  const articles = [];
  for (const list of Object.values(byKey)) {
    if (!Array.isArray(list)) continue;
    for (const x of list) {
      const title = stripTags(x.heading || x.title || '');
      if (!title) continue;
      articles.push({
        title,
        description: stripTags(x.summary || x.description || '').slice(0, 260),
        source: 'Upstox News',
        url: sanitizeHttpUrl(x.article_link || x.url || ''),
        publishedAt: toIsoDate(x.published_time || x.publishedAt || ''),
        region: 'india',
        provider: 'upstox',
      });
    }
  }
  return { id: 'upstox', name: 'Upstox News', ok: articles.length > 0, count: articles.length, articles };
}

function normalizeTitleKey(title) {
  return String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90);
}

export function mergeAndDedupeNews(results, limit = 60) {
  const seen = new Map();
  const sources = [];
  for (const r of results) {
    if (r.status === 'fulfilled' && r.value) {
      const v = r.value;
      sources.push({ id: v.id, name: v.name, ok: Boolean(v.ok), count: v.count || 0, ...(v.note ? { note: v.note } : {}) });
      for (const item of v.articles || []) {
        const key = normalizeTitleKey(item.title);
        if (!key) continue;
        const prev = seen.get(key);
        if (!prev || (!prev.description && item.description) || (!prev.url && item.url) || (!prev.publishedAt && item.publishedAt)) {
          seen.set(key, item);
        }
      }
    } else {
      const msg = r.reason?.message || 'Unavailable';
      sources.push({ id: 'source', name: 'Feed', ok: false, count: 0, note: msg });
    }
  }
  const articles = [...seen.values()].sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });
  return { articles: articles.slice(0, limit), sources };
}

function buildSourceTasks(region, env) {
  switch (region) {
    case 'india':
      return [
        fetchUpstoxMarketNews(env),
        fetchRss('et_markets', 'Economic Times', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', 'india', 20),
        fetchRss('et_economy', 'ET Economy', 'https://economictimes.indiatimes.com/news/economy/rssfeeds/1373380680.cms', 'india', 14),
        fetchRss('livemint', 'LiveMint', 'https://www.livemint.com/rss/markets', 'india', 18),
        fetchRss('bs_markets', 'Business Standard', 'https://www.business-standard.com/rss/markets-106.rss', 'india', 14),
      ];
    case 'us':
      return [
        fetchRss('cnbc_us', 'CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html', 'us', 20),
        fetchRss('mw_pulse', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse', 'us', 16),
        fetchYahooSearchNews('SPY', 'us', 12),
        fetchYahooSearchNews('AAPL', 'us', 8),
      ];
    case 'europe':
      return [
        fetchRss('bbc_biz', 'BBC Business', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'europe', 18),
        fetchRss('cnbc_eu', 'CNBC Europe', 'https://www.cnbc.com/id/19794221/device/rss/rss.html', 'europe', 16),
        fetchYahooSearchNews('^FTSE', 'europe', 10),
        fetchYahooSearchNews('^GDAXI', 'europe', 8),
      ];
    case 'japan':
      return [
        fetchYahooSearchNews('^N225', 'japan', 14),
        fetchYahooSearchNews('USDJPY=X', 'japan', 12),
        fetchRss('cnbc_asia', 'CNBC Asia', 'https://www.cnbc.com/id/19832390/device/rss/rss.html', 'japan', 14),
      ];
    case 'china':
      return [
        fetchRss('scmp_biz', 'SCMP Business', 'https://www.scmp.com/rss/92/feed', 'china', 20),
        fetchYahooSearchNews('^HSI', 'china', 14),
        fetchRss('cnbc_asia', 'CNBC Asia', 'https://www.cnbc.com/id/19832390/device/rss/rss.html', 'china', 12),
      ];
    case 'australia':
      return [
        fetchRss('abc_au', 'ABC Business AU', 'https://www.abc.net.au/news/feed/51892/rss.xml', 'australia', 20),
        fetchYahooSearchNews('^AXJO', 'australia', 14),
      ];
    case 'forex':
      return [
        fetchRss('fxstreet', 'FXStreet', 'https://www.fxstreet.com/rss/news', 'forex', 20),
        fetchYahooSearchNews('EURUSD=X', 'forex', 10),
        fetchYahooSearchNews('GC=F', 'forex', 10),
        fetchBiQuote(35, FX_RX, 'forex'),
      ];
    case 'crypto':
      return [
        fetchRss('cointelegraph', 'CoinTelegraph', 'https://cointelegraph.com/rss', 'crypto', 18),
        fetchRss('decrypt', 'Decrypt', 'https://decrypt.co/feed', 'crypto', 16),
        fetchBiQuote(35, CRYPTO_RX, 'crypto'),
      ];
    case 'macro':
      return [
        fetchRss('cnbc_us', 'CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html', 'macro', 14),
        fetchRss('bbc_biz', 'BBC Business', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'macro', 12),
        fetchRss('mw_pulse', 'MarketWatch', 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse', 'macro', 12),
        fetchYahooSearchNews('CL=F', 'macro', 10),
        fetchBiQuote(35, MACRO_RX, 'macro'),
      ];
    case 'all':
    default:
      return [
        fetchUpstoxMarketNews(env),
        fetchRss('et_markets', 'Economic Times', 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms', 'india', 10),
        fetchRss('livemint', 'LiveMint', 'https://www.livemint.com/rss/markets', 'india', 8),
        fetchRss('cnbc_us', 'CNBC', 'https://www.cnbc.com/id/100003114/device/rss/rss.html', 'us', 10),
        fetchRss('bbc_biz', 'BBC Business', 'https://feeds.bbci.co.uk/news/business/rss.xml', 'europe', 8),
        fetchRss('cnbc_asia', 'CNBC Asia', 'https://www.cnbc.com/id/19832390/device/rss/rss.html', 'japan', 8),
        fetchRss('scmp_biz', 'SCMP Business', 'https://www.scmp.com/rss/92/feed', 'china', 8),
        fetchRss('abc_au', 'ABC Business AU', 'https://www.abc.net.au/news/feed/51892/rss.xml', 'australia', 6),
        fetchRss('fxstreet', 'FXStreet', 'https://www.fxstreet.com/rss/news', 'forex', 8),
        fetchRss('cointelegraph', 'CoinTelegraph', 'https://cointelegraph.com/rss', 'crypto', 8),
        fetchBiQuote(25, null, 'forex'),
      ];
  }
}

export async function handleNewsRequest(request, url, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET') {
    return jsonResp({ error: 'Method not allowed' }, 405);
  }

  const rawRegion = String(url.searchParams.get('region') || 'all').trim().toLowerCase();
  const region = ALLOWED_NEWS_REGIONS.has(rawRegion) ? rawRegion : 'all';
  const rawLimit = Number(url.searchParams.get('limit') || '50');
  const limit = Number.isFinite(rawLimit) ? Math.max(5, Math.min(80, Math.round(rawLimit))) : 50;
  const rawSym = String(url.searchParams.get('symbol') || '').trim().toUpperCase();
  const symbol = rawSym && /^[A-Z0-9|._^=-]{1,40}$/.test(rawSym) ? rawSym : '';

  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const cacheSlug = symbol ? `sym_${encodeURIComponent(symbol)}` : `reg_${region}`;
  const freshKey = new Request(`https://internal-cache.investmant/news_v2_${cacheSlug}`);
  const staleKey = new Request(`https://internal-cache.investmant/news_v2_stale_${cacheSlug}`);

  if (cache) {
    const hit = await cache.match(freshKey).catch(() => null);
    if (hit) {
      const parsed = await hit.json().catch(() => null);
      if (parsed && Array.isArray(parsed.articles)) {
        return jsonResp(
          { ...parsed, articles: parsed.articles.slice(0, limit) },
          200,
          180,
          { 'X-News-Cache': 'HIT' },
        );
      }
    }
  }

  try {
    const tasks = symbol
      ? [
          ...(symbol.startsWith('NSE_') || symbol.startsWith('BSE_') ? [fetchUpstoxMarketNews(env, symbol)] : []),
          fetchYahooSearchNews(symbol.replace(/^.*\|/, ''), region === 'all' ? 'india' : region, 12),
          ...buildSourceTasks(region, env).slice(0, 3),
        ]
      : buildSourceTasks(region, env);

    const results = await Promise.allSettled(tasks);
    const { articles, sources } = mergeAndDedupeNews(results, 80);

    if (articles.length === 0 && cache) {
      const stale = await cache.match(staleKey).catch(() => null);
      if (stale) {
        const parsed = await stale.json().catch(() => null);
        if (parsed && Array.isArray(parsed.articles) && parsed.articles.length > 0) {
          return jsonResp(
            { ...parsed, articles: parsed.articles.slice(0, limit), stale: true },
            200,
            60,
            { 'X-News-Cache': 'STALE' },
          );
        }
      }
    }

    const payloadObj = {
      region,
      ...(symbol ? { symbol } : {}),
      articles,
      sources,
      updatedAt: new Date().toISOString(),
    };
    const payload = JSON.stringify(payloadObj);

    if (cache && articles.length > 0) {
      await Promise.allSettled([
        cache.put(freshKey, new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=600' } })),
        cache.put(staleKey, new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' } })),
      ]);
    }

    return jsonResp(
      { ...payloadObj, articles: articles.slice(0, limit) },
      articles.length > 0 ? 200 : 502,
      articles.length > 0 ? 180 : 0,
      { 'X-News-Cache': 'MISS' },
    );
  } catch {
    return jsonResp({ error: 'News aggregation failed', region, articles: [], sources: [] }, 502);
  }
}
