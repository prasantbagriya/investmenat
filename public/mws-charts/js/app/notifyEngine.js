// Real-Time Confluence Confirmation & Forex Factory Red-Folder Alert Engine.
// Fires deduplicated in-app Toasts + optional Browser Notification API alerts.

import { toast } from './ui.js';

const FF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev/api/forexfactory';
const SEEN_KEY = 'investmant_seen_alerts_v1';

function loadSeen() {
  try {
    const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
    const cutoff = Date.now() - 48 * 3600 * 1000;
    const clean = {};
    for (const [k, v] of Object.entries(raw)) if (Number(v) > cutoff) clean[k] = v;
    return clean;
  } catch {
    return {};
  }
}

function markSeen(key) {
  try {
    const s = loadSeen();
    if (s[key]) return false;
    s[key] = Date.now();
    localStorage.setItem(SEEN_KEY, JSON.stringify(s));
    return true;
  } catch {
    return true;
  }
}

export function canBrowserNotify() {
  return typeof Notification !== 'undefined';
}

const inIframe = () => {
  try { return typeof window !== 'undefined' && window.parent && window.parent !== window; } catch { return false; }
};

export async function requestAlertPermission() {
  // Always delegate to parent React/Capacitor shell when embedded (handles Android LocalNotifications + FCM SW token!)
  if (inIframe()) {
    try {
      const granted = await new Promise((resolve) => {
        const tm = setTimeout(() => { window.removeEventListener('message', onRes); resolve(null); }, 8000);
        function onRes(ev) {
          if (ev.origin !== window.location.origin || ev.source !== window.parent) return;
          if (ev.data?.type === 'INVESTMANT_NOTIFY_PERM_RES') {
            clearTimeout(tm);
            window.removeEventListener('message', onRes);
            resolve(!!ev.data.granted);
          }
        }
        window.addEventListener('message', onRes);
        window.parent.postMessage({ type: 'INVESTMANT_NOTIFY_PERM_REQ' }, window.location.origin);
      });
      if (granted === true) {
        toast('Mobile/Desktop home-screen alerts enabled!', 'ok');
        return 'granted';
      }
      if (granted === false) {
        toast('Notification permission blocked — in-app toasts stay active.', 'warn');
        return 'denied';
      }
    } catch {}
  }

  if (!canBrowserNotify()) {
    toast('In-app alerts active (browser notifications unavailable here)', 'ok');
    return 'unsupported';
  }
  const p = await Notification.requestPermission();
  if (p === 'granted') {
    toast('Live Red-Folder & Confluence alerts enabled!', 'ok');
    fireNotification('InvestMant Alerts Active', 'You will receive Forex Factory Red-Folder & High-Conviction setup alerts.');
  } else {
    toast('Browser notification blocked — in-app toast alerts stay active.', 'warn');
  }
  return p;
}

export function fireNotification(title, body, kind = 'info') {
  toast(`${title} — ${body}`, kind === 'high' || kind === 'sell' || kind === 'invalidated' ? 'warn' : 'ok');
  // 1. Forward to parent React/Capacitor shell -> Android Native LocalNotifications OR Service Worker showNotification!
  if (inIframe()) {
    try {
      window.parent.postMessage({
        type: 'INVESTMANT_NOTIFY',
        title,
        body,
        kind,
        tag: `${kind}|${title.slice(0, 32)}`,
      }, window.location.origin);
      return;
    } catch {}
  }
  // 2. Standalone fallback: prefer Service Worker showNotification (required on Android Chrome)
  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.getRegistration('/firebase-messaging-sw.js').then((reg) => {
        if (reg?.showNotification && Notification.permission === 'granted') {
          reg.showNotification(title, { body, tag: title + body.slice(0, 24), icon: '/pwa-192x192.png', badge: '/pwa-192x192.png' });
        }
      }).catch(() => {});
    }
    if (canBrowserNotify() && Notification.permission === 'granted') {
      new Notification(title, { body, tag: title + body.slice(0, 24), icon: '/mws-charts/img/investmant-mark.png' });
    }
  } catch {
    // ignore OS notification error inside sandboxed webview
  }
}

/**
 * Notify once per day/symbol/tf/tag when multi-parameter confluence strongly confirms BUY/SELL, upgrades, or invalidates.
 */
export function notifyConfluenceSetup({ symbol, label, tf, action, score, why, dedupeTag = '' }) {
  if (!['BUY', 'SELL', 'UPGRADED', 'INVALIDATED'].includes(action)) return false;
  const day = new Date().toISOString().slice(0, 10);
  const k = `conf|${symbol}|${tf}|${action}|${dedupeTag}|${day}`;
  if (!markSeen(k)) return false;
  const prefix = action === 'UPGRADED' ? 'UPGRADED Setup' : action === 'INVALIDATED' ? 'Setup INVALIDATED' : `${action} Setup Confirmed`;
  fireNotification(`${prefix}: ${label} (${tf})`, `Score ${score}/100 · ${why}`, action === 'SELL' ? 'sell' : action === 'INVALIDATED' ? 'invalidated' : 'buy');
  return true;
}

