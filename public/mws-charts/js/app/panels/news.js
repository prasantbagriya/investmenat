// Live Market News Panel (Global, Forex, Crypto, India filter tabs via open-CORS BiQuote market news feed).

const ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><rect x="2" y="3" width="11" height="12" rx="1"/><path d="M13 6h2.5v8a1 1 0 0 1-2 0"/><path d="M4.5 6h6M4.5 9h6M4.5 12h4"/></svg>';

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

const CATS = [
  ['all', 'All'],
  ['forex', 'Forex/Gold'],
  ['crypto', 'Crypto'],
  ['india', 'India'],
  ['macro', 'Macro'],
];

const CAT_RX = {
  forex: /\b(eur|usd|gbp|jpy|yen|dollar|pound|euro|gold|xau|silver|forex|fx|boj|ecb|boe)\b/i,
  crypto: /\b(bitcoin|btc|ethereum|eth|crypto|solana|xrp|binance|defi|token|blockchain)\b/i,
  india: /\b(india|nifty|sensex|rbi|rupee|inr|mumbai|nse|bse|sebi|reliance|hdfc|infosys|tcs)\b/i,
  macro: /\b(fed|fomc|inflation|cpi|pce|gdp|nfp|payroll|rate|central bank|treasury|bond|oil|opec|tariff)\b/i,
};

function fmtIst(ts) {
  try {
    const ms = Date.parse(ts || '');
    if (!Number.isFinite(ms)) return '';
    return new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }) + ' IST';
  } catch {
    return '';
  }
}

export default {
  id: 'news',
  title: 'News',
  area: 'right',
  icon: ICON,
  mount(el) {
    el.classList.add('news', 'live-news-root');
    let cat = 'all';
    let items = [];
    let loading = false;

    const tabs = h('div', { class: 'ln-tabs' });
    const list = h('div', { class: 'ln-list' });
    const refreshBtn = h('button', { class: 'btn sm', text: 'Refresh', onclick: () => load() });
    const head = h('div', { class: 'ln-head' }, h('span', { class: 'muted', text: 'Live Global Headlines' }), refreshBtn);

    el.append(head, tabs, list);

    function renderTabs() {
      tabs.replaceChildren(...CATS.map(([id, lbl]) => h('button', {
        class: `ln-tab${cat === id ? ' on' : ''}`,
        text: lbl,
        onclick: () => { cat = id; renderTabs(); renderList(); },
      })));
    }

    function renderList() {
      if (loading && !items.length) {
        list.replaceChildren(h('div', { class: 'empty', text: 'Loading live market news…' }));
        return;
      }
      const rx = CAT_RX[cat];
      const shown = cat === 'all' ? items : items.filter((n) => rx.test(`${n.title} ${n.description || ''}`));
      if (!shown.length) {
        list.replaceChildren(h('div', { class: 'empty', text: `No recent ${cat === 'all' ? '' : cat + ' '}headlines found right now.` }));
        return;
      }
      list.replaceChildren(...shown.map((n) => h('a', {
        class: 'ln-item',
        href: n.url || '#',
        target: n.url ? '_blank' : null,
        rel: 'noopener noreferrer',
      },
      h('div', { class: 'ln-title', text: n.title || '' }),
      n.description ? h('div', { class: 'ln-desc muted', text: String(n.description).slice(0, 140) }) : null,
      h('div', { class: 'ln-meta muted', text: `${n.source || 'Market News'}${n.publishedAt ? ` · ${fmtIst(n.publishedAt)}` : ''}` }),
      )));
    }

    async function load() {
      loading = true;
      refreshBtn.disabled = true;
      renderList();
      try {
        const res = await fetch('https://biquote.io/api/news/market?limit=35', { signal: AbortSignal.timeout(7000) });
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr)) {
            items = arr.map((x) => ({
              title: x.title || x.headline || '',
              description: x.description || x.summary || '',
              source: x.source || x.publisher || 'Market Feed',
              url: x.url || x.link || '',
              publishedAt: x.publishedAt || x.pubDate || x.date || '',
            })).filter((x) => x.title);
          }
        }
      } catch {
        // leave previous items if offline
      } finally {
        loading = false;
        refreshBtn.disabled = false;
        renderList();
      }
    }

    renderTabs();
    return {
      show() { if (!items.length) load(); },
      hide() {},
      destroy() { el.replaceChildren(); },
    };
  },
};
