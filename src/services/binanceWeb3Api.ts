import { proxyFetch } from '../utils/proxyFetch';

// Binance Web3 Developer API client (https://web3.binance.com/en/dev-docs/introduction)
// Signing rule: Base64(HMAC-SHA256(secretKey, timestamp + UPPERCASE_METHOD + '/build' + path + query + rawBody))

const BUILD_PREFIX = '/build';
let web3TimeOffsetMs = 0;

function extractWeb3ServerTimeMs(msg: string): number | null {
  const m = String(msg || '').match(/serverTime=([0-9TZ:.\-+]+)/i);
  if (!m) return null;
  // Truncate nanoseconds (9 fractional digits) to milliseconds for reliable Date.parse
  const isoMs = m[1].replace(/(\.\d{3})\d+Z$/i, '$1Z');
  const parsed = Date.parse(isoMs);
  return Number.isFinite(parsed) ? parsed : null;
}

function getSyncedWeb3Iso(): string {
  return new Date(Date.now() + web3TimeOffsetMs).toISOString();
}

async function hmacSha256Base64(secretKey: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sig);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export async function signBinanceWeb3Request(
  secretKey: string,
  method: string,
  endpointPath: string,
  queryString: string,
  rawBody: string,
  timestamp = getSyncedWeb3Iso(),
): Promise<{ timestamp: string; signature: string; requestPath: string }> {
  const qs = queryString ? (queryString.startsWith('?') ? queryString : `?${queryString}`) : '';
  const requestPath = `${BUILD_PREFIX}${endpointPath}${qs}`;
  const preHash = `${timestamp}${method.toUpperCase()}${requestPath}${rawBody}`;
  const signature = await hmacSha256Base64(secretKey, preHash);
  return { timestamp, signature, requestPath };
}

async function web3Request(
  method: 'GET' | 'POST',
  endpointPath: string,
  apiKey: string,
  apiSecret: string,
  query?: Record<string, string | number | boolean | undefined>,
  bodyObj?: unknown,
) {
  const cleanKey = apiKey.trim();
  const cleanSecret = apiSecret.trim();
  if (!cleanKey || !cleanSecret) {
    throw new Error('Binance Web3 API Key aur Secret Key dono required hain.');
  }

  const params = new URLSearchParams();
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && String(v) !== '') params.set(k, String(v));
    }
  }
  const qs = params.toString();
  const rawBody = method === 'POST' && bodyObj !== undefined ? JSON.stringify(bodyObj) : '';

  const sendOnce = async () => {
    const { timestamp, signature } = await signBinanceWeb3Request(cleanSecret, method, endpointPath, qs, rawBody, getSyncedWeb3Iso());
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-OC-APIKEY': cleanKey,
      'X-OC-TIMESTAMP': timestamp,
      'X-OC-SIGN': signature,
      'X-OC-RECV-WINDOW': '60000',
    };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    const res = await proxyFetch(`/api/binance-web3${endpointPath}${qs ? `?${qs}` : ''}`, {
      method,
      headers,
      body: method === 'POST' ? rawBody : undefined,
    });
    const txt = await res.text().catch(() => '');
    let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
    return { res, data };
  };

  let { res, data } = await sendOnce();
  // Auto-sync device clock offset from Binance Web3 serverTime and retry once on 40103
  if (data?.code === 40103) {
    const serverMs = extractWeb3ServerTimeMs(data?.msg || data?.message || '');
    if (serverMs != null) {
      web3TimeOffsetMs = serverMs - Date.now();
      ({ res, data } = await sendOnce());
    }
  }
  if (!res.ok || (data && typeof data.code === 'number' && data.code !== 0)) {
    const code = data?.code != null ? ` (${data.code})` : ` (HTTP ${res.status})`;
    const msg = data?.msg || data?.message || 'Binance Web3 API request failed';
    throw new Error(`Binance Web3 Error${code}: ${msg}`);
  }
  return data;
}

export const WEB3_CHAIN_OPTIONS = [
  { id: '56', label: 'BNB Chain (BSC)' },
  { id: '1', label: 'Ethereum (ETH)' },
  { id: '8453', label: 'Base' },
  { id: '42161', label: 'Arbitrum' },
  { id: '137', label: 'Polygon' },
  { id: '501', label: 'Solana' },
] as const;

export const binanceWeb3Api = {
  // Wallet API
  getWalletSupportedChains: (apiKey: string, apiSecret: string) =>
    web3Request('GET', '/api/v1/dex/balance/supported/chain', apiKey, apiSecret),

  getAllTokenBalancesByAddress: (
    apiKey: string,
    apiSecret: string,
    address: string,
    chainId: string,
    excludeRiskToken = true,
    page = 1,
    size = 100,
  ) =>
    web3Request('GET', '/api/v1/dex/balance/all-token-balances-by-address', apiKey, apiSecret, {
      address: address.trim(),
      chains: String(chainId).trim(),
      excludeRiskToken,
      page,
      size,
    }),

  // Market API
  getMarketSupportedChains: (apiKey: string, apiSecret: string) =>
    web3Request('GET', '/api/v1/dex/market/supported/chain', apiKey, apiSecret),

  getTokenPrices: (apiKey: string, apiSecret: string, tokens: Array<{ chainIndex: string; tokenContractAddress: string }>) =>
    web3Request('POST', '/api/v1/dex/market/price', apiKey, apiSecret, undefined, tokens),

  getTokenPriceInfo: (apiKey: string, apiSecret: string, tokens: Array<{ chainIndex: string; tokenContractAddress: string }>) =>
    web3Request('POST', '/api/v1/dex/market/price-info', apiKey, apiSecret, undefined, tokens),

  getTokenCandles: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/market/candles', apiKey, apiSecret, params),

  getTokenBasicInfo: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/dex/market/token/basic-info', apiKey, apiSecret, undefined, body),

  // Trading / Aggregator API
  getSwapSupportedChains: (apiKey: string, apiSecret: string) =>
    web3Request('GET', '/api/v1/dex/aggregator/supported/chain', apiKey, apiSecret),

  getSwapQuote: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/aggregator/quote', apiKey, apiSecret, params),

  getSwapTx: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/aggregator/swap', apiKey, apiSecret, params),

  getQuoteAndSwap: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/aggregator/quote-and-swap', apiKey, apiSecret, params),

  getApproveTx: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/aggregator/approve-transaction', apiKey, apiSecret, params),

  getSwapHistory: (apiKey: string, apiSecret: string, params: Record<string, string | number>) =>
    web3Request('GET', '/api/v1/dex/aggregator/history', apiKey, apiSecret, params),

  // Transaction API
  getGasPrice: (apiKey: string, apiSecret: string, chainIndex: string) =>
    web3Request('GET', '/api/v1/dex/pre-transaction/gas-price', apiKey, apiSecret, { chainIndex }),

  simulateTx: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/dex/pre-transaction/simulate', apiKey, apiSecret, undefined, body),

  broadcastTx: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/dex/pre-transaction/broadcast-transaction', apiKey, apiSecret, undefined, body),

  getPostTxOrders: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/dex/post-transaction/orders', apiKey, apiSecret, undefined, body),

  // DeFi API
  getDefiPositions: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/defi/data/position/list', apiKey, apiSecret, undefined, body),

  getDefiProtocols: (apiKey: string, apiSecret: string, body: unknown) =>
    web3Request('POST', '/api/v1/defi/data/protocol/list', apiKey, apiSecret, undefined, body),
};
