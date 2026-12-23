// Zero-Dependency Multi-Account MT5 Bridge Hub + v32 Quant Signals & Guarded Auto-Executor (Node 18+).
// Connects UNLIMITED MT5 accounts (Exness, FundedNext, XM, IC Markets, anyone's terminal) via InvestMant_MT5_Link.mq5.
// ZERO passwords stored. READ-ONLY & AUTO=OFF by default. Double-lock + typed confirmation + lot/daily-loss caps!
// Drop-in compatible with existing InvestMant chart hooks: /api/mt5/history & /api/mt5/ticks.

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAutoCycle, buildHudPayload } from './autoExec.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const ACC_FILE = path.join(DATA_DIR, 'accounts.json');
const HOST = process.env.MT5_HUB_HOST || '127.0.0.1';
const PORT = Number(process.env.MT5_HUB_PORT || 3000);
const FILE_BRIDGE_DIR = process.env.MT5_FILE_BRIDGE_DIR || '';
const STALE_MS = 20_000;

await fs.mkdir(DATA_DIR, { recursive: true });

// Registry: accountId -> { accountId, label, token, allowLiveOrders, autoTrade, riskPct, maxRiskUsd, maxOrderLots, dailyLossCapPct, maxOpen, createdAt }
let registry = new Map();
try {
  const saved = JSON.parse(await fs.readFile(ACC_FILE, 'utf8'));
  for (const row of saved || []) {
    if (row?.accountId && row?.token) {
      registry.set(row.accountId, {
        autoTrade: false,
        riskPct: 0.2,
        maxRiskUsd: 100,
        dailyLossCapPct: 1.0,
        maxOpen: 3,
        maxOrderLots: 0.1,
        ...row,
      });
    }
  }
} catch {
  const seed = {
    accountId: 'exness_trial6',
    label: 'Exness-MT5Trial6 (414665681)',
    token: crypto.randomBytes(18).toString('hex'),
    allowLiveOrders: false,
    autoTrade: false,
    riskPct: 0.2,
    maxRiskUsd: 100,
    dailyLossCapPct: 1.0,
    maxOpen: 3,
    maxOrderLots: 0.1,
    createdAt: new Date().toISOString(),
  };
  registry.set(seed.accountId, seed);
  await saveRegistry();
}

async function saveRegistry() {
  await fs.writeFile(ACC_FILE, JSON.stringify([...registry.values()], null, 2));
}

const liveState = new Map();    // accountId -> snapshot + lastSeenMs
const barCache = new Map();     // `${accountId}|${BASE_SYM}|${tf}` -> [[timeMs,o,h,l,c,v],...]
const cmdQueues = new Map();    // accountId -> [{ cmdId, kind, ... }]
const auditLog = [];            // max 250
let lastCycle = { startedAt: '', finishedAt: '', tf: '1H', count: 0, liveReady: 0, autoActions: [], signals: [] };
let scanBusy = false;

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-MT5-Token, Authorization');
}

