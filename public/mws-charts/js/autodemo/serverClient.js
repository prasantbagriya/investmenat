// Client API wrapper for InvestMant 24x7 Autonomous AI Demo ($100) Cloudflare Worker + D1.
// Runs 24x7 on Cloudflare edge even when browser/phone/PC are closed.

export const SERVER_DEMO_URL = 'https://investmant-autodemo-cron.prashantbagriya7877.workers.dev';

const SEEN_EV_KEY = 'investmant_srv_demo_seen_ev_v1';
const TOKEN_KEY = 'investmant_autodemo_admin_token';

export function getServerDemoToken() {
  try { return (sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || '').trim(); } catch { return ''; }
}
const _shotBlobCache = new Map();
export function clearShotBlobCache() {
  for (const url of _shotBlobCache.values()) {
    try { URL.revokeObjectURL(url); } catch {}
  }
  _shotBlobCache.clear();
}
let _fbTokCache = { tok: '', expMs: 0 };
let _fbTokNegUntil = 0;
function requestParentIdToken(timeoutMs = 1200) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return resolve('');
    const requestId = 'fbtok_' + Math.random().toString(36).slice(2, 9);
    const tm = setTimeout(() => { window.removeEventListener('message', onMsg); resolve(''); }, timeoutMs);
    function onMsg(ev) {
      if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
      const d = ev.data;
      if (!d || d.type !== 'INVESTMANT_DEMO_GET_ID_TOKEN_RES' || d.requestId !== requestId) return;
      clearTimeout(tm);
      window.removeEventListener('message', onMsg);
      resolve(d.ok && typeof d.idToken === 'string' ? d.idToken.trim() : '');
    }
    window.addEventListener('message', onMsg);
    window.parent.postMessage({ type: 'INVESTMANT_DEMO_GET_ID_TOKEN', requestId }, window.location.origin);
  });
}
async function getAutoAuthToken(forceRefresh = false) {
  if (!forceRefresh && _fbTokCache.tok && Date.now() < _fbTokCache.expMs) return _fbTokCache.tok;
  if (!forceRefresh && Date.now() < _fbTokNegUntil) return getServerDemoToken();
  const fbTok = await requestParentIdToken();
  if (fbTok) {
    _fbTokCache = { tok: fbTok, expMs: Date.now() + 25 * 60_000 };
    _fbTokNegUntil = 0;
    return fbTok;
  }
  _fbTokNegUntil = Date.now() + 30_000;
  return getServerDemoToken();
}

