// Shared Cloudflare R2 Historical OHLCV Bar Archive for investmant-market-proxy.
// Server-side fetch & merge only (never accepts arbitrary client OHLCV writes).
// Bucket: investmant-market-bars (binding: env.BARS_BUCKET).

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Max-Age': '86400',
};

const DEFAULT_MIN_WRITE_INTERVAL_MS = 10 * 60 * 1000;
const ARCHIVE_BUCKET_NAME = 'investmant-market-bars';
const KEY_RE = /^[A-Z0-9^.=_-]{1,32}$/;
const BINANCE_SYM_RE = /^[A-Z0-9]{2,20}(USDT|USDC|BTC|ETH)$/;

const ALLOWED_ORIGINS = new Set([
  'https://investstment.web.app',
  'https://investstment.firebaseapp.com',
]);

const TF_MAP = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '1H': '1H',
  '4h': '4H',
  '4H': '4H',
  '1d': '1D',
  '1D': '1D',
  d: '1D',
  D: '1D',
  '1w': '1W',
  '1W': '1W',
  w: '1W',
  W: '1W',
  '1wk': '1W',
  '1M': '1M',
  M: '1M',
  mo: '1M',
  '1mo': '1M',
};

const YAHOO_SPEC = {
  '1m': { interval: '1m', range: '7d' },
  '3m': { interval: '5m', range: '60d' },
  '5m': { interval: '5m', range: '60d' },
  '15m': { interval: '15m', range: '60d' },
  '30m': { interval: '30m', range: '60d' },
  '1H': { interval: '1h', range: '730d' },
  '1D': { interval: '1d', range: '10y' },
  '1W': { interval: '1wk', range: 'max' },
  '1M': { interval: '1mo', range: 'max' },
};

const BINANCE_SPEC = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1H': '1h',
  '4H': '4h',
  '1D': '1d',
  '1W': '1w',
  '1M': '1M',
};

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

export function sanitizeArchiveKey(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s.includes('..') || s.includes('/') || s.includes('\\') || s.includes('\0')) return null;
  return KEY_RE.test(s) ? s : null;
}

export function normalizeArchiveTf(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (TF_MAP[s]) return TF_MAP[s];
  return TF_MAP[s.toLowerCase()] || null;
}

export function archiveObjectPath(key, tf) {
  return `bars/${key}/${tf}.json`;
}

export function compactBars(rawBars) {
  if (!Array.isArray(rawBars) || rawBars.length === 0) return [];
  const byT = new Map();
  for (const row of rawBars) {
    let t, o, h, l, c, v;
    if (Array.isArray(row)) {
      [t, o, h, l, c, v] = row;
    } else if (row && typeof row === 'object') {
      t = row.timestamp ?? row.t;
      o = row.open ?? row.o;
      h = row.high ?? row.h;
      l = row.low ?? row.l;
      c = row.close ?? row.c;
      v = row.volume ?? row.v ?? 0;
    } else {
      continue;
    }
    const tsRaw = Number(t);
    if (!Number.isFinite(tsRaw) || tsRaw <= 0) continue;
    const ts = tsRaw > 1e12 ? Math.floor(tsRaw / 1000) : Math.floor(tsRaw);
    const open = Number(o), high = Number(h), low = Number(l), close = Number(c), vol = Number(v || 0);
    if (![open, high, low, close].every(Number.isFinite) || close <= 0) continue;
    byT.set(ts, [ts, open, high, low, close, Number.isFinite(vol) && vol >= 0 ? vol : 0]);
  }
  return [...byT.values()].sort((a, b) => a[0] - b[0]);
}

