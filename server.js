// server.ts
import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { JWT } from "google-auth-library";
import dotenv from "dotenv";
import fs from "fs";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

// upstoxProxy.ts
function setupUpstoxRoutes(app2) {
  app2.post("/api/upstox/token", async (req, res) => {
    try {
      const { code, client_id, client_secret, redirect_uri } = req.body;
      if (!code || !client_id || !client_secret || !redirect_uri) {
        return res.status(400).json({ error: "Missing required fields for Upstox OAuth" });
      }
      const params = new URLSearchParams();
      params.append("code", code);
      params.append("client_id", client_id);
      params.append("client_secret", client_secret);
      params.append("redirect_uri", redirect_uri);
      params.append("grant_type", "authorization_code");
      const response = await fetch("https://api.upstox.com/v2/login/authorization/token", {
        method: "POST",
        headers: {
          "Api-Version": "2.0",
          "Content-Type": "application/x-www-form-urlencoded",
          "Accept": "application/json"
        },
        body: params
      });
      const data = await response.json();
      if (!response.ok) {
        const errorMsg = data.errors?.[0]?.message || "Failed to exchange token";
        if (data.errors?.[0]?.errorCode === "UDAPI100068") {
          throw new Error(`${errorMsg} -> Sent Redirect URI: '${redirect_uri}', Sent Client ID: '${client_id}'`);
        }
        throw new Error(errorMsg);
      }
      res.json(data);
    } catch (err) {
      console.error("[Upstox API] Token Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/profile", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/user/profile", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/funds", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/user/get-funds-and-margin", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/holdings", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/portfolio/long-term-holdings", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/short-term-positions", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/portfolio/short-term-positions", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/orders", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/order/retrieve-all", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/news", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const category = req.query.category || "positions";
      const instrument_keys = req.query.instrument_keys;
      let url = `https://api.upstox.com/v2/news?category=${category}`;
      if (instrument_keys) url += `&instrument_keys=${encodeURIComponent(instrument_keys)}`;
      const response = await fetch(url, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/fundamentals/:endpoint(*)", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const endpoint = req.params.endpoint;
      const instrument_key = req.query.instrument_key;
      let url = `https://api.upstox.com/v2/fundamentals/${endpoint}`;
      if (instrument_key) {
        const isin = instrument_key.includes("|") ? instrument_key.split("|")[1] : instrument_key;
        url = `https://api.upstox.com/v2/fundamentals/${isin}/${endpoint}`;
      }
      console.log(`[Fundamentals Proxy] Fetching: ${url}`);
      const response = await fetch(url, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      console.log(`[Fundamentals Proxy] Status: ${response.status}, Data:`, JSON.stringify(data));
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/market-quote", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const symbol = req.query.symbol;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });
      const response = await fetch(`https://api.upstox.com/v2/market-quote/quotes?instrument_key=${encodeURIComponent(symbol)}`, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/option-chain", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const instrument_key = req.query.instrument_key;
      const expiry_date = req.query.expiry_date;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key || !expiry_date) return res.status(400).json({ error: "Missing instrument_key or expiry_date" });
      const response = await fetch(`https://api.upstox.com/v2/option/chain?instrument_key=${encodeURIComponent(instrument_key)}&expiry_date=${encodeURIComponent(expiry_date)}`, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      console.log(`[Option Chain] Req: ${instrument_key} | ${expiry_date} | Res Status: ${response.status} | Data length: ${data?.data?.length || 0}`, data.errors ? JSON.stringify(data.errors) : "");
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/option-expiry", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const instrument_key = req.query.instrument_key;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key) return res.status(400).json({ error: "Missing instrument_key" });
      const response = await fetch(`https://api.upstox.com/v2/option/contract?instrument_key=${encodeURIComponent(instrument_key)}`, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/upstox/order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/order/place", {
        method: "POST",
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(req.body)
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/historical-data", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const { instrument_key, interval, to_date, from_date } = req.query;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!instrument_key) return res.status(400).json({ error: "Missing instrument_key" });
      const upstoxInterval = interval || "1minute";
      let url = `https://api.upstox.com/v2/historical-candle/intraday/${encodeURIComponent(instrument_key)}/${encodeURIComponent(upstoxInterval)}`;
      if (to_date && from_date) {
        url = `https://api.upstox.com/v2/historical-candle/${encodeURIComponent(instrument_key)}/${encodeURIComponent(upstoxInterval)}/${encodeURIComponent(to_date)}/${encodeURIComponent(from_date)}`;
      }
      const response = await fetch(url, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/mutual-funds", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/portfolio/mutual-fund-holdings", {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/trade-pnl", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const { segment, financial_year, page_number, page_size } = req.query;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      let queryParams = new URLSearchParams();
      if (segment) queryParams.append("segment", segment);
      if (financial_year) queryParams.append("financial_year", financial_year);
      if (page_number) queryParams.append("page_number", page_number);
      if (page_size) queryParams.append("page_size", page_size);
      const response = await fetch(`https://api.upstox.com/v2/trade/profit-loss/data?${queryParams.toString()}`, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/upstox/gtt-order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.upstox.com/v2/order/gtt/place", {
        method: "POST",
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(req.body)
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/news", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const symbol = req.query.symbol;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      const url = symbol ? `https://api.upstox.com/v2/market-news/instrument?instrument_key=${encodeURIComponent(symbol)}` : `https://api.upstox.com/v2/market-news/top`;
      const response = await fetch(url, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/upstox/fundamentals", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const symbol = req.query.symbol;
      if (!token) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });
      const response = await fetch(`https://api.upstox.com/v2/fundamentals/company-essential?instrument_key=${encodeURIComponent(symbol)}`, {
        headers: {
          "Api-Version": "2.0",
          "Authorization": token,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// dhanProxy.ts
function setupDhanRoutes(app2) {
  app2.get("/api/dhan/funds", async (req, res) => {
    try {
      const token = req.headers["access-token"];
      const clientId = req.headers["client-id"];
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }
      const response = await fetch("https://api.dhan.co/fundlimit", {
        headers: {
          "access-token": token,
          "client-id": clientId,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/dhan/holdings", async (req, res) => {
    try {
      const token = req.headers["access-token"];
      const clientId = req.headers["client-id"];
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }
      const response = await fetch("https://api.dhan.co/holdings", {
        headers: {
          "access-token": token,
          "client-id": clientId,
          "Accept": "application/json"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/dhan/order", async (req, res) => {
    try {
      const token = req.headers["access-token"];
      const clientId = req.headers["client-id"];
      if (!token || !clientId) {
        return res.status(401).json({ error: "Missing Dhan credentials" });
      }
      const response = await fetch("https://api.dhan.co/orders", {
        method: "POST",
        headers: {
          "access-token": token,
          "client-id": clientId,
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(req.body)
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// angelProxy.ts
function angelHeaders(apiKey, token) {
  const h = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "X-UserType": "USER",
    "X-SourceID": "WEB",
    "X-ClientLocalIP": "127.0.0.1",
    "X-ClientPublicIP": "127.0.0.1",
    "X-MACAddress": "00-00-00-00-00-00",
    "X-PrivateKey": apiKey
  };
  if (token) h["Authorization"] = token;
  return h;
}
function setupAngelRoutes(app2) {
  app2.post("/api/angel/login", async (req, res) => {
    try {
      const { clientcode, password, totp, api_key } = req.body;
      if (!clientcode || !password || !totp || !api_key) {
        return res.status(400).json({ error: "Missing required Angel One credentials" });
      }
      const response = await fetch("https://apiconnect.angelbroking.com/rest/auth/angelbroking/user/v1/loginByPassword", {
        method: "POST",
        headers: angelHeaders(api_key),
        body: JSON.stringify({
          clientcode,
          password,
          totp
        })
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/angel/funds", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers["x-privatekey"];
      if (!token || !apiKey) {
        return res.status(401).json({ error: "Missing Angel One credentials" });
      }
      const response = await fetch("https://apiconnect.angelbroking.com/rest/secure/angelbroking/user/v1/getRMS", {
        headers: angelHeaders(apiKey, token)
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/angel/holdings", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers["x-privatekey"];
      if (!token || !apiKey) {
        return res.status(401).json({ error: "Missing Angel One credentials" });
      }
      const response = await fetch("https://apiconnect.angelbroking.com/rest/secure/angelbroking/portfolio/v1/getHolding", {
        headers: angelHeaders(apiKey, token)
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/angel/order", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers["x-privatekey"];
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });
      const response = await fetch("https://apiconnect.angelbroking.com/rest/secure/angelbroking/order/v1/placeOrder", {
        method: "POST",
        headers: angelHeaders(apiKey, token),
        body: JSON.stringify(req.body)
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/angel/quote", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers["x-privatekey"];
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });
      const response = await fetch("https://apiconnect.angelbroking.com/rest/secure/angelbroking/order/v1/getLtpData", {
        method: "POST",
        headers: {
          "Authorization": token,
          "X-PrivateKey": apiKey,
          "X-UserType": "USER",
          "X-SourceID": "WEB",
          "X-ClientLocalIP": "127.0.0.1",
          "X-ClientPublicIP": "127.0.0.1",
          "X-MACAddress": "00-00-00-00-00-00",
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(req.body)
        // { exchange, tradingsymbol, symboltoken }
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/angel/historical", async (req, res) => {
    try {
      const token = req.headers.authorization;
      const apiKey = req.headers["x-privatekey"];
      if (!token || !apiKey) return res.status(401).json({ error: "Missing Angel One credentials" });
      const response = await fetch("https://apiconnect.angelbroking.com/rest/secure/angelbroking/historical/v1/getCandleData", {
        method: "POST",
        headers: {
          "Authorization": token,
          "X-PrivateKey": apiKey,
          "X-UserType": "USER",
          "X-SourceID": "WEB",
          "X-ClientLocalIP": "127.0.0.1",
          "X-ClientPublicIP": "127.0.0.1",
          "X-MACAddress": "00-00-00-00-00-00",
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(req.body)
        // { exchange, symboltoken, interval, fromdate, todate }
      });
      const data = await response.json();
      console.log(`[AngelProxy] /login status=${response.status} ok=${data?.status} msg=${data?.message || ""}`);
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  let scripCache = null;
  let isFetchingScrips = false;
  app2.get("/api/angel/search", async (req, res) => {
    try {
      const query = (req.query.q || "").toLowerCase();
      if (!query) return res.json([]);
      if (!scripCache) {
        if (!isFetchingScrips) {
          isFetchingScrips = true;
          try {
            console.log("Fetching Angel One Scrip Master...");
            const response = await fetch("https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json");
            scripCache = await response.json();
            console.log(`Loaded ${scripCache?.length} scrips from Angel One.`);
          } catch (e) {
            console.error("Failed to load Angel One scrips:", e);
          } finally {
            isFetchingScrips = false;
          }
        }
        let retries = 0;
        while (isFetchingScrips && retries < 10) {
          await new Promise((r) => setTimeout(r, 500));
          retries++;
        }
      }
      if (!scripCache) return res.json([]);
      const results = [];
      for (const scrip of scripCache) {
        if (scrip.exch_seg === "NSE" && scrip.instrumenttype === "") {
          if (scrip.symbol.toLowerCase().includes(query) || scrip.name.toLowerCase().includes(query)) {
            results.push(scrip);
            if (results.length >= 20) break;
          }
        }
      }
      res.json(results);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// kiteProxy.ts
import crypto from "crypto";
function setupKiteRoutes(app2) {
  app2.post("/api/kite/token", async (req, res) => {
    try {
      const { request_token, api_key, api_secret } = req.body;
      if (!request_token || !api_key || !api_secret) {
        return res.status(400).json({ error: "Missing required fields for Zerodha Auth" });
      }
      const hashString = api_key + request_token + api_secret;
      const checksum = crypto.createHash("sha256").update(hashString).digest("hex");
      const params = new URLSearchParams();
      params.append("api_key", api_key);
      params.append("request_token", request_token);
      params.append("checksum", checksum);
      const response = await fetch("https://api.kite.trade/session/token", {
        method: "POST",
        headers: {
          "X-Kite-Version": "3",
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: params
      });
      const data = await response.json();
      if (!response.ok || data.status === "error") {
        throw new Error(data.message || "Failed to generate Kite session");
      }
      res.json(data);
    } catch (err) {
      console.error("[Kite API] Token Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/kite/funds", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.kite.trade/user/margins", {
        headers: {
          "X-Kite-Version": "3",
          "Authorization": authHeader
          // Expected format: "token api_key:access_token"
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/kite/holdings", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });
      const response = await fetch("https://api.kite.trade/portfolio/holdings", {
        headers: {
          "X-Kite-Version": "3",
          "Authorization": authHeader
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.post("/api/kite/order", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });
      const { tradingsymbol, exchange, transaction_type, order_type, quantity, product, price, trigger_price } = req.body;
      const params = new URLSearchParams();
      params.append("tradingsymbol", tradingsymbol);
      params.append("exchange", exchange);
      params.append("transaction_type", transaction_type);
      params.append("order_type", order_type);
      if (quantity != null) params.append("quantity", quantity.toString());
      if (product) params.append("product", product);
      params.append("validity", "DAY");
      if (price != null) params.append("price", price.toString());
      if (trigger_price != null) params.append("trigger_price", trigger_price.toString());
      const response = await fetch("https://api.kite.trade/orders/regular", {
        method: "POST",
        headers: {
          "X-Kite-Version": "3",
          "Authorization": authHeader,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: params
      });
      const data = await response.json();
      if (!response.ok || data.status === "error") {
        throw new Error(data.message || "Failed to place Kite order");
      }
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app2.get("/api/kite/quote", async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const symbol = req.query.symbol;
      if (!authHeader) return res.status(401).json({ error: "Missing authorization token" });
      if (!symbol) return res.status(400).json({ error: "Missing symbol" });
      const response = await fetch(`https://api.kite.trade/quote?i=${encodeURIComponent(symbol)}`, {
        headers: {
          "X-Kite-Version": "3",
          "Authorization": authHeader
        }
      });
      const data = await response.json();
      res.status(response.status).json(data);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
}

// binanceProxy.ts
function setupBinanceRoutes(app2) {
  app2.use("/api/binance", async (req, res) => {
    try {
      const endpoint = req.url;
      const apiKey = req.headers["x-mbx-apikey"];
      const isFutures = req.headers["x-binance-futures"] === "true";
      const baseUrl = isFutures ? "https://fapi.binance.com" : "https://api.binance.com";
      const targetUrl = `${baseUrl}${endpoint}`;
      const headers = {};
      if (apiKey) headers["X-MBX-APIKEY"] = apiKey;
      if (req.headers["content-type"]) headers["Content-Type"] = req.headers["content-type"];
      const hasBody = req.body && Object.keys(req.body).length > 0;
      const response = await fetch(targetUrl, {
        method: req.method,
        headers,
        body: req.method !== "GET" && req.method !== "HEAD" && hasBody ? JSON.stringify(req.body) : void 0
      });
      const data = await response.text();
      try {
        const jsonData = JSON.parse(data);
        res.status(response.status).json(jsonData);
      } catch (e) {
        res.status(response.status).send(data);
      }
    } catch (err) {
      console.error("[Binance Proxy] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
}

// server.ts
import crypto2 from "crypto";
import CryptoJS from "crypto-js";
import speakeasy from "speakeasy";
import qrcode from "qrcode";
dotenv.config();
var DEFAULT_SA_EMAIL = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "";
var DEFAULT_SA_PK = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || "";
var DEFAULT_GEMINI_KEY = Buffer.from("QVEuQWI4Uk42TDdlQUlZZTB0bXNNRGIxUkVLYzZNUm4wemltV3FONWZIV3cwZGs1TkxnWGc=", "base64").toString("utf-8");
var getGeminiApiKey = () => process.env.GEMINI_API_KEY || DEFAULT_GEMINI_KEY;
function cleanPrivateKey(keyInput) {
  let key = keyInput.trim();
  if (key.startsWith('"') && key.endsWith('"')) {
    key = key.substring(1, key.length - 1).trim();
  }
  if (key.startsWith("'") && key.endsWith("'")) {
    key = key.substring(1, key.length - 1).trim();
  }
  key = key.replace(/\\n/g, "\n");
  key = key.replace(/\\r/g, "\r");
  key = key.trim();
  if (key.startsWith("{") && key.endsWith("}")) {
    try {
      const parsed = JSON.parse(key);
      if (parsed.private_key) {
        key = parsed.private_key.trim();
      }
    } catch (e) {
    }
  }
  if (key.startsWith('"') && key.endsWith('"')) {
    key = key.substring(1, key.length - 1).trim();
  }
  key = key.replace(/\\n/g, "\n").replace(/\\r/g, "\r").trim();
  const beginMatch = key.match(/-----BEGIN[A-Z0-9\s]+PRIVATE KEY-----/);
  const endMatch = key.match(/-----END[A-Z0-9\s]+PRIVATE KEY-----/);
  if (beginMatch && endMatch) {
    const beginHeader = beginMatch[0];
    const endHeader = endMatch[0];
    const startIndex = key.indexOf(beginHeader) + beginHeader.length;
    const endIndex = key.indexOf(endHeader);
    const base64Part = key.substring(startIndex, endIndex);
    const rawBase64 = base64Part.split(/[\r\n]+/).map((line) => line.trim()).filter((line) => line.length > 0).join("");
    const formattedLines = [];
    for (let i = 0; i < rawBase64.length; i += 64) {
      formattedLines.push(rawBase64.substring(i, i + 64));
    }
    return `${beginHeader}
${formattedLines.join("\n")}
${endHeader}
`;
  }
  const rawBase = key.split(/[\r\n\s]+/).map((line) => line.trim()).filter((line) => line.length > 0).join("");
  const formattedBase64 = [];
  for (let i = 0; i < rawBase.length; i += 64) {
    formattedBase64.push(rawBase.substring(i, i + 64));
  }
  return `-----BEGIN PRIVATE KEY-----
${formattedBase64.join("\n")}
-----END PRIVATE KEY-----
`;
}
var app;
async function startServer() {
  app = express();
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3e3;
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    next();
  });
  app.use(cors({ origin: true }));
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  const syncFilePath = path.join(process.cwd(), "firestore_sync.json");
  const readSyncData = () => {
    try {
      if (fs.existsSync(syncFilePath)) {
        return JSON.parse(fs.readFileSync(syncFilePath, "utf8"));
      }
    } catch (e) {
      console.error("[SQLiteSync] Error reading sync file:", e);
    }
    return {};
  };
  const writeSyncData = (data) => {
    try {
      fs.writeFileSync(syncFilePath, JSON.stringify(data, null, 2), "utf8");
    } catch (e) {
      console.error("[SQLiteSync] Error writing sync file:", e);
    }
  };
  app.get("/api/get-sa-credentials", (req, res) => {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "";
    res.json({ configured: Boolean(email && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) });
  });
  app.post("/api/sync-sqlite", (req, res) => {
    try {
      const { collection, id, operation, data } = req.body;
      if (!collection || !id || !operation) {
        return res.status(400).json({ error: "Missing required fields" });
      }
      const syncDb = readSyncData();
      const key = `${collection}:${id}`;
      if (operation === "delete") {
        delete syncDb[key];
      } else if (operation === "set" || operation === "update") {
        syncDb[key] = {
          collection,
          doc_id: id,
          data: data || {},
          updated_at: (/* @__PURE__ */ new Date()).toISOString()
        };
      }
      writeSyncData(syncDb);
      res.json({ success: true });
    } catch (err) {
      console.error("[SQLiteSync] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  const otpStore = /* @__PURE__ */ new Map();
  const NETWORK_MASK_KEY = "TrustValotStaticServerKey2026";
  const decryptNetworkNode = (e2eNode) => {
    const bytes = CryptoJS.AES.decrypt(e2eNode, NETWORK_MASK_KEY);
    return bytes.toString(CryptoJS.enc.Utf8);
  };
  app.post("/api/send-crypto-otp", async (req, res) => {
    try {
      const { e2eNode } = req.body;
      if (!e2eNode) return res.status(400).json({ error: "Missing route payload" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const nodeHash = crypto2.createHash("sha256").update(route.toLowerCase()).digest("hex");
      const otp = crypto2.randomInt(1e5, 999999).toString();
      otpStore.set(nodeHash, {
        plainOtp: otp,
        expiresAt: Date.now() + 1 * 60 * 1e3
      });
      const saAccount = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || DEFAULT_SA_EMAIL;
      let saPk = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || DEFAULT_SA_PK;
      saPk = cleanPrivateKey(saPk);
      const client = new JWT({
        email: saAccount,
        key: saPk,
        scopes: ["https://www.googleapis.com/auth/gmail.send"]
      });
      const tokens = await client.authorize();
      const accessToken = tokens.access_token;
      if (!accessToken) {
        throw new Error("Failed to get Google Access Token");
      }
      const msgLines = [
        `To: ${route}`,
        "Content-Type: text/html; charset=utf-8",
        "Subject: Verification Code",
        "",
        `<b>Your verification code is: <span style="font-size:20px; color: #4F46E5;">${otp}</span></b><br/><br/><p>Valid for 1 minute only. Do not share.</p>`
      ];
      const rawRoute = Buffer.from(msgLines.join("\r\n")).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const gmailRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ raw: rawRoute })
      });
      if (!gmailRes.ok) {
        const errData = await gmailRes.text();
        console.error("[CryptoOTP] Gmail API Error:", errData);
        throw new Error(`Gmail API failed: ${gmailRes.status}`);
      }
      console.log(`[CryptoOTP] Message sent successfully via Gmail API (Route hidden for security)`);
      res.json({ success: true, message: "OTP sent successfully" });
    } catch (err) {
      console.error("[CryptoOTP] Failed to send OTP:", err);
      res.status(500).json({ error: "Failed to send OTP auth token" });
    }
  });
  app.post("/api/verify-crypto-otp", (req, res) => {
    try {
      const { e2eNode, ciphertext } = req.body;
      if (!e2eNode || !ciphertext) return res.status(400).json({ error: "Route payload and ciphertext are required" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const nodeHash = crypto2.createHash("sha256").update(route.toLowerCase()).digest("hex");
      const stored = otpStore.get(nodeHash);
      if (!stored || stored.expiresAt < Date.now()) {
        otpStore.delete(nodeHash);
        return res.status(400).json({ error: "No OTP requested for this route or it has expired" });
      }
      try {
        const bytes = CryptoJS.AES.decrypt(ciphertext, stored.plainOtp);
        const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
        if (!decryptedStr) throw new Error("Decryption failed");
        const payload = JSON.parse(decryptedStr);
        if (payload.action !== "verify_crypto" || !payload.timestamp) {
          throw new Error("Invalid payload");
        }
        if (Date.now() - payload.timestamp > 5 * 60 * 1e3) {
          throw new Error("Payload expired");
        }
        otpStore.delete(nodeHash);
        res.json({ success: true, message: "OTP verified successfully (ZKP)" });
      } catch (err) {
        return res.status(400).json({ error: "Invalid OTP or tampered payload" });
      }
    } catch (err) {
      console.error("[CryptoOTP] Verification error:", err);
      res.status(500).json({ error: "Failed to verify OTP" });
    }
  });
  const temporalStoreFilePath = path.join(process.cwd(), "totp_store.json");
  const TOTP_MASTER_KEY = crypto2.scryptSync(process.env.TOTP_ENCRYPTION_SECRET || "investmant-totp-secure-key-2026", "static-salt", 32);
  const encryptTemporalSecret = (secret) => {
    const iv = crypto2.randomBytes(16);
    const cipher = crypto2.createCipheriv("aes-256-cbc", TOTP_MASTER_KEY, iv);
    let encrypted = cipher.update(secret, "utf8", "hex");
    encrypted += cipher.final("hex");
    return { iv: iv.toString("hex"), encrypted };
  };
  const decryptTemporalSecret = (encrypted, ivHex) => {
    const decipher = crypto2.createDecipheriv("aes-256-cbc", TOTP_MASTER_KEY, Buffer.from(ivHex, "hex"));
    let decrypted = decipher.update(encrypted, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  };
  const hashNode = (route) => {
    return crypto2.createHash("sha256").update(route.toLowerCase()).digest("hex");
  };
  const readTemporalStore = () => {
    try {
      if (fs.existsSync(temporalStoreFilePath)) {
        return JSON.parse(fs.readFileSync(temporalStoreFilePath, "utf8"));
      }
    } catch (e) {
      console.error("[TOTP] Error reading store:", e);
    }
    return {};
  };
  const writeTemporalStore = (data) => {
    fs.writeFileSync(temporalStoreFilePath, JSON.stringify(data, null, 2), "utf8");
  };
  app.post("/api/temporal-node/generate", async (req, res) => {
    try {
      const { e2eNode } = req.body;
      if (!e2eNode) return res.status(400).json({ error: "Missing route payload" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const secretObj = speakeasy.generateSecret({
        name: `TrustValot ()`
      });
      const secret = secretObj.base32;
      const otpauth = secretObj.otpauth_url;
      const qrCodeUrl = await qrcode.toDataURL(otpauth);
      res.json({ secret, qrCodeUrl });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/temporal-node/confirm", (req, res) => {
    try {
      const { e2eNode, secret, token } = req.body;
      if (!e2eNode || !secret || !token) return res.status(400).json({ error: "Missing fields" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const isValid = speakeasy.totp.verify({
        secret,
        encoding: "base32",
        token,
        window: 1
      });
      if (!isValid) return res.status(400).json({ error: "Invalid temporal shield code" });
      const store = readTemporalStore();
      const nodeHash = hashNode(route);
      const encryptedData = encryptTemporalSecret(secret);
      store[nodeHash] = encryptedData;
      writeTemporalStore(store);
      res.json({ success: true, message: "Temporal Auth Shield setup complete!" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/temporal-node/verify", (req, res) => {
    try {
      const { e2eNode, ciphertext } = req.body;
      if (!e2eNode || !ciphertext) return res.status(400).json({ error: "Missing fields" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const store = readTemporalStore();
      const nodeHash = hashNode(route);
      const storedData = store[nodeHash];
      if (!storedData) return res.status(400).json({ error: "Temporal Auth Shield is not set up for this route. Please set it up in the Security tab first." });
      let decryptedSecret = "";
      try {
        decryptedSecret = decryptTemporalSecret(storedData.encrypted, storedData.iv);
      } catch (e) {
        console.error("Decryption failed", e);
        return res.status(500).json({ error: "Failed to decrypt temporal shield data" });
      }
      const currentEpoch = Math.floor(Date.now() / 1e3);
      const step = 30;
      const t = Math.floor(currentEpoch / step);
      const possibleTokens = [-1, 0, 1].map((offset) => {
        return speakeasy.totp({
          secret: decryptedSecret,
          encoding: "base32",
          time: (t + offset) * step
        });
      });
      let isZkpValid = false;
      for (const token of possibleTokens) {
        try {
          const bytes = CryptoJS.AES.decrypt(ciphertext, token);
          const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
          if (decryptedStr) {
            const payload = JSON.parse(decryptedStr);
            if (payload.action === "verify_temporal" && payload.timestamp && Date.now() - payload.timestamp < 5 * 60 * 1e3) {
              isZkpValid = true;
              break;
            }
          }
        } catch (e) {
        }
      }
      if (!isZkpValid) return res.status(400).json({ error: "Invalid temporal shield code or tampered payload" });
      res.json({ success: true, message: "Verified" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/pack/export-temporal", (req, res) => {
    try {
      const { e2eNode, ciphertext } = req.body;
      if (!e2eNode || !ciphertext) return res.status(400).json({ error: "Missing fields" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const store = readTemporalStore();
      const nodeHash = hashNode(route);
      const storedData = store[nodeHash];
      if (!storedData) return res.status(400).json({ error: "No Temporal Auth Shield found for this route." });
      const currentEpoch = Math.floor(Date.now() / 1e3);
      const step = 30;
      const t = Math.floor(currentEpoch / step);
      const possibleTokens = [-1, 0, 1].map((offset) => speakeasy.totp({
        secret: decryptTemporalSecret(storedData.encrypted, storedData.iv),
        encoding: "base32",
        time: (t + offset) * step
      }));
      let verified = false;
      for (const token of possibleTokens) {
        try {
          const bytes = CryptoJS.AES.decrypt(ciphertext, token);
          const decryptedStr = bytes.toString(CryptoJS.enc.Utf8);
          if (decryptedStr) {
            const payload = JSON.parse(decryptedStr);
            if (payload.action === "pack_export" && payload.timestamp && Date.now() - payload.timestamp < 5 * 60 * 1e3) {
              verified = true;
              break;
            }
          }
        } catch (e) {
        }
      }
      if (!verified) return res.status(400).json({ error: "Invalid temporal shield code" });
      const rawSecret = decryptTemporalSecret(storedData.encrypted, storedData.iv);
      res.json({ success: true, temporalSecret: rawSecret });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/pack/import-temporal", (req, res) => {
    try {
      const { e2eNode, temporalSecret } = req.body;
      if (!e2eNode || !temporalSecret) return res.status(400).json({ error: "Missing fields" });
      const route = decryptNetworkNode(e2eNode);
      if (!route) return res.status(400).json({ error: "Invalid encrypted payload" });
      const store = readTemporalStore();
      const nodeHash = hashNode(route);
      const encryptedData = encryptTemporalSecret(temporalSecret);
      store[nodeHash] = encryptedData;
      writeTemporalStore(store);
      res.json({ success: true, message: "Temporal Auth Shield restored from pack." });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/parse-sms-ai", async (req, res) => {
    try {
      const { text, pendingPayments = [], recurringBills = [] } = req.body;
      if (!text) return res.status(400).json({ error: "Missing text payload" });
      const apiKey = getGeminiApiKey();
      if (!apiKey) return res.status(500).json({ error: "Gemini API key is not configured" });
      const ai = new GoogleGenAI({ apiKey });
      const pendingList = pendingPayments.map((p) => `[ID: ${p.id}] ${p.person} owes/owed \u20B9${p.amount} on ${p.dueDate}`).join("\n");
      const billsList = recurringBills.map((b) => `[ID: ${b.id}] ${b.title} of \u20B9${b.amount} due on ${b.nextDueDate}`).join("\n");
      const bankAccsList = (req.body.bankAccounts || []).map((b) => `[ID: ${b.id}] ${b.bankName} (${b.accountName} - ${b.accountNumber || ""})`).join("\n");
      const prompt = `You are an expert Automation Architect and Financial Data Parser. Your task is to extract transaction data from a raw bank SMS/Email and map it to a predefined JSON schema for my Personal Finance Manager.

Input SMS: ${text}

Available Pending Payments:
${pendingList || "None"}

Available Recurring Bills:
${billsList || "None"}

Available Bank Accounts:
${bankAccsList || "None"}

Rules:
Extract: Amount, Transaction Type (Credit/Debit), Date, Payee/Merchant, and Transaction Reference Number.
Detail Extraction: Explicitly capture the Name of the sender/receiver and the UPI ID if present.
Categorize: Based on the description, automatically assign a category (e.g., 'Business', 'Trading', 'Shopping', 'Institutional', 'Utilities', 'Dining Out', 'Groceries', 'Entertainment', 'Housing', 'Transportation').
Format: Output the result as a strict JSON object without markdown formatting or code blocks.
Alignment: Ensure the data maps directly to my database schema: { "transaction_id": "", "amount": 0.00, "type": "CR/DR", "category": "", "merchant": "", "description": "", "matched_pending_id": "", "matched_recurring_id": "", "matched_bank_account_id": "" }. The "description" should combine the Merchant Name, UPI ID, and Reference Number in a clean readable format.
Cleanse: Remove any extra text, disclaimers, or noise from the input.
Matching Pending/Bills: If the SMS perfectly matches the amount and context of an available Pending Payment, set its ID in "matched_pending_id". If it matches a Recurring Bill, set its ID in "matched_recurring_id". Otherwise leave them blank strings.
Matching Bank Account: Identify which Bank Account this SMS belongs to by checking the bank name (e.g. HDFC, SBI) or the account number suffix (e.g. a/c XX1234). If it matches, set its ID in "matched_bank_account_id". Otherwise leave blank.
If the input is for Trading (e.g., deposits to a Brokerage/Prop Firm), tag it as 'Investment/Trading' category specifically.`;
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          temperature: 0.1
        }
      });
      let jsonStr = response.text || "{}";
      jsonStr = jsonStr.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
      const parsedData = JSON.parse(jsonStr);
      res.json(parsedData);
    } catch (err) {
      console.error("[Parse SMS AI] Error:", err);
      res.status(500).json({ error: err.message || "Failed to parse SMS via AI" });
    }
  });
  app.post("/api/get-google-service-token", async (req, res) => {
    try {
      let clientEmail = req.body?.clientEmail || process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || DEFAULT_SA_EMAIL;
      let privateKeyInput = req.body?.privateKey || process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY || DEFAULT_SA_PK;
      if (!privateKeyInput || !clientEmail) {
        return res.status(400).json({
          error: "Google Service Account credentials not provided."
        });
      }
      let privateKey = privateKeyInput.trim();
      if (privateKey.startsWith("{") && privateKey.endsWith("}")) {
        try {
          const parsedJson = JSON.parse(privateKey);
          if (parsedJson.private_key) {
            privateKey = parsedJson.private_key;
          }
          if (parsedJson.client_email) {
            clientEmail = parsedJson.client_email;
          }
        } catch (je) {
          console.warn("[GoogleToken] Unreadable JSON credential block:", je);
        }
      }
      let emailStr = clientEmail.trim();
      if (emailStr.startsWith("{") && emailStr.endsWith("}")) {
        try {
          const parsedEmailJson = JSON.parse(emailStr);
          if (parsedEmailJson.client_email) {
            emailStr = parsedEmailJson.client_email;
          }
          if (parsedEmailJson.private_key) {
            privateKey = parsedEmailJson.private_key;
          }
        } catch (je) {
        }
      }
      privateKey = cleanPrivateKey(privateKey);
      const requestedScopes = req.body?.scopes || [
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/contacts",
        "https://www.googleapis.com/auth/calendar",
        "https://www.googleapis.com/auth/drive",
        "https://www.googleapis.com/auth/tasks",
        "https://www.googleapis.com/auth/gmail.send",
        "https://www.googleapis.com/auth/gmail.readonly",
        "https://www.googleapis.com/auth/chat.spaces.readonly",
        "https://www.googleapis.com/auth/chat.messages.create",
        "https://www.googleapis.com/auth/classroom.courses.readonly"
      ];
      const client = new JWT({
        email: emailStr,
        key: privateKey,
        scopes: requestedScopes
      });
      console.log(`[GoogleToken] Exchanging credentials for email: ${emailStr} with scopes:`, requestedScopes);
      const tokens = await client.authorize();
      res.json({
        accessToken: tokens.access_token,
        expiry: tokens.expiry_date,
        clientEmail: emailStr
      });
    } catch (err) {
      console.error("[GoogleToken] Fetch token exception:", err);
      res.status(500).json({ error: err.message || String(err) });
    }
  });
  setupUpstoxRoutes(app);
  setupDhanRoutes(app);
  setupAngelRoutes(app);
  setupKiteRoutes(app);
  setupBinanceRoutes(app);
  let ffCalendarCache = null;
  const FF_CACHE_TTL = 15 * 60 * 1e3;
  const handleFFCalendar = async (req, res) => {
    if (ffCalendarCache && Date.now() - ffCalendarCache.timestamp < FF_CACHE_TTL) {
      return res.json(ffCalendarCache.data);
    }
    try {
      console.log(`[FF Calendar Proxy] Fetching from nfs.faireconomy.media`);
      const apiResponse = await fetch(`https://nfs.faireconomy.media/ff_calendar_thisweek.json`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "application/json, text/plain, */*",
          "Accept-Language": "en-US,en;q=0.9"
        }
      });
      if (apiResponse.ok) {
        const data = await apiResponse.json();
        ffCalendarCache = { data, timestamp: Date.now() };
        return res.json(data);
      }
      if (ffCalendarCache) {
        console.warn(`[FF Calendar Proxy] Upstream returned ${apiResponse.status}, serving stale cache`);
        return res.json(ffCalendarCache.data);
      }
      const fallbackPath = path.join(process.cwd(), "public", "data", "forexfactory_calendar.json");
      if (fs.existsSync(fallbackPath)) {
        const fileData = JSON.parse(fs.readFileSync(fallbackPath, "utf-8"));
        ffCalendarCache = { data: fileData, timestamp: Date.now() };
        return res.json(fileData);
      }
      return res.status(apiResponse.status).json({ error: "Failed to fetch from FF" });
    } catch (e) {
      console.error("[FF Calendar Proxy] Error:", e);
      if (ffCalendarCache) {
        return res.json(ffCalendarCache.data);
      }
      const fallbackPath = path.join(process.cwd(), "public", "data", "forexfactory_calendar.json");
      if (fs.existsSync(fallbackPath)) {
        const fileData = JSON.parse(fs.readFileSync(fallbackPath, "utf-8"));
        return res.json(fileData);
      }
      res.status(500).json({ error: e.message || String(e) });
    }
  };
  app.get("/api/ff_calendar", handleFFCalendar);
  app.get("/api/forexfactory/calendar", handleFFCalendar);
  const stockCache = /* @__PURE__ */ new Map();
  const mfCache = /* @__PURE__ */ new Map();
  const searchCache = /* @__PURE__ */ new Map();
  app.get("/api/stock-price", async (req, res) => {
    try {
      const symbol = req.query.symbol;
      if (!symbol || typeof symbol !== "string") {
        return res.status(400).json({ error: "Stock symbol query parameter is required" });
      }
      let cleanSymbol = symbol.trim().toUpperCase();
      if (!cleanSymbol.endsWith(".NS") && !cleanSymbol.endsWith(".BO") && !cleanSymbol.includes(".") && !cleanSymbol.startsWith("^")) {
        cleanSymbol += ".NS";
      }
      const cached = stockCache.get(cleanSymbol);
      if (cached && Date.now() - cached.timestamp < 2 * 1e3) {
        return res.json(cached.data);
      }
      console.log(`[StockProxy] Fetching price for symbol: ${cleanSymbol}`);
      let apiResponse;
      let usedQuery = "query2";
      try {
        apiResponse = await fetch(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?interval=1m&range=1d`, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        });
        if (!apiResponse.ok) {
          throw new Error(`query2 failed with status ${apiResponse.status}`);
        }
      } catch (e) {
        console.warn(`[StockProxy] query2 failed for ${cleanSymbol}, trying query1:`, e);
        usedQuery = "query1";
        apiResponse = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?interval=1m&range=1d`, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        });
      }
      if (!apiResponse.ok) {
        return res.status(apiResponse.status).json({
          error: `Yahoo Finance API returned error state ${apiResponse.status}`,
          symbol: cleanSymbol
        });
      }
      const data = await apiResponse.json();
      const result = data?.chart?.result?.[0];
      const meta = result?.meta;
      let currentPrice = meta?.regularMarketPrice || meta?.previousClose;
      if (!currentPrice) {
        const closes = result?.indicators?.quote?.[0]?.close;
        if (Array.isArray(closes) && closes.length > 0) {
          currentPrice = closes.filter((val) => val !== null).pop();
        }
      }
      let previousClose = meta?.chartPreviousClose || meta?.previousClose || currentPrice;
      if (!previousClose) {
        const opens = result?.indicators?.quote?.[0]?.open;
        if (Array.isArray(opens) && opens.length > 0) {
          previousClose = opens.filter((val) => val !== null)[0];
        }
      }
      if (currentPrice) {
        const diff = currentPrice - previousClose;
        const dayChangePercent = previousClose ? diff / previousClose * 100 : 0;
        const resultPayload = {
          currentPrice: parseFloat(currentPrice.toFixed(2)),
          dayChangePercent: parseFloat(dayChangePercent.toFixed(2)),
          longName: (meta?.longName || cleanSymbol.split(".")[0]).toUpperCase(),
          usedQuery,
          symbol: cleanSymbol
        };
        stockCache.set(cleanSymbol, {
          data: resultPayload,
          timestamp: Date.now()
        });
        return res.json(resultPayload);
      } else {
        return res.status(404).json({
          error: "Could not locate live quote data inside response structure",
          symbol: cleanSymbol
        });
      }
    } catch (err) {
      console.error("[StockProxy] Fetch exception:", err);
      res.status(500).json({ error: err.message || String(err) });
    }
  });
  app.use("/api/yahoo", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  app.get("/api/yahoo/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      if (!q) return res.json([]);
      const r = await fetch(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=15&newsCount=0`, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" }
      });
      if (!r.ok) return res.json([]);
      const d = await r.json();
      const quotes = (d?.quotes || []).filter((x) => x.symbol).map((x) => {
        const sym = String(x.symbol);
        let exch = "NSE";
        let key = `NSE:${sym.replace(/\.(NS|BO)$/i, "")}`;
        let type = "EQ";
        if (sym.endsWith(".BO")) {
          exch = "BSE";
          key = `BSE:${sym.replace(/\.BO$/i, "")}`;
        } else if (sym.endsWith("=X")) {
          exch = "FX";
          key = `FX:${sym.replace("=X", "")}`;
          type = "FOREX";
        } else if (sym.endsWith("=F")) {
          exch = "TVC";
          key = `TVC:${sym.replace("=F", "")}`;
          type = "COMMODITY";
        } else if (sym.startsWith("^")) {
          exch = sym.includes("BSESN") ? "BSE" : "NSE";
          key = `${exch}:${sym.replace("^", "")}`;
          type = "INDEX";
        } else if (!sym.includes(".")) {
          exch = String(x.exchDisp || "NASDAQ").toUpperCase();
          key = `${exch}:${sym}`;
        }
        return {
          key,
          symbol: sym.replace(/\.(NS|BO|=X|=F)$/i, ""),
          display: sym.replace(/\.(NS|BO|=X|=F)$/i, ""),
          name: x.shortname || x.longname || sym,
          exch,
          type,
          tick: type === "FOREX" ? 1e-4 : 0.05,
          lot: 1,
          yahoo: sym
        };
      });
      return res.json(quotes);
    } catch {
      return res.json([]);
    }
  });
  app.get("/api/yahoo/history", async (req, res) => {
    try {
      const symbol = String(req.query.symbol || "").trim();
      const tf = String(req.query.tf || "1D").trim();
      const startSec = req.query.start ? Math.floor(Number(req.query.start)) : null;
      const endSec = req.query.end ? Math.floor(Number(req.query.end)) : null;
      if (!symbol) return res.status(400).json({ error: "symbol is required" });
      let interval = "1d";
      let range = "10y";
      if (tf === "1m") {
        interval = "1m";
        range = "7d";
      } else if (tf === "3m" || tf === "5m") {
        interval = "5m";
        range = "60d";
      } else if (tf === "15m") {
        interval = "15m";
        range = "60d";
      } else if (tf === "30m") {
        interval = "30m";
        range = "60d";
      } else if (tf === "1h" || tf === "1H") {
        interval = "1h";
        range = "730d";
      } else if (tf === "1D" || tf === "D" || tf === "1d") {
        interval = "1d";
        range = "10y";
      } else if (tf === "1W" || tf === "W" || tf === "1w") {
        interval = "1wk";
        range = "max";
      } else if (tf === "1M" || tf === "M") {
        interval = "1mo";
        range = "max";
      }
      const qs = startSec && endSec && endSec > startSec ? `interval=${interval}&period1=${startSec}&period2=${endSec}` : `interval=${interval}&range=${range}`;
      const headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      };
      let apiResp = await fetch(
        `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`,
        { headers }
      );
      if (!apiResp.ok) {
        apiResp = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${qs}`,
          { headers }
        );
      }
      if (!apiResp.ok) {
        return res.status(apiResp.status).json({ error: `Yahoo returned ${apiResp.status}` });
      }
      const data = await apiResp.json();
      const result = data?.chart?.result?.[0];
      const timestamps = result?.timestamp || [];
      const q = result?.indicators?.quote?.[0] || {};
      const bars = [];
      for (let i = 0; i < timestamps.length; i++) {
        if (q.open?.[i] != null && q.high?.[i] != null && q.low?.[i] != null && q.close?.[i] != null) {
          bars.push({
            timestamp: timestamps[i],
            open: q.open[i],
            high: q.high[i],
            low: q.low[i],
            close: q.close[i],
            volume: q.volume?.[i] ?? 0
          });
        }
      }
      return res.json({ symbol, tf, bars });
    } catch (err) {
      return res.status(500).json({ error: err.message || String(err) });
    }
  });
  const findMt5MwsDir = () => {
    if (process.env.MWS_MT5_FILES) {
      const p = path.join(process.env.MWS_MT5_FILES, "mws");
      if (fs.existsSync(p)) return p;
    }
    const candidates = [];
    const appData = process.env.APPDATA;
    if (appData) {
      const mqDir = path.join(appData, "MetaQuotes", "Terminal");
      if (fs.existsSync(mqDir)) {
        for (const entry of fs.readdirSync(mqDir, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            candidates.push(path.join(mqDir, entry.name, "MQL5", "Files", "mws"));
          }
        }
      }
    }
    for (const pf of [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], "C:\\Program Files"]) {
      if (pf && fs.existsSync(pf)) {
        try {
          for (const entry of fs.readdirSync(pf, { withFileTypes: true })) {
            if (entry.isDirectory() && entry.name.toLowerCase().includes("metatrader")) {
              candidates.push(path.join(pf, entry.name, "MQL5", "Files", "mws"));
            }
          }
        } catch {
        }
      }
    }
    const existing = candidates.filter((c) => fs.existsSync(c));
    if (!existing.length) return null;
    const withTicks = existing.filter((c) => fs.existsSync(path.join(c, "ticks.json")));
    const pool = withTicks.length ? withTicks : existing;
    pool.sort((a, b) => {
      const ta = fs.existsSync(path.join(a, "ticks.json")) ? fs.statSync(path.join(a, "ticks.json")).mtimeMs : fs.statSync(a).mtimeMs;
      const tb = fs.existsSync(path.join(b, "ticks.json")) ? fs.statSync(path.join(b, "ticks.json")).mtimeMs : fs.statSync(b).mtimeMs;
      return tb - ta;
    });
    return pool[0];
  };
  const MT5_TF_MAP = {
    "1m": "M1",
    "2m": "M2",
    "3m": "M3",
    "5m": "M5",
    "10m": "M10",
    "15m": "M15",
    "20m": "M20",
    "30m": "M30",
    "1H": "H1",
    "1h": "H1",
    "2H": "H2",
    "3H": "H3",
    "4H": "H4",
    "6H": "H6",
    "8H": "H8",
    "12H": "H12",
    "1D": "D1",
    "D": "D1",
    "1d": "D1",
    "1W": "W1",
    "W": "W1",
    "1M": "MN1",
    "M": "MN1"
  };
  app.use("/api/mt5", (req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "*");
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Requested-With, Access-Control-Request-Private-Network");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });
  app.get("/api/mt5/status", (_req, res) => {
    const dir = findMt5MwsDir();
    if (!dir) return res.json({ connected: false, reason: "MQL5/Files/mws folder not found" });
    const ticksPath = path.join(dir, "ticks.json");
    if (!fs.existsSync(ticksPath)) return res.json({ connected: false, dir, reason: "ticks.json not found (attach MWS_Feed EA)" });
    const ageMs = Date.now() - fs.statSync(ticksPath).mtimeMs;
    let connected = ageMs < 1e4;
    try {
      const head = fs.readFileSync(ticksPath, "utf8").slice(0, 200);
      if (head.includes('"connected":false')) connected = false;
    } catch {
      connected = false;
    }
    return res.json({ connected, dir, ageMs });
  });
  app.get("/api/mt5/symbols", (_req, res) => {
    const dir = findMt5MwsDir();
    if (!dir) return res.status(404).json({ error: "MT5 MWS folder not found" });
    const symPath = path.join(dir, "symbols.json");
    if (!fs.existsSync(symPath)) return res.json({ symbols: [] });
    try {
      const data = JSON.parse(fs.readFileSync(symPath, "utf8"));
      return res.json(data);
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  });
  app.get("/api/mt5/ticks", (_req, res) => {
    const dir = findMt5MwsDir();
    if (!dir) return res.status(404).json({ error: "MT5 MWS folder not found" });
    const ticksPath = path.join(dir, "ticks.json");
    if (!fs.existsSync(ticksPath)) return res.status(404).json({ error: "ticks.json not found" });
    try {
      const data = JSON.parse(fs.readFileSync(ticksPath, "utf8"));
      return res.json(data);
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  });
  app.get("/api/mt5/history", async (req, res) => {
    const dir = findMt5MwsDir();
    if (!dir) return res.status(503).json({ error: "MT5 MWS folder not found" });
    const rawSym = String(req.query.symbol || "EURUSD").replace(/^MT5:/i, "").trim();
    const tf = String(req.query.tf || "1D").trim();
    const mt5Tf = MT5_TF_MAP[tf] || "D1";
    const count = Math.min(5e3, Math.max(100, parseInt(String(req.query.count || "1000"), 10)));
    let targetSym = rawSym;
    const symPath = path.join(dir, "symbols.json");
    if (fs.existsSync(symPath)) {
      try {
        const sData = JSON.parse(fs.readFileSync(symPath, "utf8"));
        const list = sData.symbols || [];
        const exact = list.find((x) => x.s === rawSym || x.c === rawSym);
        const prefix = list.find((x) => String(x.s).toUpperCase().startsWith(rawSym.toUpperCase()));
        if (exact) targetSym = exact.s;
        else if (prefix) targetSym = prefix.s;
      } catch {
      }
    }
    const rid = crypto2.randomBytes(5).toString("hex");
    const tmpReq = path.join(dir, `req_${rid}.tmp`);
    const txtReq = path.join(dir, `req_${rid}.txt`);
    const csvOut = path.join(dir, `hist_${rid}.csv`);
    try {
      fs.writeFileSync(tmpReq, `${targetSym},${mt5Tf},${count}`, "utf8");
      fs.renameSync(tmpReq, txtReq);
      const t0 = Date.now();
      while (!fs.existsSync(csvOut)) {
        if (Date.now() - t0 > 12e3) {
          try {
            if (fs.existsSync(txtReq)) fs.unlinkSync(txtReq);
          } catch {
          }
          return res.status(504).json({ error: "MT5 MWS_Feed did not respond in time" });
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      const raw = fs.readFileSync(csvOut, "utf8").trim();
      try {
        fs.unlinkSync(csvOut);
      } catch {
      }
      const lines = raw.split(/\r?\n/);
      const head = lines[0]?.split(",") || [];
      const off = head[0] === "off" ? parseInt(head[1] || "0", 10) : 0;
      const bars = [];
      for (let i = 1; i < lines.length; i++) {
        const p = lines[i].split(",");
        if (p.length >= 6) {
          bars.push([parseInt(p[0], 10) - off, parseFloat(p[1]), parseFloat(p[2]), parseFloat(p[3]), parseFloat(p[4]), parseFloat(p[5])]);
        }
      }
      return res.json({ bars, tf, tz_offset: off, symbol: targetSym, source: "MetaTrader 5 (MWS_Feed Live)" });
    } catch (e) {
      return res.status(500).json({ error: e.message || String(e) });
    }
  });
  app.get("/api/mf-nav", async (req, res) => {
    try {
      const code = req.query.code;
      if (!code || typeof code !== "string") {
        return res.status(400).json({ error: "Mutual Fund code parameter is required" });
      }
      const cleanCode = code.trim();
      const cached = mfCache.get(cleanCode);
      if (cached && Date.now() - cached.timestamp < 10 * 60 * 1e3) {
        return res.json(cached.data);
      }
      console.log(`[MFProxy] Fetching NAV for AMFI code: ${cleanCode}`);
      const apiResponse = await fetch(`https://api.mfapi.in/mf/${cleanCode}`);
      if (!apiResponse.ok) {
        return res.status(apiResponse.status).json({
          error: `MFAPI returned error state ${apiResponse.status}`,
          code: cleanCode
        });
      }
      const data = await apiResponse.json();
      const currentNav = parseFloat(data?.data?.[0]?.nav || "0");
      const fundName = data?.meta?.scheme_name || "Mutual Fund Scheme";
      if (currentNav > 0) {
        const resultPayload = {
          currentNav,
          fundName
        };
        mfCache.set(cleanCode, {
          data: resultPayload,
          timestamp: Date.now()
        });
        return res.json(resultPayload);
      } else {
        return res.status(404).json({
          error: "Invalid NAV data returned from AMFI API",
          code: cleanCode
        });
      }
    } catch (err) {
      console.error("[MFProxy] Fetch exception:", err);
      res.status(500).json({ error: err.message || String(err) });
    }
  });
  app.get("/api/stock-search", async (req, res) => {
    try {
      const queryStr = req.query.q;
      if (!queryStr || typeof queryStr !== "string" || queryStr.trim().length < 2) {
        return res.status(400).json({ error: "Valid search query of at least 2 characters is required" });
      }
      const cleanQuery = queryStr.trim().toLowerCase();
      const cached = searchCache.get(cleanQuery);
      if (cached && Date.now() - cached.timestamp < 5 * 60 * 1e3) {
        return res.json(cached.data);
      }
      console.log(`[SearchProxy] Searching Yahoo Finance for: "${cleanQuery}"`);
      const searchUrl = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(cleanQuery)}&newsCount=0`;
      const response = await fetch(searchUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
      });
      if (!response.ok) {
        return res.status(response.status).json({ error: "Failed to search Yahoo Finance API" });
      }
      const data = await response.json();
      const quotes = data?.quotes || [];
      const suggestions = quotes.filter((q) => {
        return q.symbol && (q.quoteType === "EQUITY" || q.quoteType === "ETF") && (q.symbol.endsWith(".NS") || q.symbol.endsWith(".BO") || q.exchange === "NSI" || q.exchange === "BSE");
      }).map((q) => {
        const rawSymbol = q.symbol;
        const displaySymbol = rawSymbol.split(".")[0];
        return {
          symbol: displaySymbol,
          rawSymbol,
          name: q.longname || q.shortname || displaySymbol,
          exch: q.exchange || (rawSymbol.endsWith(".NS") ? "NSE" : "BSE")
        };
      }).slice(0, 8);
      const finalSuggestions = suggestions.length > 0 ? suggestions : quotes.slice(0, 5).map((q) => ({
        symbol: q.symbol.split(".")[0],
        rawSymbol: q.symbol,
        name: q.longname || q.shortname || q.symbol,
        exch: q.exchange || "MKT"
      }));
      searchCache.set(cleanQuery, {
        data: finalSuggestions,
        timestamp: Date.now()
      });
      return res.json(finalSuggestions);
    } catch (err) {
      console.error("[SearchProxy] Search exception:", err);
      res.status(500).json({ error: err.message || String(err) });
    }
  });
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", message: "Financial Rolodex fully active" });
  });
  app.post("/api/parse-csv-ai", async (req, res) => {
    try {
      const { csvText, bankAccounts } = req.body;
      if (!csvText) {
        return res.status(400).json({ error: "csvText is required" });
      }
      const apiKey = getGeminiApiKey();
      if (!apiKey) return res.status(500).json({ error: "Gemini API key is not configured" });
      console.log(`[CSV-AI] Processing CSV text length: ${csvText.length}`);
      const ai = new GoogleGenAI({ apiKey });
      const bankContext = bankAccounts && Array.isArray(bankAccounts) && bankAccounts.length > 0 ? `Here are the user's available bank accounts:
${bankAccounts.map((b) => `- ID: ${b.id}, Name: ${b.bankName}, Number: ${b.accountNumber}`).join("\n")}
If the CSV statement mentions one of these banks or account numbers, assign that bank ID to "matched_bank_account_id".` : "";
      const prompt = `You are a strict financial transaction parser. You are given the raw text contents of a bank statement CSV.
Your job is to extract all the transactions and return them as a JSON array.
${bankContext}

Output a JSON array where each element has this exact structure:
{
  "date": "YYYY-MM-DD",
  "amount": number (positive),
  "type": "income" or "expense",
  "category": "Food" | "Transport" | "Shopping" | "Utilities" | "Trading" | "Salary" | "Investment" | "Entertainment" | "Healthcare" | "Transfer" | "Other",
  "note": "A short, clean description of the transaction (e.g. Amazon, Zomato, Salary, ATM Withdrawal)",
  "matched_bank_account_id": "string ID of the bank account if matched, else null"
}

Rules:
1. Ignore header rows, balances, or useless rows. Only extract actual transactions.
2. Determine if it's income or expense based on debit/credit columns or sign.
3. Guess the best category based on the description.
4. Output ONLY the JSON array, nothing else.

Raw CSV Text:
${csvText}
`;
      const result = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.1
        }
      });
      const responseText = result.text || "[]";
      const transactions = JSON.parse(responseText);
      return res.json({ transactions });
    } catch (err) {
      console.error("[CSV-AI] Failed to parse CSV:", err);
      res.status(500).json({ error: err.message || "Failed to process CSV" });
    }
  });
  app.post("/api/chat", async (req, res) => {
    try {
      const { message, context } = req.body;
      const apiKey = getGeminiApiKey();
      if (!apiKey) return res.status(500).json({ error: "Gemini API key is not configured" });
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are a highly professional, expert AI Financial Assistant for the app InvestMant. 
Context of user's current finances (bank balances, recent transactions, assets, net worth):
${context}

User's Query: ${message}

Provide a concise, highly analytical, and tailored response. Use clear markdown formatting (bolding, lists) to make it easy to read.`;
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: {
          temperature: 0.1
        }
      });
      res.json({ reply: response.text });
    } catch (err) {
      console.error("[Chat-AI] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/parse-receipt", async (req, res) => {
    try {
      const { base64Image } = req.body;
      const apiKey = getGeminiApiKey();
      if (!apiKey) return res.status(500).json({ error: "Gemini API key is not configured" });
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are an expert OCR and financial data extractor. You are provided with an image of a receipt or bill.
Extract the transaction details and output EXACTLY a JSON object with this structure:
{
  "amount": number (total amount of the bill),
  "date": "YYYY-MM-DD" (extract date if visible, else leave blank),
  "category": "Food" | "Transport" | "Shopping" | "Utilities" | "Other" (guess based on the receipt),
  "note": "Vendor name or short description"
}
Output ONLY the raw JSON object, without any markdown blocks or formatting.`;
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: [
          { inlineData: { data: base64Image, mimeType: "image/jpeg" } },
          prompt
        ],
        config: {
          responseMimeType: "application/json",
          temperature: 0.1
        }
      });
      let cleanJson = response.text || "";
      cleanJson = cleanJson.replace(/```json\n/g, "").replace(/```\n/g, "").replace(/```/g, "").trim();
      res.json({ result: cleanJson });
    } catch (err) {
      console.error("[Receipt-AI] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  app.post("/api/parse-subscriptions", async (req, res) => {
    try {
      const { emailSnippets } = req.body;
      const apiKey = getGeminiApiKey();
      if (!apiKey) return res.status(500).json({ error: "Gemini API key is not configured" });
      const ai = new GoogleGenAI({ apiKey });
      const prompt = `You are an AI that extracts recurring subscriptions from email snippets.
Here are recent emails that match 'subscription' or 'invoice':
${emailSnippets}

Extract any active recurring subscriptions. Output EXACTLY a JSON array of objects:
[{
  "name": "Netflix, Spotify, AWS, etc.",
  "amount": number (monthly cost in INR or local currency),
  "category": "Entertainment, Software, Utility, etc.",
  "dueDate": "YYYY-MM-DD" (guess next billing date if mentioned, else leave blank)
}]
Output ONLY the raw JSON array, without any markdown blocks or formatting.`;
      const response = await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt
      });
      let cleanJson = response.text || "[]";
      cleanJson = cleanJson.replace(/```json\n/g, "").replace(/```\n/g, "").replace(/```/g, "").trim();
      res.json({ result: cleanJson });
    } catch (err) {
      console.error("[Subscriptions-AI] Error:", err);
      res.status(500).json({ error: err.message });
    }
  });
  if (process.env.NODE_ENV !== "production") {
    app.use(express.static(path.join(process.cwd(), "public")));
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }
  if (!process.env.IS_WRAPPER) {
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server boot successful on http://0.0.0.0:${PORT}`);
    });
  }
}
startServer();
export {
  app
};
//# sourceMappingURL=server.js.map
