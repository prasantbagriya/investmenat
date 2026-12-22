// Active multi-market universe scanned by the AI Demo ($100) autonomous paper trader.
export const ACTIVE_PAIRS = [
  // India (NSE / BSE)
  { key: 'NSE:99926000', label: 'NIFTY', group: 'india', tag: 'IN' },
  { key: 'NSE:99926009', label: 'BANKNIFTY', group: 'india', tag: 'IN' },
  { key: 'BSE:99919000', label: 'SENSEX', group: 'india', tag: 'IN' },
  { key: 'NSE:RELIANCE', label: 'RELIANCE', group: 'india', tag: 'IN' },
  { key: 'NSE:HDFCBANK', label: 'HDFCBANK', group: 'india', tag: 'IN' },
  { key: 'NSE:ICICIBANK', label: 'ICICIBANK', group: 'india', tag: 'IN' },
  { key: 'NSE:INFY', label: 'INFY', group: 'india', tag: 'IN' },
  { key: 'NSE:TCS', label: 'TCS', group: 'india', tag: 'IN' },
  { key: 'NSE:SBIN', label: 'SBIN', group: 'india', tag: 'IN' },
  { key: 'NSE:BHARTIARTL', label: 'BHARTIARTL', group: 'india', tag: 'IN' },
  { key: 'NSE:LT', label: 'LT', group: 'india', tag: 'IN' },
  // Forex & Metals (MT5 / BiQuote)
  { key: 'MT5:XAUUSD', label: 'XAUUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:XAGUSD', label: 'XAGUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:EURUSD', label: 'EURUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:GBPUSD', label: 'GBPUSD', group: 'forex', tag: 'FX' },
  { key: 'MT5:USDJPY', label: 'USDJPY', group: 'forex', tag: 'FX' },
  { key: 'MT5:GBPJPY', label: 'GBPJPY', group: 'forex', tag: 'FX' },
  { key: 'MT5:AUDUSD', label: 'AUDUSD', group: 'forex', tag: 'FX' },
  // Crypto (Binance Spot)
  { key: 'BINANCE:BTCUSDT', label: 'BTCUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:ETHUSDT', label: 'ETHUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:SOLUSDT', label: 'SOLUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:BNBUSDT', label: 'BNBUSDT', group: 'crypto', tag: 'CR' },
  { key: 'BINANCE:XRPUSDT', label: 'XRPUSDT', group: 'crypto', tag: 'CR' },
  // Mudrex Perpetual Futures (Live 24/7)
  { key: 'MUDREX:BTCUSDT', label: 'BTCUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:ETHUSDT', label: 'ETHUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:SOLUSDT', label: 'SOLUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:XAUUSDT', label: 'XAUUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:XAGUSDT', label: 'XAGUSDT.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:NVDAUSDT', label: 'NVDA.P', group: 'futures', tag: 'FUT' },
  { key: 'MUDREX:TSLAUSDT', label: 'TSLA.P', group: 'futures', tag: 'FUT' },
];

export const PAIR_BY_KEY = Object.fromEntries(ACTIVE_PAIRS.map((p) => [p.key, p]));
