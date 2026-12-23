// Dedicated Isolated Storage for AI Demo ($100,000 · FX-Only · $100-$200 All-In Risk) Paper Trader.
// Uses its OWN IndexedDB database ('investmant_autodemo_v1') with localStorage fallback
// so main app data & files stay completely untouched.

const DB_NAME = 'investmant_autodemo_v1';
const DB_VER = 2;
const LS_FALLBACK_KEY = 'investmant_autodemo_fallback_v1';

export const DEFAULT_ACCOUNT = () => ({
  id: 'main',
  startingBalance: 100000.0,
  cashUsd: 100000.0,
  lockedMarginUsd: 0.0,
  grossRealizedPnlUsd: 0.0,
  realizedPnlUsd: 0.0,
  totalFeesUsd: 0.0,
  totalSpreadUsd: 0.0,
  totalSlippageUsd: 0.0,
  peakEquityUsd: 100000.0,
  maxDrawdownPct: 0.0,
  dailyLossDate: new Date().toISOString().slice(0, 10),
  dailyLossUsd: 0.0,
  settings: {
    autoTrade: true,
    strictChartAi: true,
    multiTf: true,
    allowedMarkets: ['forex'],
    maxOpenPerSymbol: 1,
    maxPerSymbol: 2,
    maxCostPctOfRisk: 18,
    reentryCooldownMin: 60,
    spotMaxMarginUsd: 1500.0,
    dynamicRisk: true,
    minRiskUsd: 100.0,
    maxRiskUsd: 200.0,
    riskPct: 0.15,
    maxOpen: 5,
    maxLev: 20,
    fxMaxLev: 100,
    usdInr: 85.0,
    usdJpy: 155.0,
    tf: '1H',
    minScoreBuy: 64,
    maxScoreSell: 36,
    minChecklist: 5,
    allowConditionalArm: true,
    dailyLossCapPct: 1.0,
    fxCommissionMode: 'standard',
    intervalSec: 60,
  },
  lastScanAt: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

let _dbPromise = null;
function hasIdb() {
  return typeof indexedDB !== 'undefined';
}

function openDb() {
  if (!hasIdb()) return Promise.resolve(null);
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('account')) db.createObjectStore('account', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('recommendations')) db.createObjectStore('recommendations', { keyPath: 'recId' });
        if (!db.objectStoreNames.contains('trades')) db.createObjectStore('trades', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('ai_logs')) db.createObjectStore('ai_logs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('events_log')) db.createObjectStore('events_log', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('screenshots')) db.createObjectStore('screenshots', { keyPath: 'shotId' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return _dbPromise;
}

// In-memory / localStorage mirror for Node unit tests or restricted webviews
let _mem = null;
function loadFallback() {
  if (_mem) return _mem;
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS_FALLBACK_KEY) : null;
    if (raw) { _mem = JSON.parse(raw); return _mem; }
  } catch {}
  _mem = { account: DEFAULT_ACCOUNT(), recommendations: [], trades: [], ai_logs: [], events_log: [], screenshots: [] };
  return _mem;
}
function saveFallback(data) {
  _mem = data;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data));
  } catch {}
}

async function idbGet(storeName, key) {
  const db = await openDb();
  if (!db) {
    const f = loadFallback();
    if (storeName === 'account') return f.account;
    const pk = storeName === 'recommendations' ? 'recId' : storeName === 'screenshots' ? 'shotId' : 'id';
    return (f[storeName] || []).find((x) => x[pk] === key) || null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const r = tx.objectStore(storeName).get(key);
      r.onsuccess = () => resolve(r.result || null);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function idbPut(storeName, val) {
  const db = await openDb();
  if (!db) {
    const f = loadFallback();
    if (storeName === 'account') {
      f.account = val;
    } else {
      const pk = storeName === 'recommendations' ? 'recId' : storeName === 'screenshots' ? 'shotId' : 'id';
      const arr = f[storeName] || [];
      const idx = arr.findIndex((x) => x[pk] === val[pk]);
      if (idx >= 0) arr[idx] = val;
      else arr.push(val);
      f[storeName] = arr;
    }
    saveFallback(f);
    return val;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(val);
      tx.oncomplete = () => resolve(val);
      tx.onerror = () => resolve(val);
    } catch { resolve(val); }
  });
}

async function idbGetAll(storeName) {
  const db = await openDb();
  if (!db) return [...(loadFallback()[storeName] || [])];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const r = tx.objectStore(storeName).getAll();
      r.onsuccess = () => resolve(r.result || []);
      r.onerror = () => resolve([]);
    } catch { resolve([]); }
  });
}