export function mergeCompactBars(existingBars, incomingBars) {
  const byT = new Map();
  const ex = compactBars(existingBars);
  for (const b of ex) byT.set(b[0], b);
  let added = 0;
  let updated = 0;
  const inc = compactBars(incomingBars);
  for (const b of inc) {
    const prev = byT.get(b[0]);
    if (!prev) {
      byT.set(b[0], b);
      added++;
    } else if (
      prev[1] !== b[1] ||
      prev[2] !== b[2] ||
      prev[3] !== b[3] ||
      prev[4] !== b[4] ||
      prev[5] !== b[5]
    ) {
      byT.set(b[0], b);
      updated++;
    }
  }
  const bars = [...byT.values()].sort((a, b) => a[0] - b[0]);
  return { bars, added, updated, changed: added > 0 || updated > 0 };
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function isAuthorizedSync(request, env) {
  const secret = env?.ARCHIVE_SYNC_SECRET;
  const auth = request.headers.get('Authorization') || '';
  if (secret && auth.startsWith('Bearer ')) {
    if (timingSafeEqualStr(auth.slice(7).trim(), secret)) return { ok: true, privileged: true };
  }
  const origin = request.headers.get('Origin') || '';
  if (ALLOWED_ORIGINS.has(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
    return { ok: true, privileged: false };
  }
  // If no secret is configured, allow server-side-fetch-only sync with mandatory 10-min throttle
  if (!secret) return { ok: true, privileged: false };
  return { ok: false, privileged: false };
}

export async function archiveBarsToR2(bucket, rawKey, rawTf, rawBars, src = 'yahoo', opts = {}) {
  if (!bucket) return { ok: false, error: 'BARS_BUCKET not bound' };
  const key = sanitizeArchiveKey(rawKey);
  const tf = normalizeArchiveTf(rawTf);
  if (!key || !tf) return { ok: false, error: 'Invalid archive key or timeframe' };

  const incoming = compactBars(rawBars);
  if (incoming.length === 0) return { ok: false, skipped: true, reason: 'empty' };

  const path = archiveObjectPath(key, tf);
  const minIntervalMs = Number.isFinite(opts.minIntervalMs) ? opts.minIntervalMs : DEFAULT_MIN_WRITE_INTERVAL_MS;
  const incOldest = incoming[0][0];
  const incNewest = incoming[incoming.length - 1][0];
  const now = Date.now();

  // Cheap Class B HEAD check avoids unnecessary R2 GET/PUT Class A writes
  let head = null;
  try {
    head = await bucket.head(path);
  } catch {
    head = null;
  }
  if (head?.customMetadata && !opts.force) {
    const prevOld = Number(head.customMetadata.oldestT || Infinity);
    const prevNew = Number(head.customMetadata.newestT || 0);
    const prevUpdated = Date.parse(head.customMetadata.updatedAt || '');
    const ageMs = Number.isFinite(prevUpdated) ? now - prevUpdated : Infinity;
    if (incOldest >= prevOld && incNewest <= prevNew && ageMs < minIntervalMs) {
      return {
        ok: true,
        skipped: true,
        key,
        tf,
        src: head.customMetadata.src || src,
        count: Number(head.customMetadata.count || 0),
        oldestT: prevOld,
        newestT: prevNew,
        bytes: head.size || 0,
        updatedAt: head.customMetadata.updatedAt || '',
        storage: 'r2',
      };
    }
  }

  let existingBars = [];
  if (head) {
    try {
      const obj = await bucket.get(path);
      if (obj) {
        const parsed = await obj.json();
        if (Array.isArray(parsed?.bars)) existingBars = parsed.bars;
      }
    } catch {
      existingBars = [];
    }
  }

  const merged = mergeCompactBars(existingBars, incoming);
  if (head && !merged.changed) {
    return {
      ok: true,
      skipped: true,
      key,
      tf,
      src,
      count: merged.bars.length,
      added: 0,
      oldestT: merged.bars[0][0],
      newestT: merged.bars[merged.bars.length - 1][0],
      bytes: head.size || 0,
      updatedAt: head.customMetadata?.updatedAt || new Date(now).toISOString(),
      storage: 'r2',
    };
  }

  const oldestT = merged.bars[0][0];
  const newestT = merged.bars[merged.bars.length - 1][0];
  const updatedAt = new Date(now).toISOString();
  const payload = JSON.stringify({
    v: 1,
    key,
    tf,
    src,
    count: merged.bars.length,
    oldestT,
    newestT,
    updatedAt,
    bars: merged.bars,
  });

  await bucket.put(path, payload, {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'public, max-age=60',
    },
    customMetadata: {
      key,
      tf,
      src,
      count: String(merged.bars.length),
      oldestT: String(oldestT),
      newestT: String(newestT),
      updatedAt,
    },
  });

  const bytes = new TextEncoder().encode(payload).byteLength;
  return {
    ok: true,
    skipped: false,
    key,
    tf,
    src,
    count: merged.bars.length,
    added: merged.added,
    updated: merged.updated,
    oldestT,
    newestT,
    bytes,
    updatedAt,
    storage: 'r2',
  };
}

async function fetchYahooForArchive(symbol, tf) {
  const spec = YAHOO_SPEC[tf];
  if (!spec) return null;
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${spec.interval}&range=${spec.range}`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${spec.interval}&range=${spec.range}`,
  ];
  for (const u of urls) {
    try {
      const res = await fetch(u, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const res0 = data?.chart?.result?.[0];
      const ts = res0?.timestamp || [];
      const q = res0?.indicators?.quote?.[0] || {};
      const out = [];
      for (let i = 0; i < ts.length; i++) {
        if (q.open?.[i] != null && q.high?.[i] != null && q.low?.[i] != null && q.close?.[i] != null) {
          out.push([ts[i], q.open[i], q.high[i], q.low[i], q.close[i], q.volume?.[i] ?? 0]);
        }
      }
      if (out.length > 0) return out;
    } catch {
      // try mirror
    }
  }
  return null;
}

async function fetchBinanceForArchive(symbol, tf, maxChunks = 3) {
  const iv = BINANCE_SPEC[tf];
  if (!iv || !BINANCE_SYM_RE.test(symbol)) return { bars: null, error: `Invalid Binance symbol/tf: ${symbol}/${tf}` };
  const hosts = [
    'https://data-api.binance.vision',
    'https://api-gcp.binance.com',
    'https://api1.binance.com',
    'https://api.binance.com',
  ];
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Mozilla/5.0 (compatible; InvestMant/1.0)',
  };
  let all = [];
  let endTime = null;
  let lastErr = '';
  for (let i = 0; i < maxChunks; i++) {
    const qs = new URLSearchParams({ symbol, interval: iv, limit: '1000' });
    if (endTime != null) qs.set('endTime', String(endTime));
    let chunk = null;
    for (const host of hosts) {
      try {
        const res = await fetch(`${host}/api/v3/klines?${qs.toString()}`, {
          headers,
          signal: AbortSignal.timeout(10000),
        });
        if (!res.ok) { lastErr = `${new URL(host).hostname} HTTP ${res.status}`; continue; }
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) { chunk = rows; break; }
        lastErr = `${new URL(host).hostname} empty`;
      } catch (e) {
        lastErr = `${new URL(host).hostname} ${e?.message || 'err'}`;
      }
    }
    if (!chunk) break;
    const mapped = chunk.map((x) => [Math.floor(x[0] / 1000), +x[1], +x[2], +x[3], +x[4], +x[5]]);
    all = mapped.concat(all);
    if (chunk.length < 1000) break;
    endTime = Number(chunk[0][0]) - 1;
  }
  return { bars: all.length > 0 ? all : null, error: lastErr };
}

