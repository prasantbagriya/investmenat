// Live Forex Factory Red-Folder & Economic Calendar Panel.
// Pulls official Forex Factory JSON via Cloudflare Worker proxy (/api/forexfactory) + BiQuote fallback.

import { fetchLiveForexFactoryEvents, requestAlertPermission, checkRedFolderAlerts } from '../notifyEngine.js';

const ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="13" height="12" rx="1"/><path d="M2.5 7h13M6 2v3M12 2v3"/></svg>';
const HOLIDAYS = '/mws-charts/data/holidays-2026.json';

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}

function fmtIst(ms) {
  try {
    return new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST';
  } catch {
    return '';
  }
}

export default {
  id: 'calendar',
  title: 'Calendar',
  area: 'right',
  icon: ICON,
  mount(el) {
    el.classList.add('calendar', 'live-cal-root');
    let redOnly = false;
    let events = [];
    let loading = false;

    const redBtn = h('button', { class: 'btn sm', text: 'Red Folder Only', onclick: () => { redOnly = !redOnly; redBtn.classList.toggle('primary', redOnly); renderList(); } });
    const alertBtn = h('button', { class: 'btn sm', text: 'Enable Alerts', onclick: async () => { await requestAlertPermission(); await checkRedFolderAlerts(); } });
    const refreshBtn = h('button', { class: 'btn sm', text: 'Refresh', onclick: () => load() });
    const head = h('div', { class: 'ln-head' }, redBtn, alertBtn, refreshBtn);
    const meta = h('div', { class: 'muted', style: 'font-size:11px;padding:0 10px 6px', text: 'Loading live Forex Factory calendar…' });
    const list = h('div', { class: 'ln-list' });
    const hol = h('div', { class: 'calendar-sec' });
    el.append(head, meta, list, hol);

    function renderList() {
      if (loading && !events.length) {
        list.replaceChildren(h('div', { class: 'empty', text: 'Fetching Forex Factory Red-Folder events…' }));
        return;
      }
      const shown = redOnly ? events.filter((e) => /high/i.test(e.impact)) : events;
      const highCount = events.filter((e) => /high/i.test(e.impact)).length;
      meta.textContent = `${events.length} events · ${highCount} Red Folder (HIGH) · live IST`;
      if (!shown.length) {
        list.replaceChildren(h('div', { class: 'empty', text: redOnly ? 'No High-Impact Red Folder events right now.' : 'No events returned.' }));
        return;
      }
      const now = Date.now();
      list.replaceChildren(...shown.slice(0, 40).map((e) => {
        const isHigh = /high/i.test(e.impact);
        const isMed = /med/i.test(e.impact);
        const cls = isHigh ? 'high' : isMed ? 'med' : 'low';
        const past = e.timeMs < now - 15 * 60 * 1000;
        return h('div', { class: `cal-row ${cls}${past ? ' past' : ''}` },
          h('div', { class: 'cal-top' },
            h('span', { class: `cal-folder ${cls}`, text: isHigh ? 'RED' : isMed ? 'MED' : 'LOW' }),
            h('b', { text: `[${e.country || 'GLB'}] ${e.title}` }),
          ),
          h('div', { class: 'cal-meta muted', text: `${fmtIst(e.timeMs)} · ${e.source}${e.forecast ? ` · Fcst ${e.forecast}` : ''}${e.previous ? ` · Prev ${e.previous}` : ''}${e.actual ? ` · Act ${e.actual}` : ''}` }),
        );
      }));
    }

    async function load() {
      loading = true;
      refreshBtn.disabled = true;
      renderList();
      try {
        events = await fetchLiveForexFactoryEvents();
      } catch {
        // ignore
      } finally {
        loading = false;
        refreshBtn.disabled = false;
        renderList();
      }
    }

    async function loadHolidays() {
      try {
        const r = await fetch(HOLIDAYS, { credentials: 'same-origin' });
        if (!r.ok) return;
        const j = await r.json();
        const arr = Array.isArray(j) ? j : Array.isArray(j?.holidays) ? j.holidays : [];
        if (!arr.length) return;
        hol.replaceChildren(h('div', { class: 'muted', style: 'font-size:11px;padding:6px 10px', text: `NSE Holidays loaded: ${arr.length}` }));
      } catch {
        // ignore
      }
    }

    return {
      show() { if (!events.length) { load(); loadHolidays(); } },
      hide() {},
      destroy() { el.replaceChildren(); },
    };
  },
};
