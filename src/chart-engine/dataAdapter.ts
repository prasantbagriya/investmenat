import { fetchBinanceBars, subscribeToBinanceTicks, getBinanceSymbol } from '../services/binanceApi';
import { fetchAngelBars, getAngelQuote, resolveAngelInstrument } from '../services/angelApi';
import { fetchFmpBars } from '../services/fmpApi';
import { fetchMT5Bars, subscribeToTicks as subscribeToMT5Ticks, isForexSymbol, getMetaApiCredentials } from '../services/mt5Api';
import { fetchUpstoxHistoricalBars, fetchUpstoxQuoteData, isNseBseSymbol, toUpstoxInstrumentKey } from '../services/upstoxApi';
import { proxyFetch } from '../utils/proxyFetch';

export interface MwsBars {
  time: Float64Array;
  open: Float64Array;
  high: Float64Array;
  low: Float64Array;
  close: Float64Array;
  volume: Float64Array;
}

export interface MwsMeta {
  tf: string;
  tfSec: number;
  instrument: {
    key: string;
    symbol: string;
    exchange: string;
    name: string;
    tick?: number;
  };
}

export function tfToSeconds(tf: string): number {
  const m = tf.match(/^(\d+)([smhdwM])$/i);
  if (!m) {
    if (tf === 'D' || tf === '1D') return 86400;
    if (tf === 'W' || tf === '1W') return 604800;
    if (tf === 'M' || tf === '1M') return 2592000;
    return 86400;
  }
  const n = parseInt(m[1], 10);
  const u = m[2];
  if (u === 's') return n;
  if (u === 'm') return n * 60;
  if (u === 'h' || u === 'H') return n * 3600;
  if (u === 'd' || u === 'D') return n * 86400;
  if (u === 'w' || u === 'W') return n * 604800;
  if (u === 'M') return n * 2592000;
  return 86400;
}

export function parseTimeframe(tf: string): { span: number; type: string } {
  if (tf === 'D') return { span: 1, type: 'day' };
  if (tf === 'W') return { span: 1, type: 'week' };
  if (tf === 'M') return { span: 1, type: 'month' };
  const m = tf.match(/^(\d+)([a-zA-Z]+)$/);
  if (!m) return { span: 1, type: 'day' };
  const span = parseInt(m[1], 10);
  const u = m[2];
  if (u === 's') return { span, type: 'second' };
  if (u === 'm') return { span, type: 'minute' };
  if (u === 'h' || u === 'H') return { span, type: 'hour' };
  if (u === 'd' || u === 'D') return { span, type: 'day' };
  if (u === 'w' || u === 'W') return { span, type: 'week' };
  if (u === 'M') return { span, type: 'month' };
  return { span: 1, type: 'day' };
}

const CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'DOT', 'MATIC', 'POL',
  'LINK', 'LTC', 'SHIB', 'PEPE', 'SUI', 'TON', 'ARB', 'OP', 'NEAR', 'APT', 'UNI',
  'ATOM', 'TRX', 'FIL', 'AAVE', 'BCH', 'ETC', 'XLM', 'ALGO', 'ICP', 'VET', 'FET',
  'RENDER', 'INJ', 'SEI', 'TIA', 'WIF', 'BONK', 'FLOKI', 'TRUMP',
]);

export function isCryptoSymbol(sym: string): boolean {
  const s = sym.toUpperCase().trim();
  if (!s) return false;
  if (s.startsWith('BINANCE:') || s.startsWith('CRYPTO:')) return true;
  if (s.includes(':')) return false;
  const clean = s.replace(/[/\-\s]/g, '');
  if (CRYPTO_TICKERS.has(clean)) return true;
  if (clean.endsWith('USD') && CRYPTO_TICKERS.has(clean.slice(0, -3))) return true;
  return (
    clean.endsWith('USDT') ||
    clean.endsWith('BUSD') ||
    clean.endsWith('FDUSD') ||
    clean.endsWith('USDC') ||
    (clean.length > 3 && (clean.endsWith('BTC') || clean.endsWith('ETH')))
  );
}

