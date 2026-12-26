import { proxyFetch } from '../utils/proxyFetch';

function authHeaders(appId: string, accessToken: string): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `${appId.trim()}:${accessToken.trim()}`,
  };
}

async function fyRequest(url: string, init: RequestInit = {}) {
  const res = await proxyFetch(url, init);
  const txt = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = txt ? JSON.parse(txt) : null;
  } catch {
    data = null;
  }
  if (!res.ok || data?.s === 'error') {
    const msg =
      data?.message ||
      data?.error ||
      (txt && !txt.trim().startsWith('<') ? txt.slice(0, 200) : '') ||
      `FYERS API error (HTTP ${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data;
}

export const fyersApi = {
  getStatus: () => fyRequest('/api/fyers/status'),

  getAuthUrl: (appId: string, redirectUri: string, state = 'fyers') => {
    const qs = new URLSearchParams({
      client_id: appId.trim(),
      redirect_uri: redirectUri.trim(),
      response_type: 'code',
      state,
    });
    return `https://api-t1.fyers.in/api/v3/generate-authcode?${qs.toString()}`;
  },

  validateAuthCode: (appId: string, secretId: string, code: string) =>
    fyRequest('/api/fyers/validate-authcode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: appId.trim(), secret_id: secretId.trim(), code: code.trim() }),
    }),

  validateRefreshToken: (appId: string, secretId: string, refreshToken: string, pin: string) =>
    fyRequest('/api/fyers/validate-refresh-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        app_id: appId.trim(),
        secret_id: secretId.trim(),
        refresh_token: refreshToken.trim(),
        pin: pin.trim(),
      }),
    }),

  logout: (appId: string, token: string) =>
    fyRequest('/api/fyers/logout', { method: 'POST', headers: authHeaders(appId, token) }),

  // Account & Portfolio
  getProfile: (appId: string, token: string) =>
    fyRequest('/api/fyers/profile', { headers: authHeaders(appId, token) }),
  getFunds: (appId: string, token: string) =>
    fyRequest('/api/fyers/funds', { headers: authHeaders(appId, token) }),
  getHoldings: (appId: string, token: string) =>
    fyRequest('/api/fyers/holdings', { headers: authHeaders(appId, token) }),
  getPositions: (appId: string, token: string) =>
    fyRequest('/api/fyers/positions', { headers: authHeaders(appId, token) }),
  convertPosition: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/positions', {
      method: 'PUT',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  exitPositions: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/positions', {
      method: 'DELETE',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Orders, Basket, GTT & Tradebook
  getOrders: (appId: string, token: string, params: { id?: string; order_tag?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.id) qs.set('id', params.id);
    if (params.order_tag) qs.set('order_tag', params.order_tag);
    return fyRequest(`/api/fyers/orders${qs.toString() ? `?${qs}` : ''}`, { headers: authHeaders(appId, token) });
  },
  getTradebook: (appId: string, token: string, orderTag?: string) =>
    fyRequest(`/api/fyers/tradebook${orderTag ? `?order_tag=${encodeURIComponent(orderTag)}` : ''}`, {
      headers: authHeaders(appId, token),
    }),
  placeOrder: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/order', {
      method: 'POST',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  modifyOrder: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/order', {
      method: 'PATCH',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  cancelOrder: (appId: string, token: string, id: string) =>
    fyRequest('/api/fyers/order', {
      method: 'DELETE',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),
  placeMultiOrder: (appId: string, token: string, orders: Array<Record<string, any>>) =>
    fyRequest('/api/fyers/multi-order', {
      method: 'POST',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(orders),
    }),
  getGttOrders: (appId: string, token: string) =>
    fyRequest('/api/fyers/gtt', { headers: authHeaders(appId, token) }),
  placeGttOrder: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/gtt', {
      method: 'POST',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  modifyGttOrder: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/gtt', {
      method: 'PATCH',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  cancelGttOrder: (appId: string, token: string, id: string) =>
    fyRequest('/api/fyers/gtt', {
      method: 'DELETE',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }),

  // Margins
  getMultiOrderMargin: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/margin/multiorder', {
      method: 'POST',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getSpanMargin: (appId: string, token: string, payload: Record<string, any>) =>
    fyRequest('/api/fyers/margin/span', {
      method: 'POST',
      headers: { ...authHeaders(appId, token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  // Market Data (History, Quotes, Depth, Option Chain, Market Status)
  getHistory: (
    appId: string,
    token: string,
    params: {
      symbol: string;
      resolution: string;
      date_format?: '0' | '1';
      range_from: string;
      range_to: string;
      cont_flag?: '0' | '1';
      oi_flag?: '0' | '1';
    },
  ) => {
    const qs = new URLSearchParams({
      symbol: params.symbol,
      resolution: params.resolution,
      date_format: params.date_format || '1',
      range_from: params.range_from,
      range_to: params.range_to,
      cont_flag: params.cont_flag || '1',
      ...(params.oi_flag ? { oi_flag: params.oi_flag } : {}),
    });
    return fyRequest(`/api/fyers/data/history?${qs}`, { headers: authHeaders(appId, token) });
  },
  getQuotes: (appId: string, token: string, symbols: string) =>
    fyRequest(`/api/fyers/data/quotes?${new URLSearchParams({ symbols })}`, { headers: authHeaders(appId, token) }),
  getDepth: (appId: string, token: string, symbol: string, ohlcvFlag = '1') =>
    fyRequest(`/api/fyers/data/depth?${new URLSearchParams({ symbol, ohlcv_flag: ohlcvFlag })}`, {
      headers: authHeaders(appId, token),
    }),
  getOptionChain: (appId: string, token: string, symbol: string, strikeCount = 5, timestamp = '') => {
    const qs = new URLSearchParams({ symbol, strikecount: String(strikeCount) });
    if (timestamp) qs.set('timestamp', timestamp);
    return fyRequest(`/api/fyers/data/option-chain?${qs}`, { headers: authHeaders(appId, token) });
  },
  getMarketStatus: (appId: string, token: string) =>
    fyRequest('/api/fyers/data/market-status', { headers: authHeaders(appId, token) }),
};
