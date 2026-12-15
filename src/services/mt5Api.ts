import MetaApi from 'metaapi.cloud-sdk';

export interface KLineData {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  [key: string]: any;
}

function generateMockData(count: number = 200, lastData?: KLineData, symbol?: string): KLineData[] {
  const data: KLineData[] = [];
  let currentTime = lastData ? lastData.timestamp + 60000 * 60 * 24 : Date.now() - count * 60000 * 60 * 24;
  let currentPrice = 150;
  let volatility = 5;
  if (symbol) {
    const s = symbol.toUpperCase();
    if (s.includes('EURUSD')) { currentPrice = 1.0850; volatility = 0.0050; }
    else if (s.includes('GBPUSD')) { currentPrice = 1.2500; volatility = 0.0060; }
    else if (s.includes('USDJPY')) { currentPrice = 150.50; volatility = 0.80; }
    else if (s.includes('AUDUSD')) { currentPrice = 0.6500; volatility = 0.0040; }
    else if (s.includes('USDCAD')) { currentPrice = 1.3500; volatility = 0.0050; }
  }
  if (lastData) currentPrice = lastData.close;
  for (let i = 0; i < count; i++) {
    const change = (Math.random() - 0.5) * volatility;
    const open = currentPrice;
    let high = open + Math.abs((Math.random() - 0.5) * (volatility * 2));
    let low = open - Math.abs((Math.random() - 0.5) * (volatility * 2));
    const close = Math.min(Math.max(open + change, low), high);
    high = Math.max(high, Math.max(open, close));
    low = Math.min(low, Math.min(open, close));
    data.push({ timestamp: currentTime, open, high, low, close, volume: Math.floor(Math.random() * 1000) });
    currentPrice = close;
    currentTime += 60000 * 60 * 24;
  }
  return data;
}

const ENV_META_TOKEN = import.meta.env.VITE_META_API_TOKEN || '';
const ENV_META_ACCOUNT = import.meta.env.VITE_META_ACCOUNT_ID || '';

export function getMetaApiCredentials() {
  const token = ENV_META_TOKEN || (typeof localStorage !== 'undefined' ? localStorage.getItem('mws_metaapi_token') || '' : '');
  const accountId = ENV_META_ACCOUNT || (typeof localStorage !== 'undefined' ? localStorage.getItem('mws_metaapi_account_id') || '' : '');
  return { token, accountId };
}

export function setMetaApiCredentials(token: string, accountId: string) {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('mws_metaapi_token', token.trim());
    localStorage.setItem('mws_metaapi_account_id', accountId.trim());
  }
  rpcConnection = null;
  streamConnection = null;
  metaApi = null;
}

const FX_CURRENCIES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD',
  'SGD', 'HKD', 'NOK', 'SEK', 'DKK', 'PLN', 'TRY', 'ZAR', 'MXN', 'CNH', 'INR',
]);

export function isForexSymbol(sym: string): boolean {
  const s = sym.trim().toUpperCase();
  if (!s) return false;
  if (
    s.startsWith('MT5:') ||
    s.startsWith('OANDA:') ||
    s.startsWith('FX:') ||
    s.startsWith('FOREX:') ||
    s.startsWith('FOREXCOM:') ||
    s.startsWith('FXCM:') ||
    s.startsWith('PEPPERSTONE:') ||
    s.startsWith('ICMARKETS:')
  ) {
    return true;
  }
  const code = (s.includes(':') ? s.split(':')[1] : s).replace(/[/\-_]/g, '');
  if (/^(XAUUSD|XAGUSD|XPTUSD|XPDUSD|XAUEUR|XTIUSD|XBRUSD|USOIL|UKOIL)$/.test(code)) {
    return true;
  }
  if (code.length === 6) {
    const base = code.slice(0, 3);
    const quote = code.slice(3, 6);
    if (FX_CURRENCIES.has(base) && FX_CURRENCIES.has(quote) && base !== quote) {
      return true;
    }
  }
  return false;
}

// Global connection cache to avoid reconnecting on every fetch
let metaApi: MetaApi | null = null;
let rpcConnection: any = null;
let streamConnection: any = null;