function sendJson(res, status, obj) {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

async function readJson(req, limitBytes = 2_000_000) {
  const chunks = [];
  let len = 0;
  for await (const c of req) {
    len += c.length;
    if (len > limitBytes) throw new Error('Payload too large');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function cleanSym(s) {
  return String(s || '').toUpperCase().replace(/^(MT5|FX|OANDA):/, '').replace(/[^A-Z0-9]/g, '').replace(/^([A-Z]{6})[MCZ]$/, '$1');
}

function pickAccountId(requestedId) {
  if (requestedId && liveState.has(requestedId)) return requestedId;
  let best = null, bestTs = 0;
  for (const [id, st] of liveState.entries()) {
    if ((st.lastSeenMs || 0) > bestTs) { bestTs = st.lastSeenMs; best = id; }
  }
  return best || requestedId || [...registry.keys()][0] || null;
}

function authEa(req, body) {
  const accountId = String(body?.accountId || '').trim();
  const tok = String(req.headers['x-mt5-token'] || '').trim();
  const rec = registry.get(accountId);
  if (!rec || !tok || tok.length !== rec.token.length) return null;
  return crypto.timingSafeEqual(Buffer.from(tok), Buffer.from(rec.token)) ? rec : null;
}

function publicAccountView(rec) {
  const st = liveState.get(rec.accountId) || null;
  const online = !!st && (Date.now() - (st.lastSeenMs || 0) <= STALE_MS);
  return {
    accountId: rec.accountId,
    label: st?.label || rec.label,
    online,
    lastSeenMs: st?.lastSeenMs || 0,
    loginMasked: st?.loginMasked || '—',
    server: st?.server || '—',
    broker: st?.broker || '—',
    currency: st?.currency || 'USD',
    leverage: st?.leverage || 0,
    balance: st?.balance ?? null,
    equity: st?.equity ?? null,
    margin: st?.margin ?? null,
    freeMargin: st?.freeMargin ?? null,
    profit: st?.profit ?? null,
    marginLevel: st?.marginLevel ?? null,
    tradeAllowed: !!st?.tradeAllowed,
    allowLiveOrders: !!(rec.allowLiveOrders && st?.allowLiveOrders),
    eaAllowLive: !!st?.allowLiveOrders,
    hubAllowLive: !!rec.allowLiveOrders,
    autoTrade: !!rec.autoTrade,
    riskPct: Number(rec.riskPct) || 0.2,
    maxRiskUsd: Number(rec.maxRiskUsd) || 100,
    dailyLossCapPct: Number(rec.dailyLossCapPct) || 1.0,
    maxOpen: Number(rec.maxOpen) || 3,
    maxOrderLots: Math.min(Number(rec.maxOrderLots) || 0.1, Number(st?.maxOrderLots) || 0.1),
    positionsCount: (st?.positions || []).length,
    ordersCount: (st?.orders || []).length,
    chartSymbol: st?.chartSymbol || '',
  };
}

function enqueueCmd(accountId, cmd) {
  if (!cmdQueues.has(accountId)) cmdQueues.set(accountId, []);
  const q = cmdQueues.get(accountId);
  // Deduplicate & cap BARS requests so polling never floods the queue!
  if (cmd.kind === 'BARS') {
    if (q.some((x) => x.kind === 'BARS' && x.symbol === cmd.symbol && x.tf === cmd.tf)) return;
    if (q.filter((x) => x.kind === 'BARS').length >= 6) return;
  }
  q.push(cmd);
}

async function triggerScan(tf = 'ALL', triggerSource = 'timer') {
  if (scanBusy) return lastCycle;
  scanBusy = true;
  try {
    if (tf === 'ALL' || tf === 'BOTH' || tf === 'MTF') {
      const tfs = ['15m', '5m', '3m', '1m'];
      const results = [];
      for (const t of tfs) {
        results.push(await runAutoCycle({ registry, liveState, barCache, enqueueCmd, auditLog, tf: t, triggerSource }));
      }
      const merged = results.flatMap((r) => r.signals || []).sort((a, b) => (b.priority || 0) - (a.priority || 0));
      lastCycle = {
        startedAt: results[0]?.startedAt || new Date().toISOString(),
        finishedAt: results[results.length - 1]?.finishedAt || new Date().toISOString(),
        tf: '1m+3m+5m+15m',
        triggerSource,
        count: merged.length,
        liveReady: merged.filter((s) => s.statusLabel === 'LIVE READY').length,
        autoActions: results.flatMap((r) => r.autoActions || []),
        signals: merged,
      };
    } else {
      lastCycle = await runAutoCycle({ registry, liveState, barCache, enqueueCmd, auditLog, tf, triggerSource });
    }
    if (auditLog.length > 250) auditLog.splice(0, auditLog.length - 250);
  } finally {
    scanBusy = false;
  }
  return lastCycle;
}

// Run first Gold-only scalping (1m + 3m + 5m + 15m) scan on startup + every 30 seconds
setTimeout(() => { triggerScan('ALL', 'startup').catch(() => {}); }, 2500);
setInterval(() => { triggerScan('ALL', 'cron30s').catch(() => {}); }, 30_000);

// Zero-config local MT5 File Bridge poll (works on EC2/PC with NO WebRequest whitelist required!)
async function pollFileBridge() {
  if (!FILE_BRIDGE_DIR) return;
  let files = [];
  try { files = await fs.readdir(FILE_BRIDGE_DIR); } catch { return; }
  for (const fn of files) {
    const fp = path.join(FILE_BRIDGE_DIR, fn);
    try {
      if (fn.startsWith('im_snap_') && fn.endsWith('.json')) {
        const accId = fn.slice('im_snap_'.length, -'.json'.length);
        const rec = registry.get(accId);
        if (!rec) continue;
        const raw = await fs.readFile(fp, 'utf8');
        const snap = JSON.parse(raw);
        if (snap && snap.accountId === accId) {
          liveState.set(accId, { ...snap, lastSeenMs: Date.now() });
          // Deliver queued order command if command file isn't waiting
          const cmdPath = path.join(FILE_BRIDGE_DIR, `im_cmd_${accId}.json`);
          const q = cmdQueues.get(accId) || [];
          if (q.length) {
            let cmdExists = false;
            try { await fs.access(cmdPath); cmdExists = true; } catch {}
            if (!cmdExists) await fs.writeFile(cmdPath, JSON.stringify(q.shift()));
          }
          // Write live v32 HUD + Entry/SL/TP1/TP2 JSON for chart drawing
          const chartBase = cleanSym(snap.chartSymbol || '');
          const sig = lastCycle.signals.find((s) => cleanSym(s.display || s.symbol) === chartBase) || lastCycle.signals[0] || null;
          if (sig) {
            await fs.writeFile(path.join(FILE_BRIDGE_DIR, `im_hud_${accId}.json`), JSON.stringify({ hud: buildHudPayload(sig, cleanSym(sig.display || sig.symbol)) }));
          }
        }
      } else if (fn.startsWith('im_bars_') && fn.endsWith('.json')) {
        const b = JSON.parse(await fs.readFile(fp, 'utf8'));
        if (b?.accountId && Array.isArray(b.bars) && b.bars.length) {
          barCache.set(`${b.accountId}|${cleanSym(b.symbol || b.raw)}|${String(b.tf || '1H')}`, b.bars);
        }
        await fs.unlink(fp).catch(() => {});
      } else if (fn.startsWith('im_ack_') && fn.endsWith('.json')) {
        const b = JSON.parse(await fs.readFile(fp, 'utf8'));
        if (b?.accountId) {
          auditLog.push({ ...b, at: new Date().toISOString() });
          if (auditLog.length > 250) auditLog.splice(0, auditLog.length - 250);
        }
        await fs.unlink(fp).catch(() => {});
      }
    } catch { /* ignore partial mid-write file */ }
  }
}
if (FILE_BRIDGE_DIR) {
  setInterval(() => { pollFileBridge().catch(() => {}); }, 1000);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); return res.end(); }
    const u = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const p = u.pathname;

    if (p === '/api/mt5-hub/health' && req.method === 'GET') {
      const accs = [...registry.values()].map(publicAccountView);
      return sendJson(res, 200, {
        ok: true,
        engine: 'QUANT_FULL_V32_MT5',
        accounts: accs.length,
        online: accs.filter((a) => a.online).length,
        autoEnabled: accs.filter((a) => a.autoTrade && a.allowLiveOrders).length,
        signalsCount: lastCycle.count,
        liveReady: lastCycle.liveReady,
        lastScanAt: lastCycle.finishedAt,
        nowMs: Date.now(),
      });
    }

    if (p === '/api/mt5-hub/accounts' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, accounts: [...registry.values()].map(publicAccountView), audit: auditLog.slice(-25).reverse() });
    }

    // Live v32 signals for ALL 7 FX/Metals pairs (shown in TradingView MT5 Live panel & pushed to MT5 chart HUD!)
    if (p === '/api/mt5-hub/signals' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ...lastCycle, scanning: scanBusy });
    }

    if (p === '/api/mt5-hub/scan-now' && req.method === 'POST') {
      const b = await readJson(req);
      const tf = ['1m', '3m', '5m', '15m', '1H', '4H', 'ALL', 'BOTH'].includes(b.tf) ? b.tf : 'ALL';
      const out = await triggerScan(tf, 'manual');
      return sendJson(res, 200, { ok: true, ...out });
    }

    // Emergency STOP ALL (disables LIVE + AUTO across ALL accounts immediately!)
    if (p === '/api/mt5-hub/kill-all' && req.method === 'POST') {
      for (const r of registry.values()) {
        r.autoTrade = false;
        r.allowLiveOrders = false;
      }
      for (const k of cmdQueues.keys()) cmdQueues.set(k, []);
      await saveRegistry();
      auditLog.push({ accountId: 'ALL', kind: 'KILL_ALL', status: 'STOPPED', detail: 'All LIVE & AUTO trading stopped', at: new Date().toISOString() });
      return sendJson(res, 200, { ok: true, accounts: [...registry.values()].map(publicAccountView) });
    }

    if (p === '/api/mt5-hub/accounts/register' && req.method === 'POST') {
      const b = await readJson(req);
      const rawId = String(b.accountId || '').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32);
      if (!rawId) return sendJson(res, 400, { ok: false, error: 'Invalid accountId' });
      if (registry.has(rawId)) return sendJson(res, 409, { ok: false, error: `accountId '${rawId}' already exists` });
      const rec = {
        accountId: rawId,
        label: String(b.label || rawId).slice(0, 60),
        token: crypto.randomBytes(18).toString('hex'),
        allowLiveOrders: false,
        autoTrade: false,
        riskPct: 0.2,
        maxRiskUsd: Math.max(5, Math.min(500, Number(b.maxRiskUsd) || 100)),
        dailyLossCapPct: 1.0,
        maxOpen: 3,
        maxOrderLots: Math.max(0.01, Math.min(5, Number(b.maxOrderLots) || 0.1)),
        createdAt: new Date().toISOString(),
      };
      registry.set(rawId, rec);
      await saveRegistry();
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec), pairToken: rec.token });
    }

    if (p === '/api/mt5-hub/accounts/mode' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' });
      if (b.allowLiveOrders === true && b.confirmPhrase !== 'ENABLE_LIVE') {
        return sendJson(res, 400, { ok: false, error: 'Type ENABLE_LIVE to unlock live orders on hub' });
      }
      rec.allowLiveOrders = !!b.allowLiveOrders;
      if (!rec.allowLiveOrders) rec.autoTrade = false; // shutting off LIVE also kills AUTO
      if (Number.isFinite(Number(b.maxOrderLots))) rec.maxOrderLots = Math.max(0.01, Math.min(5, Number(b.maxOrderLots)));
      await saveRegistry();
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec) });
    }

    // Enable/Disable v32 Auto-Trading Bot for a specific MT5 account!
    if (p === '/api/mt5-hub/accounts/auto' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' });
      if (b.autoTrade === true) {
        if (!rec.allowLiveOrders) return sendJson(res, 400, { ok: false, error: 'Unlock Hub LIVE mode first before turning Auto-Bot ON' });
        if (b.confirmPhrase !== 'ENABLE_AUTO') return sendJson(res, 400, { ok: false, error: 'Type ENABLE_AUTO to activate auto-trading on this MT5 account' });
      }
      rec.autoTrade = !!b.autoTrade;
      if (Number.isFinite(Number(b.riskPct))) rec.riskPct = Math.max(0.05, Math.min(1.0, Number(b.riskPct)));
      if (Number.isFinite(Number(b.maxRiskUsd))) rec.maxRiskUsd = Math.max(5, Math.min(500, Number(b.maxRiskUsd)));
      if (Number.isFinite(Number(b.dailyLossCapPct))) rec.dailyLossCapPct = Math.max(0.25, Math.min(5, Number(b.dailyLossCapPct)));
      if (Number.isFinite(Number(b.maxOrderLots))) rec.maxOrderLots = Math.max(0.01, Math.min(5, Number(b.maxOrderLots)));
      if (Number.isFinite(Number(b.maxOpen))) rec.maxOpen = Math.max(1, Math.min(5, Number(b.maxOpen)));
      await saveRegistry();
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_MODE', status: rec.autoTrade ? 'ON' : 'OFF', detail: `risk=${rec.riskPct}% max$${rec.maxRiskUsd} maxLots=${rec.maxOrderLots} ddCap=${rec.dailyLossCapPct}%`, at: new Date().toISOString() });
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec) });
    }

    if (p.startsWith('/api/mt5-hub/account/') && req.method === 'GET') {
      const id = decodeURIComponent(p.slice('/api/mt5-hub/account/'.length));
      const rec = registry.get(id);
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' });
      const st = liveState.get(id) || {};
      return sendJson(res, 200, {
        ok: true,
        account: publicAccountView(rec),
        positions: st.positions || [],
        orders: st.orders || [],
        deals: st.deals || [],
        ticks: st.ticks || [],
        pendingCommands: (cmdQueues.get(id) || []).length,
        audit: auditLog.filter((x) => x.accountId === id || x.accountId === 'ALL').slice(-25).reverse(),
      });
    }

    // EA pushes snapshot -> receives queued command OR live v32 HUD/Entry/SL/TP payload for the MT5 chart!
    if (p === '/api/mt5-hub/push' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = authEa(req, b);
      if (!rec) return sendJson(res, 401, { ok: false, error: 'Invalid accountId or X-MT5-Token' });
      liveState.set(rec.accountId, { ...b, lastSeenMs: Date.now() });
      const q = cmdQueues.get(rec.accountId) || [];
      if (q.length) return sendJson(res, 200, q.shift());
      const chartBase = cleanSym(b.chartSymbol || '');
      const sig = lastCycle.signals.find((s) => cleanSym(s.display || s.symbol) === chartBase) || lastCycle.signals[0] || null;
      return sendJson(res, 200, { ok: true, hud: sig ? buildHudPayload(sig, cleanSym(sig.display || sig.symbol)) : null });
    }

    if (p === '/api/mt5-hub/bars' && req.method === 'POST') {
      const b = await readJson(req, 5_000_000);
      const rec = authEa(req, b);
      if (!rec) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const sym = cleanSym(b.symbol || b.raw);
      const tf = String(b.tf || '1H');
      if (Array.isArray(b.bars) && b.bars.length) barCache.set(`${rec.accountId}|${sym}|${tf}`, b.bars);
      return sendJson(res, 200, { ok: true, stored: (b.bars || []).length });
    }

    if (p === '/api/mt5-hub/ack' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = authEa(req, b);
      if (!rec) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      auditLog.push({ ...b, at: new Date().toISOString() });
      if (auditLog.length > 250) auditLog.splice(0, auditLog.length - 250);
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/mt5-hub/order' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' });
      const view = publicAccountView(rec);
      if (!view.online) return sendJson(res, 409, { ok: false, error: 'Account EA is offline/stale' });
      if (!view.allowLiveOrders) return sendJson(res, 403, { ok: false, error: 'READ-ONLY mode: enable BOTH Hub LIVE mode and EA InpAllowLiveOrders=true' });
      const srvLow = String(view.server || '').toLowerCase();
      const idLow = String(rec.accountId || '').toLowerCase();
      if ((idLow.includes('exness') && !srvLow.includes('exness')) || (idLow.includes('fundednext') && !srvLow.includes('fundednext'))) {
        return sendJson(res, 409, { ok: false, error: `SERVER_MISMATCH: MT5 is on '${view.server}', not matching '${rec.accountId}'` });
      }
      if (b.confirmPhrase !== 'LIVE') return sendJson(res, 400, { ok: false, error: 'Confirmation phrase "LIVE" required' });

      const kind = String(b.kind || '');
      const cmdId = `cmd_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      if (kind === 'OPEN_MARKET') {
        const lots = Number(b.lots);
        const sl = Number(b.sl);
        if (!Number.isFinite(lots) || lots <= 0 || lots > view.maxOrderLots) return sendJson(res, 400, { ok: false, error: `Invalid lots (max ${view.maxOrderLots})` });
        if (!Number.isFinite(sl) || sl <= 0) return sendJson(res, 400, { ok: false, error: 'Mandatory valid Stop Loss (SL > 0) required' });
        const side = String(b.side || '').toUpperCase();
        if (!['LONG', 'SHORT', 'BUY', 'SELL'].includes(side)) return sendJson(res, 400, { ok: false, error: 'Invalid side' });
        const cmd = { cmdId, kind, symbol: String(b.symbol || ''), side: side === 'BUY' ? 'LONG' : side === 'SELL' ? 'SHORT' : side, lots, sl, tp: Number(b.tp) || 0 };
        enqueueCmd(rec.accountId, cmd);
        auditLog.push({ accountId: rec.accountId, cmdId, kind, status: 'QUEUED', detail: `${cmd.side} ${cmd.lots} ${cmd.symbol} SL=${sl}`, at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, cmdId, status: 'QUEUED' });
      }
      if (kind === 'CLOSE_POS' || kind === 'MODIFY_SLTP') {
        const ticket = String(b.ticket || '');
        if (!ticket) return sendJson(res, 400, { ok: false, error: 'Missing ticket' });
        const cmd = { cmdId, kind, ticket, sl: Number(b.sl) || 0, tp: Number(b.tp) || 0 };
        enqueueCmd(rec.accountId, cmd);
        auditLog.push({ accountId: rec.accountId, cmdId, kind, status: 'QUEUED', detail: `#${ticket}`, at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, cmdId, status: 'QUEUED' });
      }
      return sendJson(res, 400, { ok: false, error: `Unsupported kind '${kind}'` });
    }

    // ---- Drop-in compatible endpoints for existing InvestMant Chart UI (api.js) ----
    if (p === '/api/mt5/ticks' && req.method === 'GET') {
      const id = pickAccountId(u.searchParams.get('accountId'));
      const st = id ? liveState.get(id) : null;
      return sendJson(res, 200, { accountId: id, t: st?.ticks || [], online: !!st && (Date.now() - (st.lastSeenMs || 0) <= STALE_MS) });
    }

    if (p === '/api/mt5/history' && req.method === 'GET') {
      const sym = cleanSym(u.searchParams.get('symbol'));
      const tf = String(u.searchParams.get('tf') || '1H');
      const count = Math.max(10, Math.min(2000, Number(u.searchParams.get('count')) || 500));
      const id = pickAccountId(u.searchParams.get('accountId'));
      const bars = barCache.get(`${id}|${sym}|${tf}`) || [];
      if (!bars.length && id && liveState.has(id)) {
        const tick = (liveState.get(id)?.ticks || []).find((x) => cleanSym(x.s || x.raw) === sym);
        enqueueCmd(id, { cmdId: `bar_${Date.now()}`, kind: 'BARS', symbol: tick?.raw || sym, tf });
      }
      return sendJson(res, 200, { accountId: id, symbol: sym, tf, source: id ? `MT5 Live (${id})` : 'MT5', bars: bars.slice(-count) });
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    return sendJson(res, 500, { ok: false, error: err?.message || 'Internal error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MT5_HUB_LISTENING http://${HOST}:${PORT} engine=QUANT_FULL_V32_MT5 accounts=${registry.size}`);
});
