// Standalone + Live Data API Adapter for MWS Charts inside InvestMant
import { Emitter } from '../core/util.js';
import { srvAlertsReq } from '../autodemo/serverClient.js?v=44';

export class ApiError extends Error {
  constructor(msg, status, code) {
    super(msg);
    this.status = status;
    this.code = code;
  }
}

export const log = new Emitter();
const LOG = [];
export function logLine(level, msg, data) {
  const e = { ts: Date.now(), level, msg: String(msg), data };
  LOG.push(e);
  if (LOG.length > 1000) LOG.shift();
  log.emit('line', e);
}
export function logLines() {
  return LOG.slice();
}

// ------------------------------------------------------------------ Built-in Instrument Universe
const INSTRUMENTS = [
  { key: 'NSE:99926000', symbol: 'NIFTY', display: 'NIFTY', name: 'Nifty 50 Index', exch: 'NSE', type: 'INDEX', tick: 0.05, lot: 1, yahoo: '^NSEI' },
  { key: 'BSE:99919000', symbol: 'SENSEX', display: 'SENSEX', name: 'BSE Sensex 30 Index', exch: 'BSE', type: 'INDEX', tick: 0.05, lot: 1, yahoo: '^BSESN' },
  { key: 'NSE:99926009', symbol: 'BANKNIFTY', display: 'BANKNIFTY', name: 'Nifty Bank Index', exch: 'NSE', type: 'INDEX', tick: 0.05, lot: 1, yahoo: '^NSEBANK' },
  { key: 'NSE:99926037', symbol: 'FINNIFTY', display: 'FINNIFTY', name: 'Nifty Financial Services', exch: 'NSE', type: 'INDEX', tick: 0.05, lot: 1, yahoo: '^CNXFIN' },
  { key: 'NSE:99926017', symbol: 'INDIAVIX', display: 'INDIA VIX', name: 'India VIX Volatility Index', exch: 'NSE', type: 'INDEX', tick: 0.01, lot: 1, yahoo: '^INDIAVIX' },
  { key: 'NSE:RELIANCE', symbol: 'RELIANCE', display: 'RELIANCE', name: 'Reliance Industries Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'RELIANCE.NS' },
  { key: 'NSE:HDFCBANK', symbol: 'HDFCBANK', display: 'HDFCBANK', name: 'HDFC Bank Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'HDFCBANK.NS' },
  { key: 'NSE:ICICIBANK', symbol: 'ICICIBANK', display: 'ICICIBANK', name: 'ICICI Bank Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'ICICIBANK.NS' },
  { key: 'NSE:INFY', symbol: 'INFY', display: 'INFY', name: 'Infosys Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'INFY.NS' },
  { key: 'NSE:TCS', symbol: 'TCS', display: 'TCS', name: 'Tata Consultancy Services Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'TCS.NS' },
  { key: 'NSE:SBIN', symbol: 'SBIN', display: 'SBIN', name: 'State Bank of India', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'SBIN.NS' },
  { key: 'NSE:BHARTIARTL', symbol: 'BHARTIARTL', display: 'BHARTIARTL', name: 'Bharti Airtel Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'BHARTIARTL.NS' },
  { key: 'NSE:ITC', symbol: 'ITC', display: 'ITC', name: 'ITC Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'ITC.NS' },
  { key: 'NSE:LT', symbol: 'LT', display: 'LT', name: 'Larsen & Toubro Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'LT.NS' },
  { key: 'NSE:BAJFINANCE', symbol: 'BAJFINANCE', display: 'BAJFINANCE', name: 'Bajaj Finance Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'BAJFINANCE.NS' },
  { key: 'NSE:AXISBANK', symbol: 'AXISBANK', display: 'AXISBANK', name: 'Axis Bank Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'AXISBANK.NS' },
  { key: 'NSE:WIPRO', symbol: 'WIPRO', display: 'WIPRO', name: 'Wipro Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'WIPRO.NS' },
  { key: 'NSE:TATAMOTORS', symbol: 'TATAMOTORS', display: 'TATAMOTORS', name: 'Tata Motors Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'TATAMOTORS.NS' },
  { key: 'NSE:MARUTI', symbol: 'MARUTI', display: 'MARUTI', name: 'Maruti Suzuki India Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'MARUTI.NS' },
  { key: 'NSE:SUNPHARMA', symbol: 'SUNPHARMA', display: 'SUNPHARMA', name: 'Sun Pharmaceutical Industries', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'SUNPHARMA.NS' },
  { key: 'NSE:ADANIENT', symbol: 'ADANIENT', display: 'ADANIENT', name: 'Adani Enterprises Ltd', exch: 'NSE', type: 'EQ', tick: 0.05, lot: 1, yahoo: 'ADANIENT.NS' },
  { key: 'BINANCE:BTCUSDT', symbol: 'BTCUSDT', display: 'BTCUSDT', name: 'Bitcoin / TetherUS', exch: 'BINANCE', type: 'CRYPTO', tick: 0.01, lot: 1 },
  { key: 'BINANCE:ETHUSDT', symbol: 'ETHUSDT', display: 'ETHUSDT', name: 'Ethereum / TetherUS', exch: 'BINANCE', type: 'CRYPTO', tick: 0.01, lot: 1 },
  { key: 'BINANCE:SOLUSDT', symbol: 'SOLUSDT', display: 'SOLUSDT', name: 'Solana / TetherUS', exch: 'BINANCE', type: 'CRYPTO', tick: 0.01, lot: 1 },
  { key: 'BINANCE:BNBUSDT', symbol: 'BNBUSDT', display: 'BNBUSDT', name: 'BNB / TetherUS', exch: 'BINANCE', type: 'CRYPTO', tick: 0.01, lot: 1 },
  { key: 'BINANCE:XRPUSDT', symbol: 'XRPUSDT', display: 'XRPUSDT', name: 'XRP / TetherUS', exch: 'BINANCE', type: 'CRYPTO', tick: 0.0001, lot: 1 },
  // Mudrex Perpetual Futures (Live 24/7 Public REST + WebSocket — zero API key, CORS *)
  { key: 'MUDREX:BTCUSDT', symbol: 'BTCUSDT', display: 'BTCUSDT.P', name: 'Mudrex BTC/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.1, lot: 0.001 },
  { key: 'MUDREX:ETHUSDT', symbol: 'ETHUSDT', display: 'ETHUSDT.P', name: 'Mudrex ETH/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:SOLUSDT', symbol: 'SOLUSDT', display: 'SOLUSDT.P', name: 'Mudrex SOL/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.1 },
  { key: 'MUDREX:BNBUSDT', symbol: 'BNBUSDT', display: 'BNBUSDT.P', name: 'Mudrex BNB/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:XRPUSDT', symbol: 'XRPUSDT', display: 'XRPUSDT.P', name: 'Mudrex XRP/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.0001, lot: 1 },
  { key: 'MUDREX:DOGEUSDT', symbol: 'DOGEUSDT', display: 'DOGEUSDT.P', name: 'Mudrex DOGE/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.00001, lot: 1 },
  { key: 'MUDREX:SUIUSDT', symbol: 'SUIUSDT', display: 'SUIUSDT.P', name: 'Mudrex SUI/USDT Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.0001, lot: 1 },
  { key: 'MUDREX:XAUUSDT', symbol: 'XAUUSDT', display: 'XAUUSDT.P', name: 'Mudrex Gold (XAU/USDT) Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:XAGUSDT', symbol: 'XAGUSDT', display: 'XAGUSDT.P', name: 'Mudrex Silver (XAG/USDT) Perpetual Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.001, lot: 0.1 },
  { key: 'MUDREX:PAXGUSDT', symbol: 'PAXGUSDT', display: 'PAXGUSDT.P', name: 'Mudrex PAX Gold (PAXG/USDT) Futures', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:NVDAUSDT', symbol: 'NVDAUSDT', display: 'NVDA.P', name: 'Mudrex NVIDIA Futures (NVDA/USDT)', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:TSLAUSDT', symbol: 'TSLAUSDT', display: 'TSLA.P', name: 'Mudrex Tesla Futures (TSLA/USDT)', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'MUDREX:AAPLUSDT', symbol: 'AAPLUSDT', display: 'AAPL.P', name: 'Mudrex Apple Futures (AAPL/USDT)', exch: 'MUDREX', type: 'FUTURES', tick: 0.01, lot: 0.01 },
  { key: 'TVC:GOLD', symbol: 'GOLD', display: 'GOLD', name: 'Gold Futures', exch: 'TVC', type: 'COMMODITY', tick: 0.1, lot: 1, yahoo: 'GC=F' },
  { key: 'OANDA:EURUSD', symbol: 'EURUSD', display: 'EURUSD', name: 'Euro / US Dollar', exch: 'FX', type: 'FOREX', tick: 0.0001, lot: 1, yahoo: 'EURUSD=X' },
  { key: 'MT5:EURUSD', symbol: 'EURUSD', display: 'EURUSD', name: 'MT5 Euro / US Dollar', exch: 'MT5', type: 'FOREX', tick: 0.00001, lot: 0.01, yahoo: 'EURUSD=X' },
  { key: 'MT5:GBPUSD', symbol: 'GBPUSD', display: 'GBPUSD', name: 'MT5 British Pound / US Dollar', exch: 'MT5', type: 'FOREX', tick: 0.00001, lot: 0.01, yahoo: 'GBPUSD=X' },
  { key: 'MT5:USDJPY', symbol: 'USDJPY', display: 'USDJPY', name: 'MT5 US Dollar / Japanese Yen', exch: 'MT5', type: 'FOREX', tick: 0.001, lot: 0.01, yahoo: 'USDJPY=X' },
  { key: 'MT5:XAUUSD', symbol: 'XAUUSD', display: 'XAUUSD', name: 'MT5 Gold / US Dollar', exch: 'MT5', type: 'COMMODITY', tick: 0.01, lot: 0.01, yahoo: 'GC=F' },
  { key: 'MT5:XAGUSD', symbol: 'XAGUSD', display: 'XAGUSD', name: 'MT5 Silver / US Dollar', exch: 'MT5', type: 'COMMODITY', tick: 0.001, lot: 0.01, yahoo: 'SI=F' },
  { key: 'MT5:AUDUSD', symbol: 'AUDUSD', display: 'AUDUSD', name: 'MT5 Australian Dollar / US Dollar', exch: 'MT5', type: 'FOREX', tick: 0.00001, lot: 0.01, yahoo: 'AUDUSD=X' },
  { key: 'MT5:USDCAD', symbol: 'USDCAD', display: 'USDCAD', name: 'MT5 US Dollar / Canadian Dollar', exch: 'MT5', type: 'FOREX', tick: 0.00001, lot: 0.01, yahoo: 'USDCAD=X' },
  { key: 'MT5:USDCHF', symbol: 'USDCHF', display: 'USDCHF', name: 'MT5 US Dollar / Swiss Franc', exch: 'MT5', type: 'FOREX', tick: 0.00001, lot: 0.01, yahoo: 'USDCHF=X' },
  { key: 'MT5:GBPJPY', symbol: 'GBPJPY', display: 'GBPJPY', name: 'MT5 British Pound / Japanese Yen', exch: 'MT5', type: 'FOREX', tick: 0.001, lot: 0.01, yahoo: 'GBPJPY=X' },
  { key: 'MT5:EURJPY', symbol: 'EURJPY', display: 'EURJPY', name: 'MT5 Euro / Japanese Yen', exch: 'MT5', type: 'FOREX', tick: 0.001, lot: 0.01, yahoo: 'EURJPY=X' },
];

let mt5SymbolsCache = null;
let _mt5CatalogInflight = null;
async function getMt5Catalog() {
  if (mt5SymbolsCache) return mt5SymbolsCache;
  if (!shouldProbeLocalBridge()) return [];
  if (_mt5CatalogInflight) return _mt5CatalogInflight;
  _mt5CatalogInflight = (async () => {
  for (const base of getMt5BridgeUrls()) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), bridgeProbeTimeoutMs());
      const r = await fetch(`${base}/api/mt5/symbols`, { signal: ctrl.signal, mode: 'cors' });
      clearTimeout(t);
      markBridgeResult(r.ok);
      if (!r.ok) continue;
      const d = await r.json();
      if (Array.isArray(d?.symbols) && d.symbols.length > 0) {
        mt5SymbolsCache = d.symbols.map((s) => {
          const p = (s.p || '').toLowerCase();
          let type = 'FOREX';
          if (p.includes('metal') || /^(XAU|XAG|XPT|XPD)/i.test(s.s)) type = 'COMMODITY';
          else if (p.includes('crypto')) type = 'CRYPTO';
          else if (p.includes('ind') || p.includes('stock') || p.includes('cfd')) type = 'INDEX';
          return {
            key: `MT5:${s.s}`,
            symbol: s.s,
            display: s.s,
            name: s.d || s.s,
            exch: 'MT5',
            type,
            tick: s.pt || 0.00001,
            lot: s.vs || 0.01,
            canon: s.c || null,
          };
        });
        return mt5SymbolsCache;
      }
    } catch {
      markBridgeResult(false);
    }
  }
  return [];
  })();
  try {
    return await _mt5CatalogInflight;
  } finally {
    _mt5CatalogInflight = null;
  }
}

const FX_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD',
  'SGD', 'HKD', 'NOK', 'SEK', 'DKK', 'PLN', 'TRY', 'ZAR', 'MXN', 'CNH', 'INR',
]);
const CRYPTO_TICKERS = new Set([
  'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX', 'DOT', 'MATIC', 'POL',
  'LINK', 'LTC', 'SHIB', 'PEPE', 'SUI', 'TON', 'ARB', 'OP', 'NEAR', 'APT', 'UNI',
  'ATOM', 'TRX', 'FIL', 'AAVE', 'BCH', 'ETC', 'XLM', 'ALGO', 'ICP', 'VET',
]);

function isFxCode(sym) {
  const clean = String(sym || '').toUpperCase().replace(/[/\-_]/g, '');
  if (/^(XAUUSD|XAGUSD|XPTUSD|XPDUSD|XAUEUR|XTIUSD|XBRUSD|USOIL|UKOIL)$/.test(clean)) return true;
  if (clean.length === 6) {
    return FX_CURRENCIES.has(clean.slice(0, 3)) && FX_CURRENCIES.has(clean.slice(3, 6)) && clean.slice(0, 3) !== clean.slice(3, 6);
  }
  return false;
}

function normalizeBinanceSym(sym) {
  let s = String(sym || '').toUpperCase().replace(/[/\-\s]/g, '');
  if (/(USDT|USDC|BUSD|FDUSD)$/.test(s)) return s;
  if (s.length > 3 && (s.endsWith('BTC') || s.endsWith('ETH') || s.endsWith('BNB'))) return s;
  if (s.endsWith('USD') && s.length > 3) return s.replace(/USD$/, 'USDT');
  return `${s}USDT`;
}

function findInstrument(key) {
  if (!key) return INSTRUMENTS[0];
  const k = String(key).trim().toUpperCase();
  const exact = INSTRUMENTS.find((i) => i.key === k || i.symbol === k);
  if (exact) return exact;
  const [ex, rawSym] = k.includes(':') ? k.split(':') : ['', k];
  const sym = rawSym || k;
  if (ex === 'MUDREX') {
    const mSym = normalizeBinanceSym(sym);
    return {
      key: `MUDREX:${mSym}`,
      symbol: mSym,
      display: `${mSym}.P`,
      name: `Mudrex ${mSym} Futures`,
      exch: 'MUDREX',
      type: 'FUTURES',
      seg: 'FUTURES',
      tick: 0.01,
      lot: 0.01,
    };
  }
  const isCrypto =
    ex === 'BINANCE' ||
    ex === 'CRYPTO' ||
    (!ex && (
      CRYPTO_TICKERS.has(sym) ||
      (sym.endsWith('USD') && CRYPTO_TICKERS.has(sym.slice(0, -3))) ||
      /(USDT|USDC|BUSD|FDUSD)$/.test(sym) ||
      (sym.length > 3 && (sym.endsWith('BTC') || sym.endsWith('ETH')))
    ));
  if (isCrypto) {
    const bSym = normalizeBinanceSym(sym);
    return {
      key: `BINANCE:${bSym}`,
      symbol: bSym,
      display: bSym,
      name: bSym,
      exch: 'BINANCE',
      type: 'CRYPTO',
      seg: 'CRYPTO',
      tick: 0.01,
      lot: 1,
    };
  }
  const isFx =
    ex === 'MT5' ||
    ex === 'FX' ||
    ex === 'OANDA' ||
    ex === 'FOREX' ||
    ex === 'FOREXCOM' ||
    (!ex && isFxCode(sym));
  if (isFx) {
    return {
      key: `MT5:${sym}`,
      symbol: sym,
      display: sym,
      name: sym,
      exch: 'MT5',
      type: 'FOREX',
      seg: 'FX',
      tick: sym.includes('JPY') ? 0.001 : 0.00001,
      lot: 0.01,
    };
  }
  const finalEx = ex || 'NSE';
  return {
    key: k.includes(':') ? k : `${finalEx}:${sym}`,
    symbol: sym,
    display: sym,
    name: sym,
    exch: finalEx,
    seg: 'EQ',
    tick: 0.05,
    lot: 1,
  };
}

const NUMERIC_YAHOO_MAP = {
  'NSE:99926000': '^NSEI',
  'NSE:NIFTY': '^NSEI',
  'BSE:99919000': '^BSESN',
  'BSE:SENSEX': '^BSESN',
  'NSE:99926009': '^NSEBANK',
  'NSE:BANKNIFTY': '^NSEBANK',
  'NSE:99926037': '^CNXFIN',
  'NSE:FINNIFTY': '^CNXFIN',
  'NSE:99926017': '^INDIAVIX',
  'NSE:INDIAVIX': '^INDIAVIX',
  'NSE:2885': 'RELIANCE.NS',
  'NSE:1333': 'HDFCBANK.NS',
  'NSE:4963': 'ICICIBANK.NS',
  'NSE:1594': 'INFY.NS',
  'NSE:11536': 'TCS.NS',
  'NSE:3045': 'SBIN.NS',
};

function toYahooSym(key) {
  const ins = findInstrument(key);
  if (ins.yahoo) return ins.yahoo;
  const raw = ins.key;
  if (NUMERIC_YAHOO_MAP[raw]) return NUMERIC_YAHOO_MAP[raw];
  if (raw === 'TVC:GOLD' || raw === 'OANDA:XAUUSD' || raw === 'MT5:XAUUSD') return 'GC=F';
  if (raw === 'TVC:SILVER' || raw === 'OANDA:XAGUSD' || raw === 'MT5:XAGUSD') return 'SI=F';
  if (raw.startsWith('NSE:')) return `${raw.slice(4)}.NS`;
  if (raw.startsWith('BSE:')) return `${raw.slice(4)}.BO`;
  if (raw.startsWith('FX:') || raw.startsWith('OANDA:') || raw.startsWith('MT5:')) {
    const clean = raw.split(':')[1].replace(/\.P$/i, '').toUpperCase();
    return `${clean}=X`;
  }
  return `${ins.symbol}.NS`;
}

// ------------------------------------------------------------------ Shared Cloudflare R2 Archive Helpers
const _R2_ARCHIVE_TFS = new Set(['1m', '3m', '5m', '15m', '30m', '1H', '1h', '4H', '4h', '1D', 'D', '1W', 'W', '1M', 'M']);
const _R2_SYNC_TTL_MS = 30 * 60 * 1000;

export function toR2ArchiveKey(key) {
  const ins = findInstrument(key);
  if (!ins || ins.exch === 'MUDREX') return null;
  if (ins.exch === 'BINANCE') return { r2Key: ins.symbol, source: 'binance', srcTag: 'binance' };
  const ySym = toYahooSym(ins.key);
  if (!ySym || !/^[A-Z0-9^.=_-]{1,32}$/i.test(ySym)) return null;
  return { r2Key: ySym.toUpperCase(), source: 'yahoo', srcTag: 'free' };
}

export async function fetchR2ArchiveBars(key, tf) {
  if (!_R2_ARCHIVE_TFS.has(tf)) return null;
  const info = toR2ArchiveKey(key);
  if (!info) return null;
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 8000);
    const r = await fetch(
      `${CF_MARKET_PROXY}/api/bars-archive?key=${encodeURIComponent(info.r2Key)}&tf=${encodeURIComponent(tf)}`,
      { signal: ctrl.signal, mode: 'cors' }
    );
    clearTimeout(tm);
    if (!r.ok) return null;
    const j = await r.json();
    if (!Array.isArray(j?.bars) || j.bars.length === 0) return null;
    return {
      bars: j.bars,
      source: 'R2 Cloud Archive',
      src: info.srcTag,
      r2Key: info.r2Key,
      count: j.count || j.bars.length,
      oldestT: j.oldestT || j.bars[0]?.[0] || null,
      newestT: j.newestT || j.bars[j.bars.length - 1]?.[0] || null,
      updatedAt: j.updatedAt || '',
    };
  } catch {
    return null;
  }
}

export function triggerR2ArchiveSync(key, tf) {
  if (!_R2_ARCHIVE_TFS.has(tf)) return;
  const info = toR2ArchiveKey(key);
  if (!info) return;
  const guardKey = `mws_r2_sync_${info.r2Key}_${tf}`;
  try {
    const last = Number(sessionStorage.getItem(guardKey) || 0);
    if (Date.now() - last < _R2_SYNC_TTL_MS) return;
    sessionStorage.setItem(guardKey, String(Date.now()));
  } catch { /* ignore */ }
  fetch(`${CF_MARKET_PROXY}/api/bars-archive/sync`, {
    method: 'POST',
    mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: info.r2Key, tf, source: info.source }),
  }).catch(() => {});
}

function toTradingViewIndiaSym(key) {
  const ins = findInstrument(key);
  const s = (ins?.symbol || ins?.display || String(key).split(':').pop() || '').toUpperCase().replace(/\.(NS|BO)$/, '');
  const ex = (ins?.exch || (String(key).startsWith('BSE:') ? 'BSE' : 'NSE')).toUpperCase();
  if (!s) return null;
  if (s === 'NIFTY' || s === 'NIFTY50' || s === '^NSEI' || s === '99926000') return 'NSE:NIFTY';
  if (s === 'BANKNIFTY' || s === 'NIFTYBANK' || s === '^NSEBANK' || s === '99926009') return 'NSE:BANKNIFTY';
  if (s === 'FINNIFTY' || s === '^CNXFIN' || s === '99926037') return 'NSE:CNXFINANCE';
  if (s === 'SENSEX' || s === '^BSESN' || s === '99919000') return 'BSE:SENSEX';
  if (ex === 'BSE') return `BSE:${s}`;
  return `NSE:${s}`;
}

const _tvCache = new Map();
const _TV_CACHE_TTL_MS = 12000;

async function fetchTradingViewIndiaQuotes(keys) {
  const map = {};
  const now = Date.now();
  const pairs = [];
  for (const k of keys) {
    const tv = toTradingViewIndiaSym(k);
    if (!tv) continue;
    const hit = _tvCache.get(tv);
    if (hit && now - hit.ts < _TV_CACHE_TTL_MS) {
      map[k] = { ...hit.q };
    } else {
      pairs.push({ key: k, tv });
    }
  }
  if (!pairs.length) return map;
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 4500);
    const r = await fetch('https://scanner.tradingview.com/india/scan', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({
        symbols: { tickers: [...new Set(pairs.map((p) => p.tv))] },
        columns: ['close', 'change', 'change_abs', 'volume', 'open', 'high', 'low'],
      }),
    });
    clearTimeout(tm);
    if (!r.ok) return map;
    const d = await r.json();
    const rows = Array.isArray(d?.data) ? d.data : [];
    const byTv = {};
    for (const row of rows) {
      if (row?.s && Array.isArray(row.d) && row.d[0] > 0) {
        byTv[row.s] = row.d;
      }
    }
    const nowSec = Math.floor(Date.now() / 1000);
    for (const p of pairs) {
      const vals = byTv[p.tv];
      if (!vals) continue;
      const ltp = Number(vals[0] || 0);
      const chgp = Number(vals[1] || 0);
      const chg = Number(vals[2] || 0);
      const vol = Number(vals[3] || 0);
      const open = Number(vals[4] || ltp);
      const high = Number(vals[5] || ltp);
      const low = Number(vals[6] || ltp);
      const prev = ltp - chg;
      const q = { ltp, open, high, low, close: prev, chg, chgp, vol, t: nowSec, rx: nowSec, src: 'tv' };
      _tvCache.set(p.tv, { ts: now, q });
      map[p.key] = q;
    }
  } catch {
    // ignore
  }
  return map;
}

const CF_MARKET_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

const _BRIDGE_DOWN_KEY = 'mws_mt5_bridge_down_until';
const _BRIDGE_DOWN_TTL_MS = 90_000;
let _bridgeUp = null;
let _bridgeDownUntil = (() => {
  try { return Number(sessionStorage.getItem(_BRIDGE_DOWN_KEY) || 0); } catch { return 0; }
})();

function isLocalHostname() {
  return typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
}

function shouldProbeLocalBridge() {
  return Date.now() >= _bridgeDownUntil;
}

function bridgeProbeTimeoutMs() {
  return (_bridgeUp === true || isLocalHostname()) ? 1600 : 700;
}

function markBridgeResult(ok) {
  if (ok) {
    _bridgeUp = true;
    _bridgeDownUntil = 0;
    try { sessionStorage.removeItem(_BRIDGE_DOWN_KEY); } catch {}
  } else {
    _bridgeUp = false;
    _bridgeDownUntil = Date.now() + _BRIDGE_DOWN_TTL_MS;
    try { sessionStorage.setItem(_BRIDGE_DOWN_KEY, String(_bridgeDownUntil)); } catch {}
  }
}

function getMarketQuoteBases() {
  const localBases = shouldProbeLocalBridge() ? getMt5BridgeUrls() : [];
  return isLocalHostname() ? [...localBases, CF_MARKET_PROXY] : [CF_MARKET_PROXY, ...localBases];
}

async function fetchYahooQuote(key) {
  const ySym = toYahooSym(key);
  for (const base of getMarketQuoteBases()) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), base === CF_MARKET_PROXY ? 4500 : 2500);
      const r = await fetch(`${base}/api/stock-price?symbol=${encodeURIComponent(ySym)}`, { signal: ctrl.signal, mode: 'cors' });
      clearTimeout(tm);
      if (!r.ok) continue;
      const d = await r.json();
      if (d && d.currentPrice > 0) {
        const ltp = Number(d.currentPrice);
        const chgp = Number(d.dayChangePercent || 0);
        const prev = chgp ? ltp / (1 + chgp / 100) : ltp;
        const chg = ltp - prev;
        const nowSec = Math.floor(Date.now() / 1000);
        return { ltp, open: prev, high: ltp, low: ltp, close: prev, chg, chgp, vol: 0, t: nowSec, rx: nowSec, src: 'free' };
      }
    } catch {
      // try next
    }
  }
  // Direct CORS-enabled TradingView India Scanner fallback (works on Firebase Hosting without localhost:3000)
  const tvMap = await fetchTradingViewIndiaQuotes([key]);
  if (tvMap[key]) return tvMap[key];

  // Last-resort proxy fallback
  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=1m&range=1d`;
  for (const pUrl of [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
  ]) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch(pUrl, { signal: ctrl.signal });
      clearTimeout(tm);
      if (!r.ok) continue;
      const data = await r.json();
      const meta = data?.chart?.result?.[0]?.meta;
      const ltp = Number(meta?.regularMarketPrice || meta?.previousClose || 0);
      if (ltp > 0) {
        const prev = Number(meta?.chartPreviousClose || meta?.previousClose || ltp);
        const chg = ltp - prev;
        const chgp = prev ? (chg / prev) * 100 : 0;
        const nowSec = Math.floor(Date.now() / 1000);
        return { ltp, open: prev, high: ltp, low: ltp, close: prev, chg, chgp, vol: 0, t: nowSec, rx: nowSec, src: 'free' };
      }
    } catch {
      // try next proxy
    }
  }
  return null;
}

// ------------------------------------------------------------------ LocalStorage Doc Store
function readStore(name, def) {
  try {
    const raw = localStorage.getItem(`mws.store.${name}`);
    return raw ? JSON.parse(raw) : def;
  } catch {
    return def;
  }
}
function writeStore(name, val) {
  try {
    localStorage.setItem(`mws.store.${name}`, JSON.stringify(val));
  } catch {
    // ignore
  }
}

function mapBinanceTf(tf) {
  if (tf === '1H') return '1h';
  if (tf === '2H') return '2h';
  if (tf === '4H') return '4h';
  if (tf === '6H') return '6h';
  if (tf === '8H') return '8h';
  if (tf === '12H') return '12h';
  if (tf === '1D' || tf === 'D') return '1d';
  if (tf === '3D') return '3d';
  if (tf === '1W' || tf === 'W') return '1w';
  if (tf === '1M' || tf === 'M') return '1M';
  return tf;
}

function getMt5BridgeUrls() {
  const custom = (() => { try { return localStorage.getItem('mws_local_mt5_url'); } catch { return ''; } })();
  const list = [];
  if (custom) list.push(custom.replace(/\/$/, ''));
  if (isLocalHostname()) {
    list.push('');
    list.push('http://localhost:3000');
  } else {
    // Single fast loopback probe instead of double sequential timeouts on HTTPS hosting
    list.push('http://localhost:3000');
  }
  return [...new Set(list)];
}

async function fetchLocalMt5Bars(symbol, tf) {
  if (!shouldProbeLocalBridge()) return null;
  for (const base of getMt5BridgeUrls()) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), bridgeProbeTimeoutMs());
      const r = await fetch(`${base}/api/mt5/history?symbol=${encodeURIComponent(symbol)}&tf=${encodeURIComponent(tf)}&count=1000`, {
        signal: ctrl.signal,
        mode: 'cors',
      });
      clearTimeout(t);
      if (!r.ok) { markBridgeResult(false); continue; }
      const j = await r.json();
      if (Array.isArray(j?.bars) && j.bars.length > 0) {
        markBridgeResult(true);
        return { bars: j.bars, source: j.source || 'MT5 Terminal Live', src: 'mt5', native: tf, aggregated: false, tz_offset: j.tz_offset || 0 };
      }
      markBridgeResult(false);
    } catch {
      markBridgeResult(false);
    }
  }
  return null;
}

async function fetchLocalMt5Ticks() {
  if (!shouldProbeLocalBridge()) return null;
  for (const base of getMt5BridgeUrls()) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), bridgeProbeTimeoutMs());
      const r = await fetch(`${base}/api/mt5/ticks`, { signal: ctrl.signal, mode: 'cors' });
      clearTimeout(t);
      if (!r.ok) { markBridgeResult(false); continue; }
      const j = await r.json();
      if (Array.isArray(j?.t)) { markBridgeResult(true); return { base, data: j }; }
      markBridgeResult(false);
    } catch {
      markBridgeResult(false);
    }
  }
  return null;
}

let metaApiRegionCache = null;
async function getMetaApiRegion(token, accountId) {
  if (metaApiRegionCache) return metaApiRegionCache;
  try {
    const r = await fetch(`https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(accountId)}`, {
      headers: { 'auth-token': token },
    });
    if (r.ok) {
      const acc = await r.json();
      if (acc?.region) {
        metaApiRegionCache = acc.region;
        return acc.region;
      }
    }
  } catch {
    // ignore
  }
  return 'london';
}

function toBiquoteSym(symbol) {
  return String(symbol || '').replace(/^(MT5|FX):/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

function mapBiquoteTf(tf) {
  if (tf === '1m') return '1m';
  if (tf === '3m' || tf === '5m') return '5m';
  if (tf === '10m' || tf === '15m') return '15m';
  if (tf === '30m') return '30m';
  if (tf === '1H' || tf === '1h') return '1h';
  if (tf === '4H' || tf === '4h') return '4h';
  if (tf === '1W' || tf === 'W') return '1w';
  if (tf === '1M' || tf === 'M') return '1M';
  return '1d';
}

async function fetchBiquoteQuote(symbol) {
  const sym = toBiquoteSym(symbol);
  if (!sym) return null;
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(`https://biquote.io/api/${encodeURIComponent(sym)}`, { signal: ctrl.signal });
    clearTimeout(tm);
    if (!r.ok) return null;
    const d = await r.json();
    const ltp = Number(d?.bid || d?.mid || d?.ask || 0);
    if (!ltp) return null;
    const chgp = Number(d?.dayDiffPercent || 0);
    const prev = chgp ? ltp / (1 + chgp / 100) : ltp;
    const chg = ltp - prev;
    const nowSec = Math.floor(Date.now() / 1000);
    const t = d?.timestamp ? Math.floor(new Date(d.timestamp).getTime() / 1000) : nowSec;
    return {
      ltp,
      bid: Number(d.bid || ltp),
      ask: Number(d.ask || ltp),
      open: prev,
      high: Number(d.high || ltp),
      low: Number(d.low || ltp),
      close: prev,
      chg,
      chgp,
      vol: Number(d.volume || 0),
      t: Math.abs(nowSec - t) > 120 ? nowSec : t,
      rx: nowSec,
      src: 'biquote',
    };
  } catch {
    return null;
  }
}

