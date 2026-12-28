import { proxyFetch } from '../utils/proxyFetch';

export interface AngelScrip {
  token: string;
  symbol: string;
  name: string;
  expiry: string;
  strike: string;
  lotsize: string;
  instrumenttype: string;
  exch_seg: string;
  tick_size: string;
}

export const ANGEL_TOKEN_MAP: Record<string, { exchange: string; token: string; tradingsymbol: string }> = {
  'NSE:99926000': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'NSE:NIFTY': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'NSE:NIFTY50': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'NIFTY': { exchange: 'NSE', token: '99926000', tradingsymbol: 'Nifty 50' },
  'BSE:99919000': { exchange: 'BSE', token: '99919000', tradingsymbol: 'SENSEX' },
  'BSE:SENSEX': { exchange: 'BSE', token: '99919000', tradingsymbol: 'SENSEX' },
  'SENSEX': { exchange: 'BSE', token: '99919000', tradingsymbol: 'SENSEX' },
  'NSE:99926009': { exchange: 'NSE', token: '99926009', tradingsymbol: 'Nifty Bank' },
  'NSE:BANKNIFTY': { exchange: 'NSE', token: '99926009', tradingsymbol: 'Nifty Bank' },
  'BANKNIFTY': { exchange: 'NSE', token: '99926009', tradingsymbol: 'Nifty Bank' },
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

export const resolveAngelInstrument = async (
  symbol: string
): Promise<{ exchange: string; token: string; tradingsymbol: string } | null> => {
  const raw = symbol.trim().toUpperCase();
  if (!raw) return null;
  if (ANGEL_TOKEN_MAP[raw]) return ANGEL_TOKEN_MAP[raw];

  const cleanNoExt = raw.replace(/\.(NS|BO)$/, '');
  const withNse = raw.includes(':') ? raw : raw.endsWith('.BO') ? `BSE:${cleanNoExt}` : `NSE:${cleanNoExt}`;
  if (ANGEL_TOKEN_MAP[withNse]) return ANGEL_TOKEN_MAP[withNse];

  const [ex, code] = withNse.split(':');
  if (/^\d+$/.test(code)) {
    return { exchange: ex || 'NSE', token: code, tradingsymbol: code };
  }

  try {
    const results = await searchAngelInstruments(cleanNoExt.replace(/^(NSE|BSE):/, ''));
    const exMatch = results.find((r) => r.exch_seg === (ex || 'NSE') && r.symbol.toUpperCase().startsWith(cleanNoExt.replace(/^(NSE|BSE):/, '')));
    const first = exMatch || results[0];
    if (first) {
      return { exchange: first.exch_seg || ex || 'NSE', token: first.token, tradingsymbol: first.symbol };
    }
  } catch {
    // ignore search error
  }
  return null;
};

export const searchAngelInstruments = async (query: string): Promise<AngelScrip[]> => {
  if (!query) return [];
  try {
    const res = await proxyFetch(`/api/angel/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) throw new Error('Failed to fetch from Angel proxy');
    return await res.json();
  } catch (error) {
    console.error('Angel Search Error:', error);
    return [];
  }
};

export const getAngelQuote = async (exchange: string, symbol: string, token: string) => {
  try {
    const jwt = localStorage.getItem('angel_access_token');
    const apiKey = localStorage.getItem('angel_api_key');
    if (!jwt || !apiKey) {
      console.warn("Cannot fetch Angel Quote: User is not logged in to Angel One.");
      return null;
    }

    let data: any = null;
    try {
      const res = await proxyFetch('/api/angel/quote', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json'
        } as any,
        body: JSON.stringify({
          exchange: exchange || 'NSE',
          tradingsymbol: symbol,
          symboltoken: token
        })
      });
      if (res.ok) data = await res.json();
    } catch {
      // fall through to direct browser CORS call
    }

    if (!data?.status || !data?.data) {
      const directRes = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/market/v1/quote/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-UserType': 'USER',
          'X-SourceID': 'WEB',
          'X-ClientLocalIP': '127.0.0.1',
          'X-ClientPublicIP': '127.0.0.1',
          'X-MACAddress': '00-00-00-00-00-00',
        },
        body: JSON.stringify({
          mode: 'FULL',
          exchangeTokens: { [exchange || 'NSE']: [token] }
        })
      });
      if (directRes.ok) {
        const directJson = await directRes.json();
        const fetched = directJson?.data?.fetched?.[0];
        if (fetched) data = { status: true, data: fetched };
      }
    }
    
    if (data?.status && data?.data) {
      const ltp = Number(data.data.ltp);
      const close = Number(data.data.close || ltp);
      const change = close ? ltp - close : 0;
      const changePercent = close ? (change / close) * 100 : 0;
      return {
        price: ltp,
        open: Number(data.data.open || ltp),
        high: Number(data.data.high || ltp),
        low: Number(data.data.low || ltp),
        close,
        change,
        changePercent: parseFloat(changePercent.toFixed(2)),
      };
    }
    return null;
  } catch (error) {
    console.error('Angel Quote Error:', error);
    return null;
  }
};

export const fetchAngelBars = async (exchange: string, symboltoken: string, timeframe: string) => {
  try {
    const jwt = localStorage.getItem('angel_access_token');
    const apiKey = localStorage.getItem('angel_api_key');
    if (!jwt || !apiKey) {
      console.warn("Cannot fetch Angel Historical Data: User is not logged in to Angel One.");
      return [];
    }

    let interval = 'ONE_DAY';
    let daysBack = 1000;
    
    // Map standard timeframes to Angel One intervals
    if (timeframe === '1m') { interval = 'ONE_MINUTE'; daysBack = 30; }
    else if (timeframe === '3m') { interval = 'THREE_MINUTE'; daysBack = 60; }
    else if (timeframe === '5m') { interval = 'FIVE_MINUTE'; daysBack = 100; }
    else if (timeframe === '10m') { interval = 'TEN_MINUTE'; daysBack = 100; }
    else if (timeframe === '15m') { interval = 'FIFTEEN_MINUTE'; daysBack = 100; }
    else if (timeframe === '30m') { interval = 'THIRTY_MINUTE'; daysBack = 100; }
    else if (timeframe === '1h' || timeframe === '1H') { interval = 'ONE_HOUR'; daysBack = 300; }
    else if (timeframe === '1D' || timeframe === '1d' || timeframe === 'D' || timeframe === '1W' || timeframe === 'W' || timeframe === '1M' || timeframe === 'M') {
      interval = 'ONE_DAY';
      daysBack = 2000;
    }

    const toDate = new Date();
    const fromDate = new Date();
    fromDate.setDate(toDate.getDate() - daysBack);

    const formatDate = (date: Date) => {
      const pad = (n: number) => n.toString().padStart(2, '0');
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };

    let data: any = null;
    try {
      const res = await proxyFetch('/api/angel/historical', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json'
        } as any,
        body: JSON.stringify({
          exchange: exchange || 'NSE',
          symboltoken,
          interval,
          fromdate: formatDate(fromDate),
          todate: formatDate(toDate)
        })
      });
      if (res.ok) data = await res.json();
    } catch {
      // fall through to direct browser CORS call
    }

    if (!data?.status || !Array.isArray(data?.data)) {
      const directRes = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/historical/v1/getCandleData', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${jwt}`,
          'X-PrivateKey': apiKey,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'X-UserType': 'USER',
          'X-SourceID': 'WEB',
          'X-ClientLocalIP': '127.0.0.1',
          'X-ClientPublicIP': '127.0.0.1',
          'X-MACAddress': '00-00-00-00-00-00',
        },
        body: JSON.stringify({
          exchange: exchange || 'NSE',
          symboltoken,
          interval,
          fromdate: formatDate(fromDate),
          todate: formatDate(toDate)
        })
      });
      if (directRes.ok) data = await directRes.json();
    }
    
    if (data.status && data.data && Array.isArray(data.data)) {
      return data.data.map((item: any) => ({
        timestamp: new Date(item[0]).getTime(),
        open: item[1],
        high: item[2],
        low: item[3],
        close: item[4],
        volume: item[5]
      }));
    }
    return [];
  } catch (error) {
    console.error('Angel Historical Error:', error);
    return [];
  }
};