let _ffWatcher = null;
let _lastEvents = [];

export async function fetchLiveForexFactoryEvents() {
  const out = [];
  await Promise.allSettled([
    fetch(FF_PROXY, { signal: AbortSignal.timeout(6500) })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        if (Array.isArray(arr)) {
          for (const e of arr) {
            const ms = Date.parse(e.date || '');
            out.push({
              title: e.title || 'Economic Event',
              country: String(e.country || '').toUpperCase(),
              impact: String(e.impact || 'Low'),
              timeMs: Number.isFinite(ms) ? ms : Date.now(),
              forecast: e.forecast || '',
              previous: e.previous || '',
              actual: e.actual || '',
              source: 'Forex Factory',
            });
          }
        }
      }),
    fetch('https://biquote.io/api/calendar/upcoming?limit=30', { signal: AbortSignal.timeout(5500) })
      .then((r) => (r.ok ? r.json() : []))
      .then((arr) => {
        if (Array.isArray(arr)) {
          for (const e of arr) {
            const ms = Date.parse(e.time || e.date || '');
            const title = e.name || e.title || '';
            if (!title) continue;
            if (out.some((x) => x.title.toLowerCase() === title.toLowerCase() && Math.abs(x.timeMs - ms) < 3600000)) continue;
            out.push({
              title,
              country: String(e.currency || e.countryCode || '').toUpperCase(),
              impact: String(e.importance || e.impact || 'low'),
              timeMs: Number.isFinite(ms) ? ms : Date.now(),
              forecast: e.forecast ?? e.consensus ?? '',
              previous: e.previous ?? '',
              actual: e.actual ?? '',
              source: 'BiQuote',
            });
          }
        }
      }),
  ]);
  out.sort((a, b) => a.timeMs - b.timeMs);
  _lastEvents = out;
  return out;
}

export function getCachedFfEvents() {
  return _lastEvents;
}

/**
 * Checks Forex Factory Red-Folder (High-Impact) events within next 90 minutes and fires alerts.
 */
export async function checkRedFolderAlerts() {
  const events = await fetchLiveForexFactoryEvents();
  const now = Date.now();
  let triggered = 0;
  for (const e of events) {
    if (!/high/i.test(e.impact)) continue;
    const mins = Math.round((e.timeMs - now) / 60000);
    if (mins >= -10 && mins <= 90) {
      const k = `ff|${e.country}|${e.title}|${e.timeMs}`;
      if (markSeen(k)) {
        const when = mins <= 0 ? 'NOW / JUST RELEASED' : `in ${mins} min`;
        fireNotification(`RED FOLDER [${e.country}] ${e.title}`, `High-Impact news ${when}${e.forecast ? ` · Fcst ${e.forecast}` : ''}`, 'high');
        triggered++;
      }
    }
  }
  return { total: events.length, highCount: events.filter((e) => /high/i.test(e.impact)).length, triggered };
}

export function startRedFolderWatcher() {
  if (_ffWatcher) return;
  setTimeout(() => { checkRedFolderAlerts().catch(() => {}); }, 3500);
  _ffWatcher = setInterval(() => { checkRedFolderAlerts().catch(() => {}); }, 5 * 60 * 1000);
}

// ---------- AI Trade Watchlist (auto re-scan & alert when a watched symbol forms BUY/SELL)
const AI_WL_KEY = 'investmant_ai_watchlist_v1';

export function getAiWatchlist() {
  try {
    const arr = JSON.parse(localStorage.getItem(AI_WL_KEY) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveAiWatchlist(list) {
  try {
    localStorage.setItem(AI_WL_KEY, JSON.stringify(list));
  } catch {}
}

export function isAiWatched(key, tf) {
  return getAiWatchlist().some((x) => x.key === key && x.tf === tf);
}

export function toggleAiWatch({ key, display, tf, action = 'WAIT', score = 50 }) {
  const list = getAiWatchlist();
  const idx = list.findIndex((x) => x.key === key && x.tf === tf);
  if (idx >= 0) {
    list.splice(idx, 1);
    saveAiWatchlist(list);
    toast(`Removed ${display || key} (${tf}) from AI Watchlist`, 'ok');
    return false;
  }
  list.unshift({ key, display: display || key, tf, lastAction: action, lastScore: score, addedAt: new Date().toISOString(), checkedAt: new Date().toISOString() });
  saveAiWatchlist(list.slice(0, 20));
  toast(`Watching ${display || key} (${tf}) — alert milega jab trade bane!`, 'ok');
  return true;
}
