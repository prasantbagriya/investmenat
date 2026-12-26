// Multi-country live market news panel (Global, India, USA, UK/Europe, Japan, China/HK, Australia, Forex/Gold, Crypto, Macro).
// Fetches from Cloudflare Worker /api/news (Upstox News + Economic Times + LiveMint + Business Standard + CNBC US/EU/Asia + MarketWatch + BBC + SCMP + ABC AU + FXStreet + CoinTelegraph + Decrypt + BiQuote + Yahoo).

const NEWS_API = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev/api/news';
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

const REGIONS = [
  ['all', 'All', 'GL'],
  ['india', 'India', 'IN'],
  ['us', 'USA', 'US'],
  ['europe', 'UK/EU', 'EU'],
  ['japan', 'Japan', 'JP'],
  ['china', 'China/HK', 'CN'],
  ['australia', 'Australia', 'AU'],
  ['forex', 'Forex/Gold', 'FX'],
  ['crypto', 'Crypto', 'CR'],
  ['macro', 'Macro', 'MC'],
];

const REGION_BADGE = Object.fromEntries(REGIONS.map(([id, , code]) => [id, code]));
const REGION_LABEL = Object.fromEntries(REGIONS.map(([id, lbl]) => [id, lbl]));

function safeUrl(raw) {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function fmtIst(ts) {
  try {
    const ms = Date.parse(ts || '');
    if (!Number.isFinite(ms)) return '';
    return new Date(ms).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true,
    }) + ' IST';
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
    let region = 'all';
    const cache = new Map();
    const loadingSet = new Set();
    const errMap = new Map();

    const tabs = h('div', { class: 'ln-tabs' });
    const list = h('div', { class: 'ln-list' });
    const statusText = h('span', { class: 'muted', text: 'Global & Country Headlines' });
    const refreshBtn = h('button', { class: 'btn sm', text: 'Refresh', onclick: () => load(region, true) });
    const head = h('div', { class: 'ln-head' }, statusText, refreshBtn);

    el.append(head, tabs, list);

    function renderTabs() {
      tabs.replaceChildren(...REGIONS.map(([id, lbl]) => h('button', {
        class: `ln-tab${region === id ? ' on' : ''}`,
        text: lbl,
        onclick: () => {
          region = id;
          renderTabs();
          if (!cache.has(id)) load(id, false);
          else renderList();
        },
      })));
    }

    function renderList() {
      const entry = cache.get(region);
      const isLoading = loadingSet.has(region);
      const err = errMap.get(region);
      const items = entry?.articles || [];
      const okSources = (entry?.sources || []).filter((s) => s.ok);
      statusText.textContent = okSources.length
        ? `${REGION_LABEL[region]} · ${items.length} stories · ${okSources.length} live sources`
        : `${REGION_LABEL[region]} Headlines`;
      refreshBtn.disabled = isLoading;

      if (isLoading && !items.length) {
        list.replaceChildren(h('div', { class: 'empty', text: `Loading live ${REGION_LABEL[region]} news…` }));
        return;
      }
      if (!items.length) {
        list.replaceChildren(h('div', {
          class: 'empty',
          text: err
            ? `Could not load ${REGION_LABEL[region]} headlines (${err}). Tap Refresh to retry.`
            : `No recent ${REGION_LABEL[region]} headlines found right now.`,
        }));
        return;
      }
      list.replaceChildren(...items.map((n) => {
        const href = safeUrl(n.url);
        const tag = region === 'all' && REGION_BADGE[n.region] ? `${REGION_BADGE[n.region]} · ` : '';
        return h('a', {
          class: 'ln-item',
          href: href || '#',
          target: href ? '_blank' : null,
          rel: 'noopener noreferrer',
        },
        h('div', { class: 'ln-title', text: n.title || '' }),
        n.description ? h('div', { class: 'ln-desc muted', text: String(n.description).slice(0, 145) }) : null,
        h('div', { class: 'ln-meta muted', text: `${tag}${n.source || 'Market News'}${n.publishedAt ? ` · ${fmtIst(n.publishedAt)}` : ''}` }),
        );
      }));
    }

    async function load(targetRegion, force) {
      if (loadingSet.has(targetRegion)) return;
      if (!force && cache.has(targetRegion)) {
        const ageMs = Date.now() - (cache.get(targetRegion)?.fetchedAt || 0);
        if (ageMs < 3 * 60 * 1000) {
          renderList();
          return;
        }
      }
      loadingSet.add(targetRegion);
      errMap.delete(targetRegion);
      if (region === targetRegion) renderList();
      try {
        const res = await fetch(`${NEWS_API}?region=${encodeURIComponent(targetRegion)}&limit=50`, {
          signal: AbortSignal.timeout(10000),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && Array.isArray(data?.articles) && data.articles.length > 0) {
          cache.set(targetRegion, {
            articles: data.articles,
            sources: Array.isArray(data.sources) ? data.sources : [],
            fetchedAt: Date.now(),
          });
        } else if (!cache.has(targetRegion)) {
          errMap.set(targetRegion, data?.error || `HTTP ${res.status}`);
        }
      } catch (e) {
        if (!cache.has(targetRegion)) {
          errMap.set(targetRegion, e?.message || 'network error');
        }
      } finally {
        loadingSet.delete(targetRegion);
        if (region === targetRegion) renderList();
      }
    }

    renderTabs();
    return {
      show() { if (!cache.has(region)) load(region, false); else renderList(); },
      hide() {},
      destroy() { el.replaceChildren(); },
    };
  },
};
