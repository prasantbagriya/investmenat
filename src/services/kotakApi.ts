import { proxyFetch } from '../utils/proxyFetch';

export interface KotakSession {
  tradingToken: string;
  tradingSid: string;
  baseUrl: string;
}

function sessionHeaders(session: KotakSession): Record<string, string> {
  return {
    Accept: 'application/json',
    Auth: session.tradingToken.trim(),
    Sid: session.tradingSid.trim(),
    'X-Kotak-Base-Url': session.baseUrl.trim().replace(/\/+$/, ''),
  };
}

async function knRequest(url: string, init: RequestInit = {}) {
  const res = await proxyFetch(url, init);
  const txt = await res.text().catch(() => '');
  let data: any = null;
  try {
    data = txt ? JSON.parse(txt) : null;
  } catch {
    data = null;
  }
  if (!res.ok || data?.stat === 'Not_Ok' || data?.stCode >= 400) {
    const msg =
      data?.errMsg ||
      data?.error ||
      data?.message ||
      data?.errorMessage ||
      (txt && !txt.trim().startsWith('<') ? txt.slice(0, 200) : '') ||
      `Kotak Neo API error (HTTP ${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data;
}

export const kotakApi = {
  getStatus: () => knRequest('/api/kotak/status'),

  totpLogin: (consumerKey: string, payload: { mobileNumber: string; ucc: string; totp: string }) =>
    knRequest('/api/kotak/totp-login', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: consumerKey.trim(),
      },
      body: JSON.stringify({
        mobileNumber: payload.mobileNumber.trim(),
        ucc: payload.ucc.trim().toUpperCase(),
        totp: payload.totp.trim(),
      }),
    }),

  mpinValidate: (consumerKey: string, viewToken: string, viewSid: string, mpin: string) =>
    knRequest('/api/kotak/mpin-validate', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: consumerKey.trim(),
        Auth: viewToken.trim(),
        Sid: viewSid.trim(),
      },
      body: JSON.stringify({ mpin: mpin.trim() }),
    }),

  getLimits: (session: KotakSession, seg = 'ALL', exch = 'ALL', prod = 'ALL') =>
    knRequest(`/api/kotak/limits?${new URLSearchParams({ seg, exch, prod })}`, {
      headers: sessionHeaders(session),
    }),

  getHoldings: (session: KotakSession) =>
    knRequest('/api/kotak/holdings', { headers: sessionHeaders(session) }),

  getPositions: (session: KotakSession) =>
    knRequest('/api/kotak/positions', { headers: sessionHeaders(session) }),

  getOrders: (session: KotakSession) =>
    knRequest('/api/kotak/orders', { headers: sessionHeaders(session) }),

  getTrades: (session: KotakSession) =>
    knRequest('/api/kotak/trades', { headers: sessionHeaders(session) }),

  placeOrder: (session: KotakSession, payload: Record<string, string | number>) =>
    knRequest('/api/kotak/order/place', {
      method: 'POST',
      headers: { ...sessionHeaders(session), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  modifyOrder: (session: KotakSession, payload: Record<string, string | number>) =>
    knRequest('/api/kotak/order/modify', {
      method: 'POST',
      headers: { ...sessionHeaders(session), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  cancelOrder: (session: KotakSession, payload: { on: string; am?: string }) =>
    knRequest('/api/kotak/order/cancel', {
      method: 'POST',
      headers: { ...sessionHeaders(session), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
