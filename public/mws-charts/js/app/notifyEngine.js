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

export async function requestAlertPermission() {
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
  toast(`${title} — ${body}`, kind === 'high' || kind === 'sell' ? 'warn' : 'ok');
  try {
    if (canBrowserNotify() && Notification.permission === 'granted') {
      new Notification(title, { body, tag: title + body.slice(0, 24), icon: '/mws-charts/img/favicon-dark.png' });
    }
  } catch {
    // ignore OS notification error inside sandboxed webview
  }
}

/**
 * Notify once per day/symbol/tf when multi-parameter confluence strongly confirms BUY or SELL.
 */
export function notifyConfluenceSetup({ symbol, label, tf, action, score, why }) {
  if (action !== 'BUY' && action !== 'SELL') return false;
  const day = new Date().toISOString().slice(0, 10);
  const k = `conf|${symbol}|${tf}|${action}|${day}`;
  if (!markSeen(k)) return false;
  fireNotification(`${action} Setup Confirmed: ${label} (${tf})`, `Score ${score}/100 · ${why}`, action === 'SELL' ? 'sell' : 'buy');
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
