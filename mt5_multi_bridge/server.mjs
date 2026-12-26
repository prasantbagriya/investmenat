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
import { ALIGNED_ENGINE_VERSION } from './quantBundle.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.MT5_HUB_DATA_DIR || path.join(__dirname, 'data');
const ACC_FILE = path.join(DATA_DIR, 'accounts.json');
const HOST = process.env.MT5_HUB_HOST || '127.0.0.1';
const PORT = Number(process.env.MT5_HUB_PORT || 3001);
const FILE_BRIDGE_DIR = process.env.MT5_FILE_BRIDGE_DIR || '';
const STALE_MS = 20_000;
const ALLOWED_ORIGINS = (process.env.MT5_HUB_ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const ADMIN_TOKEN_FILE = path.join(DATA_DIR, 'admin.token');

await fs.mkdir(DATA_DIR, { recursive: true });

// Load or generate random admin bearer token (never hardcoded!)
let ADMIN_TOKEN = (process.env.MT5_HUB_ADMIN_TOKEN || '').trim();
if (!ADMIN_TOKEN) {
  try {
    ADMIN_TOKEN = (await fs.readFile(ADMIN_TOKEN_FILE, 'utf8')).trim();
  } catch {
    ADMIN_TOKEN = crypto.randomBytes(24).toString('hex');
    await fs.writeFile(ADMIN_TOKEN_FILE, ADMIN_TOKEN, { mode: 0o600 }).catch(() => {});
  }
}

async function atomicWriteJson(filePath, data) {
  const tmp = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

// Registry: accountId -> { accountId, label, token, allowLiveOrders, autoTrade, riskPct, maxRiskUsd, maxOrderLots, dailyLossCapPct, maxOpen, createdAt }
let registry = new Map();
let registryLoaded = false;
try {
  const rawAcc = await fs.readFile(ACC_FILE, 'utf8');
  const saved = JSON.parse(rawAcc);
  if (!Array.isArray(saved)) throw new Error('accounts.json must be an array');
  for (const row of saved) {
    if (row?.accountId && row?.token) {
      registry.set(row.accountId, {
        riskPct: 0.2,
        maxRiskUsd: 100,
        dailyLossCapPct: 1.0,
        maxOpen: 3,
        maxOrderLots: 0.1,
        ...row,
        // SAFETY: Always start with autoTrade=false after a hub restart (require explicit re-arm!)
        autoTrade: false,
      });
    }
  }
  registryLoaded = true;
} catch (err) {
  if (err?.code === 'ENOENT') {
    const seed = {
      accountId: 'default_demo',
      label: 'MT5 Default Account (Configure in UI)',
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
    registryLoaded = true;
  } else {
    console.error('[MT5 Hub] CRITICAL: Corrupt accounts.json — refusing to wipe/overwrite! Fix file manually.', err?.message || err);
    process.exit(1);
  }
}

async function saveRegistry() {
  await atomicWriteJson(ACC_FILE, [...registry.values()]);
}

const liveState = new Map();    // accountId -> snapshot + lastSeenMs
const barCache = new Map();     // `${accountId}|${BASE_SYM}|${tf}` -> [[timeMs,o,h,l,c,v],...]
const cmdQueues = new Map();    // accountId -> [{ cmdId, kind, ... }]
const seenIdempotencyKeys = new Map(); // idempotencyKey -> { cmdId, exp }
const auditLog = [];            // max 250
let lastCycle = { startedAt: '', finishedAt: '', tf: '1H', count: 0, liveReady: 0, autoActions: [], signals: [] };
let scanBusy = false;
let fileBridgeBusy = false;
const MAX_BAR_CACHE_ENTRIES = 120;

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function cors(req, res) {
  const origin = req?.headers?.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-MT5-Token, X-MT5-Admin-Token, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res, status, obj, req = null) {
  if (req) cors(req, res);
  else res.setHeader('X-Content-Type-Options', 'nosniff');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function timingSafeStrEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function authAdmin(req) {
  const headerTok = String(req.headers['x-mt5-admin-token'] || '').trim();
  const bearer = String(req.headers.authorization || '').startsWith('Bearer ')
    ? String(req.headers.authorization).slice(7).trim()
    : '';
  const tok = headerTok || bearer;
  return timingSafeStrEq(tok, ADMIN_TOKEN);
}

function requireAdmin(req, res) {
  if (!authAdmin(req)) {
    sendJson(res, 401, { ok: false, error: 'Admin token required (X-MT5-Admin-Token or Authorization: Bearer <token>)' }, req);
    return false;
  }
  return true;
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
  // Never silently cross-contaminate another account when a specific accountId is requested!
  if (requestedId) return liveState.has(requestedId) ? requestedId : null;
  let best = null, bestTs = 0;
  for (const [id, st] of liveState.entries()) {
    if ((st.lastSeenMs || 0) > bestTs) { bestTs = st.lastSeenMs; best = id; }
  }
  return best;
}

function setBoundedBars(key, bars) {
  if (barCache.size >= MAX_BAR_CACHE_ENTRIES && !barCache.has(key)) {
    const oldest = barCache.keys().next().value;
    if (oldest !== undefined) barCache.delete(oldest);
  }
  barCache.set(key, bars);
}

function authEa(req, body) {
  const accountId = String(body?.accountId || '').trim();
  const tok = String(req.headers['x-mt5-token'] || '').trim();
  const rec = registry.get(accountId);
  if (!rec || !tok) return null;
  return timingSafeStrEq(tok, rec.token) ? rec : null;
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
        results.push(await runAutoCycle({ registry, liveState, barCache, cmdQueues, enqueueCmd, auditLog, tf: t, triggerSource, dataDir: DATA_DIR }));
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
      lastCycle = await runAutoCycle({ registry, liveState, barCache, cmdQueues, enqueueCmd, auditLog, tf, triggerSource, dataDir: DATA_DIR });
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
  if (!FILE_BRIDGE_DIR || fileBridgeBusy) return;
  fileBridgeBusy = true;
  try {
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
            if (!snap.pairToken || !timingSafeStrEq(String(snap.pairToken), rec.token)) continue;
            liveState.set(accId, { ...snap, lastSeenMs: Date.now() });
            const cmdPath = path.join(FILE_BRIDGE_DIR, `im_cmd_${accId}.json`);
            const q = cmdQueues.get(accId) || [];
            if (q.length) {
              let cmdExists = false;
              try { await fs.access(cmdPath); cmdExists = true; } catch {}
              if (!cmdExists) {
                const nextCmd = q[0];
                await atomicWriteJson(cmdPath, nextCmd);
                q.shift();
              }
            }
            const chartBase = cleanSym(snap.chartSymbol || '');
            const sig = lastCycle.signals.find((s) => cleanSym(s.display || s.symbol) === chartBase) || lastCycle.signals[0] || null;
            if (sig) {
              await atomicWriteJson(path.join(FILE_BRIDGE_DIR, `im_hud_${accId}.json`), { hud: buildHudPayload(sig, cleanSym(sig.display || sig.symbol)) });
            }
          }
        } else if (fn.startsWith('im_bars_') && fn.endsWith('.json')) {
          const b = JSON.parse(await fs.readFile(fp, 'utf8'));
          const rec = b?.accountId ? registry.get(String(b.accountId)) : null;
          if (rec && b.pairToken && timingSafeStrEq(String(b.pairToken), rec.token) && Array.isArray(b.bars) && b.bars.length) {
            setBoundedBars(`${rec.accountId}|${cleanSym(b.symbol || b.raw)}|${String(b.tf || '1H')}`, b.bars);
          }
          await fs.unlink(fp).catch(() => {});
        } else if (fn.startsWith('im_ack_') && fn.endsWith('.json')) {
          const b = JSON.parse(await fs.readFile(fp, 'utf8'));
          const rec = b?.accountId ? registry.get(String(b.accountId)) : null;
          if (rec && b.pairToken && timingSafeStrEq(String(b.pairToken), rec.token)) {
            auditLog.push({
              accountId: rec.accountId,
              cmdId: String(b.cmdId || ''),
              ok: !!b.ok,
              retcode: Number(b.retcode) || 0,
              ticket: String(b.ticket || ''),
              message: String(b.message || '').slice(0, 200),
              at: new Date().toISOString()
            });
            if (auditLog.length > 250) auditLog.splice(0, auditLog.length - 250);
          }
          await fs.unlink(fp).catch(() => {});
        }
      } catch { /* ignore partial mid-write file */ }
    }
  } finally {
    fileBridgeBusy = false;
  }
}
if (FILE_BRIDGE_DIR) {
  setInterval(() => { pollFileBridge().catch(() => {}); }, 1000);
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') { cors(req, res); res.writeHead(204); return res.end(); }
    const origin = req.headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
      return sendJson(res, 403, { ok: false, error: 'Origin not allowed' });
    }
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const p = u.pathname;

    if (p === '/api/mt5-hub/health' && req.method === 'GET') {
      const accs = [...registry.values()].map(publicAccountView);
      return sendJson(res, 200, {
        ok: true,
        engine: ALIGNED_ENGINE_VERSION,
        accounts: accs.length,
        online: accs.filter((a) => a.online).length,
        autoEnabled: accs.filter((a) => a.autoTrade && a.allowLiveOrders).length,
        signalsCount: lastCycle.count,
        liveReady: lastCycle.liveReady,
        lastScanAt: lastCycle.finishedAt,
        nowMs: Date.now(),
      }, req);
    }

    if (p === '/api/mt5-hub/accounts' && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, { ok: true, accounts: [...registry.values()].map(publicAccountView), audit: auditLog.slice(-25).reverse() }, req);
    }

    if (p === '/api/mt5-hub/signals' && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, { ok: true, ...lastCycle, scanning: scanBusy }, req);
    }

    if (p === '/api/mt5-hub/scan-now' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const b = await readJson(req);
      const tf = ['1m', '3m', '5m', '15m', '1H', '4H', 'ALL', 'BOTH'].includes(b.tf) ? b.tf : 'ALL';
      const out = await triggerScan(tf, 'manual');
      return sendJson(res, 200, { ok: true, ...out }, req);
    }

    // Emergency STOP ALL (disables LIVE + AUTO across ALL accounts & removes pending im_cmd_*.json!)
    if (p === '/api/mt5-hub/kill-all' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      for (const r of registry.values()) {
        r.autoTrade = false;
        r.allowLiveOrders = false;
      }
      for (const k of cmdQueues.keys()) cmdQueues.set(k, []);
      if (FILE_BRIDGE_DIR) {
        try {
          const files = await fs.readdir(FILE_BRIDGE_DIR);
          await Promise.all(files.filter((f) => f.startsWith('im_cmd_') && f.endsWith('.json')).map((f) => fs.unlink(path.join(FILE_BRIDGE_DIR, f)).catch(() => {})));
        } catch {}
      }
      await saveRegistry();
      auditLog.push({ accountId: 'ALL', kind: 'KILL_ALL', status: 'STOPPED', detail: 'All LIVE & AUTO trading stopped and queued/on-disk commands cleared', at: new Date().toISOString() });
      return sendJson(res, 200, { ok: true, accounts: [...registry.values()].map(publicAccountView) }, req);
    }

    if (p === '/api/mt5-hub/accounts/register' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const b = await readJson(req);
      const rawId = String(b.accountId || '').toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32);
      if (!rawId) return sendJson(res, 400, { ok: false, error: 'Invalid accountId' }, req);
      if (registry.has(rawId)) return sendJson(res, 409, { ok: false, error: `accountId '${rawId}' already exists` }, req);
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
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec), pairToken: rec.token }, req);
    }

    if (p === '/api/mt5-hub/accounts/mode' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' }, req);
      if (b.allowLiveOrders === true && b.confirmPhrase !== 'ENABLE_LIVE') {
        return sendJson(res, 400, { ok: false, error: 'Type ENABLE_LIVE to unlock live orders on hub' }, req);
      }
      rec.allowLiveOrders = !!b.allowLiveOrders;
      if (!rec.allowLiveOrders) rec.autoTrade = false;
      if (Number.isFinite(Number(b.maxOrderLots))) rec.maxOrderLots = Math.max(0.01, Math.min(5, Number(b.maxOrderLots)));
      await saveRegistry();
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec) }, req);
    }

    if (p === '/api/mt5-hub/accounts/auto' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' }, req);
      if (b.autoTrade === true) {
        if (!rec.allowLiveOrders) return sendJson(res, 400, { ok: false, error: 'Unlock Hub LIVE mode first before turning Auto-Bot ON' }, req);
        if (b.confirmPhrase !== 'ENABLE_AUTO') return sendJson(res, 400, { ok: false, error: 'Type ENABLE_AUTO to activate auto-trading on this MT5 account' }, req);
      }
      rec.autoTrade = !!b.autoTrade;
      if (Number.isFinite(Number(b.riskPct))) rec.riskPct = Math.max(0.05, Math.min(1.0, Number(b.riskPct)));
      if (Number.isFinite(Number(b.maxRiskUsd))) rec.maxRiskUsd = Math.max(5, Math.min(500, Number(b.maxRiskUsd)));
      if (Number.isFinite(Number(b.dailyLossCapPct))) rec.dailyLossCapPct = Math.max(0.25, Math.min(5, Number(b.dailyLossCapPct)));
      if (Number.isFinite(Number(b.maxOrderLots))) rec.maxOrderLots = Math.max(0.01, Math.min(5, Number(b.maxOrderLots)));
      if (Number.isFinite(Number(b.maxOpen))) rec.maxOpen = Math.max(1, Math.min(5, Number(b.maxOpen)));
      await saveRegistry();
      auditLog.push({ accountId: rec.accountId, kind: 'AUTO_MODE', status: rec.autoTrade ? 'ON' : 'OFF', detail: `risk=${rec.riskPct}% max$${rec.maxRiskUsd} maxLots=${rec.maxOrderLots} ddCap=${rec.dailyLossCapPct}%`, at: new Date().toISOString() });
      return sendJson(res, 200, { ok: true, account: publicAccountView(rec) }, req);
    }

    if (p.startsWith('/api/mt5-hub/account/') && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      let id = '';
      try { id = decodeURIComponent(p.slice('/api/mt5-hub/account/'.length)); } catch { return sendJson(res, 400, { ok: false, error: 'Invalid accountId encoding' }, req); }
      const rec = registry.get(id);
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' }, req);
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
      }, req);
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
      if (Array.isArray(b.bars) && b.bars.length) setBoundedBars(`${rec.accountId}|${sym}|${tf}`, b.bars);
      return sendJson(res, 200, { ok: true, stored: (b.bars || []).length });
    }

    if (p === '/api/mt5-hub/ack' && req.method === 'POST') {
      const b = await readJson(req);
      const rec = authEa(req, b);
      if (!rec) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      auditLog.push({
        accountId: rec.accountId,
        cmdId: String(b.cmdId || ''),
        ok: !!b.ok,
        retcode: Number(b.retcode) || 0,
        ticket: String(b.ticket || ''),
        message: String(b.message || '').slice(0, 200),
        at: new Date().toISOString()
      });
      if (auditLog.length > 250) auditLog.splice(0, auditLog.length - 250);
      return sendJson(res, 200, { ok: true });
    }

    if (p === '/api/mt5-hub/order' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const b = await readJson(req);
      const rec = registry.get(String(b.accountId || ''));
      if (!rec) return sendJson(res, 404, { ok: false, error: 'Account not found' }, req);
      const view = publicAccountView(rec);
      if (!view.online) return sendJson(res, 409, { ok: false, error: 'Account EA is offline/stale' }, req);
      if (!view.allowLiveOrders) return sendJson(res, 403, { ok: false, error: 'READ-ONLY mode: enable BOTH Hub LIVE mode and EA InpAllowLiveOrders=true' }, req);
      const srvLow = String(view.server || '').toLowerCase();
      const idLow = String(rec.accountId || '').toLowerCase();
      if ((idLow.includes('exness') && !srvLow.includes('exness')) || (idLow.includes('fundednext') && !srvLow.includes('fundednext'))) {
        return sendJson(res, 409, { ok: false, error: `SERVER_MISMATCH: MT5 is on '${view.server}', not matching '${rec.accountId}'` }, req);
      }
      if (b.confirmPhrase !== 'LIVE') return sendJson(res, 400, { ok: false, error: 'Confirmation phrase "LIVE" required' }, req);

      // Idempotency deduplication (prevents duplicate live orders on network retry)
      const now = Date.now();
      for (const [k, v] of seenIdempotencyKeys.entries()) if (v.exp <= now) seenIdempotencyKeys.delete(k);
      const idemKey = typeof b.idempotencyKey === 'string' ? b.idempotencyKey.trim().slice(0, 80) : '';
      if (idemKey) {
        const scopedKey = `${rec.accountId}:${idemKey}`;
        const prev = seenIdempotencyKeys.get(scopedKey);
        if (prev) return sendJson(res, 200, { ok: true, cmdId: prev.cmdId, status: 'DUPLICATE_IGNORED' }, req);
      }

      const kind = String(b.kind || '');
      const cmdId = `cmd_${now}_${crypto.randomBytes(4).toString('hex')}`;
      if (kind === 'OPEN_MARKET') {
        const lots = Number(b.lots);
        const sl = Number(b.sl);
        const tp = b.tp !== undefined && b.tp !== null && b.tp !== '' ? Number(b.tp) : 0;
        if (!Number.isFinite(lots) || lots <= 0 || lots > view.maxOrderLots) return sendJson(res, 400, { ok: false, error: `Invalid lots (max ${view.maxOrderLots})` }, req);
        if (!Number.isFinite(sl) || sl <= 0) return sendJson(res, 400, { ok: false, error: 'Mandatory valid Stop Loss (SL > 0) required' }, req);
        if (!Number.isFinite(tp) || tp < 0) return sendJson(res, 400, { ok: false, error: 'Invalid TP value' }, req);
        const side = String(b.side || '').toUpperCase();
        if (!['LONG', 'SHORT', 'BUY', 'SELL'].includes(side)) return sendJson(res, 400, { ok: false, error: 'Invalid side' }, req);
        const cmd = { cmdId, kind, symbol: String(b.symbol || ''), side: side === 'BUY' ? 'LONG' : side === 'SELL' ? 'SHORT' : side, lots, sl, tp };
        enqueueCmd(rec.accountId, cmd);
        if (idemKey) seenIdempotencyKeys.set(`${rec.accountId}:${idemKey}`, { cmdId, exp: now + 5 * 60_000 });
        auditLog.push({ accountId: rec.accountId, cmdId, kind, status: 'QUEUED', detail: `${cmd.side} ${cmd.lots} ${cmd.symbol} SL=${sl}`, at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, cmdId, status: 'QUEUED' }, req);
      }
      if (kind === 'CLOSE_POS' || kind === 'MODIFY_SLTP') {
        const ticket = String(b.ticket || '').trim();
        if (!/^\d{1,20}$/.test(ticket)) return sendJson(res, 400, { ok: false, error: 'Invalid ticket' }, req);
        const cmd = { cmdId, kind, ticket };
        if (kind === 'MODIFY_SLTP') {
          // NEVER silently zero out an existing SL or TP when omitted!
          if (b.sl !== undefined && b.sl !== null && b.sl !== '') {
            const slVal = Number(b.sl);
            if (!Number.isFinite(slVal) || slVal <= 0) return sendJson(res, 400, { ok: false, error: 'Refusing to remove or zero Stop Loss; provide SL > 0' }, req);
            cmd.sl = slVal;
          }
          if (b.tp !== undefined && b.tp !== null && b.tp !== '') {
            const tpVal = Number(b.tp);
            if (!Number.isFinite(tpVal) || tpVal <= 0) return sendJson(res, 400, { ok: false, error: 'Provide TP > 0 or omit tp to keep existing' }, req);
            cmd.tp = tpVal;
          }
          if (cmd.sl === undefined && cmd.tp === undefined) {
            return sendJson(res, 400, { ok: false, error: 'Provide sl and/or tp > 0 to modify' }, req);
          }
        }
        enqueueCmd(rec.accountId, cmd);
        if (idemKey) seenIdempotencyKeys.set(`${rec.accountId}:${idemKey}`, { cmdId, exp: now + 5 * 60_000 });
        auditLog.push({ accountId: rec.accountId, cmdId, kind, status: 'QUEUED', detail: `#${ticket}`, at: new Date().toISOString() });
        return sendJson(res, 200, { ok: true, cmdId, status: 'QUEUED' }, req);
      }
      return sendJson(res, 400, { ok: false, error: `Unsupported kind '${kind}'` }, req);
    }

    // ---- Drop-in compatible endpoints for existing InvestMant Chart UI (api.js) ----
    if (p === '/api/mt5/ticks' && req.method === 'GET') {
      const id = pickAccountId(u.searchParams.get('accountId'));
      const st = id ? liveState.get(id) : null;
      return sendJson(res, 200, { accountId: id, t: st?.ticks || [], online: !!st && (Date.now() - (st.lastSeenMs || 0) <= STALE_MS) }, req);
    }

    if (p === '/api/mt5/history' && req.method === 'GET') {
      const sym = cleanSym(u.searchParams.get('symbol'));
      const tf = String(u.searchParams.get('tf') || '1H');
      const count = Math.max(10, Math.min(2000, Number(u.searchParams.get('count')) || 500));
      const id = pickAccountId(u.searchParams.get('accountId'));
      const bars = id ? (barCache.get(`${id}|${sym}|${tf}`) || []) : [];
      if (!bars.length && id && liveState.has(id)) {
        const tick = (liveState.get(id)?.ticks || []).find((x) => cleanSym(x.s || x.raw) === sym);
        enqueueCmd(id, { cmdId: `bar_${Date.now()}`, kind: 'BARS', symbol: tick?.raw || sym, tf });
      }
      return sendJson(res, 200, { accountId: id, symbol: sym, tf, source: id ? `MT5 Live (${id})` : 'MT5', bars: bars.slice(-count) }, req);
    }

    return sendJson(res, 404, { ok: false, error: 'Not found' }, req);
  } catch (err) {
    console.error('[MT5 Hub] Error:', err?.message || err);
    return sendJson(res, 500, { ok: false, error: 'Internal server error' }, req);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`MT5_HUB_LISTENING http://${HOST}:${PORT} engine=QUANT_FULL_V32_MT5 accounts=${registry.size} auth=ADMIN_TOKEN_FILE(${ADMIN_TOKEN_FILE})`);
});
