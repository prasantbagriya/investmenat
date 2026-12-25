import express from "express";

const safeJson = async (response: Response) => {
  const txt = await response.text();
  try { return JSON.parse(txt); } catch { return { error: `Upstream returned non-JSON (${response.status})` }; }
};

export function setupDhanRoutes(app: express.Application) {
  
  // 1. Fetch User Funds & Margin (Dhan)
  app.get("/api/dhan/funds", async (req, res) => {
    try {
      const token = req.headers['access-token'];
      const clientId = req.headers['client-id'];
      
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }

      const response = await fetch('https://api.dhan.co/fundlimit', {
        headers: {
          'access-token': token as string,
          'client-id': clientId as string,
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000)
      });
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch Dhan funds" });
    }
  });

  // 2. Fetch Portfolio Holdings (Dhan)
  app.get("/api/dhan/holdings", async (req, res) => {
    try {
      const token = req.headers['access-token'];
      const clientId = req.headers['client-id'];
      
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }

      const response = await fetch('https://api.dhan.co/holdings', {
        headers: {
          'access-token': token as string,
          'client-id': clientId as string,
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000)
      });
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to fetch Dhan holdings" });
    }
  });

  // 3. Place Order (Dhan)
  app.post("/api/dhan/order", async (req, res) => {
    try {
      const token = req.headers['access-token'];
      const clientId = req.headers['client-id'];
      
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }

      if (!req.body || !req.body.securityId || !req.body.transactionType || !(Number(req.body.quantity) > 0)) {
        return res.status(400).json({ error: "Invalid Dhan order payload (securityId, transactionType, positive quantity required)" });
      }

      const response = await fetch('https://api.dhan.co/orders', {
        method: 'POST',
        headers: {
          'access-token': token as string,
          'client-id': clientId as string,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify(req.body)
      });
      
      const data = await safeJson(response);
      res.status(response.status).json(data);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to place Dhan order" });
    }
  });
}