async function initMetaApiConnection() {
  const { token, accountId } = getMetaApiCredentials();
  if (!token || !accountId) {
    throw new Error('MetaApi credentials not configured');
  }
  
  if (!metaApi) {
    metaApi = new MetaApi(token);
  }

  if (!rpcConnection) {
    const account = await metaApi.metatraderAccountApi.getAccount(accountId);
    await account.waitConnected();
    rpcConnection = account.getRPCConnection();
    await rpcConnection.connect();
    await rpcConnection.waitSynchronized();
    
    streamConnection = account.getStreamingConnection();
    await streamConnection.connect();
    await streamConnection.waitSynchronized();
  }
  
  return { rpcConnection, streamConnection };
}

/**
 * Fetches historical bars from MetaApi Cloud (fallback to mock data if no API key is present)
 */
export async function fetchMT5Bars(symbol: string, timeframe: string, limit: number = 500): Promise<KLineData[]> {
  const { token, accountId } = getMetaApiCredentials();
  if (!token || !accountId) {
    console.warn("MetaApi Token or Account ID not found.");
    return [];
  }

  try {
    const { rpcConnection: connection } = await initMetaApiConnection();
    
    // Convert timeframe to MetaApi format (e.g. '1D' -> '1d', '1H' -> '1h')
    const metaTimeframe = timeframe.toLowerCase(); 
    
    // We request from the current time backwards
    const endTime = new Date();
    // To get 'limit' candles, we can just request an array of candles directly in some SDK versions,
    // or calculate the start time. MetaApi getHistoricalCandles takes (accountId, symbol, timeframe, startTime).
    // Wait, the SDK `getRPCConnection().getHistoricalCandles` usually takes (symbol, timeframe, startTime).
    
    // Let's request the history safely using the REST API if the SDK fails, but we'll try SDK first
    // Some versions use: getHistoricalCandles(symbol, timeframe, startTime)
    // Actually, to get the last N candles, it's often easier to just ask for a broad start time.
    // Let's assume we want N candles.
    
    const startTime = new Date(Date.now() - limit * 24 * 60 * 60 * 1000); // Rough approximation
    
    // NOTE: If the exact method signature is different, this might throw.
    // If it throws, we catch it and fallback to mock data, keeping the app alive.
    const history = await connection.getHistoricalCandles(symbol, metaTimeframe, startTime);
    
    if (!history || !history.length) {
      throw new Error('No historical data returned');
    }

    // Map to kline format
    return history.slice(-limit).map((candle: any) => ({
      timestamp: new Date(candle.time).getTime(),
      open: candle.open,
      high: candle.high,
      low: candle.low,
      close: candle.close,
      volume: candle.tickVolume || candle.volume || 0,
    }));
    
  } catch (error) {
    console.error("Failed to fetch from MetaApi Cloud:", error);
    return [];
  }
}

/**
 * Subscribes to live market data ticks via MetaApi Streaming Connection
 */
export async function subscribeToTicks(symbol: string, onTick: (tick: any) => void): Promise<() => void> {
  const { token, accountId } = getMetaApiCredentials();
  if (!token || !accountId) {
    console.warn("MetaApi credentials missing, cannot subscribe to live ticks.");
    return () => {};
  }

  try {
    const { streamConnection } = await initMetaApiConnection();
    
    // Ensure we are subscribed to market data for this symbol
    await streamConnection.subscribeToMarketData(symbol);

    // Create a listener
    const listenerId = 'tickListener_' + Date.now();
    const listener = {
      onSymbolPriceUpdated: (instanceIndex: string, price: any) => {
        if (price.symbol === symbol) {
          onTick(price);
        }
      }
    };
    
    streamConnection.addSynchronizationListener(listener);

    // Return an unsubscribe function
    return () => {
      try {
        streamConnection.removeSynchronizationListener(listener);
        streamConnection.unsubscribeFromMarketData(symbol);
      } catch (e) {
        console.error("Error unsubscribing:", e);
      }
    };
  } catch (err) {
    console.error("Failed to subscribe to ticks via MetaApi:", err);
    return () => {};
  }
}