async function fetchBiquoteBars(symbol, tf) {
  const sym = toBiquoteSym(symbol);
  if (!sym) return null;
  const iv = mapBiquoteTf(tf);
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`https://biquote.io/api/${encodeURIComponent(sym)}/ohlc?interval=${encodeURIComponent(iv)}&limit=500`, { signal: ctrl.signal });
    clearTimeout(tm);
    if (!r.ok) return null;
    const d = await r.json();
    const rows = Array.isArray(d?.bars) ? d.bars : [];
    if (!rows.length) return null;
    const bars = rows
      .map((b) => [Math.floor(new Date(b.openTime).getTime() / 1000), +b.open, +b.high, +b.low, +b.close, +(b.tickVolume || b.volume || 0)])
      .filter((b) => Number.isFinite(b[0]) && b[4] > 0)
      .sort((a, b) => a[0] - b[0]);
    if (!bars.length) return null;
    return { bars, source: 'BiQuote MT5 Live', src: 'biquote', native: tf, aggregated: false, pageable: true };
  } catch {
    return null;
  }
}

async function fetchMt5MetaApiBars(symbol, tf, skipLocal = false) {
  if (!skipLocal) {
    const localMt5 = await fetchLocalMt5Bars(symbol, tf);
    if (localMt5) return localMt5;
  }

  const token = localStorage.getItem('mws_metaapi_token') || '';
  const accountId = localStorage.getItem('mws_metaapi_account_id') || '';
  if (!token || !accountId) return null;
  const reg = await getMetaApiRegion(token, accountId);
  const metaTf = tf.toLowerCase();
  const url = `https://mt-market-data-client-api-v1.${reg}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(accountId)}/historical-market-data/symbols/${encodeURIComponent(symbol)}/timeframes/${encodeURIComponent(metaTf)}/candles?limit=500`;
  try {
    const r = await fetch(url, { headers: { 'auth-token': token } });
    if (!r.ok) return null;
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return {
      bars: rows.map((c) => [Math.floor(new Date(c.time).getTime() / 1000), c.open, c.high, c.low, c.close, c.tickVolume || c.volume || 0]),
      source: 'MT5 MetaApi Live',
      src: 'mt5',
      native: tf,
      aggregated: false,
    };
  } catch {
    return null;
  }
}

