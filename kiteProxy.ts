import express from "express";
import crypto from "crypto";

const safeJson = async (response: Response) => {
  const txt = await response.text();
  try { return JSON.parse(txt); } catch { return { status: 'error', message: `Upstream returned non-JSON (${response.status})` }; }
};

export function setupKiteRoutes(app: express.Application) {
  // 1. Token Exchange (Session Generation)
  app.post("/api/kite/token", async (req, res) => {
    try {
      const { request_token, api_key, api_secret } = req.body;
      if (!request_token || !api_key || !api_secret) {
        return res.status(400).json({ error: "Missing required fields for Zerodha Auth" });
      }

      // Checksum = sha256(api_key + request_token + api_secret)
      const hashString = api_key + request_token + api_secret;
      const checksum = crypto.createHash('sha256').update(hashString).digest('hex');

      const params = new URLSearchParams();
      params.append('api_key', api_key);
      params.append('request_token', request_token);
      params.append('checksum', checksum);

      const response = await fetch('https://api.kite.trade/session/token', {
        method: 'POST',
        headers: {
          'X-Kite-Version': '3',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        signal: AbortSignal.timeout(10000),
        body: params
      });

      const data = await safeJson(response);
      if (!response.ok || data.status === 'error') {
        const status = !response.ok ? response.status : 400;
        return res.status(status).json(data);
      }
      res.json(data);
    } catch (err: any) {
      console.error("[Kite API] Token Error:", err?.message || err);
      res.status(500).json({ error: "Failed to generate Kite session" });
    }
  });

  // 2. Fetch User Margins / Funds
  app.get("/api/kite/funds", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.kite.trade/user/margins', {
        headers: {
          'X-Kite-Version': '3',
          'Authorization': authHeader // Expected format: "token api_key:access_token"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Fetch Portfolio Holdings
  app.get("/api/kite/holdings", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.kite.trade/portfolio/holdings', {
        headers: {
          'X-Kite-Version': '3',
          'Authorization': authHeader
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Place Order
  app.post("/api/kite/order", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });

      const { tradingsymbol, exchange, transaction_type, order_type, quantity, product, price, trigger_price } = req.body || {};
      const qtyNum = Number(quantity);
      if (!tradingsymbol || !exchange || !['BUY', 'SELL'].includes(transaction_type) || !['MARKET', 'LIMIT', 'SL', 'SL-M'].includes(order_type) || !Number.isFinite(qtyNum) || qtyNum <= 0) {
        return res.status(400).json({ error: "Invalid Kite order parameters" });
      }
      if ((order_type === 'SL' || order_type === 'SL-M') && !(Number(trigger_price) > 0)) {
        return res.status(400).json({ error: "trigger_price must be > 0 for SL / SL-M orders" });
      }

      const params = new URLSearchParams();
      params.append('tradingsymbol', String(tradingsymbol));
      params.append('exchange', String(exchange));
      params.append('transaction_type', transaction_type);
      params.append('order_type', order_type);
      params.append('quantity', String(Math.floor(qtyNum)));
      if (product) params.append('product', String(product));
      params.append('validity', 'DAY');
      if (price != null && Number.isFinite(Number(price))) params.append('price', String(Number(price)));
      if (trigger_price != null && Number.isFinite(Number(trigger_price))) params.append('trigger_price', String(Number(trigger_price)));

      const response = await fetch('https://api.kite.trade/orders/regular', {
        method: 'POST',
        headers: {
          'X-Kite-Version': '3',
          'Authorization': authHeader,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        signal: AbortSignal.timeout(10000),
        body: params
      });
      
      const data = await safeJson(response);
      if (!response.ok || data.status === 'error') {
        return res.status(!response.ok ? response.status : 400).json(data);
      }
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to place Kite order" });
    }
  });

  // 5. Market Quote
  app.get("/api/kite/quote", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const symbol = req.query.symbol as string; // e.g. NSE:RELIANCE
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });

      const response = await fetch(`https://api.kite.trade/quote?i=${encodeURIComponent(symbol)}`, {
        headers: {
          'X-Kite-Version': '3',
          'Authorization': authHeader
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });
}
