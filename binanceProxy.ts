import express from "express";

const ALLOWED_BINANCE_PREFIXES = [
  '/api/v3/ping',
  '/api/v3/time',
  '/api/v3/exchangeInfo',
  '/api/v3/ticker/',
  '/api/v3/klines',
  '/api/v3/depth',
  '/api/v3/aggTrades',
  '/api/v3/account',
  '/api/v3/openOrders',
  '/api/v3/allOrders',
  '/api/v3/myTrades',
  '/api/v3/order',
  '/fapi/v1/ping',
  '/fapi/v1/time',
  '/fapi/v1/exchangeInfo',
  '/fapi/v1/ticker/',
  '/fapi/v1/klines',
  '/fapi/v1/depth',
  '/fapi/v1/openOrders',
  '/fapi/v1/allOrders',
  '/fapi/v1/order',
  '/fapi/v2/account',
  '/fapi/v2/balance',
  '/fapi/v2/positionRisk',
];

export function setupBinanceRoutes(app: express.Application) {
  app.use("/api/binance", async (req, res) => {
    try {
      const endpoint = req.url || '';
      const pathname = endpoint.split('?')[0];
      // Block protocol-relative URLs, path traversal, and dangerous endpoints (e.g., withdrawals/transfers)
      if (!pathname.startsWith('/') || pathname.startsWith('//') || pathname.includes('..') || pathname.includes('\\')) {
        return res.status(400).json({ error: "Invalid Binance proxy path" });
      }
      if (!ALLOWED_BINANCE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(prefix))) {
        return res.status(403).json({ error: "Binance endpoint not permitted via proxy" });
      }

      const apiKey = req.headers['x-mbx-apikey'] as string;
      const isFutures = req.headers['x-binance-futures'] === 'true';

      const baseUrl = isFutures ? 'https://fapi.binance.com' : 'https://api.binance.com';
      const targetUrl = `${baseUrl}${endpoint}`;

      const headers: Record<string, string> = {};
      if (apiKey) headers['X-MBX-APIKEY'] = apiKey;
      const contentType = String(req.headers['content-type'] || '');

      let body: string | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body && Object.keys(req.body).length > 0) {
        if (contentType.includes('application/x-www-form-urlencoded')) {
          const params = new URLSearchParams();
          for (const [k, v] of Object.entries(req.body)) {
            if (v !== undefined && v !== null) params.append(k, String(v));
          }
          body = params.toString();
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
        } else {
          body = JSON.stringify(req.body);
          headers['Content-Type'] = 'application/json';
        }
      }

      const response = await fetch(targetUrl, {
        method: req.method,
        headers,
        signal: AbortSignal.timeout(10000),
        body
      });

      const data = await response.text();
      try {
        const jsonData = JSON.parse(data);
        res.status(response.status).json(jsonData);
      } catch {
        res.status(response.status).type('text/plain').send(data);
      }
    } catch (err: any) {
      console.error("[Binance Proxy] Error:", err?.message || err);
      res.status(500).json({ error: "Binance proxy request failed" });
    }
  });
}