async function fetchFrankfurterFxBars(symbol) {
  const clean = symbol.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);
  if (clean.length !== 6) return null;
  const base = clean.slice(0, 3);
  const quote = clean.slice(3, 6);
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 365 * 86400 * 1000).toISOString().slice(0, 10);
  try {
    const r = await fetch(`https://api.frankfurter.app/${start}..${end}?from=${base}&to=${quote}`);
    if (!r.ok) return null;
    const d = await r.json();
    const rates = d?.rates || {};
    const dates = Object.keys(rates).sort();
    const bars = [];
    let prev = null;
    for (const dt of dates) {
      const c = rates[dt]?.[quote];
      if (!c) continue;
      const t = Math.floor(new Date(dt + 'T00:00:00Z').getTime() / 1000);
      const o = prev ?? c;
      const hi = Math.max(o, c) * 1.0012;
      const lo = Math.min(o, c) * 0.9988;
      bars.push([t, o, hi, lo, c, 1000]);
      prev = c;
    }
    if (bars.length > 0) {
      return { bars, source: 'ECB Forex Reference · Live', src: 'fx', native: '1D', aggregated: false };
    }
  } catch {
    // ignore
  }
  return null;
}

const UPSTOX_KEY_MAP = {
  'NSE:99926000': 'NSE_INDEX|Nifty 50',
  'NSE:NIFTY': 'NSE_INDEX|Nifty 50',
  'BSE:99919000': 'BSE_INDEX|SENSEX',
  'BSE:SENSEX': 'BSE_INDEX|SENSEX',
  'NSE:99926009': 'NSE_INDEX|Nifty Bank',
  'NSE:BANKNIFTY': 'NSE_INDEX|Nifty Bank',
  'NSE:99926037': 'NSE_INDEX|Nifty Fin Service',
  'NSE:FINNIFTY': 'NSE_INDEX|Nifty Fin Service',
  'NSE:99926017': 'NSE_INDEX|India VIX',
  'NSE:INDIAVIX': 'NSE_INDEX|India VIX',
  'NSE:RELIANCE': 'NSE_EQ|INE002A01018',
  'NSE:HDFCBANK': 'NSE_EQ|INE040A01034',
  'NSE:ICICIBANK': 'NSE_EQ|INE090A01021',
  'NSE:INFY': 'NSE_EQ|INE009A01021',
  'NSE:TCS': 'NSE_EQ|INE467B01029',
  'NSE:SBIN': 'NSE_EQ|INE062A01020',
  'NSE:BHARTIARTL': 'NSE_EQ|INE397D01024',
  'NSE:ITC': 'NSE_EQ|INE154A01025',
  'NSE:LT': 'NSE_EQ|INE018A01030',
  'NSE:BAJFINANCE': 'NSE_EQ|INE296A01024',
  'NSE:AXISBANK': 'NSE_EQ|INE238A01034',
  'NSE:WIPRO': 'NSE_EQ|INE075A01022',
  'NSE:TATAMOTORS': 'NSE_EQ|INE155A01022',
  'NSE:MARUTI': 'NSE_EQ|INE585B01010',
  'NSE:SUNPHARMA': 'NSE_EQ|INE044A01036',
  'NSE:ADANIENT': 'NSE_EQ|INE423A01024',
};