export function toYahooSymbol(sym: string): string {
  const raw = sym.trim().toUpperCase();
  if (raw === 'BSE:SENSEX' || raw === 'SENSEX') return '^BSESN';
  if (raw === 'NSE:NIFTY' || raw === 'NSE:NIFTY50' || raw === 'NIFTY' || raw === 'NIFTY 50') return '^NSEI';
  if (raw === 'NSE:BANKNIFTY' || raw === 'BANKNIFTY' || raw === 'NIFTY BANK') return '^NSEBANK';
  if (raw === 'NSE:FINNIFTY' || raw === 'FINNIFTY') return '^CNXFIN';
  if (raw === 'NSE:INDIAVIX' || raw === 'INDIAVIX') return '^INDIAVIX';
  if (raw === 'NSE:CNXIT' || raw === 'NIFTY IT') return '^CNXIT';
  if (raw === 'TVC:GOLD' || raw === 'OANDA:XAUUSD' || raw === 'XAUUSD' || raw === 'GOLD') return 'GC=F';
  if (raw === 'TVC:SILVER' || raw === 'OANDA:XAGUSD' || raw === 'XAGUSD' || raw === 'SILVER') return 'SI=F';
  if (raw === 'TVC:USOIL' || raw === 'USOIL' || raw === 'CRUDEOIL') return 'CL=F';
  if (raw === 'OANDA:EURUSD' || raw === 'EURUSD') return 'EURUSD=X';
  if (raw === 'OANDA:GBPUSD' || raw === 'GBPUSD') return 'GBPUSD=X';
  if (raw === 'OANDA:USDJPY' || raw === 'USDJPY') return 'USDJPY=X';

  if (raw.startsWith('NSE:')) return `${raw.slice(4)}.NS`;
  if (raw.startsWith('BSE:')) return `${raw.slice(4)}.BO`;
  if (raw.startsWith('NASDAQ:') || raw.startsWith('NYSE:') || raw.startsWith('TVC:')) return raw.split(':')[1];
  if (raw.startsWith('OANDA:') || raw.startsWith('FX:')) return `${raw.split(':')[1]}=X`;

  if (raw.includes('|')) {
    if (raw.includes('002A01018')) return 'RELIANCE.NS';
    if (raw.includes('467B01029')) return 'TCS.NS';
    if (raw.includes('009A01021')) return 'INFY.NS';
    if (raw.includes('040A01034')) return 'HDFCBANK.NS';
    if (raw.includes('090A01021')) return 'ICICIBANK.NS';
    if (raw.includes('075A01022')) return 'WIPRO.NS';
    if (raw.includes('062A01020')) return 'SBIN.NS';
    if (raw.includes('112A01023')) return 'BAJFINANCE.NS';
    return '^NSEI';
  }

  if (!raw.includes('.') && !raw.startsWith('^')) {
    return `${raw}.NS`;
  }
  return raw;
}

export function parseInstrumentMeta(sym: string, tf: string): MwsMeta {
  const clean = sym.trim() || 'NSE:NIFTY';
  const defaultEx = isCryptoSymbol(clean)
    ? 'BINANCE'
    : isForexSymbol(clean)
      ? 'MT5'
      : clean.toUpperCase().endsWith('.BO')
        ? 'BSE'
        : 'NSE';
  const [ex, code] = clean.includes(':') ? clean.split(':') : [defaultEx, clean];
  return {
    tf,
    tfSec: tfToSeconds(tf),
    instrument: {
      key: clean,
      symbol: code || clean,
      exchange: ex || defaultEx,
      name: code || clean,
      tick: isCryptoSymbol(clean) ? 0.01 : isForexSymbol(clean) ? 0.0001 : 0.05,
    },
  };
}

export function candlesToMwsBars(candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume?: number }>): MwsBars {
  const sorted = [...candles]
    .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close))
    .sort((a, b) => a.timestamp - b.timestamp);

  // Deduplicate by timestamp (in seconds)
  const deduped: typeof sorted = [];
  let lastSec = -1;
  for (const c of sorted) {
    const sec = c.timestamp > 1e12 ? Math.floor(c.timestamp / 1000) : Math.floor(c.timestamp);
    if (sec === lastSec && deduped.length > 0) {
      deduped[deduped.length - 1] = { ...c, timestamp: sec };
    } else if (sec > lastSec) {
      deduped.push({ ...c, timestamp: sec });
      lastSec = sec;
    }
  }

  const n = deduped.length;
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    time[i] = deduped[i].timestamp;
    open[i] = deduped[i].open;
    high[i] = deduped[i].high;
    low[i] = deduped[i].low;
    close[i] = deduped[i].close;
    volume[i] = deduped[i].volume ?? 0;
  }

  return { time, open, high, low, close, volume };
}

