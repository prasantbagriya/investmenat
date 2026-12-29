import { handleUpstoxRequest } from './upstoxRoutes.js';
import { handleAngelRequest } from './angelRoutes.js';
import { handleBinanceRequest } from './binanceRoutes.js';
import { handleBinanceWeb3Request } from './binanceWeb3Routes.js';
import { handleGrowwRequest } from './growwRoutes.js';
import { handleDhanRequest } from './dhanRoutes.js';
import { handleKiteRequest } from './kiteRoutes.js';
import { handleKotakRequest } from './kotakRoutes.js';
import { handleFyersRequest } from './fyersRoutes.js';
import { handleNewsRequest } from './newsRoutes.js';
import { handleBarsArchiveRequest, archiveBarsToR2 } from './barsArchiveRoutes.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data, status = 200, cacheSeconds = 0) {
  const headers = {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
  };
  return new Response(JSON.stringify(data), { status, headers });
}

async function fetchYahooChart(symbol, interval = '1m', range = '1d') {
  const cleanSym = symbol.trim();
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSym)}?interval=${interval}&range=${range}`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSym)}?interval=${interval}&range=${range}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // try next mirror
    }
  }
  return null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === '/api/bars-archive' || path.startsWith('/api/bars-archive/')) {
      return handleBarsArchiveRequest(request, url, env);
    }
    if (path.startsWith('/api/upstox/')) {
      return handleUpstoxRequest(request, url, env);
    }
    if (path.startsWith('/api/angel/')) {
      return handleAngelRequest(request, url, env);
    }
    if (path.startsWith('/api/binance-web3/')) {
      return handleBinanceWeb3Request(request, url, env);
    }
    if (path.startsWith('/api/binance/')) {
      return handleBinanceRequest(request, url, env);
    }
    if (path.startsWith('/api/groww/')) {
      return handleGrowwRequest(request, url, env);
    }
    if (path.startsWith('/api/dhan/')) {
      return handleDhanRequest(request, url, env);
    }
    if (path.startsWith('/api/kite/')) {
      return handleKiteRequest(request, url, env);
    }
    if (path.startsWith('/api/kotak/')) {
      return handleKotakRequest(request, url, env);
    }
    if (path.startsWith('/api/fyers/')) {
      return handleFyersRequest(request, url, env);
    }
    if (path === '/api/news') {
      return handleNewsRequest(request, url, env);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    try {

    if (path === '/' || path === '/health') {
      return jsonResponse({ status: 'ok', service: 'investmant-market-proxy' });
    }

    // 1. Live Stock / Index Quote
    if (path === '/api/stock-price') {
      const raw = url.searchParams.get('symbol') || '';
      const sym = raw.trim().toUpperCase();
      if (!sym) return jsonResponse({ error: 'symbol query param required' }, 400);

      const candidates = sym.startsWith('^') || sym.includes('.') || sym.includes('=') || sym.includes('-')
        ? [sym]
        : [`${sym}.NS`, `${sym}.BO`, sym];

      for (const candidate of candidates) {
        const data = await fetchYahooChart(candidate, '1m', '1d');
        const meta = data?.chart?.result?.[0]?.meta;
        const currentPrice = Number(meta?.regularMarketPrice || meta?.previousClose || 0);
        if (currentPrice > 0) {
          const previousClose = Number(meta?.chartPreviousClose || meta?.previousClose || currentPrice);
          const diff = currentPrice - previousClose;
          const dayChangePercent = previousClose ? (diff / previousClose) * 100 : 0;
          return jsonResponse({
            currentPrice: parseFloat(currentPrice.toFixed(2)),
            dayChangePercent: parseFloat(dayChangePercent.toFixed(2)),
            longName: (meta?.longName || meta?.shortName || candidate.split('.')[0]).toUpperCase(),
            symbol: candidate,
          }, 200, 2);
        }
      }
      return jsonResponse({ error: 'No quote data found' }, 404);
    }

    // 2. Historical & Intraday Candles
    if (path === '/api/yahoo/history') {
      const raw = url.searchParams.get('symbol') || '';
      const tf = url.searchParams.get('tf') || '1D';
      const sym = raw.trim().toUpperCase();
      if (!sym) return jsonResponse({ error: 'symbol required' }, 400);

      let interval = '1d';
      let range = '10y';
      if (tf === '1m') { interval = '1m'; range = '7d'; }
      else if (tf === '3m' || tf === '5m') { interval = '5m'; range = '60d'; }
      else if (tf === '15m') { interval = '15m'; range = '60d'; }
      else if (tf === '30m') { interval = '30m'; range = '60d'; }
      else if (tf === '1h' || tf === '1H') { interval = '1h'; range = '730d'; }
      else if (tf === '1W' || tf === 'W') { interval = '1wk'; range = 'max'; }
      else if (tf === '1M' || tf === 'M') { interval = '1mo'; range = 'max'; }

      const data = await fetchYahooChart(sym, interval, range);
      const res0 = data?.chart?.result?.[0];
      const ts = res0?.timestamp || [];
      const q = res0?.indicators?.quote?.[0] || {};
      const bars = [];
      for (let i = 0; i < ts.length; i++) {
        if (q.open?.[i] != null && q.high?.[i] != null && q.low?.[i] != null && q.close?.[i] != null) {
          bars.push({
            timestamp: ts[i],
            open: q.open[i],
            high: q.high[i],
            low: q.low[i],
            close: q.close[i],
            volume: q.volume?.[i] ?? 0,
          });
        }
      }
      if (bars.length > 0) {
        if (env?.BARS_BUCKET) {
          const writeTask = archiveBarsToR2(env.BARS_BUCKET, sym, tf, bars, 'yahoo').catch(() => {});
          if (ctx?.waitUntil) ctx.waitUntil(writeTask);
        }
        return jsonResponse({ bars, symbol: sym, tf, r2Archive: Boolean(env?.BARS_BUCKET) }, 200, 5);
      }
      return jsonResponse({ error: 'No historical bars found', bars: [] }, 404);
    }

    // 3. Stock Search
    if (path === '/api/stock-search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (q.length < 2) return jsonResponse([]);
      try {
        const res = await fetch(
          `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&newsCount=0`,
          { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) }
        );
        if (!res.ok) return jsonResponse([], res.status);
        const data = await res.json();
        const quotes = data?.quotes || [];
        const suggestions = quotes
          .filter((x) => x.symbol && (x.quoteType === 'EQUITY' || x.quoteType === 'ETF' || x.quoteType === 'INDEX'))
          .slice(0, 10)
          .map((x) => ({
            symbol: x.symbol.split('.')[0],
            rawSymbol: x.symbol,
            name: x.longname || x.shortname || x.symbol,
            exch: x.exchange || (x.symbol.endsWith('.NS') ? 'NSE' : x.symbol.endsWith('.BO') ? 'BSE' : 'MKT'),
          }));
        return jsonResponse(suggestions, 200, 60);
      } catch {
        return jsonResponse({ error: 'Symbol search failed' }, 502);
      }
    }

    // 4. TradingView India Batch Scanner Proxy (streamed with size cap)
    if (path === '/api/tv-india' && request.method === 'POST') {
      try {
        const contentLen = Number(request.headers.get('content-length') || '0');
        if (contentLen > 65536) return jsonResponse({ error: 'Payload too large' }, 413);
        const body = await request.text();
        if (body.length > 65536) return jsonResponse({ error: 'Payload too large' }, 413);
        const res = await fetch('https://scanner.tradingview.com/india/scan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(8000),
          body,
        });
        return new Response(res.body, {
          status: res.status,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
        });
      } catch {
        return jsonResponse({ error: 'Market scanner proxy failed' }, 502);
      }
    }

    // 5. Official Forex Factory Weekly Calendar Proxy (30-min edge cache + 24h stale fallback for HTTP 429)
    if (path === '/api/forexfactory') {
      const freshKey = new Request('https://internal-cache.investmant/ff_calendar_fresh_v1');
      const staleKey = new Request('https://internal-cache.investmant/ff_calendar_stale_v1');
      const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
      try {
        if (cache) {
          const hit = await cache.match(freshKey);
          if (hit) {
            const body = await hit.text();
            return new Response(body, {
              status: 200,
              headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-FF-Cache': 'HIT' },
            });
          }
        }
        const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; InvestMantCalendar/1.0)', Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json();
          const payload = JSON.stringify(Array.isArray(data) ? data : []);
          if (cache && Array.isArray(data) && data.length > 0) {
            await Promise.allSettled([
              cache.put(freshKey, new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=1800' } })),
              cache.put(staleKey, new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=86400' } })),
            ]);
          }
          return new Response(payload, {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-FF-Cache': 'MISS' },
          });
        }
        if (cache) {
          const staleHit = await cache.match(staleKey);
          if (staleHit) {
            const body = await staleHit.text();
            return new Response(body, {
              status: 200,
              headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=120', 'X-FF-Cache': 'STALE' },
            });
          }
        }
        return jsonResponse({ error: `FF HTTP ${res.status}`, events: [] }, res.status);
      } catch {
        if (cache) {
          const staleHit = await cache.match(staleKey).catch(() => null);
          if (staleHit) {
            const body = await staleHit.text();
            return new Response(body, {
              status: 200,
              headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=120', 'X-FF-Cache': 'STALE' },
            });
          }
        }
        return jsonResponse({ error: 'Forex Factory proxy failed', events: [] }, 502);
      }
    }

    // 6. Audited Financial Statements Proxy (Yahoo fundamentals-timeseries, 6h edge cache, no API key needed)
    if (path === '/api/fundamentals' && request.method === 'GET') {
      const raw = (url.searchParams.get('symbol') || '').trim().toUpperCase();
      if (!raw || raw.length > 32 || !/^[A-Z0-9^.=_-]+$/.test(raw)) {
        return jsonResponse({ error: 'Valid symbol query param required' }, 400);
      }
      const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
      const cacheKey = new Request(`https://internal-cache.investmant/fundamentals_v1_${encodeURIComponent(raw)}`);
      if (cache) {
        const hit = await cache.match(cacheKey);
        if (hit) {
          const body = await hit.text();
          return new Response(body, {
            status: 200,
            headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-FA-Cache': 'HIT' },
          });
        }
      }
      const p1 = Math.floor(Date.now() / 1000) - 6 * 365 * 86400;
      const p2 = Math.floor(Date.now() / 1000) + 86400;
      const annualTypes1 = [
        'annualOperatingRevenue', 'annualGrossProfit', 'annualOperatingIncome', 'annualNormalizedEBITDA',
        'annualPretaxIncome', 'annualTaxProvision', 'annualNetIncome', 'annualInterestExpense',
        'annualOperatingCashFlow', 'annualCapitalExpenditure', 'annualFreeCashFlow',
      ].join(',');
      const annualTypes2 = [
        'annualTotalAssets', 'annualCurrentAssets', 'annualTotalLiabilitiesNetMinorityInterest',
        'annualCurrentLiabilities', 'annualTotalDebt', 'annualCashAndCashEquivalents',
        'annualNetDebt', 'annualStockholdersEquity', 'annualOrdinarySharesNumber',
      ].join(',');
      const qTypes = [
        'quarterlyOperatingRevenue', 'quarterlyGrossProfit', 'quarterlyOperatingIncome', 'quarterlyNetIncome',
      ].join(',');

      const fetchTs = async (types) => {
        const u = `https://query1.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(raw)}?type=${types}&period1=${p1}&period2=${p2}`;
        const r = await fetch(u, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        });
        if (!r.ok) return [];
        const j = await r.json().catch(() => null);
        return Array.isArray(j?.timeseries?.result) ? j.timeseries.result : [];
      };

      try {
        const [r1, r2, rq] = await Promise.all([fetchTs(annualTypes1), fetchTs(annualTypes2), fetchTs(qTypes)]);
        let currency = raw.endsWith('.NS') || raw.endsWith('.BO') ? 'INR' : 'USD';
        const mergeSeries = (results, prefix, mapObj) => {
          const byDate = new Map();
          for (const item of results) {
            const typeKey = item?.meta?.type?.[0];
            const outKey = mapObj[typeKey];
            const entries = typeKey ? item?.[typeKey] : null;
            if (!outKey || !Array.isArray(entries)) continue;
            for (const e of entries) {
              const dt = e?.asOfDate;
              const val = Number(e?.reportedValue?.raw);
              if (!dt || !Number.isFinite(val)) continue;
              if (e?.currencyCode) currency = e.currencyCode;
              if (!byDate.has(dt)) byDate.set(dt, { date: dt });
              byDate.get(dt)[outKey] = val;
            }
          }
          return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
        };

        const annual = mergeSeries([...r1, ...r2], 'annual', {
          annualOperatingRevenue: 'revenue',
          annualGrossProfit: 'grossProfit',
          annualOperatingIncome: 'operatingIncome',
          annualNormalizedEBITDA: 'ebitda',
          annualPretaxIncome: 'pretaxIncome',
          annualTaxProvision: 'taxProvision',
          annualNetIncome: 'netIncome',
          annualInterestExpense: 'interestExpense',
          annualOperatingCashFlow: 'operatingCashFlow',
          annualCapitalExpenditure: 'capex',
          annualFreeCashFlow: 'freeCashFlow',
          annualTotalAssets: 'totalAssets',
          annualCurrentAssets: 'currentAssets',
          annualTotalLiabilitiesNetMinorityInterest: 'totalLiabilities',
          annualCurrentLiabilities: 'currentLiabilities',
          annualTotalDebt: 'totalDebt',
          annualCashAndCashEquivalents: 'cash',
          annualNetDebt: 'netDebt',
          annualStockholdersEquity: 'equity',
          annualOrdinarySharesNumber: 'shares',
        });

        const quarterly = mergeSeries(rq, 'quarterly', {
          quarterlyOperatingRevenue: 'revenue',
          quarterlyGrossProfit: 'grossProfit',
          quarterlyOperatingIncome: 'operatingIncome',
          quarterlyNetIncome: 'netIncome',
        });

        const payload = JSON.stringify({
          symbol: raw,
          currency,
          source: 'Yahoo Finance Audited Fundamentals Timeseries',
          annual,
          quarterly,
          updatedAt: new Date().toISOString(),
        });
        if (cache && (annual.length > 0 || quarterly.length > 0)) {
          await cache.put(cacheKey, new Response(payload, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=21600' } }));
        }
        return new Response(payload, {
          status: 200,
          headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-FA-Cache': 'MISS' },
        });
      } catch {
        return jsonResponse({ error: 'Fundamentals proxy failed', annual: [], quarterly: [] }, 502);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
    } catch {
      return jsonResponse({ error: 'Internal worker error' }, 500);
    }
  },
};