const UPSTOX_ISIN_MAP = {
  RELIANCE: 'INE002A01018',
  HDFCBANK: 'INE040A01034',
  ICICIBANK: 'INE090A01021',
  INFY: 'INE009A01021',
  TCS: 'INE467B01029',
  SBIN: 'INE062A01020',
  SBI: 'INE062A01020',
  BHARTIARTL: 'INE397D01024',
  ITC: 'INE154A01025',
  LT: 'INE018A01030',
  BAJFINANCE: 'INE296A01024',
  AXISBANK: 'INE238A01034',
  WIPRO: 'INE075A01022',
  TATAMOTORS: 'INE155A01022',
  MARUTI: 'INE585B01010',
  SUNPHARMA: 'INE044A01036',
  ADANIENT: 'INE423A01024',
  KOTAKBANK: 'INE237A01028',
  HINDUNILVR: 'INE030A01027',
  ASIANPAINT: 'INE021A01026',
  TITAN: 'INE280A01028',
  ULTRACEMCO: 'INE481G01011',
  NESTLEIND: 'INE239A01024',
  POWERGRID: 'INE752E01010',
  NTPC: 'INE733E01010',
  ONGC: 'INE213A01029',
  JSWSTEEL: 'INE019A01038',
  TATASTEEL: 'INE081A01020',
  TECHM: 'INE669C01036',
  HCLTECH: 'INE860A01027',
  'M&M': 'INE101A01026',
  ZOMATO: 'INE758T01015',
  ETERNAL: 'INE758T01015',
  ADANIPORTS: 'INE742F01042',
  COALINDIA: 'INE522F01014',
  BAJAJFINSV: 'INE918I01026',
  TRENT: 'INE849A01020',
  BEL: 'INE263A01024',
  HAL: 'INE066F01020',
  INDUSINDBK: 'INE095A01012',
  DRREDDY: 'INE089A01031',
  CIPLA: 'INE059A01026',
  EICHERMOT: 'INE066A01021',
  HEROMOTOCO: 'INE158A01026',
  GRASIM: 'INE047A01021',
  DIVISLAB: 'INE361B01024',
  APOLLOHOSP: 'INE437A01024',
  NIFTYBEES: 'INF204KB14I2',
  GOLDBEES: 'INF204KB17I5',
  LIQUIDBEES: 'INF732E01037',
};

let _deadUpstoxToken = '';
let _deadAngelToken = '';

function getActiveUpstoxToken() {
  const t = (localStorage.getItem('upstox_access_token') || '').trim();
  return t && t !== _deadUpstoxToken ? t : '';
}

function getActiveAngelCreds() {
  const jwt = (localStorage.getItem('angel_access_token') || '').trim();
  const apiKey = (localStorage.getItem('angel_api_key') || '').trim();
  if (!jwt || !apiKey || jwt === _deadAngelToken) return null;
  return { jwt, apiKey };
}

function indianSessionBucket(tsSec, bucketSec) {
  const IST = 19800;
  const ANCHOR = 555 * 60; // 09:15 IST NSE/BSE open
  const local = tsSec + IST;
  const day0 = Math.floor(local / 86400) * 86400;
  const base = day0 + ANCHOR;
  const a = local < base ? base - 86400 : base;
  return a - IST + Math.floor((local - a) / bucketSec) * bucketSec;
}

function toUpstoxKey(key) {
  const k = String(key || '').toUpperCase().trim();
  if (k.includes('|')) return key;
  if (UPSTOX_KEY_MAP[k]) return UPSTOX_KEY_MAP[k];
  const isBse = k.startsWith('BSE:') || k.endsWith('.BO');
  const clean = k.replace(/^(NSE|BSE):/, '').replace(/\.(NS|BO)$/, '').trim();
  const isin = UPSTOX_ISIN_MAP[clean];
  if (isin) return `${isBse ? 'BSE_EQ' : 'NSE_EQ'}|${isin}`;
  return null;
}

function aggregateUpstoxBars(bars, bucketSec) {
  if (!bucketSec || bucketSec <= 60) return bars;
  const out = [];
  let cur = null;
  for (const b of bars) {
    const dIst = new Date((b[0] + 19800) * 1000);
    const minIst = dIst.getUTCHours() * 60 + dIst.getUTCMinutes();
    // Skip flat zero-volume post-close auction placeholder bars (>= 15:30 IST)
    if (minIst >= 930 && (b[5] || 0) === 0 && b[1] === b[2] && b[2] === b[3] && b[3] === b[4]) continue;
    const bt = indianSessionBucket(b[0], bucketSec);
    if (!cur || bt !== cur[0]) {
      cur = [bt, b[1], b[2], b[3], b[4], b[5] || 0];
      out.push(cur);
    } else {
      cur[2] = Math.max(cur[2], b[2]);
      cur[3] = Math.min(cur[3], b[3]);
      cur[4] = b[4];
      cur[5] += b[5] || 0;
    }
  }
  return out;
}

