import { Capacitor } from '@capacitor/core';
import { 
  clientChat, 
  clientParseSms, 
  clientParseReceipt, 
  clientParseSubscriptions, 
  clientParseCsv 
} from '../services/clientGemini';

/**
 * Handle AI routes directly on client if backend is not reachable or hosted on Firebase Hosting SPA.
 */
async function handleClientAiRoute(urlStr: string, options: RequestInit): Promise<Response | null> {
  const body = options.body ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body) : {};

  if (urlStr === '/api/chat') {
    const res = await clientChat(body.message, body.context);
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (urlStr === '/api/parse-sms-ai') {
    const res = await clientParseSms(body.text, body.pendingPayments, body.recurringBills, body.bankAccounts);
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (urlStr === '/api/parse-receipt') {
    const res = await clientParseReceipt(body.base64Image);
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (urlStr === '/api/parse-subscriptions') {
    const res = await clientParseSubscriptions(body.emailSnippets);
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (urlStr === '/api/parse-csv-ai') {
    const res = await clientParseCsv(body.csvText, body.bankAccounts);
    return new Response(JSON.stringify(res), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return null;
}

/**
 * proxyFetch acts as a drop-in replacement for the standard window.fetch.
 * In a web environment (React/Vite dev server), it passes the request through to the 
 * relative Express backend (e.g., '/api/upstox/...').
 * 
 * In a native environment (Capacitor/Android APK), since the backend is not hosted/reachable, 
 * it leverages the CapacitorHttp plugin to bypass CORS and hits the broker APIs directly.
 */
export async function proxyFetch(url: string | URL | Request, options: RequestInit = {}): Promise<Response> {
  const urlStr = url.toString();

  // If the request is for our backend API
  if (urlStr.startsWith('/api/')) {
    const isAiRoute = [
      '/api/chat',
      '/api/parse-sms-ai',
      '/api/parse-receipt',
      '/api/parse-subscriptions',
      '/api/parse-csv-ai'
    ].includes(urlStr);

    let backendUrl = (import.meta.env.VITE_BACKEND_URL || '').trim();
    if (backendUrl.includes('your-app-name.onrender.com')) {
      backendUrl = '';
    }
    
    const isCfMarketRoute =
      urlStr.startsWith('/api/stock-price') ||
      urlStr.startsWith('/api/yahoo/history') ||
      urlStr.startsWith('/api/stock-search') ||
      urlStr.startsWith('/api/upstox/') ||
      urlStr.startsWith('/api/angel/') ||
      urlStr.startsWith('/api/binance-web3/') ||
      urlStr.startsWith('/api/binance/') ||
      urlStr.startsWith('/api/groww/') ||
      urlStr.startsWith('/api/dhan/') ||
      urlStr.startsWith('/api/kite/') ||
      urlStr.startsWith('/api/kotak/') ||
      urlStr.startsWith('/api/fyers/');
    const isWhatsAppRoute = urlStr.startsWith('/api/whatsapp/');
    const CF_MARKET_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
    const waBackendUrl = ((import.meta.env.VITE_WHATSAPP_BACKEND_URL || '') as string)
      .trim()
      .replace(/\/+$/, '');

    // Route WhatsApp automation ONLY to its dedicated stateful Node backend (never Cloudflare Workers).
    if (isWhatsAppRoute && !import.meta.env.DEV) {
      const targetWaBase = waBackendUrl || (backendUrl && !backendUrl.includes('your-app-name.onrender.com') ? backendUrl : '');
      if (!targetWaBase) {
        return new Response(
          JSON.stringify({
            error:
              'WhatsApp Web automation requires a stateful Node.js backend. Set VITE_WHATSAPP_BACKEND_URL (or VITE_BACKEND_URL) to your Express server URL (with Chromium + persistent disk).',
            code: 'BACKEND_UNCONFIGURED',
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
      backendUrl = targetWaBase;
    }

    if (Capacitor.isNativePlatform() && !backendUrl) {
      // If it's an AI route in Native APK, handle directly on device using Gemini API
      if (isAiRoute) {
        try {
          const clientRes = await handleClientAiRoute(urlStr, options);
          if (clientRes) return clientRes;
        } catch (e) {
          console.error('[proxyFetch] Client Gemini error:', e);
        }
      }
      if (isCfMarketRoute) {
        return fetch(`${CF_MARKET_PROXY}${urlStr}`, options);
      }

      const isDev = import.meta.env.DEV;
      if (isDev) {
        backendUrl = 'http://10.0.2.2:3000';
      } else {
        console.warn('[proxyFetch] No VITE_BACKEND_URL set for native build. Backend unavailable:', urlStr);
        return new Response(JSON.stringify({ error: 'Backend URL not configured' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // On Web DEV, ignore VITE_BACKEND_URL so requests hit the local Vite proxy/Express server.
    if (import.meta.env.DEV && !Capacitor.isNativePlatform()) {
      backendUrl = '';
    }
    if (!backendUrl && !import.meta.env.DEV && isCfMarketRoute) {
      backendUrl = CF_MARKET_PROXY;
    }
    backendUrl = backendUrl.replace(/\/+$/, '');

    const finalUrl = backendUrl ? `${backendUrl}${urlStr}` : urlStr;
    try {
      const resp = await fetch(finalUrl, options);
      const contentType = resp.headers.get('content-type') || '';
      // Fall back to client BYOK/Firebase AI Logic ONLY when static host served HTML (not on HTTP 4xx/5xx API errors!)
      if (isAiRoute && !contentType.includes('application/json') && resp.ok) {
        const clientRes = await handleClientAiRoute(urlStr, options);
        if (clientRes) return clientRes;
      }
      // Never replay auth/broker headers to localhost outside DEV mode
      if (import.meta.env.DEV && !backendUrl && !Capacitor.isNativePlatform() && !contentType.includes('application/json')) {
        try {
          return await fetch(`http://localhost:3000${urlStr}`, { ...options, mode: 'cors' });
        } catch {
          // ignore if local server is unreachable
        }
      }
      return resp;
    } catch (err) {
      if (isAiRoute) {
        console.warn('[proxyFetch] Network failed for AI route, trying client AI fallback:', urlStr);
        const clientRes = await handleClientAiRoute(urlStr, options);
        if (clientRes) return clientRes;
      }
      if (import.meta.env.DEV && !backendUrl && !Capacitor.isNativePlatform()) {
        try {
          return await fetch(`http://localhost:3000${urlStr}`, { ...options, mode: 'cors' });
        } catch {
          // fall through
        }
      }
      throw err;
    }
  }

  // Normal external fetches (like Yahoo Finance, etc.) go through directly
  return fetch(url, options);
}