async function idbDelete(storeName, key) {
  const db = await openDb();
  if (!db) {
    const f = loadFallback();
    const pk = storeName === 'recommendations' ? 'recId' : storeName === 'screenshots' ? 'shotId' : 'id';
    f[storeName] = (f[storeName] || []).filter((x) => x[pk] !== key);
    saveFallback(f);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

async function idbClear(storeName) {
  const db = await openDb();
  if (!db) {
    const f = loadFallback();
    f[storeName] = storeName === 'account' ? DEFAULT_ACCOUNT() : [];
    saveFallback(f);
    return;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch { resolve(); }
  });
}

export async function getAccount() {
  const acc = await idbGet('account', 'main');
  if (!acc) {
    const def = DEFAULT_ACCOUNT();
    await idbPut('account', def);
    return def;
  }
  return { ...DEFAULT_ACCOUNT(), ...acc, settings: { ...DEFAULT_ACCOUNT().settings, ...(acc.settings || {}) } };
}

export async function saveAccount(acc) {
  acc.id = 'main';
  acc.updatedAt = new Date().toISOString();
  return idbPut('account', acc);
}

export async function saveRecommendations(recs) {
  await idbClear('recommendations');
  for (const r of recs) await idbPut('recommendations', r);
  return recs;
}

export async function getRecommendations() {
  const arr = await idbGetAll('recommendations');
  return arr.sort((a, b) => (b.priority || 0) - (a.priority || 0));
}

export async function saveTrade(trade) {
  return idbPut('trades', trade);
}

export async function getTrades() {
  const arr = await idbGetAll('trades');
  return arr.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

export async function removeTrade(id) {
  return idbDelete('trades', id);
}

export async function addAiLog({ symbol = '', tf = '', tradeId = '', kind = 'note', prompt = '', reply = '' }) {
  const rec = {
    id: `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    symbol,
    tf,
    tradeId,
    kind,
    prompt: String(prompt || '').slice(0, 600),
    reply: String(reply || '').slice(0, 4000),
  };
  await idbPut('ai_logs', rec);
  return rec;
}

export async function getAiLogs(limit = 60) {
  const arr = await idbGetAll('ai_logs');
  return arr.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

export async function addEventLog({ kind = 'info', symbol = '', message = '' }) {
  const rec = {
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    kind,
    symbol,
    message,
  };
  await idbPut('events_log', rec);
  return rec;
}

export async function getEventLogs(limit = 80) {
  const arr = await idbGetAll('events_log');
  return arr.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

export async function saveScreenshot(shot) {
  if (!shot?.shotId) return null;
  return idbPut('screenshots', shot);
}

export async function getScreenshots(limit = 100) {
  const arr = await idbGetAll('screenshots');
  return arr.sort((a, b) => String(b.capturedAt || '').localeCompare(String(a.capturedAt || ''))).slice(0, limit);
}

export async function markScreenshotSynced(shotId, cloudPath, syncedAt) {
  const cur = await idbGet('screenshots', shotId);
  if (!cur) return null;
  cur.synced = true;
  cur.cloudPath = cloudPath || '';
  cur.syncedAt = syncedAt || new Date().toISOString();
  return idbPut('screenshots', cur);
}

export async function resetDemoAccount(startBalance = 100000.0) {
  await Promise.all([
    idbClear('recommendations'),
    idbClear('trades'),
    idbClear('ai_logs'),
    idbClear('events_log'),
    idbClear('screenshots'),
  ]);
  const next = DEFAULT_ACCOUNT();
  next.startingBalance = Number(startBalance) || 100000.0;
  next.cashUsd = next.startingBalance;
  next.peakEquityUsd = next.startingBalance;
  await saveAccount(next);
  await addEventLog({ kind: 'reset', message: `Reset AI Demo account to $${next.startingBalance.toFixed(2)}` });
  return next;
}

export async function exportDemoJson() {
  const [account, recommendations, trades, ai_logs, events_log, screenshots] = await Promise.all([
    getAccount(),
    getRecommendations(),
    getTrades(),
    getAiLogs(500),
    getEventLogs(500),
    getScreenshots(100),
  ]);
  const shotMeta = screenshots.map(({ dataUrl, ...rest }) => ({ ...rest, hasImage: !!dataUrl }));
  const payload = {
    exportedAt: new Date().toISOString(),
    db: DB_NAME,
    account,
    summary: {
      totalTrades: trades.length,
      closed: trades.filter((t) => t.status === 'CLOSED').length,
      open: trades.filter((t) => t.status === 'OPEN' || t.status === 'PARTIAL').length,
      armed: trades.filter((t) => t.status === 'ARMED').length,
      aiLogs: ai_logs.length,
      screenshots: screenshots.length,
      screenshotsSynced: screenshots.filter((s) => s.synced).length,
      totalFeesUsd: account.totalFeesUsd ?? 0,
      totalSpreadUsd: account.totalSpreadUsd ?? 0,
      totalSlippageUsd: account.totalSlippageUsd ?? 0,
    },
    recommendations,
    trades,
    ai_logs,
    events_log,
    screenshots: shotMeta,
  };
  if (typeof document !== 'undefined') {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `investmant-ai-demo-100k-fx-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  return payload;
}