async function fetchUpstoxJsonWithFallback(directUrl, proxyUrl, token, timeoutMs = 8000) {
  if (token) {
    try {
      const r = await fetch(directUrl, {
        headers: { 'Api-Version': '2.0', Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (r.ok) return { data: await r.json(), usedProxy: false };
      if (r.status === 401 || r.status === 403) _deadUpstoxToken = token;
    } catch {
      // fall back to Cloudflare Analytics proxy
    }
  }
  try {
    const r = await fetch(proxyUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (r.ok) return { data: await r.json(), usedProxy: true };
  } catch {
    // ignore
  }
  return null;
}

async function fetchUpstoxBars(key, tf, opts = {}) {
  const token = getActiveUpstoxToken();
  const uKey = toUpstoxKey(key);
  if (!uKey) return null;

  let interval = 'day';
  let daysBack = 1825;
  let maxWindowDays = 3650;
  let aggSec = 0;
  if (tf === '1m') { interval = '1minute'; daysBack = 5; maxWindowDays = 28; }
  else if (tf === '3m') { interval = '1minute'; daysBack = 7; maxWindowDays = 28; aggSec = 180; }
  else if (tf === '5m') { interval = '1minute'; daysBack = 14; maxWindowDays = 28; aggSec = 300; }
  else if (tf === '10m') { interval = '1minute'; daysBack = 14; maxWindowDays = 28; aggSec = 600; }
  else if (tf === '15m') { interval = '1minute'; daysBack = 14; maxWindowDays = 28; aggSec = 900; }
  else if (tf === '30m') { interval = '30minute'; daysBack = 60; maxWindowDays = 90; }
  else if (tf === '1H' || tf === '1h') { interval = '30minute'; daysBack = 90; maxWindowDays = 90; aggSec = 3600; }
  else if (tf === '1W' || tf === 'W') { interval = 'week'; daysBack = 1825; maxWindowDays = 3650; }
  else if (tf === '1M' || tf === 'M') { interval = 'month'; daysBack = 3650; maxWindowDays = 3650; }

  const endMs = opts.endSec ? opts.endSec * 1000 : Date.now();
  let startMs = opts.startSec ? opts.startSec * 1000 : (endMs - daysBack * 86400 * 1000);
  const maxSpanMs = maxWindowDays * 86400 * 1000;
  if (endMs - startMs > maxSpanMs) startMs = endMs - maxSpanMs;
  const toDate = new Date(endMs).toISOString().slice(0, 10);
  const fromDate = new Date(startMs).toISOString().slice(0, 10);

  try {
    const histDirect = `https://api.upstox.com/v2/historical-candle/${encodeURIComponent(uKey)}/${interval}/${toDate}/${fromDate}`;
    const histProxy = `${CF_MARKET_PROXY}/api/upstox/historical-data?instrument_key=${encodeURIComponent(uKey)}&interval=${encodeURIComponent(interval)}&to_date=${toDate}&from_date=${fromDate}`;
    const reqs = [fetchUpstoxJsonWithFallback(histDirect, histProxy, token, 9000)];
    if (!opts.endSec && (interval === '1minute' || interval === '30minute')) {
      const intraDirect = `https://api.upstox.com/v2/historical-candle/intraday/${encodeURIComponent(uKey)}/${interval}`;
      const intraProxy = `${CF_MARKET_PROXY}/api/upstox/historical-data?instrument_key=${encodeURIComponent(uKey)}&interval=${encodeURIComponent(interval)}`;
      reqs.push(fetchUpstoxJsonWithFallback(intraDirect, intraProxy, token, 9000));
    }
    const [histRes, intraRes] = await Promise.all(reqs);
    const mapCandles = (arr) =>
      (arr || []).map((c) => [Math.floor(new Date(c[0]).getTime() / 1000), +c[1], +c[2], +c[3], +c[4], +(c[5] || 0)]);

    const combined = [...mapCandles(histRes?.data?.data?.candles), ...mapCandles(intraRes?.data?.data?.candles)]
      .filter((b) => Number.isFinite(b[0]) && b[4] > 0)
      .sort((a, b) => a[0] - b[0]);

    // Deduplicate by timestamp
    const deduped = [];
    for (const b of combined) {
      if (deduped.length && deduped[deduped.length - 1][0] === b[0]) deduped[deduped.length - 1] = b;
      else deduped.push(b);
    }

    const finalBars = aggSec ? aggregateUpstoxBars(deduped, aggSec) : deduped;
    if (finalBars.length > 0) {
      const usedProxy = !!(histRes?.usedProxy ?? intraRes?.usedProxy ?? !token);
      return {
        bars: finalBars,
        source: usedProxy ? 'Upstox Analytics Live' : 'Upstox Live',
        src: 'upstox',
        native: tf,
        aggregated: !!aggSec,
        pageable: true,
      };
    }
  } catch {
    // ignore and fall back
  }
  return null;
}

async function fetchUpstoxQuote(key) {
  const token = getActiveUpstoxToken();
  const uKey = toUpstoxKey(key);
  if (!uKey) return null;
  try {
    const directUrl = `https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(uKey)}`;
    const proxyUrl = `${CF_MARKET_PROXY}/api/upstox/market-quote?symbol=${encodeURIComponent(uKey)}`;
    const res = await fetchUpstoxJsonWithFallback(directUrl, proxyUrl, token, 6000);
    const d = res?.data;
    const firstKey = d?.data ? Object.keys(d.data)[0] : null;
    const q = firstKey ? d.data[firstKey] : null;
    if (!q || q.last_price == null) return null;
    const ohlc = q.ohlc || {};
    const ltp = Number(q.last_price);
    const ohlcClose = Number(ohlc.close || ltp);
    const chg = q.net_change != null ? Number(q.net_change) : (ltp - ohlcClose);
    const prev = q.net_change != null ? (ltp - chg) : ohlcClose;
    const chgp = prev ? (chg / prev) * 100 : 0;
    const nowSec = Math.floor(Date.now() / 1000);
    return {
      ltp,
      open: Number(ohlc.open || ltp),
      high: Number(ohlc.high || ltp),
      low: Number(ohlc.low || ltp),
      close: prev,
      chg,
      chgp,
      vol: Number(q.volume || 0),
      oi: Number(q.oi || 0),
      atp: Number(q.average_price || ltp),
      uc: q.upper_circuit_limit || null,
      lc: q.lower_circuit_limit || null,
      t: nowSec,
      rx: nowSec,
      src: 'upstox',
    };
  } catch {
    return null;
  }
}

const ANGEL_TOKEN_MAP = {
  'NSE:99926000': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'NSE:NIFTY': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'BSE:99919000': { exchange: 'BSE', token: '99919000', tradingsymbol: 'SENSEX' },
  'BSE:SENSEX': { exchange: 'BSE', token: '99919000', tradingsymbol: 'SENSEX' },
  'NSE:99926009': { exchange: 'NSE', token: '99926009', tradingsymbol: 'Nifty Bank' },
  'NSE:BANKNIFTY': { exchange: 'NSE', token: '99926009', tradingsymbol: 'Nifty Bank' },
  'NSE:99926037': { exchange: 'NSE', token: '99926037', tradingsymbol: 'Nifty Fin Service' },
  'NSE:FINNIFTY': { exchange: 'NSE', token: '99926037', tradingsymbol: 'Nifty Fin Service' },
  'NSE:99926017': { exchange: 'NSE', token: '99926017', tradingsymbol: 'India VIX' },
  'NSE:INDIAVIX': { exchange: 'NSE', token: '99926017', tradingsymbol: 'India VIX' },
  'NSE:RELIANCE': { exchange: 'NSE', token: '2885', tradingsymbol: 'RELIANCE-EQ' },
  'NSE:HDFCBANK': { exchange: 'NSE', token: '1333', tradingsymbol: 'HDFCBANK-EQ' },
  'NSE:ICICIBANK': { exchange: 'NSE', token: '4963', tradingsymbol: 'ICICIBANK-EQ' },
  'NSE:INFY': { exchange: 'NSE', token: '1594', tradingsymbol: 'INFY-EQ' },
  'NSE:TCS': { exchange: 'NSE', token: '11536', tradingsymbol: 'TCS-EQ' },
  'NSE:SBIN': { exchange: 'NSE', token: '3045', tradingsymbol: 'SBIN-EQ' },
  'NSE:BHARTIARTL': { exchange: 'NSE', token: '10604', tradingsymbol: 'BHARTIARTL-EQ' },
  'NSE:ITC': { exchange: 'NSE', token: '1660', tradingsymbol: 'ITC-EQ' },
  'NSE:LT': { exchange: 'NSE', token: '11483', tradingsymbol: 'LT-EQ' },
  'NSE:BAJFINANCE': { exchange: 'NSE', token: '317', tradingsymbol: 'BAJFINANCE-EQ' },
  'NSE:AXISBANK': { exchange: 'NSE', token: '5900', tradingsymbol: 'AXISBANK-EQ' },
  'NSE:WIPRO': { exchange: 'NSE', token: '3787', tradingsymbol: 'WIPRO-EQ' },
  'NSE:TATAMOTORS': { exchange: 'NSE', token: '3456', tradingsymbol: 'TATAMOTORS-EQ' },
  'NSE:MARUTI': { exchange: 'NSE', token: '10999', tradingsymbol: 'MARUTI-EQ' },
  'NSE:SUNPHARMA': { exchange: 'NSE', token: '3351', tradingsymbol: 'SUNPHARMA-EQ' },
  'NSE:ADANIENT': { exchange: 'NSE', token: '25', tradingsymbol: 'ADANIENT-EQ' },
  'NSE:KOTAKBANK': { exchange: 'NSE', token: '1922', tradingsymbol: 'KOTAKBANK-EQ' },
  'NSE:HINDUNILVR': { exchange: 'NSE', token: '1394', tradingsymbol: 'HINDUNILVR-EQ' },
  'NSE:TITAN': { exchange: 'NSE', token: '3506', tradingsymbol: 'TITAN-EQ' },
  'NSE:ZOMATO': { exchange: 'NSE', token: '5097', tradingsymbol: 'ZOMATO-EQ' },
};

const angelResolvedCache = new Map();
async function toAngelInstrument(key) {
  const k = String(key || '').toUpperCase().trim();
  if (!k) return null;
  if (ANGEL_TOKEN_MAP[k]) return ANGEL_TOKEN_MAP[k];
  if (angelResolvedCache.has(k)) return angelResolvedCache.get(k);

  const [ex, sym] = k.includes(':') ? k.split(':') : ['NSE', k];
  if (/^\d+$/.test(sym)) {
    const res = { exchange: ex || 'NSE', token: sym, tradingsymbol: sym };
    angelResolvedCache.set(k, res);
    return res;
  }

  for (const base of getMt5BridgeUrls()) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 3000);
      const r = await fetch(`${base}/api/angel/search?q=${encodeURIComponent(sym)}`, { signal: ctrl.signal, mode: 'cors' });
      clearTimeout(tm);
      if (!r.ok) continue;
      const rows = await r.json();
      if (Array.isArray(rows) && rows.length > 0) {
        const match = rows.find((x) => x.exch_seg === (ex || 'NSE') && String(x.symbol).toUpperCase().startsWith(sym)) || rows[0];
        const res = { exchange: match.exch_seg || ex || 'NSE', token: match.token, tradingsymbol: match.symbol };
        angelResolvedCache.set(k, res);
        return res;
      }
    } catch {
      // try next
    }
  }
  return null;
}

async function fetchAngelBars(key, tf, opts = {}) {
  const creds = getActiveAngelCreds();
  if (!creds) return null;
  const { jwt, apiKey } = creds;
  const aIns = await toAngelInstrument(key);
  if (!aIns) return null;

  let interval = 'ONE_DAY';
  let daysBack = 2000;
  if (tf === '1m') { interval = 'ONE_MINUTE'; daysBack = 30; }
  else if (tf === '3m') { interval = 'THREE_MINUTE'; daysBack = 60; }
  else if (tf === '5m') { interval = 'FIVE_MINUTE'; daysBack = 100; }
  else if (tf === '10m') { interval = 'TEN_MINUTE'; daysBack = 100; }
  else if (tf === '15m') { interval = 'FIFTEEN_MINUTE'; daysBack = 180; }
  else if (tf === '30m') { interval = 'THIRTY_MINUTE'; daysBack = 180; }
  else if (tf === '1H' || tf === '1h') { interval = 'ONE_HOUR'; daysBack = 365; }

  const endMs = opts.endSec ? opts.endSec * 1000 : Date.now();
  const startMs = opts.startSec ? opts.startSec * 1000 : (endMs - daysBack * 86400 * 1000);
  const toDate = new Date(endMs);
  const fromDate = new Date(startMs);
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

  for (const base of getMarketQuoteBases()) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), base === CF_MARKET_PROXY ? 6500 : 2500);
      const r = await fetch(`${base}/api/angel/historical`, {
        method: 'POST',
        signal: ctrl.signal,
        mode: 'cors',
        headers: {
          Authorization: `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          exchange: aIns.exchange,
          symboltoken: aIns.token,
          interval,
          fromdate: fmt(fromDate),
          todate: fmt(toDate),
        }),
      });
      clearTimeout(tm);
      if (r.status === 401) { _deadAngelToken = jwt; return null; }
      if (!r.ok) continue;
      const d = await r.json();
      if (d?.errorcode && ['AG8001', 'AG8002', 'AG8003', 'AB1010'].includes(String(d.errorcode))) {
        _deadAngelToken = jwt;
        return null;
      }
      if (d?.status && Array.isArray(d.data) && d.data.length > 0) {
        const bars = d.data.map((c) => [Math.floor(new Date(c[0]).getTime() / 1000), +c[1], +c[2], +c[3], +c[4], +(c[5] || 0)]);
        return { bars, source: 'Angel One Live', src: 'angel', native: tf, aggregated: false };
      }
    } catch {
      // try next
    }
  }
  return null;
}

async function fetchAngelQuote(key) {
  const creds = getActiveAngelCreds();
  if (!creds) return null;
  const { jwt, apiKey } = creds;
  const aIns = await toAngelInstrument(key);
  if (!aIns) return null;

  for (const base of getMarketQuoteBases()) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), base === CF_MARKET_PROXY ? 4000 : 2000);
      const r = await fetch(`${base}/api/angel/quote`, {
        method: 'POST',
        signal: ctrl.signal,
        mode: 'cors',
        headers: {
          Authorization: `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          exchange: aIns.exchange,
          tradingsymbol: aIns.tradingsymbol,
          symboltoken: aIns.token,
        }),
      });
      clearTimeout(tm);
      if (r.status === 401) { _deadAngelToken = jwt; return null; }
      if (!r.ok) continue;
      const d = await r.json();
      if (d?.errorcode && ['AG8001', 'AG8002', 'AG8003', 'AB1010'].includes(String(d.errorcode))) {
        _deadAngelToken = jwt;
        return null;
      }
      const q = d?.data;
      if (!q || q.ltp == null) continue;
      const ltp = Number(q.ltp);
      const prev = Number(q.close || ltp);
      const chg = prev ? ltp - prev : 0;
      const chgp = prev ? (chg / prev) * 100 : 0;
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        ltp,
        open: Number(q.open || ltp),
        high: Number(q.high || ltp),
        low: Number(q.low || ltp),
        close: prev,
        chg,
        chgp,
        vol: 0,
        t: nowSec,
        rx: nowSec,
        src: 'angel',
      };
    } catch {
      // try next
    }
  }
  return null;
}

// ------------------------------------------------------------------ Mudrex Public Futures Feed (REST + WS)
function toMudrexPair(symbol) {
  const s = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.endsWith('USDT')) return `${s.slice(0, -4)}/USDT`;
  if (s.endsWith('USD')) return `${s.slice(0, -3)}/USDT`;
  return `${s}/USDT`;
}

function mapMudrexTf(tf) {
  const t = String(tf || '1D');
  if (t === '1m') return { agg: '1m', stepSec: 60, targetSec: 0, spanDays: 1 };
  if (t === '3m') return { agg: '3t', stepSec: 180, targetSec: 0, spanDays: 3 };
  if (t === '5m') return { agg: '5t', stepSec: 300, targetSec: 0, spanDays: 5 };
  if (t === '10m') return { agg: '5t', stepSec: 300, targetSec: 600, spanDays: 5 };
  if (t === '15m') return { agg: '15t', stepSec: 900, targetSec: 0, spanDays: 15 };
  if (t === '30m') return { agg: '30t', stepSec: 1800, targetSec: 0, spanDays: 30 };
  if (t === '1H' || t === '1h') return { agg: '1h', stepSec: 3600, targetSec: 0, spanDays: 60 };
  if (t === '2H') return { agg: '1h', stepSec: 3600, targetSec: 7200, spanDays: 60 };
  if (t === '3H') return { agg: '1h', stepSec: 3600, targetSec: 10800, spanDays: 60 };
  if (t === '4H' || t === '4h') return { agg: '4h', stepSec: 14400, targetSec: 0, spanDays: 240 };
  if (t === '6H') return { agg: '1h', stepSec: 3600, targetSec: 21600, spanDays: 60 };
  if (t === '8H') return { agg: '4h', stepSec: 14400, targetSec: 28800, spanDays: 240 };
  if (t === '12H') return { agg: '4h', stepSec: 14400, targetSec: 43200, spanDays: 240 };
  if (t === '1W' || t === 'W' || t === '1w') return { agg: '1w', stepSec: 604800, targetSec: 0, spanDays: 3650 };
  if (t === '1M' || t === 'M') return { agg: '1d', stepSec: 86400, targetSec: 2592000, spanDays: 1400 };
  return { agg: '1d', stepSec: 86400, targetSec: 0, spanDays: 1400 };
}

