import { proxyFetch } from '../utils/proxyFetch';

export type GrowwSegment = 'CASH' | 'FNO' | 'COMMODITY';
export type GrowwExchange = 'NSE' | 'BSE' | 'MCX';

function authHeaders(accessToken: string): Record<string, string> {
  return {
    Accept: 'application/json',
    Authorization: `Bearer ${accessToken.trim()}`,
    'X-API-VERSION': '1.0',
  };
}

async function gwRequest(url: string, init: RequestInit = {}) {
  const res = await proxyFetch(url, init);
  const txt = await res.text().catch(() => '');
  let data: any = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
  if (!res.ok || data?.status === 'FAILURE') {
    const msg =
      data?.error?.message ||
      data?.errorMessage?.message ||
      (typeof data?.errorMessage === 'string' ? data.errorMessage : '') ||
      (typeof data?.error === 'string' ? data.error : '') ||
      data?.error_description ||
      data?.message ||
      data?.errors?.[0]?.message ||
      (txt && !txt.trim().startsWith('<') ? txt.slice(0, 200) : '') ||
      `Groww API error (HTTP ${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const growwApi = {
  getStatus: () => gwRequest('/api/groww/status'),

  // Approach 2: API Key + Secret (Worker computes SHA-256(secret + epoch_seconds))
  exchangeApprovalToken: (apiKey: string, apiSecret: string) =>
    gwRequest('/api/groww/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key_type: 'approval', api_key: apiKey.trim(), api_secret: apiSecret.trim() }),
    }),

  // Approach 3: API Key + 6-digit TOTP
  exchangeTotpToken: (apiKey: string, totp: string) =>
    gwRequest('/api/groww/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key_type: 'totp', api_key: apiKey.trim(), totp: totp.trim() }),
    }),

  getUserDetail: (token: string) =>
    gwRequest('/api/groww/user/detail', { headers: authHeaders(token) }),

  getHoldings: (token: string) =>
    gwRequest('/api/groww/holdings', { headers: authHeaders(token) }),

  getPositions: (token: string, segment?: GrowwSegment) =>
    gwRequest(`/api/groww/positions${segment ? `?segment=${encodeURIComponent(segment)}` : ''}`, { headers: authHeaders(token) }),

  getPositionForSymbol: (token: string, exchange: GrowwExchange, segment: GrowwSegment, tradingSymbol: string) =>
    gwRequest(`/api/groww/position-symbol?${new URLSearchParams({ exchange, segment, trading_symbol: tradingSymbol })}`, { headers: authHeaders(token) }),

  getMargins: (token: string) =>
    gwRequest('/api/groww/margins', { headers: authHeaders(token) }),

  calculateOrderMargin: (token: string, segment: GrowwSegment, orders: any[]) =>
    gwRequest(`/api/groww/margins/orders?segment=${encodeURIComponent(segment)}`, {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ orders }),
    }),

  getOrders: (token: string, params: { segment?: GrowwSegment; page?: number; page_size?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.segment) qs.set('segment', params.segment);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.page_size !== undefined) qs.set('page_size', String(params.page_size));
    return gwRequest(`/api/groww/orders${qs.toString() ? `?${qs}` : ''}`, { headers: authHeaders(token) });
  },

  getOrderDetail: (token: string, orderId: string, segment: GrowwSegment = 'CASH') =>
    gwRequest(`/api/groww/order/detail/${encodeURIComponent(orderId)}?segment=${encodeURIComponent(segment)}`, { headers: authHeaders(token) }),

  getOrderStatus: (token: string, orderId: string) =>
    gwRequest(`/api/groww/order/status/${encodeURIComponent(orderId)}`, { headers: authHeaders(token) }),

  getOrderStatusByRef: (token: string, refId: string) =>
    gwRequest(`/api/groww/order/status-ref/${encodeURIComponent(refId)}`, { headers: authHeaders(token) }),

  getOrderTrades: (token: string, orderId: string, segment: GrowwSegment = 'CASH', page = 0, pageSize = 50) =>
    gwRequest(`/api/groww/order/trades/${encodeURIComponent(orderId)}?${new URLSearchParams({ segment, page: String(page), page_size: String(pageSize) })}`, { headers: authHeaders(token) }),

  placeOrder: (token: string, payload: {
    trading_symbol: string;
    quantity: number;
    price?: number;
    trigger_price?: number;
    validity: 'DAY' | 'IOC';
    exchange: GrowwExchange;
    segment: GrowwSegment;
    product: 'CNC' | 'MIS' | 'NRML';
    order_type: 'LIMIT' | 'MARKET' | 'SL' | 'SL_M';
    transaction_type: 'BUY' | 'SELL';
    order_reference_id?: string;
  }) =>
    gwRequest('/api/groww/order/create', {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  modifyOrder: (token: string, payload: {
    groww_order_id: string;
    quantity?: number;
    price?: number;
    trigger_price?: number;
    validity?: 'DAY' | 'IOC';
    order_type?: 'LIMIT' | 'MARKET' | 'SL' | 'SL_M';
    segment: GrowwSegment;
  }) =>
    gwRequest('/api/groww/order/modify', {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  cancelOrder: (token: string, growwOrderId: string, segment: GrowwSegment = 'CASH') =>
    gwRequest('/api/groww/order/cancel', {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ groww_order_id: growwOrderId, segment }),
    }),

  createSmartOrder: (token: string, payload: any) =>
    gwRequest('/api/groww/smart-order/create', {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  listSmartOrders: (token: string, params: { segment?: GrowwSegment; smart_order_type?: 'GTT' | 'OCO'; state?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.segment) qs.set('segment', params.segment);
    if (params.smart_order_type) qs.set('smart_order_type', params.smart_order_type);
    if (params.state) qs.set('state', params.state);
    return gwRequest(`/api/groww/smart-order/list${qs.toString() ? `?${qs}` : ''}`, { headers: authHeaders(token) });
  },

  cancelSmartOrder: (token: string, smartOrderId: string, segment: GrowwSegment = 'CASH', smartOrderType: 'GTT' | 'OCO' = 'GTT') =>
    gwRequest('/api/groww/smart-order/cancel', {
      method: 'POST',
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: JSON.stringify({ smart_order_id: smartOrderId, segment, smart_order_type: smartOrderType }),
    }),

  getLtp: (token: string, segment: GrowwSegment, exchangeSymbols: string[]) =>
    gwRequest(`/api/groww/live-data/ltp?${new URLSearchParams({ segment, exchange_symbols: exchangeSymbols.join(',') })}`, { headers: authHeaders(token) }),

  getQuote: (token: string, exchange: GrowwExchange, segment: GrowwSegment, tradingSymbol: string) =>
    gwRequest(`/api/groww/live-data/quote?${new URLSearchParams({ exchange, segment, trading_symbol: tradingSymbol })}`, { headers: authHeaders(token) }),

  getOhlc: (token: string, segment: GrowwSegment, exchangeSymbols: string[]) =>
    gwRequest(`/api/groww/live-data/ohlc?${new URLSearchParams({ segment, exchange_symbols: exchangeSymbols.join(',') })}`, { headers: authHeaders(token) }),

  getHistoricalCandles: (token: string, params: {
    exchange: GrowwExchange;
    segment: GrowwSegment;
    groww_symbol: string;
    start_time: string;
    end_time: string;
    candle_interval: string;
  }) =>
    gwRequest(`/api/groww/historical/candles?${new URLSearchParams(params as Record<string, string>)}`, { headers: authHeaders(token) }),

  getHistoricalRange: (token: string, params: {
    exchange: GrowwExchange;
    segment: GrowwSegment;
    trading_symbol: string;
    start_time: string;
    end_time: string;
    interval_in_minutes: number;
  }) =>
    gwRequest(`/api/groww/historical/range?${new URLSearchParams({
      ...params,
      interval_in_minutes: String(params.interval_in_minutes),
    })}`, { headers: authHeaders(token) }),

  getExpiries: (token: string, exchange: GrowwExchange, underlyingSymbol: string, year?: number, month?: number) => {
    const qs = new URLSearchParams({ exchange, underlying_symbol: underlyingSymbol });
    if (year) qs.set('year', String(year));
    if (month) qs.set('month', String(month));
    return gwRequest(`/api/groww/historical/expiries?${qs}`, { headers: authHeaders(token) });
  },

  getContracts: (token: string, exchange: GrowwExchange, underlyingSymbol: string, expiryDate: string) =>
    gwRequest(`/api/groww/historical/contracts?${new URLSearchParams({ exchange, underlying_symbol: underlyingSymbol, expiry_date: expiryDate })}`, { headers: authHeaders(token) }),

  getOptionChain: (token: string, exchange: GrowwExchange, underlying: string, expiryDate: string) =>
    gwRequest(`/api/groww/option-chain/${encodeURIComponent(exchange)}/${encodeURIComponent(underlying)}?expiry_date=${encodeURIComponent(expiryDate)}`, { headers: authHeaders(token) }),
};
