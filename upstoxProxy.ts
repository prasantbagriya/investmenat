import express from "express";

const safeJson = async (response: Response) => {
  const txt = await response.text();
  try { return JSON.parse(txt); } catch { return { error: `Upstream returned non-JSON (${response.status})` }; }
};

export function setupUpstoxRoutes(app: express.Application) {
  // --- UPSTOX BROKER API PROXIES (PHASE 1) ---

  // 1. Token Exchange (OAuth)
  app.post("/api/upstox/token", async (req, res) => {
    try {
      const { code, client_id, client_secret, redirect_uri } = req.body;
      if (!code || !client_id || !client_secret || !redirect_uri) {
        return res.status(400).json({ error: "Missing required fields for Upstox OAuth" });
      }

      const params = new URLSearchParams();
      params.append('code', code);
      params.append('client_id', client_id);
      params.append('client_secret', client_secret);
      params.append('redirect_uri', redirect_uri);
      params.append('grant_type', 'authorization_code');

      const response = await fetch('https://api.upstox.com/v2/login/authorization/token', {
        method: 'POST',
        headers: {
          'Api-Version': '2.0',
          'Content-Type': 'application/x-www-form-urlencoded',
          'Accept': 'application/json'
        },
        body: params
      });

      const data = await safeJson(response);
      if (!response.ok) {
        const errorMsg = data.errors?.[0]?.message || 'Failed to exchange token';
        return res.status(response.status).json({ error: errorMsg });
      }
      res.json(data);
    } catch (err: any) {
      console.error("[Upstox API] Token Error:", err?.message || err);
      res.status(500).json({ error: "Failed to exchange Upstox token" });
    }
  });

  // 2. Fetch User Profile
  app.get("/api/upstox/profile", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/user/profile', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Fetch User Funds & Margin
  app.get("/api/upstox/funds", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/user/get-funds-and-margin', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Fetch Portfolio Holdings
  app.get("/api/upstox/holdings", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/portfolio/long-term-holdings', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4b. Fetch Short-Term Positions (Intraday/F&O)
  app.get("/api/upstox/short-term-positions", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/portfolio/short-term-positions', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4c. Fetch Order Book
  app.get("/api/upstox/orders", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/order/retrieve-all', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4d. Fetch News
  app.get("/api/upstox/news", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const category = String(req.query.category || 'positions');
      const instrument_keys = req.query.instrument_keys;
      const symbol = req.query.symbol as string | undefined;

      let url = `https://api.upstox.com/v2/news?category=${encodeURIComponent(category)}`;
      if (symbol) {
        url = `https://api.upstox.com/v2/market-news/instrument?instrument_key=${encodeURIComponent(symbol)}`;
      } else if (instrument_keys) {
        url += `&instrument_keys=${encodeURIComponent(instrument_keys as string)}`;
      }

      const response = await fetch(url, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000)
      });
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch Upstox news" });
    }
  });
  // 4e. Fetch Fundamentals (allowlisted endpoints to prevent path traversal)
  const ALLOWED_FUNDAMENTAL_ENDPOINTS = new Set([
    'company-essential', 'financials', 'balance-sheet', 'income-statement',
    'cash-flow', 'ratios', 'shareholding', 'peers', 'corporate-actions', 'summary'
  ]);
  app.get("/api/upstox/fundamentals/:endpoint(*)", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const endpoint = String(req.params.endpoint || '').replace(/^\/+|\/+$/g, '');
      if (!ALLOWED_FUNDAMENTAL_ENDPOINTS.has(endpoint)) {
        return res.status(400).json({ error: "Unsupported fundamentals endpoint" });
      }
      const instrument_key = req.query.instrument_key as string;
      let url = `https://api.upstox.com/v2/fundamentals/${encodeURIComponent(endpoint)}`;
      if (instrument_key) {
        const isin = instrument_key.includes('|') ? instrument_key.split('|')[1] : instrument_key;
        if (!/^[A-Z0-9]{8,20}$/i.test(isin)) {
          return res.status(400).json({ error: "Invalid instrument ISIN" });
        }
        url = `https://api.upstox.com/v2/fundamentals/${encodeURIComponent(isin)}/${encodeURIComponent(endpoint)}`;
      }

      const response = await fetch(url, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000)
      });
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch fundamentals" });
    }
  });


  // --- UPSTOX BROKER API PROXIES (PHASE 2) ---

  // 5. Market Quotes (LTP, OHLC)
  app.get("/api/upstox/market-quote", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const symbol = req.query.symbol as string;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });

      const response = await fetch(`https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(symbol)}`, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 6. Option Chain
  app.get("/api/upstox/option-chain", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const instrument_key = req.query.instrument_key as string;
      const expiry_date = req.query.expiry_date as string;
      
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key || !expiry_date) return res.status(400).json({ error: "Missing instrument_key or expiry_date" });

      const response = await fetch(`https://api.upstox.com/v2/option/chain?instrument_key=${encodeURIComponent(instrument_key)}&expiry_date=${encodeURIComponent(expiry_date)}`, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch option chain" });
    }
  });

  // 6b. Option Expiries
  app.get("/api/upstox/option-expiry", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const instrument_key = req.query.instrument_key as string;
      
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key) return res.status(400).json({ error: "Missing instrument_key" });

      const response = await fetch(`https://api.upstox.com/v2/option/contract?instrument_key=${encodeURIComponent(instrument_key)}`, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 7. Place Order
  app.post("/api/upstox/order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/order/place', {
        method: 'POST',
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(req.body)
      });
      
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- UPSTOX BROKER API PROXIES (PHASE 3) ---

  // 8. Historical Data
  app.get("/api/upstox/historical-data", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const { instrument_key, interval, to_date, from_date } = req.query;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key) return res.status(400).json({ error: "Missing instrument_key" });

      // Support for both intraday (no to/from date) and historical
      const upstoxInterval = (interval as string) || '1minute';
      let url = `https://api.upstox.com/v2/historical-candle/intraday/${encodeURIComponent(instrument_key as string)}/${encodeURIComponent(upstoxInterval)}`;
      if (to_date && from_date) {
        url = `https://api.upstox.com/v2/historical-candle/${encodeURIComponent(instrument_key as string)}/${encodeURIComponent(upstoxInterval)}/${encodeURIComponent(to_date as string)}/${encodeURIComponent(from_date as string)}`;
      }

      const response = await fetch(url, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 9. Mutual Funds Holdings
  app.get("/api/upstox/mutual-funds", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/portfolio/mutual-fund-holdings', {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 10. Trade Profit & Loss
  app.get("/api/upstox/trade-pnl", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const { segment, financial_year, page_number, page_size } = req.query;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      let queryParams = new URLSearchParams();
      if (segment) queryParams.append('segment', segment as string);
      if (financial_year) queryParams.append('financial_year', financial_year as string);
      if (page_number) queryParams.append('page_number', page_number as string);
      if (page_size) queryParams.append('page_size', page_size as string);

      const response = await fetch(`https://api.upstox.com/v2/trade/profit-loss/data?${queryParams.toString()}`, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 11. GTT Orders
  app.post("/api/upstox/gtt-order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });

      const response = await fetch('https://api.upstox.com/v2/order/gtt/place', {
        method: 'POST',
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(req.body)
      });
      
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 13. Fundamentals
  app.get("/api/upstox/fundamentals", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const symbol = req.query.symbol as string;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });

      const response = await fetch(`https://api.upstox.com/v2/fundamentals/company-essential?instrument_key=${encodeURIComponent(symbol)}`, {
        headers: {
          'Api-Version': '2.0',
          'Authorization': token,
          'Accept': 'application/json'
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });
}