export function rawArrayToMwsBars(data: any[]): MwsBars {
  const mapped = (data || []).map((item) => {
    if (Array.isArray(item)) {
      const ts = typeof item[0] === 'number' ? item[0] : new Date(item[0]).getTime();
      return {
        timestamp: ts,
        open: Number(item[1]),
        high: Number(item[2]),
        low: Number(item[3]),
        close: Number(item[4]),
        volume: Number(item[5] || 0),
      };
    }
    const ts = typeof item.timestamp === 'number'
      ? item.timestamp
      : typeof item.time === 'number'
        ? item.time
        : new Date(item.time || item.timestamp || item.date).getTime();
    return {
      timestamp: ts,
      open: Number(item.open),
      high: Number(item.high),
      low: Number(item.low),
      close: Number(item.close),
      volume: Number(item.volume || 0),
    };
  });
  return candlesToMwsBars(mapped);
}

const _MWS_BARS_CACHE = new Map<string, { ts: number; bars: MwsBars; source: string }>();
const _MWS_BARS_INFLIGHT = new Map<string, Promise<{ bars: MwsBars; source: string }>>();
const _MT5_DOWN_KEY = 'mws_mt5_bridge_down_until';
let _mt5DownUntil = (() => {
  try { return Number(sessionStorage.getItem(_MT5_DOWN_KEY) || 0); } catch { return 0; }
})();

function isLocalOrigin(): boolean {
  return typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
}

function barsTtlMs(tf: string): number {
  return ['1D', 'D', '1W', 'W', '1M', 'M'].includes(tf) ? 60_000 : 20_000;
}