export async function handleBarsArchiveRequest(request, url, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  const bucket = env?.BARS_BUCKET;
  if (!bucket) {
    return jsonResp({ error: 'R2 BARS_BUCKET not configured' }, 503);
  }

  const path = url.pathname;

  // 1. Inventory & storage status
  if (path === '/api/bars-archive/status' && request.method === 'GET') {
    try {
      const items = [];
      let totalBytes = 0;
      let totalBars = 0;
      let cursor = undefined;
      let pages = 0;
      do {
        const listed = await bucket.list({
          prefix: 'bars/',
          include: ['customMetadata'],
          limit: 1000,
          ...(cursor ? { cursor } : {}),
        });
        for (const obj of listed.objects || []) {
          const m = obj.customMetadata || {};
          const count = Number(m.count || 0);
          const bytes = Number(obj.size || 0);
          totalBytes += bytes;
          totalBars += count;
          items.push({
            path: obj.key,
            key: m.key || obj.key.split('/')[1] || '',
            tf: m.tf || obj.key.split('/')[2]?.replace(/\.json$/, '') || '',
            src: m.src || 'unknown',
            count,
            oldestT: Number(m.oldestT || 0) || null,
            newestT: Number(m.newestT || 0) || null,
            bytes,
            updatedAt: m.updatedAt || (obj.uploaded ? new Date(obj.uploaded).toISOString() : ''),
          });
        }
        cursor = listed.truncated ? listed.cursor : undefined;
        pages++;
      } while (cursor && pages < 10);

      items.sort((a, b) => a.key.localeCompare(b.key) || a.tf.localeCompare(b.tf));
      return jsonResp({
        ok: true,
        bucket: ARCHIVE_BUCKET_NAME,
        totalObjects: items.length,
        totalBytes,
        totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        totalBars,
        items,
      }, 200, 15);
    } catch {
      return jsonResp({ error: 'Failed to list R2 archive' }, 502);
    }
  }

  // 2. Read archived OHLCV bars for one key + tf
  if (path === '/api/bars-archive' && request.method === 'GET') {
    const key = sanitizeArchiveKey(url.searchParams.get('key') || url.searchParams.get('symbol') || '');
    const tf = normalizeArchiveTf(url.searchParams.get('tf') || '1H');
    if (!key || !tf) {
      return jsonResp({ error: 'Valid key and tf query params required', bars: [] }, 400);
    }
    try {
      const obj = await bucket.get(archiveObjectPath(key, tf));
      if (!obj) {
        return jsonResp({ error: 'Not archived yet', key, tf, storage: 'r2', bars: [] }, 404);
      }
      const headers = new Headers({
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
        'X-R2-Archive': 'HIT',
      });
      if (obj.etag) headers.set('ETag', obj.etag);
      return new Response(obj.body, { status: 200, headers });
    } catch {
      return jsonResp({ error: 'Failed to read R2 archive', bars: [] }, 502);
    }
  }

  // 3. Server-side fetch & merge into R2 (zero untrusted client OHLCV accepted)
  if (path === '/api/bars-archive/sync' && request.method === 'POST') {
    const auth = isAuthorizedSync(request, env);
    if (!auth.ok) {
      return jsonResp({ error: 'Unauthorized archive sync request' }, 403);
    }
    let body = {};
    try {
      const raw = await request.text();
      if (raw.length > 4096) return jsonResp({ error: 'Payload too large' }, 413);
      body = raw ? JSON.parse(raw) : {};
    } catch {
      return jsonResp({ error: 'Invalid JSON body' }, 400);
    }
    const key = sanitizeArchiveKey(body.symbol || body.key || '');
    const tf = normalizeArchiveTf(body.tf || '1H');
    const source = String(body.source || '').trim().toLowerCase() === 'binance' || BINANCE_SYM_RE.test(key || '')
      ? 'binance'
      : 'yahoo';
    if (!key || !tf) {
      return jsonResp({ error: 'Valid symbol and tf required' }, 400);
    }
    const maxChunks = auth.privileged ? Math.min(8, Math.max(1, Number(body.chunks || 3))) : 2;
    let fetched = null;
    let fetchErr = '';
    if (source === 'binance') {
      const r = await fetchBinanceForArchive(key, tf, maxChunks);
      fetched = r.bars;
      fetchErr = r.error || '';
    } else {
      fetched = await fetchYahooForArchive(key, tf);
    }
    if (!fetched || fetched.length === 0) {
      return jsonResp({ ok: false, error: fetchErr ? `Upstream returned no bars (${fetchErr})` : 'Upstream returned no bars', key, tf, src: source }, 502);
    }
    const res = await archiveBarsToR2(bucket, key, tf, fetched, source, {
      force: Boolean(auth.privileged && body.force),
    });
    return jsonResp(res, res.ok ? 200 : 500, 0, {
      'X-R2-Archive': res.skipped ? 'SKIP' : 'WRITE',
    });
  }

  return jsonResp({ error: 'Not found' }, 404);
}