function aggregateMudrexBars(rows, bucketSec) {
  if (!rows.length || !bucketSec) return rows;
  const out = [];
  for (const r of rows) {
    const bt = bucketSec === 2592000
      ? (() => { const d = new Date(r[0] * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; })()
      : Math.floor(r[0] / bucketSec) * bucketSec;
    const last = out[out.length - 1];
    if (last && last[0] === bt) {
      last[2] = Math.max(last[2], r[2]);
      last[3] = Math.min(last[3], r[3]);
      last[4] = r[4];
      last[5] += r[5] || 0;
    } else {
      out.push([bt, r[1], r[2], r[3], r[4], r[5] || 0]);
    }
  }
  return out;
}

async function fetchMudrexBars(symbol, tf, { startSec, endSec } = {}) {
  const pair = toMudrexPair(symbol);
  const pairKey = pair.toLowerCase();
  const cfg = mapMudrexTf(tf);
  const end = endSec || Math.floor(Date.now() / 1000);
  const start = startSec || (end - cfg.spanDays * 86400);
  try {
    const qs = new URLSearchParams({
      assets: pair,
      aggregation: cfg.agg,
      start_time: String(Math.max(1500000000, Math.floor(start))),
      end_time: String(Math.floor(end)),
    });
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch(`https://trade.mudrex.com/fapi/v1/price/kline?${qs.toString()}`, { signal: ctrl.signal });
    clearTimeout(tm);
    if (!r.ok) return null;
    const j = await r.json();
    const raw = j?.data?.asset_ticks?.[pairKey];
    if (!Array.isArray(raw)) return null;
    const mapped = raw
      .filter((x) => Array.isArray(x) && x.length >= 5)
      .map((x) => [Number(x[0]), +x[1], +x[2], +x[3], +x[4], +(x[5] || 0)])
      .sort((a, b) => a[0] - b[0]);
    const finalBars = cfg.targetSec ? aggregateMudrexBars(mapped, cfg.targetSec) : mapped;
    return {
      bars: finalBars,
      source: 'Mudrex Futures Live',
      src: 'mudrex',
      native: cfg.agg,
      aggregated: !!cfg.targetSec,
      pageable: mapped.length >= 100,
    };
  } catch {
    return null;
  }
}

async function fetchMudrexQuotes(keys) {
  const out = {};
  if (!keys.length) return out;
  const end = Math.floor(Date.now() / 1000);
  const start = end - 4 * 86400;
  // Mudrex supports up to 25 assets per call
  for (let i = 0; i < keys.length; i += 25) {
    const batch = keys.slice(i, i + 25);
    const pairMap = new Map();
    for (const k of batch) {
      const ins = findInstrument(k);
      const p = toMudrexPair(ins.symbol);
      pairMap.set(p.toLowerCase(), k);
    }
    try {
      const qs = new URLSearchParams({
        assets: [...pairMap.keys()].map((s) => s.toUpperCase()).join(','),
        aggregation: '1d',
        start_time: String(start),
        end_time: String(end),
      });
      const r = await fetch(`https://trade.mudrex.com/fapi/v1/price/kline?${qs.toString()}`);
      if (!r.ok) continue;
      const j = await r.json();
      const ticks = j?.data?.asset_ticks || {};
      for (const [pk, rows] of Object.entries(ticks)) {
        const key = pairMap.get(pk.toLowerCase());
        if (!key || !Array.isArray(rows) || !rows.length) continue;
        const last = rows[rows.length - 1];
        const prev = rows.length > 1 ? rows[rows.length - 2] : last;
        const ltp = +last[4];
        const prevClose = +prev[4];
        const chg = ltp - prevClose;
        const chgp = prevClose ? (chg / prevClose) * 100 : 0;
        out[key] = {
          ltp,
          open: +last[1],
          high: +last[2],
          low: +last[3],
          close: prevClose,
          chg,
          chgp,
          vol: +(last[5] || 0),
          t: Math.floor(Date.now() / 1000),
          src: 'mudrex',
        };
      }
    } catch { /* ignore */ }
  }
  return out;
}

const _barsCache = new Map();
const _barsInflight = new Map();
const _BARS_CACHE_MAX = 80;

function barsCacheTtlMs(tf) {
  return ['1D', 'D', '1W', 'W', '1M', 'M'].includes(tf) ? 30_000 : 8_000;
}

async function fetchLiveBars(key, tf, opts = {}) {
  const ins = findInstrument(key);
  const startSec = Number.isFinite(Number(opts.start)) && Number(opts.start) > 0 ? Math.floor(Number(opts.start)) : null;
  const endSec = Number.isFinite(Number(opts.end)) && Number(opts.end) > 0 ? Math.floor(Number(opts.end)) : null;
  const hasRange = startSec != null || endSec != null;

  const cacheKey = hasRange ? null : `${ins.key}|${tf}`;
  if (cacheKey) {
    const hit = _barsCache.get(cacheKey);
    if (hit && Date.now() - hit.ts < barsCacheTtlMs(tf) && hit.res?.bars?.length) {
      return hit.res;
    }
    const inflight = _barsInflight.get(cacheKey);
    if (inflight) return inflight;
  }

  const run = (async () => {
  // Angel One Live first (when connected), then Upstox Live for Indian markets
  if (['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ins.exch)) {
    const angRes = await fetchAngelBars(ins.key, tf, { startSec, endSec });
    if (angRes) return angRes;
    const upxRes = await fetchUpstoxBars(ins.key, tf, { startSec, endSec });
    if (upxRes) return upxRes;
  }
  if (ins.exch === 'MT5' || ins.exch === 'FX') {
    if (!hasRange) {
      const localMt5 = await fetchLocalMt5Bars(ins.symbol, tf);
      if (localMt5) return localMt5;
      const mt5Res = await fetchMt5MetaApiBars(ins.symbol, tf, true);
      if (mt5Res) return mt5Res;
      const bqRes = await fetchBiquoteBars(ins.symbol, tf);
      if (bqRes) return bqRes;
      // Fall through to Yahoo Finance proxy history (FX =X spot, Gold/Silver GC=F/SI=F back-adjusted on seam)
    }
    // For hasRange=true, fall through to CF_MARKET_PROXY /api/yahoo/history backfill (ratio-adjusted in feed.js for metals!)
  }
  if (ins.exch === 'MUDREX') {
    const mx = await fetchMudrexBars(ins.symbol, tf, { startSec, endSec });
    if (mx) return mx;
    return { bars: [], source: 'Mudrex Futures Live', src: 'mudrex', native: tf, aggregated: false, pageable: false };
  }
  if (ins.exch === 'BINANCE') {
    const interval = mapBinanceTf(tf);
    const qs = new URLSearchParams({ symbol: ins.symbol, interval, limit: '1000' });
    if (startSec != null) qs.set('startTime', String(startSec * 1000));
    if (endSec != null) qs.set('endTime', String(endSec * 1000));
    const urls = [
      `https://data-api.binance.vision/api/v3/klines?${qs.toString()}`,
      `https://api.binance.com/api/v3/klines?${qs.toString()}`,
      `https://api1.binance.com/api/v3/klines?${qs.toString()}`,
    ];
    for (const u of urls) {
      try {
        const r = await fetch(u);
        if (!r.ok) continue;
        const rows = await r.json();
        if (Array.isArray(rows)) {
          return {
            bars: rows.map((x) => [Math.floor(x[0] / 1000), +x[1], +x[2], +x[3], +x[4], +x[5]]),
            source: 'Binance Live',
            src: 'binance',
            native: tf,
            aggregated: false,
            pageable: rows.length >= 200,
          };
        }
      } catch {
        // try next
      }
    }
  }

  const ySym = toYahooSym(key);
  const rangeQs = `${startSec != null ? `&start=${startSec}` : ''}${endSec != null ? `&end=${endSec}` : ''}`;
  // 1. Try Cloudflare Worker / local Express proxy
  for (const base of getMarketQuoteBases()) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), base === CF_MARKET_PROXY ? 5500 : 1800);
      const r = await fetch(`${base}/api/yahoo/history?symbol=${encodeURIComponent(ySym)}&tf=${encodeURIComponent(tf)}${rangeQs}`, { signal: ctrl.signal });
      clearTimeout(tm);
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j?.bars) && j.bars.length > 0) {
          const isIndian = ['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ins.exch);
          let bars = j.bars.map((b) => [b.timestamp > 1e12 ? Math.floor(b.timestamp / 1000) : b.timestamp, b.open, b.high, b.low, b.close, b.volume || 0]);
          if (isIndian && !['1D', 'D', '1W', 'W', '1M', 'M'].includes(tf)) {
            bars = bars.filter((b) => {
              const dIst = new Date((b[0] + 19800) * 1000);
              const minIst = dIst.getUTCHours() * 60 + dIst.getUTCMinutes();
              return !(minIst >= 930 && b[5] === 0 && b[1] === b[2] && b[2] === b[3] && b[3] === b[4]);
            });
          }
          const olderFound = endSec == null ? true : bars.some((b) => b[0] < endSec);
          return {
            bars: endSec != null ? bars.filter((b) => b[0] <= endSec && (startSec == null || b[0] >= startSec)) : bars,
            source: 'Yahoo Finance · delayed',
            src: 'free',
            native: tf,
            aggregated: false,
            pageable: endSec == null ? true : olderFound,
          };
        }
      }
    } catch {
      // try next
    }
  }

  // If caller asked for an older range that proxy couldn't supply, stop cleanly (don't fake latest bars as old bars)
  if (hasRange) {
    return { bars: [], source: 'Yahoo Finance · delayed', src: 'free', native: tf, aggregated: false, pageable: false };
  }

  // 2. CORS-safe Yahoo Finance fallback for static Firebase Hosting
  let interval = '1d';
  let range = '10y';
  if (tf === '1m') { interval = '1m'; range = '7d'; }
  else if (tf === '3m' || tf === '5m') { interval = '5m'; range = '60d'; }
  else if (tf === '15m') { interval = '15m'; range = '60d'; }
  else if (tf === '30m') { interval = '30m'; range = '60d'; }
  else if (tf === '1H' || tf === '1h') { interval = '1h'; range = '730d'; }
  else if (tf === '1W' || tf === 'W') { interval = '1wk'; range = 'max'; }
  else if (tf === '1M' || tf === 'M') { interval = '1mo'; range = 'max'; }

  const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySym)}?interval=${interval}&range=${range}`;
  for (const pUrl of [
    `https://api.allorigins.win/raw?url=${encodeURIComponent(target)}`,
  ]) {
    try {
      const ctrl = new AbortController();
      const tm = setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch(pUrl, { signal: ctrl.signal });
      clearTimeout(tm);
      if (!r.ok) continue;
      const d = await r.json();
      const res0 = d?.chart?.result?.[0];
      const ts = res0?.timestamp || [];
      const q = res0?.indicators?.quote?.[0] || {};
      const bars = [];
      for (let i = 0; i < ts.length; i++) {
        if (q.open?.[i] != null && q.close?.[i] != null) {
          bars.push([ts[i], q.open[i], q.high[i], q.low[i], q.close[i], q.volume?.[i] ?? 0]);
        }
      }
      if (bars.length > 0) {
        return { bars, source: 'Yahoo Finance · delayed', src: 'free', native: tf, aggregated: false, pageable: false };
      }
    } catch {
      // next proxy
    }
  }

  // Fallback for Firebase Hosting without localhost:3000: seed from TradingView India Scanner live quote
  const tvMap = await fetchTradingViewIndiaQuotes([key]);
  const tvq = tvMap[key];
  if (tvq && tvq.ltp > 0) {
    const nowSec = Math.floor(Date.now() / 1000);
    const prevT = nowSec - 86400;
    return {
      bars: [
        [prevT, tvq.close, tvq.close, tvq.close, tvq.close, 0],
        [nowSec, tvq.open || tvq.ltp, tvq.high || tvq.ltp, tvq.low || tvq.ltp, tvq.ltp, tvq.vol || 0],
      ],
      source: 'TradingView India Live',
      src: 'tv',
      native: tf,
      aggregated: false,
    };
  }

  return { bars: [], source: 'No data', src: 'free', native: tf, aggregated: false };
  })();

  if (!cacheKey) return run;
  _barsInflight.set(cacheKey, run);
  try {
    const res = await run;
    if (res?.bars?.length) {
      if (_barsCache.size >= _BARS_CACHE_MAX) {
        const oldest = _barsCache.keys().next().value;
        if (oldest !== undefined) _barsCache.delete(oldest);
      }
      _barsCache.set(cacheKey, { ts: Date.now(), res });
    }
    return res;
  } finally {
    _barsInflight.delete(cacheKey);
  }
}

