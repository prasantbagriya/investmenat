import express from "express";

function angelHeaders(apiKey: string, token?: string): Record<string, string> {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'X-UserType': 'USER',
    'X-SourceID': 'WEB',
    'X-ClientLocalIP': '127.0.0.1',
    'X-ClientPublicIP': '127.0.0.1',
    'X-MACAddress': '00-00-00-00-00-00',
    'X-PrivateKey': apiKey,
  };
  if (token) h['Authorization'] = token;
  return h;
}

const safeJson = async (response: Response) => {
  const txt = await response.text();
  try { return JSON.parse(txt); } catch { return { error: `Upstream returned non-JSON (${response.status})` }; }
};

export function setupAngelRoutes(app: express.Application) {
  
  // 1. Angel One SmartAPI Login (Generates JWT)
  app.post("/api/angel/login", async (req, res) => {
    try {
      const { clientcode, password, totp, api_key } = req.body;
      
      if (!clientcode || !password || !totp || !api_key) {
        return res.status(400).json({ error: "Missing required Angel One credentials" });
      }

      const response = await fetch('https://apiconnect.angelbroking.com/rest/auth/angelbroking/user/v1/loginByPassword', {
        method: 'POST',
        headers: angelHeaders(api_key),
        body: JSON.stringify({
          clientcode,
          password,
          totp
        })
      });
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 2. Fetch RMS Funds & Margin (Angel One)
  app.get("/api/angel/funds", async (req, res) => {
    try {
      const token = req.headers.authorization; // Bearer token
      const apiKey = req.headers['x-privatekey'];
      
      if (!token || !apiKey) {
        return res.status(401).json({ error: "Missing Angel One credentials" });
      }

      const response = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/user/v1/getRMS', {
        headers: angelHeaders(apiKey as string, token)
      });
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 3. Fetch Portfolio Holdings (Angel One)
  app.get("/api/angel/holdings", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers['x-privatekey'];
      
      if (!token || !apiKey) {
        return res.status(401).json({ error: "Missing Angel One credentials" });
      }

      const response = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/portfolio/v1/getHolding', {
        headers: angelHeaders(apiKey as string, token)
      });
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Place Order (Angel One)
  app.post("/api/angel/order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers['x-privatekey'];
      
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });

      const response = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/order/v1/placeOrder', {
        method: 'POST',
        headers: angelHeaders(apiKey as string, token),
        body: JSON.stringify(req.body)
      });
      
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4b. Get LTP Data (Angel One Quote)
  app.post("/api/angel/quote", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers['x-privatekey'];
      
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });

      const response = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/order/v1/getLtpData', {
        method: 'POST',
        headers: {
          'Authorization': token,
          'X-PrivateKey': apiKey as string,
          'X-UserType': 'USER',
          'X-SourceID': 'WEB',
          'X-ClientLocalIP': '127.0.0.1',
          'X-ClientPublicIP': '127.0.0.1',
          'X-MACAddress': '00-00-00-00-00-00',
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(req.body) // { exchange, tradingsymbol, symboltoken }
      });
      
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4c. Get Historical Data (Angel One)
  app.post("/api/angel/historical", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers['x-privatekey'];
      
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });

      const response = await fetch('https://apiconnect.angelbroking.com/rest/secure/angelbroking/historical/v1/getCandleData', {
        method: 'POST',
        headers: {
          'Authorization': token,
          'X-PrivateKey': apiKey as string,
          'X-UserType': 'USER',
          'X-SourceID': 'WEB',
          'X-ClientLocalIP': '127.0.0.1',
          'X-ClientPublicIP': '127.0.0.1',
          'X-MACAddress': '00-00-00-00-00-00',
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(req.body) // { exchange, symboltoken, interval, fromdate, todate }
      });
      
      const data = await safeJson(response);
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status}`);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 5. Search Scrips (Angel One)
  let scripCache: any[] | null = null;
  let scripCacheAt = 0;
  const SCRIP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
  let isFetchingScrips = false;

  app.get("/api/angel/search", async (req, res) => {
    try {
      const query = String(req.query.q || '').trim().toLowerCase();
      if (!query) return res.json([]);

      if (!scripCache || Date.now() - scripCacheAt > SCRIP_CACHE_TTL_MS) {
        if (!isFetchingScrips) {
          isFetchingScrips = true;
          try {
            console.log("Fetching Angel One Scrip Master...");
            const response = await fetch('https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json', {
              signal: AbortSignal.timeout(20000)
            });
            if (response.ok) {
              const parsed = await response.json();
              if (Array.isArray(parsed)) {
                scripCache = parsed;
                scripCacheAt = Date.now();
                console.log(`Loaded ${scripCache.length} scrips from Angel One.`);
              }
            }
          } catch (e: any) {
            console.error("Failed to load Angel One scrips:", e?.message || e);
          } finally {
            isFetchingScrips = false;
          }
        }
        
        let retries = 0;
        while (isFetchingScrips && retries < 10) {
          await new Promise(r => setTimeout(r, 500));
          retries++;
        }
      }

      if (!scripCache) return res.json([]);

      const results = [];
      for (const scrip of scripCache) {
        if (scrip?.exch_seg === 'NSE' && scrip?.instrumenttype === '') {
           const sym = String(scrip.symbol || '').toLowerCase();
           const nm = String(scrip.name || '').toLowerCase();
           if (sym.includes(query) || nm.includes(query)) {
             results.push(scrip);
             if (results.length >= 20) break;
           }
        }
      }

      res.json(results);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });
}