export async function srvFetchShotBlobUrl(shotId) {
  const id = String(shotId || '');
  if (!id) return null;
  if (_shotBlobCache.has(id)) return _shotBlobCache.get(id);
  const tok = await getAutoAuthToken();
  const headers = tok ? { Authorization: `Bearer ${tok}` } : {};
  try {
    const res = await fetch(srvShotUrl(id), { headers, cache: 'no-store', signal: AbortSignal.timeout(12000) });
    if (!res.ok) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (_shotBlobCache.size > 60) {
      const oldestKey = _shotBlobCache.keys().next().value;
      if (oldestKey !== undefined) {
        try { URL.revokeObjectURL(_shotBlobCache.get(oldestKey)); } catch {}
        _shotBlobCache.delete(oldestKey);
      }
    }
    _shotBlobCache.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export function setServerDemoToken(token) {
  try {
    const clean = String(token || '').trim();
    if (clean) sessionStorage.setItem(TOKEN_KEY, clean);
    else { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); }
    _fbTokCache = { tok: '', expMs: 0 };
    _fbTokNegUntil = 0;
    clearShotBlobCache();
  } catch {}
}

async function reqJson(path, opts = {}, retried = false) {
  const isGet = !opts.method || String(opts.method).toUpperCase() === 'GET';
  const sep = path.includes('?') ? '&' : '?';
  const url = `${SERVER_DEMO_URL}${path}${isGet ? `${sep}_t=${Date.now()}` : ''}`;
  const tok = await getAutoAuthToken(retried);
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (tok && !headers.Authorization) headers.Authorization = `Bearer ${tok}`;
  const res = await fetch(url, {
    ...opts,
    cache: 'no-store',
    headers,
    signal: AbortSignal.timeout(opts.timeoutMs || 15000),
  });
  if (res.status === 401 && !retried && _fbTokCache.tok) {
    _fbTokCache = { tok: '', expMs: 0 };
    return reqJson(path, opts, true);
  }
  const data = await res.json().catch(() => ({ ok: false, reason: `HTTP ${res.status}` }));
  if (!res.ok && data && typeof data === 'object' && data.ok !== false) data.ok = false;
  return data;
}

export async function srvAlertsReq(path, { method = 'GET', body = undefined } = {}, retried = false) {
  const tok = await getAutoAuthToken(retried);
  if (!tok) return { ok: false, fallback: true, status: 401, error: 'Not signed in' };
  const sep = path.includes('?') ? '&' : '?';
  const url = `${SERVER_DEMO_URL}${path}${method === 'GET' ? `${sep}_t=${Date.now()}` : ''}`;
  const headers = { Authorization: `Bearer ${tok}` };
  const init = { method, cache: 'no-store', headers, signal: AbortSignal.timeout(12000) };
  if (body !== undefined && method !== 'GET' && method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (res.status === 401 && !retried && _fbTokCache.tok) {
    _fbTokCache = { tok: '', expMs: 0 };
    return srvAlertsReq(path, { method, body }, true);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 503) return { ok: false, fallback: true, status: res.status, error: data?.error || `HTTP ${res.status}` };
  if (!res.ok) return { ok: false, fallback: false, status: res.status, error: data?.error || `HTTP ${res.status}` };
  return { ok: true, status: res.status, data };
}

export const srvAlertsTest = (chatId = '') => reqJson('/api/alerts/test', { method: 'POST', body: JSON.stringify(chatId ? { chatId } : {}) });
export const srvAlertsCheck = () => reqJson('/api/alerts/check', { method: 'POST', body: '{}' });

export const srvGetState = () => reqJson('/api/state');
export const srvScanNext = () => reqJson('/api/scan-now', { method: 'POST', body: '{}' });
export const srvTakeRec = (recId) => reqJson('/api/take', { method: 'POST', body: JSON.stringify({ recId }) });
export const srvArmRec = (recId) => reqJson('/api/arm', { method: 'POST', body: JSON.stringify({ recId }) });
export const srvCloseTrade = (tradeId) => reqJson('/api/close', { method: 'POST', body: JSON.stringify({ tradeId }) });
export const srvUpdateSettings = (patch) => reqJson('/api/settings', { method: 'POST', body: JSON.stringify(patch) });
export const srvSaveAiNote = (tradeId, kind, note) => reqJson('/api/ai-note', { method: 'POST', body: JSON.stringify({ tradeId, kind, note }) });
export const srvReset = (balance = 100000) => reqJson('/api/reset', { method: 'POST', body: JSON.stringify({ balance, freshStart: true, resetSettings: true }) });
export const srvShotUrl = (shotId) => `${SERVER_DEMO_URL}/api/shot/${encodeURIComponent(shotId)}`;

export function getNewAlertEvents(events = []) {
  if (!Array.isArray(events) || !events.length) return [];
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem(SEEN_EV_KEY) || '[]'); } catch {}
  const seenSet = new Set(seen);
  const fresh = [];
  if (seen.length > 0) {
    for (const e of events) {
      if (!e?.id || seenSet.has(e.id)) continue;
      if (['open', 'tp1', 'win', 'loss', 'arm'].includes(e.kind)) fresh.push(e);
    }
  }
  try {
    localStorage.setItem(SEEN_EV_KEY, JSON.stringify(events.slice(0, 40).map((e) => e.id)));
  } catch {}
  return fresh;
}