async function fetchLiveQuotes(keysCsv) {
  const keys = String(keysCsv || '').split(',').map((s) => s.trim()).filter(Boolean);
  const quotes = {};
  // Prefer official live Upstox Analytics quotes for mapped Indian symbols; use TradingView India Scanner only for unmapped symbols
  const unmappedIndian = keys.filter((k) => ['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(findInstrument(k).exch) && !toUpstoxKey(k));
  if (unmappedIndian.length > 0) {
    Object.assign(quotes, await fetchTradingViewIndiaQuotes(unmappedIndian));
  }
  const mudrexKeys = keys.filter((k) => findInstrument(k).exch === 'MUDREX');
  if (mudrexKeys.length > 0) {
    Object.assign(quotes, await fetchMudrexQuotes(mudrexKeys));
  }
  const hasFxKeys = keys.some((k) => { const ex = findInstrument(k).exch; return ex === 'MT5' || ex === 'FX'; });
  const sharedLocalTicks = hasFxKeys ? await fetchLocalMt5Ticks() : null;
  await Promise.all(keys.map(async (k) => {
    if (quotes[k]) return;
    const ins = findInstrument(k);
    if (ins.exch === 'MUDREX') return;
    if (ins.exch === 'BINANCE') {
      for (const host of ['https://data-api.binance.vision', 'https://api.binance.com']) {
        try {
          const r = await fetch(`${host}/api/v3/ticker/24hr?symbol=${ins.symbol}`, { signal: AbortSignal.timeout(4500) });
          if (r.ok) {
            const t = await r.json();
            const ltp = parseFloat(t.lastPrice);
            const chg = parseFloat(t.priceChange);
            const chgp = parseFloat(t.priceChangePercent);
            quotes[k] = {
              ltp,
              open: parseFloat(t.openPrice),
              high: parseFloat(t.highPrice),
              low: parseFloat(t.lowPrice),
              close: parseFloat(t.prevClosePrice),
              chg,
              chgp,
              vol: parseFloat(t.volume),
              t: Math.floor(Date.now() / 1000),
            };
            return;
          }
        } catch {
          // try next
        }
      }
    }
    if (ins.exch === 'MT5' || ins.exch === 'FX') {
      const match = sharedLocalTicks?.data?.t?.find((x) => x.s === ins.symbol || String(x.s).toUpperCase().startsWith(ins.symbol.toUpperCase()));
      if (match && match.b > 0) {
        const prev = match.pc || match.o || match.b;
        const chg = match.b - prev;
        const chgp = prev ? (chg / prev) * 100 : 0;
        const off = sharedLocalTicks.data.off || 0;
        quotes[k] = {
          ltp: match.b,
          bid: match.b,
          ask: match.a,
          open: match.o || match.b,
          high: match.h || match.b,
          low: match.lo || match.b,
          close: prev,
          chg,
          chgp,
          vol: match.v || 0,
          t: match.ms ? Math.floor(match.ms / 1000) - off : Math.floor(Date.now() / 1000),
          src: 'mt5',
        };
        return;
      }
      const bq = await fetchBiquoteQuote(ins.symbol);
      if (bq) {
        quotes[k] = bq;
        return;
      }
      return;
    }
    if (['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ins.exch)) {
      const aq = await fetchAngelQuote(k);
      if (aq) {
        quotes[k] = aq;
        return;
      }
      const uq = await fetchUpstoxQuote(k);
      if (uq) {
        quotes[k] = uq;
        return;
      }
      const yq = await fetchYahooQuote(k);
      if (yq) {
        quotes[k] = yq;
        return;
      }
    }
    // Cached or Yahoo bar fallback
    try {
      const { bars } = await fetchLiveBars(k, '1D');
      if (bars.length > 0) {
        const last = bars[bars.length - 1];
        const prev = bars.length > 1 ? bars[bars.length - 2] : last;
        const chg = last[4] - prev[4];
        const chgp = prev[4] ? (chg / prev[4]) * 100 : 0;
        quotes[k] = {
          ltp: last[4],
          open: last[1],
          high: last[2],
          low: last[3],
          close: prev[4],
          chg,
          chgp,
          vol: last[5],
          t: last[0],
        };
      }
    } catch {
      // ignore
    }
  }));
  return quotes;
}

// ------------------------------------------------------------------ Local API Router
async function handleLocalApi(rawPath, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase();
  const url = new URL(rawPath, 'https://local.mws');
  const p = url.pathname;
  const q = url.searchParams;
  const body = opts.body;

  // Auth
  if (p === '/api/auth/me') {
    return {
      user: { id: 1, name: 'InvestMant Trader', email: 'trader@investmant.app' },
      data_source: { active: 'free' },
    };
  }
  if (p.startsWith('/api/auth/')) return { ok: true };

  // Docs CRUD (/api/docs/:kind or /api/docs/:kind/:id)
  if (p.startsWith('/api/docs/')) {
    const parts = p.slice('/api/docs/'.length).split('/').filter(Boolean);
    const kind = parts[0];
    const id = parts[1];
    const list = readStore(`docs_${kind}`, []);

    if (method === 'GET') {
      const normalizeWl = (wl) => {
        if (kind === 'watchlist' && wl?.data?.items) {
          wl.data.items = wl.data.items.map((it) => (typeof it === 'string' ? { key: it } : it)).filter((it) => it && (it.key || it.type === 'folder'));
        }
        return wl;
      };
      if (id) {
        const item = list.find((x) => String(x.id) === String(id));
        return normalizeWl(item || { id, data: {} });
      }
      if (kind === 'settings') {
        if (list.length === 0) {
          const s = readStore('docs_settings_obj', { theme: localStorage.getItem('mws.theme') || 'dark', tz: 'Asia/Kolkata' });
          const defSet = [{ id: 'default', name: 'prefs', data: s }];
          writeStore(`docs_${kind}`, defSet);
          return defSet;
        }
        return list;
      }
      if (kind === 'watchlist' && list.length === 0) {
        const defWl = [
          {
            id: 'main',
            name: 'Main',
            data: {
              name: 'Main',
              columns: ['ltp', 'chgp'],
              items: [
                { key: 'NSE:99926000' },
                { key: 'NSE:99926009' },
                { key: 'BSE:99919000' },
                { key: 'MT5:XAUUSD' },
                { key: 'MT5:EURUSD' },
                { key: 'MT5:GBPUSD' },
                { key: 'NSE:RELIANCE' },
                { key: 'NSE:HDFCBANK' },
                { key: 'NSE:TCS' },
                { key: 'BINANCE:BTCUSDT' },
                { key: 'BINANCE:ETHUSDT' },
              ],
            },
          },
        ];
        writeStore(`docs_${kind}`, defWl);
        return defWl;
      }
      return kind === 'watchlist' ? list.map(normalizeWl) : list;
    }
    if (method === 'POST' || method === 'PUT') {
      if (kind === 'settings') {
        const merged = Object.assign(readStore('docs_settings_obj', {}), body?.data || body || {});
        writeStore('docs_settings_obj', merged);
        return { id: 'default', data: merged };
      }
      const docId = id || body?.id || `${kind}_${Date.now()}`;
      const idx = list.findIndex((x) => String(x.id) === String(docId));
      const doc = { id: docId, name: body?.name || (idx >= 0 ? list[idx].name : docId), data: body?.data ?? body, updated_at: Date.now() };
      if (idx >= 0) list[idx] = doc;
      else list.push(doc);
      writeStore(`docs_${kind}`, list);
      return doc;
    }
    if (method === 'DELETE' && id) {
      writeStore(`docs_${kind}`, list.filter((x) => String(x.id) !== String(id)));
      return { ok: true };
    }
  }

  // Instruments
  if (p === '/api/instruments/search') {
    const query = (q.get('q') || '').trim().toLowerCase();
    const exchFilter = (q.get('exch') || '').trim().toUpperCase();
    const typeFilter = (q.get('type') || '').trim().toUpperCase();
    const limit = parseInt(q.get('limit') || '60', 10);

    // Merge built-in catalog + live MT5 terminal symbols
    const mt5List = await getMt5Catalog();
    const seen = new Set();
    const combined = [];
    for (const item of [...mt5List, ...INSTRUMENTS]) {
      if (!seen.has(item.key)) {
        seen.add(item.key);
        combined.push(item);
      }
    }

    let matches = combined.filter((i) => {
      if (exchFilter && i.exch.toUpperCase() !== exchFilter) return false;
      if (typeFilter && (i.type || '').toUpperCase() !== typeFilter) return false;
      if (!query) return true;
      return (
        i.symbol.toLowerCase().includes(query) ||
        i.display.toLowerCase().includes(query) ||
        i.name.toLowerCase().includes(query) ||
        i.key.toLowerCase().includes(query)
      );
    });

    // If user typed a query, also query Cloudflare stock-search / local Yahoo Search bridge
    if (query.length >= 2) {
      try {
        const cfRes = await fetch(`${CF_MARKET_PROXY}/api/stock-search?q=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(3500) });
        if (cfRes.ok) {
          const cfRows = await cfRes.json();
          if (Array.isArray(cfRows)) {
            for (const yr of cfRows) {
              const ex = String(yr.rawSymbol || '').endsWith('.BO') ? 'BSE'
                : String(yr.rawSymbol || '').endsWith('.NS') ? 'NSE'
                  : (yr.exch || 'NSE');
              const item = {
                key: `${ex}:${yr.symbol}`,
                symbol: yr.symbol,
                display: yr.symbol,
                name: yr.name || yr.symbol,
                exch: ex,
                type: 'EQ',
                tick: 0.05,
                lot: 1,
                yahoo: yr.rawSymbol,
              };
              if (exchFilter && item.exch !== exchFilter) continue;
              if (typeFilter && item.type !== typeFilter) continue;
              if (!seen.has(item.key)) {
                seen.add(item.key);
                matches.push(item);
              }
            }
          }
        }
      } catch {
        // ignore and try local bridge
      }
      for (const base of (shouldProbeLocalBridge() ? getMt5BridgeUrls() : [])) {
        try {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 1200);
          const r = await fetch(`${base}/api/yahoo/search?q=${encodeURIComponent(query)}`, { signal: ctrl.signal });
          clearTimeout(t);
          if (r.ok) {
            const yRows = await r.json();
            if (Array.isArray(yRows)) {
              for (const yr of yRows) {
                if (exchFilter && yr.exch !== exchFilter) continue;
                if (typeFilter && yr.type !== typeFilter) continue;
                if (!seen.has(yr.key)) {
                  seen.add(yr.key);
                  matches.push(yr);
                }
              }
            }
            break;
          }
        } catch {
          // try next
        }
      }
      if (matches.length === 0) {
        const up = query.toUpperCase();
        const customIns = findInstrument(up.includes(':') || !exchFilter ? up : `${exchFilter}:${up}`);
        matches.push({
          ...customIns,
          name: `${customIns.symbol} (Custom Lookup)`,
          type: customIns.type || typeFilter || (customIns.exch === 'BINANCE' ? 'CRYPTO' : customIns.exch === 'MT5' ? 'FOREX' : 'EQ'),
        });
      }
    }

    return matches.slice(0, limit);
  }
  if (p === '/api/instruments/get') {
    const k = String(q.get('key') || '');
    const kUp = k.toUpperCase();
    const builtIn = INSTRUMENTS.find((x) => x.key === kUp || x.symbol === kUp);
    if (builtIn) return builtIn;
    if (kUp.startsWith('MT5:') || kUp.startsWith('FX:')) {
      const mt5List = await getMt5Catalog();
      const foundMt5 = mt5List.find((x) => x.key === k || x.symbol === k);
      if (foundMt5) return foundMt5;
    }
    return findInstrument(k);
  }
  if (p === '/api/universe/NIFTY500') {
    return INSTRUMENTS.filter((i) => i.exch === 'NSE' || i.exch === 'BSE');
  }

  // History & Quote
  if (p === '/api/history') {
    return await fetchLiveBars(q.get('key') || 'NSE:99926000', q.get('tf') || '1D', {
      start: q.get('start'),
      end: q.get('end'),
    });
  }
  if (p === '/api/quote') {
    return await fetchLiveQuotes(q.get('keys') || '');
  }

  // Watchlist presets
  if (p.startsWith('/api/watchlists/presets')) {
    const presetList = [
      { name: 'nifty', label: 'Indian Indices', group: 'Indices', items: ['NSE:99926000', 'NSE:99926009', 'NSE:99926037', 'BSE:99919000', 'NSE:99926017'] },
      { name: 'bluechip', label: 'NSE Bluechips', group: 'Sectors', items: ['NSE:RELIANCE', 'NSE:HDFCBANK', 'NSE:ICICIBANK', 'NSE:INFY', 'NSE:TCS', 'NSE:SBIN'] },
      { name: 'forex', label: 'Forex (MT5)', group: 'Indices', items: ['MT5:EURUSD', 'MT5:GBPUSD', 'MT5:USDJPY', 'MT5:XAUUSD', 'MT5:XAGUSD', 'MT5:AUDUSD', 'MT5:GBPJPY'] },
      { name: 'crypto', label: 'Crypto Live (Binance)', group: 'Sectors', items: ['BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'BINANCE:SOLUSDT', 'BINANCE:BNBUSDT', 'BINANCE:XRPUSDT'] },
      { name: 'mudrex', label: 'Mudrex Futures (Live)', group: 'Indices', items: ['MUDREX:BTCUSDT', 'MUDREX:ETHUSDT', 'MUDREX:SOLUSDT', 'MUDREX:XAUUSDT', 'MUDREX:XAGUSDT', 'MUDREX:XRPUSDT', 'MUDREX:NVDAUSDT', 'MUDREX:TSLAUSDT'] },
    ];
    const sub = p.slice('/api/watchlists/presets'.length).replace(/^\//, '');
    if (sub) {
      const found = presetList.find((x) => x.name === sub) || presetList[0];
      return {
        name: found.name,
        label: found.label,
        count: found.items.length,
        source: 'InvestMant',
        asof: new Date().toISOString().slice(0, 10),
        members: found.items.map((k) => {
          const ins = findInstrument(k);
          return { key: ins.key, symbol: ins.symbol, ins };
        }),
      };
    }
    return presetList;
  }

  // Alerts (24x7 Cloudflare Worker + D1 when signed in / unlocked; localStorage fallback otherwise)
  if (p.startsWith('/api/alerts')) {
    try {
      const srv = await srvAlertsReq(p, { method, body });
      if (srv.ok) {
        if (p === '/api/alerts/channels' && srv.data && typeof srv.data === 'object') {
          return { ...srv.data, mode: 'cloud' };
        }
        return srv.data;
      }
      if (!srv.fallback) throw new ApiError(srv.error || 'Alert request failed', srv.status || 400);
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
    const alerts = readStore('alerts', []);
    if (p === '/api/alerts/channels') return { channels: ['app', 'browser', 'sound'], telegram: false, botConfigured: false, email: false, mode: 'local' };
    if (p === '/api/alerts/events') return [];
    if (method === 'GET') return alerts;
    if (method === 'POST') {
      const a = { id: Date.now(), status: 'active', ...body, created_at: Date.now() };
      alerts.push(a);
      writeStore('alerts', alerts);
      return a;
    }
    if (method === 'PUT') {
      const id = p.split('/').pop();
      const idx = alerts.findIndex((x) => String(x.id) === String(id));
      if (idx >= 0) {
        Object.assign(alerts[idx], body || {});
        writeStore('alerts', alerts);
        return alerts[idx];
      }
      return { ok: true };
    }
    if (method === 'DELETE') {
      const id = p.split('/').pop();
      writeStore('alerts', alerts.filter((x) => String(x.id) !== String(id)));
      return { ok: true };
    }
  }

  // Paper Trading
  if (p.startsWith('/api/paper/')) {
    const acc = readStore('paper_account', { cash: 1000000, equity: 1000000, realized_pnl: 0, positions: [], orders: [], fills: [], trades: [] });
    if (p === '/api/paper/account' || p === '/api/paper/summary') return acc;
    if (p === '/api/paper/orders') {
      if (method === 'POST') {
        const o = { id: Date.now(), status: 'FILLED', ...body, ts: Date.now() };
        acc.orders.unshift(o);
        writeStore('paper_account', acc);
        return o;
      }
      return acc.orders;
    }
    if (p === '/api/paper/fills') return acc.fills;
    if (p === '/api/paper/trades') return acc.trades;
    if (p === '/api/paper/brackets') return [];
    if (p === '/api/paper/journal') return [];
    if (p === '/api/paper/chart') return { orders: [], positions: [] };
    if (p === '/api/paper/reset') {
      const fresh = { cash: 1000000, equity: 1000000, realized_pnl: 0, positions: [], orders: [], fills: [], trades: [] };
      writeStore('paper_account', fresh);
      return fresh;
    }
    return { ok: true };
  }

  // Broker / Data Source / Events / Research / Screener / Scripts
  if (p === '/api/broker/status') return { connected: false, provider: 'free' };
  if (p === '/api/broker/holdings') return { items: [] };
  if (p === '/api/data/source') return { active: 'free', available: ['free'] };
  if (p === '/api/events') return { events: [] };
  if (p === '/api/research') return { key: q.get('key'), score: null, summary: 'Free data mode active.' };
  if (p === '/api/screener/run') return { rows: [] };
  if (p === '/api/library/scripts') return { items: [] };
  if (p === '/api/options/underlyings') return { items: ['NSE:99926000', 'NSE:99926009', 'NSE:99926037'] };

  return { ok: true };
}

export async function api(path, opts = {}) {
  const t0 = performance.now();
  try {
    const j = await handleLocalApi(path, opts);
    const ms = Math.round(performance.now() - t0);
    logLine('info', `${opts.method || 'GET'} ${path.split('?')[0]} → 200 (${ms} ms)`);
    return j;
  } catch (e) {
    logLine('error', `${opts.method || 'GET'} ${path.split('?')[0]} error: ${e.message}`);
    throw new ApiError(e.message || 'API error', 500);
  }
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body: body ?? {} });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const del = (p) => api(p, { method: 'DELETE' });

// ------------------------------------------------------------------ Live Ticks (Binance WebSocket for Crypto)
class Live extends Emitter {
  constructor() {
    super();
    this.refs = new Map();
    this.depth = new Map();
    this.ticks = new Map();
    this.state = 'connected';
    this.feed = 'live';
    this.lastMsg = Date.now();
    this._sockets = new Map();
  }
  connect() {
    this.state = 'connected';
    this.emit('status');
  }
  close() {
    for (const ws of this._sockets.values()) ws.close();
    this._sockets.clear();
  }
  send() {}
  sub(keys) {
    for (const k of keys) {
      const n = (this.refs.get(k) || 0) + 1;
      this.refs.set(k, n);
      if (n === 1) this._startStream(k);
    }
  }
  unsub(keys) {
    for (const k of keys) {
      const n = (this.refs.get(k) || 0) - 1;
      if (n <= 0) {
        this.refs.delete(k);
        const ws = this._sockets.get(k);
        if (ws) {
          ws.close();
          this._sockets.delete(k);
        }
      } else {
        this.refs.set(k, n);
      }
    }
  }
  _startStream(k) {
    const ins = findInstrument(k);
    if (['NSE', 'BSE', 'NFO', 'BFO', 'MCX', 'CDS'].includes(ins.exch)) {
      let busy = false;
      let tickCount = 0;
      const timer = setInterval(async () => {
        if (busy || document.hidden) return;
        busy = true;
        try {
          let q = null;
          // Sequential fallback: Angel (if live) -> Upstox (user token or Analytics proxy) -> Yahoo/TV scanner
          if (getActiveAngelCreds()) {
            q = await fetchAngelQuote(k);
          }
          if (!q && toUpstoxKey(k)) {
            q = await fetchUpstoxQuote(k);
          }
          if (!q && tickCount % 2 === 0) {
            q = await fetchYahooQuote(k);
          }
          tickCount++;
          if (q) {
            this.lastMsg = Date.now();
            this.ticks.set(k, q);
            this.emit('tick:' + k, q);
            this.emit('ticks', { [k]: q });
          }
        } catch {
          // keep polling
        } finally {
          busy = false;
        }
      }, 1500);
      this._sockets.set(k, { close: () => clearInterval(timer) });
      return;
    }
    if (ins.exch === 'MT5' || ins.exch === 'FX') {
      let fxBusy = false;
      let lastBqMs = 0;
      const timer = setInterval(async () => {
        if (fxBusy || document.hidden) return;
        fxBusy = true;
        try {
          const local = await fetchLocalMt5Ticks();
          if (local && Array.isArray(local.data.t)) {
            const match = local.data.t.find((x) => x.s === ins.symbol || String(x.s).toUpperCase().startsWith(ins.symbol.toUpperCase()));
            if (match && match.b > 0) {
              const off = local.data.off || 0;
              const nowSec = local.data.gmt || Math.floor(Date.now() / 1000);
              const rawT = match.ms ? Math.floor(match.ms / 1000) - off : nowSec;
              const t = Math.abs(nowSec - rawT) > 120 ? nowSec : rawT;
              const tick = {
                ltp: match.b,
                bid: match.b,
                ask: match.a,
                open: match.o || match.b,
                high: match.h || match.b,
                low: match.lo || match.b,
                close: match.pc || match.b,
                vol: match.v || 0,
                t,
                rx: Math.floor(Date.now() / 1000),
              };
              this.lastMsg = Date.now();
              this.ticks.set(k, tick);
              this.emit('tick:' + k, tick);
              this.emit('ticks', { [k]: tick });
              return;
            }
          }
          const token = localStorage.getItem('mws_metaapi_token') || '';
          const accountId = localStorage.getItem('mws_metaapi_account_id') || '';
          if (token && accountId) {
            if (Date.now() - lastBqMs < 1800) return;
            lastBqMs = Date.now();
            const reg = await getMetaApiRegion(token, accountId);
            const url = `https://mt-client-api-v1.${reg}.agiliumtrade.ai/users/current/accounts/${encodeURIComponent(accountId)}/symbols/${encodeURIComponent(ins.symbol)}/current-price`;
            const r = await fetch(url, { headers: { 'auth-token': token }, signal: AbortSignal.timeout(3500) });
            if (!r.ok) return;
            const p = await r.json();
            const ltp = p.bid ?? p.ask;
            if (ltp == null) return;
            const t = Math.floor(new Date(p.time || Date.now()).getTime() / 1000);
            const tick = { ltp, bid: p.bid, ask: p.ask, open: ltp, high: ltp, low: ltp, close: ltp, vol: 0, t, rx: Math.floor(Date.now() / 1000) };
            this.lastMsg = Date.now();
            this.ticks.set(k, tick);
            this.emit('tick:' + k, tick);
            this.emit('ticks', { [k]: tick });
            return;
          }
          if (Date.now() - lastBqMs < 2400) return;
          lastBqMs = Date.now();
          const bq = await fetchBiquoteQuote(ins.symbol);
          if (bq) {
            this.lastMsg = Date.now();
            this.ticks.set(k, bq);
            this.emit('tick:' + k, bq);
            this.emit('ticks', { [k]: bq });
          }
        } catch {
          // ignore
        } finally {
          fxBusy = false;
        }
      }, 650);
      this._sockets.set(k, { close: () => clearInterval(timer) });
      return;
    }
    if (ins.exch === 'MUDREX') {
      const mSym = ins.symbol.toLowerCase();
      let closed = false;
      let ws = null;
      let reconnTimer = null;
      let pingTimer = null;
      const connect = () => {
        if (closed) return;
        try {
          ws = new WebSocket('wss://trade.mudrex.com/fapi/v1/price/ws/linear');
          ws.onopen = () => {
            ws.send(JSON.stringify({ id: 1, method: 'SUBSCRIBE', params: ['ticker@1s'], assets: [mSym] }));
            clearInterval(pingTimer);
            pingTimer = setInterval(() => {
              try { if (ws?.readyState === 1) ws.send(JSON.stringify({ method: 'PING' })); } catch {}
            }, 20000);
          };
          ws.onmessage = (ev) => {
            try {
              const msg = JSON.parse(ev.data);
              if (msg?.stream !== 'ticker@1s' || !Array.isArray(msg.data)) return;
              const hit = msg.data.find((x) => String(x?.s || '').toLowerCase() === mSym);
              const ltp = Number(hit?.p);
              if (!Number.isFinite(ltp) || ltp <= 0) return;
              const nowSec = Math.floor(Date.now() / 1000);
              const prev = this.ticks.get(k);
              const tick = {
                ltp,
                mark: Number(hit?.mp) || ltp,
                open: prev?.open || ltp,
                high: prev?.high ? Math.max(prev.high, ltp) : ltp,
                low: prev?.low ? Math.min(prev.low, ltp) : ltp,
                close: prev?.close || ltp,
                vol: prev?.vol || 0,
                t: nowSec,
                rx: nowSec,
                src: 'mudrex',
              };
              this.lastMsg = Date.now();
              this.ticks.set(k, tick);
              this.emit('tick:' + k, tick);
              this.emit('ticks', { [k]: tick });
            } catch { /* ignore */ }
          };
          ws.onclose = () => {
            clearInterval(pingTimer);
            if (!closed) reconnTimer = setTimeout(connect, 2500);
          };
          ws.onerror = () => { try { ws.close(); } catch {} };
        } catch {
          if (!closed) reconnTimer = setTimeout(connect, 2500);
        }
      };
      connect();
      this._sockets.set(k, {
        close: () => {
          closed = true;
          clearTimeout(reconnTimer);
          clearInterval(pingTimer);
          try { ws?.close(); } catch {}
        },
      });
      return;
    }
    if (ins.exch !== 'BINANCE') return;
    let closed = false;
    let ws = null;
    let reconnTimer = null;
    const connect = () => {
      if (closed) return;
      try {
        ws = new WebSocket(`wss://stream.binance.com:9443/ws/${ins.symbol.toLowerCase()}@ticker`);
        ws.onmessage = (ev) => {
          try {
            const d = JSON.parse(ev.data);
            const ltp = parseFloat(d.c);
            const open = parseFloat(d.o);
            const high = parseFloat(d.h);
            const low = parseFloat(d.l);
            const vol = parseFloat(d.v);
            const t = Math.floor((d.E || Date.now()) / 1000);
            const tick = { ltp, open, high, low, close: parseFloat(d.x || open), vol, chg: parseFloat(d.p), chgp: parseFloat(d.P), t, rx: Math.floor(Date.now() / 1000) };
            this.lastMsg = Date.now();
            this.ticks.set(k, tick);
            this.emit('tick:' + k, tick);
            this.emit('ticks', { [k]: tick });
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (!closed) reconnTimer = setTimeout(connect, 2000);
        };
        ws.onerror = () => {
          try { ws.close(); } catch {}
        };
      } catch {
        if (!closed) reconnTimer = setTimeout(connect, 2000);
      }
    };
    connect();
    this._sockets.set(k, {
      close: () => {
        closed = true;
        clearTimeout(reconnTimer);
        try { ws?.close(); } catch {}
      },
    });
  }
  stale() {
    return false;
  }
}

export const live = new Live();