export async function loadMwsBars(
  symbol: string,
  timeframe: string,
  onTick?: (bar: { time: number; open: number; high: number; low: number; close: number; volume: number }) => void
): Promise<{ bars: MwsBars; meta: MwsMeta; unsubscribe: (() => void) | null; source: string }> {
  const meta = parseInstrumentMeta(symbol, timeframe);
  const { span, type } = parseTimeframe(timeframe);
  const cacheKey = `${symbol.toUpperCase()}|${timeframe}`;
  const cached = _MWS_BARS_CACHE.get(cacheKey);
  let limit = 1500;
  if (type === 'hour') limit = 2000;
  if (type === 'day' || type === 'week' || type === 'month') limit = 3000;

  // 1. Check custom watchlist for Angel One token metadata
  let angelMeta: { exchange: string; token: string } | null = null;
  try {
    const saved = localStorage.getItem('custom_watchlist');
    if (saved) {
      const items = JSON.parse(saved);
      const found = items.find((i: any) => i.symbol === symbol);
      if (found && found.type === 'angel' && found.angelToken) {
        angelMeta = { exchange: found.exchange || 'NSE', token: found.angelToken };
      }
    }
  } catch {
    // ignore storage errors
  }

  // 2. Crypto via Binance REST + WebSocket
  if (isCryptoSymbol(symbol)) {
    const cleanSym = getBinanceSymbol(symbol.includes(':') ? symbol.split(':')[1] : symbol);
    const bars = (cached && Date.now() - cached.ts < barsTtlMs(timeframe))
      ? cached.bars
      : candlesToMwsBars((await fetchBinanceBars(cleanSym, span, type, limit)) || []);
    if (bars.time.length > 0 && (!cached || Date.now() - cached.ts >= barsTtlMs(timeframe))) {
      _MWS_BARS_CACHE.set(cacheKey, { ts: Date.now(), bars, source: 'Binance Live' });
    }
    let unsubscribe: (() => void) | null = null;
    if (onTick) {
      unsubscribe = subscribeToBinanceTicks(cleanSym, span, type, (c: any) => {
        onTick({
          time: c.timestamp > 1e12 ? Math.floor(c.timestamp / 1000) : Math.floor(c.timestamp),
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
          volume: c.volume || 0,
        });
      });
    }
    return { bars, meta, unsubscribe, source: 'Binance Live' };
  }

  // 2.5 Forex / MT5: fast single-probe local bridge (with 90s negative circuit breaker), then MetaApi SDK, then BiQuote MT5
  if (isForexSymbol(symbol)) {
    const cleanFx = symbol.includes(':') ? symbol.split(':')[1] : symbol;
    if (Date.now() >= _mt5DownUntil && isLocalOrigin()) {
      const bridgeBases = ['', 'http://localhost:3001'];
      const probeMs = 1600;
      for (const base of bridgeBases) {
        try {
          const ctrl = new AbortController();
          const timerId = setTimeout(() => ctrl.abort(), probeMs);
          const r = await fetch(`${base}/api/mt5/history?symbol=${encodeURIComponent(cleanFx)}&tf=${encodeURIComponent(timeframe)}&count=1000`, {
            signal: ctrl.signal,
            mode: 'cors',
          });
          clearTimeout(timerId);
          if (r.ok) {
            const j = await r.json();
            if (Array.isArray(j?.bars) && j.bars.length > 0) {
              _mt5DownUntil = 0;
              try { sessionStorage.removeItem(_MT5_DOWN_KEY); } catch {}
              const bars = candlesToMwsBars(
                j.bars.map((b: any) => ({ timestamp: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] }))
              );
              let unsubscribe: (() => void) | null = null;
              if (onTick) {
                const poll = setInterval(async () => {
                  if (document.hidden) return;
                  try {
                    const tr = await fetch(`${base}/api/mt5/ticks`, { signal: AbortSignal.timeout(1500) });
                    if (!tr.ok) return;
                    const td = await tr.json();
                    const m = td?.t?.find((x: any) => x.s === cleanFx || String(x.s).toUpperCase().startsWith(cleanFx.toUpperCase()));
                    if (m && m.b > 0) {
                      const tSec = Math.floor((m.ms || Date.now()) / 1000);
                      const bt = Math.floor(tSec / meta.tfSec) * meta.tfSec;
                      onTick({ time: bt, open: m.b, high: m.b, low: m.b, close: m.b, volume: m.v || 0 });
                    }
                  } catch {}
                }, 650);
                unsubscribe = () => clearInterval(poll);
              }
              return { bars, meta, unsubscribe, source: 'MT5 MWS_Feed Live' };
            }
          }
          _mt5DownUntil = Date.now() + 90_000;
          try { sessionStorage.setItem(_MT5_DOWN_KEY, String(_mt5DownUntil)); } catch {}
        } catch {
          _mt5DownUntil = Date.now() + 90_000;
          try { sessionStorage.setItem(_MT5_DOWN_KEY, String(_mt5DownUntil)); } catch {}
        }
      }
    }

    const { token, accountId } = getMetaApiCredentials();
    if (token && accountId) {
      try {
        const candles = await fetchMT5Bars(cleanFx, timeframe, 500);
        if (candles.length > 0) {
          let unsubscribe: (() => void) | null = null;
          if (onTick) {
            let unsubFn: (() => void) | null = null;
            subscribeToMT5Ticks(cleanFx, (price: any) => {
              const ltp = price.bid ?? price.ask ?? price.last;
              if (ltp == null) return;
              const tSec = Math.floor(new Date(price.time || Date.now()).getTime() / 1000);
              const bt = Math.floor(tSec / meta.tfSec) * meta.tfSec;
              onTick({ time: bt, open: ltp, high: ltp, low: ltp, close: ltp, volume: 0 });
            }).then((fn) => { unsubFn = fn; }).catch(() => {});
            unsubscribe = () => { unsubFn?.(); };
          }
          return { bars: candlesToMwsBars(candles), meta, unsubscribe, source: 'MT5 MetaApi Live' };
        }
      } catch {
        // MT5 MetaApi failed
      }
    }

    // 3. BiQuote free MT5 fallback (works on mobile/APK/Firebase without local MT5)
    try {
      const cleanSym = symbol.replace(/^(MT5|FX):/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      const ivMap: Record<string, string> = { '1m': '1m', '3m': '5m', '5m': '5m', '10m': '15m', '15m': '15m', '30m': '30m', '1h': '1h', '1H': '1h', '4h': '4h', '4H': '4h', '1W': '1w', 'W': '1w', '1M': '1M', 'M': '1M' };
      const iv = ivMap[timeframe] || '1d';
      const fresh = cached && Date.now() - cached.ts < barsTtlMs(timeframe) ? cached : null;
      let bars: MwsBars | null = fresh ? fresh.bars : null;
      if (!bars) {
        let p = _MWS_BARS_INFLIGHT.get(cacheKey);
        if (!p) {
          p = fetch(`https://biquote.io/api/${encodeURIComponent(cleanSym)}/ohlc?interval=${encodeURIComponent(iv)}&limit=500`, { signal: AbortSignal.timeout(5000) })
            .then(async (r) => {
              if (!r.ok) return { bars: candlesToMwsBars([]), source: 'BiQuote MT5 Live' };
              const d = await r.json();
              const rows = Array.isArray(d?.bars) ? d.bars : [];
              const candles = rows
                .map((b: any) => ({
                  timestamp: new Date(b.openTime).getTime(),
                  open: Number(b.open),
                  high: Number(b.high),
                  low: Number(b.low),
                  close: Number(b.close),
                  volume: Number(b.tickVolume || b.volume || 0),
                }))
                .filter((c: any) => Number.isFinite(c.timestamp) && c.close > 0)
                .sort((a: any, b: any) => a.timestamp - b.timestamp);
              return { bars: candlesToMwsBars(candles), source: 'BiQuote MT5 Live' };
            })
            .finally(() => { _MWS_BARS_INFLIGHT.delete(cacheKey); });
          _MWS_BARS_INFLIGHT.set(cacheKey, p);
        }
        const loaded = await p;
        if (loaded.bars.time.length > 0) {
          bars = loaded.bars;
          if (_MWS_BARS_CACHE.size >= 60) {
            const k0 = _MWS_BARS_CACHE.keys().next().value;
            if (k0 !== undefined) _MWS_BARS_CACHE.delete(k0);
          }
          _MWS_BARS_CACHE.set(cacheKey, { ts: Date.now(), bars, source: loaded.source });
        }
      }
      if (bars && bars.time.length > 0) {
        let unsubscribe: (() => void) | null = null;
        if (onTick) {
          const poll = setInterval(async () => {
            if (document.hidden) return;
            try {
              const qr = await fetch(`https://biquote.io/api/${encodeURIComponent(cleanSym)}`, { signal: AbortSignal.timeout(3500) });
              if (!qr.ok) return;
              const qd = await qr.json();
              const ltp = Number(qd?.bid || qd?.mid || qd?.ask || 0);
              if (ltp > 0) {
                const tSec = Math.floor(Date.now() / 1000);
                const bt = Math.floor(tSec / meta.tfSec) * meta.tfSec;
                onTick({ time: bt, open: ltp, high: ltp, low: ltp, close: ltp, volume: 0 });
              }
            } catch {}
          }, 2500);
          unsubscribe = () => clearInterval(poll);
        }
        return { bars, meta, unsubscribe, source: 'BiQuote MT5 Live' };
      }
    } catch {
      // BiQuote fallback failed
    }

    // All Forex data strictly comes from MT5 (MWS_Feed, MetaApi, or BiQuote MT5)
    return {
      bars: candlesToMwsBars([]),
      meta,
      unsubscribe: null,
      source: 'MT5 (Not Connected)',
    };
  }

  // 3. Angel One (permanent live link when connected)
  const angelJwt = typeof localStorage !== 'undefined' ? localStorage.getItem('angel_access_token') : null;
  const angelApiKey = typeof localStorage !== 'undefined' ? localStorage.getItem('angel_api_key') : null;
  if (angelJwt && angelApiKey && (angelMeta || isNseBseSymbol(symbol))) {
    try {
      const resolved = angelMeta
        ? { exchange: angelMeta.exchange, token: angelMeta.token, tradingsymbol: meta.instrument.symbol }
        : await resolveAngelInstrument(symbol);
      if (resolved) {
        const candles = (await fetchAngelBars(resolved.exchange, resolved.token, timeframe)) || [];
        if (candles.length > 0) {
          let unsubscribe: (() => void) | null = null;
          if (onTick) {
            const poll = setInterval(async () => {
              try {
                const q = await getAngelQuote(resolved.exchange, resolved.tradingsymbol, resolved.token);
                if (q && q.price > 0) {
                  const tSec = Math.floor(Date.now() / 1000);
                  const bt = Math.floor(tSec / meta.tfSec) * meta.tfSec;
                  onTick({
                    time: bt,
                    open: q.price,
                    high: q.price,
                    low: q.price,
                    close: q.price,
                    volume: 0,
                  });
                }
              } catch {
                // ignore poll error
              }
            }, 1500);
            unsubscribe = () => clearInterval(poll);
          }
          return { bars: candlesToMwsBars(candles), meta, unsubscribe, source: 'Angel One Live' };
        }
      }
    } catch {
      // fall through
    }
  }

  // 4. Upstox for NSE / BSE (user token first, automatically falls back to live Upstox Analytics proxy if empty/expired)
  const upstoxToken = typeof localStorage !== 'undefined' ? (localStorage.getItem('upstox_access_token') || '') : '';
  if (isNseBseSymbol(symbol) || toUpstoxInstrumentKey(symbol)) {
    try {
      const candles = await fetchUpstoxHistoricalBars(symbol, timeframe, upstoxToken);
      if (candles.length > 0) {
        let unsubscribe: (() => void) | null = null;
        if (onTick) {
          const poll = setInterval(async () => {
            if (typeof document !== 'undefined' && document.hidden) return;
            try {
              const q = await fetchUpstoxQuoteData(symbol, upstoxToken);
              if (q && q.currentPrice > 0) {
                const tSec = Math.floor(Date.now() / 1000);
                const bt = Math.floor(tSec / meta.tfSec) * meta.tfSec;
                onTick({
                  time: bt,
                  open: q.currentPrice,
                  high: q.currentPrice,
                  low: q.currentPrice,
                  close: q.currentPrice,
                  volume: q.volume || 0,
                });
              }
            } catch {
              // ignore poll error
            }
          }, 3000);
          unsubscribe = () => clearInterval(poll);
        }
        return { bars: candlesToMwsBars(candles), meta, unsubscribe, source: upstoxToken ? 'Upstox Live' : 'Upstox Analytics Live' };
      }
    } catch {
      // fall through
    }
  }

  // 5. Yahoo Finance via local backend proxy first, then direct FMP/Yahoo fallback
  const ySym = toYahooSymbol(symbol);
  try {
    const res = await proxyFetch(
      `/api/yahoo/history?symbol=${encodeURIComponent(ySym)}&tf=${encodeURIComponent(timeframe)}`
    );
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.bars) && json.bars.length > 0) {
        return { bars: candlesToMwsBars(json.bars), meta, unsubscribe: null, source: 'Yahoo Finance' };
      }
    }
  } catch {
    // fall through to direct fetch
  }

  const fmpCandles = (await fetchFmpBars(ySym, timeframe)) || [];
  if (fmpCandles.length > 0) {
    return {
      bars: candlesToMwsBars(fmpCandles),
      meta,
      unsubscribe: null,
      source: 'Yahoo Finance',
    };
  }

  // 6. CORS-safe fallback for static Firebase Hosting / client-only environments
  try {
    let interval = '1d';
    let range = '5y';
    if (timeframe === '1m') { interval = '1m'; range = '7d'; }
    else if (timeframe === '5m') { interval = '5m'; range = '1mo'; }
    else if (timeframe === '15m') { interval = '15m'; range = '1mo'; }
    else if (timeframe === '1h' || timeframe === '1H') { interval = '1h'; range = '6mo'; }
    else if (timeframe === '1W' || timeframe === 'W') { interval = '1wk'; range = '10y'; }
    else if (timeframe === '1M' || timeframe === 'M') { interval = '1mo'; range = 'max'; }

    const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${interval}&range=${range}`;
    const proxyUrls = [
      `https://corsproxy.io/?${encodeURIComponent(target)}`,
      `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
    ];
    for (const pUrl of proxyUrls) {
      try {
        const r = await fetch(pUrl, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) continue;
        const data = await r.json();
        const result = data?.chart?.result?.[0];
        const ts = result?.timestamp;
        const q = result?.indicators?.quote?.[0];
        if (ts && q) {
          const bars: any[] = [];
          for (let i = 0; i < ts.length; i++) {
            if (q.open?.[i] != null && q.close?.[i] != null) {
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
            return { bars: candlesToMwsBars(bars), meta, unsubscribe: null, source: 'Yahoo Finance' };
          }
        }
      } catch {
        // try next proxy
      }
    }
  } catch {
    // ignore
  }

  return {
    bars: candlesToMwsBars([]),
    meta,
    unsubscribe: null,
    source: 'No Data',
  };
}
