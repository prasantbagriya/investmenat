// Multi-Broker Account Center for MWS Charts.
// Displays ALL 6 brokers connected in Broker Manager (/brokers) and synced via the
// owner-only encrypted Cloudflare D1 server vault: Upstox, Groww, Angel One, Binance, Dhan, Zerodha.
// Fetches real live funds/margins/holdings/positions/orders from investmant-market-proxy.
// No orders are ever placed automatically; live order execution stays gated on /brokers or local server.

const CF_MARKET_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 7l7-4 7 4"/><path d="M3.5 7v7M7 7v7M11 7v7M14.5 7v7"/><path d="M2 15.5h14"/></svg>';

import { panelHead, tvTabs, iconBtn, TI } from '../../quant/ui.js';

const TABS = [
  ['overview', 'All Brokers'],
  ['upstox', 'Upstox'],
  ['groww', 'Groww'],
  ['angel', 'Angel One'],
  ['binance', 'Binance'],
  ['dhan', 'Dhan'],
  ['zerodha', 'Zerodha'],
];

const BROKERS = [
  { id: 'upstox', name: 'Upstox', tokenKey: 'upstox_access_token', note: '1-Yr Analytics market data live · Trading token expires 3:30 AM IST' },
  { id: 'groww', name: 'Groww Trade API', tokenKey: 'groww_access_token', note: 'Cloud REST proxy v1.0 · Token expires 6:00 AM IST' },
  { id: 'angel', name: 'Angel One', tokenKey: 'angel_access_token', note: 'Cloud REST proxy live · JWT expires daily (TOTP required)' },
  { id: 'binance', name: 'Binance (Spot / Web3)', tokenKey: 'binance_api_key', altTokenKey: 'binance_web3_api_key', note: 'Spot CEX + Web3 On-Chain API (web3.binance.com/build)' },
  { id: 'dhan', name: 'Dhan HQ', tokenKey: 'dhan_access_token', note: 'Vault synced · Manage funds/holdings on Broker API Center' },
  { id: 'zerodha', name: 'Zerodha Kite', tokenKey: 'kite_access_token', note: 'Vault synced · Manage funds/holdings on Broker API Center' },
];

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (typeof v !== 'string' && k in e) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}

const readLs = (k) => { try { return (localStorage.getItem(k) || '').trim(); } catch { return ''; } };
const readVaultMeta = () => {
  try {
    const m = JSON.parse(localStorage.getItem('broker_vault_meta') || '{}');
    return m && typeof m === 'object' ? m : {};
  } catch { return {}; }
};
const fmtIst = (ms) => {
  if (!ms) return '';
  try { return new Date(Number(ms)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' IST'; }
  catch { return ''; }
};
const openBrokerManager = (brokerId = 'upstox') => {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'INVESTMANT_OPEN_BROKERS', broker: brokerId }, window.location.origin);
    return;
  }
  window.open(`https://investstment.web.app/#/brokers?tab=${encodeURIComponent(brokerId)}`, '_blank', 'noopener,noreferrer');
};
const requestVaultSync = () => {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'INVESTMANT_SYNC_BROKER_VAULT' }, window.location.origin);
    return true;
  }
  return false;
};

async function safeFetchJson(url, init = {}) {
  const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000), ...init });
  const txt = await res.text().catch(() => '');
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, txt };
}

function extractErr(r, fallback) {
  const d = r?.data;
  return d?.error?.message
    || d?.errorMessage?.message
    || (typeof d?.error === 'string' ? d.error : '')
    || d?.errors?.[0]?.message
    || d?.message
    || d?.msg
    || fallback;
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  id: 'broker',
  title: 'Broker account',
  area: 'bottom',
  icon: ICON,
  mount(el, app) {
    el.classList.add('broker', 'tvp');
    const st = {
      tab: 'overview',
      proxyStatus: { upstox: null, groww: null, angel: null },
      syncing: false,
    };

    const tabs = tvTabs(TABS, st.tab, (k) => { st.tab = k; renderTab(); }, 'broker-tabs');
    const info = h('span', { class: 'tvp-note broker-info' });
    const syncBtn = h('button', {
      class: 'btn sm',
      type: 'button',
      text: 'Sync Vault',
      onclick: () => {
        if (requestVaultSync()) {
          st.syncing = true;
          info.textContent = 'Syncing encrypted server vault...';
        } else {
          renderTab();
        }
      },
    });
    const manageBtn = h('button', {
      class: 'btn sm primary',
      type: 'button',
      text: 'Manage Brokers',
      onclick: () => openBrokerManager(st.tab === 'overview' ? 'upstox' : st.tab),
    });
    const refresh = iconBtn(TI.refresh, 'Refresh', () => { checkProxyStatuses(); renderTab(); });
    const body = h('div', { class: 'broker-body tvp-body', style: 'overflow:auto;padding:12px;' });
    const head = panelHead({
      title: 'Broker accounts',
      left: [h('span', { class: 'tvp-vsep' }), info],
      right: [syncBtn, manageBtn, refresh],
    });
    head.classList.add('broker-head');
    el.append(head, tabs, body);

    const onParentMsg = (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'INVESTMANT_BROKER_VAULT_SYNCED') {
        st.syncing = false;
        renderTab();
      }
    };
    window.addEventListener('message', onParentMsg);

    async function checkProxyStatuses() {
      const [u, g, a] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/status`).catch(() => null),
      ]);
      st.proxyStatus = {
        upstox: Boolean(u?.ok && u?.data?.analyticsConfigured),
        groww: Boolean(g?.ok && g?.data?.proxyLive),
        angel: Boolean(a?.ok && a?.data?.proxyLive),
      };
      if (st.tab === 'overview') renderOverview();
    }

    function updateInfoLine() {
      const meta = readVaultMeta();
      const connectedCount = BROKERS.filter((b) => Boolean(readLs(b.tokenKey) || (b.altTokenKey && readLs(b.altTokenKey)) || (b.id === 'upstox' && st.proxyStatus.upstox))).length;
      const vaultCount = BROKERS.filter((b) => Boolean(meta[b.id] || (b.id === 'binance' && meta.binance_web3))).length;
      info.textContent = `${connectedCount}/6 active · ${vaultCount} synced in server vault`;
    }

    function simpleTable(headers, rows) {
      if (!rows.length) return h('div', { class: 'empty', text: 'No records returned.' });
      return h('div', { class: 'broker-scroll', style: 'overflow:auto;border:1px solid var(--border);border-radius:8px;' },
        h('table', { class: 'tbl broker-tbl' },
          h('thead', null, h('tr', null, headers.map((hd) => h('th', { class: hd.cls || '', text: hd.label })))),
          h('tbody', null, rows.map((cells) => h('tr', null, cells.map((c) => h('td', { class: c.cls || '', text: c.text }))))),
        ));
    }

    function statCard(label, value, sub = '') {
      return h('div', { style: 'padding:9px 11px;border:1px solid var(--border);border-radius:8px;background:var(--bg2);min-width:140px;' },
        h('div', { style: 'font-size:11px;color:var(--muted);', text: label }),
        h('div', { style: 'font-size:15px;font-weight:600;font-variant-numeric:tabular-nums;margin-top:2px;', text: value }),
        sub ? h('div', { style: 'font-size:11px;color:var(--muted);margin-top:1px;', text: sub }) : null,
      );
    }

    function renderOverview() {
      updateInfoLine();
      const meta = readVaultMeta();
      const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px;' });
      for (const b of BROKERS) {
        const hasLocal = Boolean(readLs(b.tokenKey) || (b.altTokenKey && readLs(b.altTokenKey)));
        const hasVault = Boolean(meta[b.id] || (b.id === 'binance' && meta.binance_web3));
        const proxyOk = b.id === 'upstox' ? st.proxyStatus.upstox : b.id === 'groww' ? st.proxyStatus.groww : b.id === 'angel' ? st.proxyStatus.angel : null;
        const isLive = hasLocal || (b.id === 'upstox' && Boolean(proxyOk));
        const statusTxt = hasLocal ? 'Connected' : (b.id === 'upstox' && proxyOk) ? '1-Yr Data Live' : hasVault ? 'Vault Saved' : 'Not Connected';
        grid.append(
          h('div', { style: 'display:flex;flex-direction:column;gap:7px;padding:11px;border:1px solid var(--border);border-radius:8px;background:var(--bg2);' },
            h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' },
              h('div', { style: 'display:flex;align-items:center;gap:6px;font-weight:600;font-size:13px;' },
                h('span', { style: `width:7px;height:7px;border-radius:50%;background:${isLive ? 'var(--up)' : hasVault ? 'var(--warn)' : 'var(--muted)'};` }),
                h('span', { text: b.name }),
              ),
              h('span', { style: `font-size:11px;font-weight:500;color:${isLive ? 'var(--up)' : 'var(--muted)'};`, text: statusTxt }),
            ),
            h('div', { style: 'font-size:11px;color:var(--muted);line-height:1.35;', text: b.note }),
            hasVault ? h('div', { style: 'font-size:10.5px;color:var(--up);font-variant-numeric:tabular-nums;', text: `Vault saved: ${fmtIst(meta[b.id])}` }) : null,
            h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;' },
              h('button', { class: 'btn sm primary', type: 'button', text: 'Open account', onclick: () => { st.tab = b.id; tabs.set(b.id); renderTab(); } }),
              h('button', { class: 'btn sm', type: 'button', text: hasLocal ? 'Manage' : 'Link', onclick: () => openBrokerManager(b.id) }),
            ),
          ),
        );
      }
      body.replaceChildren(grid);
    }

    function missingBox(brokerId, title, msg) {
      return h('div', { style: 'padding:16px;border:1px solid var(--border);border-radius:8px;background:var(--bg2);display:flex;flex-direction:column;gap:8px;max-width:520px;' },
        h('b', { text: title }),
        h('div', { style: 'font-size:12px;color:var(--muted);line-height:1.45;', text: msg }),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;' },
          h('button', { class: 'btn sm primary', type: 'button', text: `Connect on Broker Manager`, onclick: () => openBrokerManager(brokerId) }),
          h('button', { class: 'btn sm', type: 'button', text: 'Sync Vault', onclick: () => { requestVaultSync(); } }),
        ),
      );
    }

    async function renderUpstox() {
      const tok = readLs('upstox_access_token');
      if (!tok) {
        body.replaceChildren(missingBox(
          'upstox',
          'Upstox Personal Trading Token Not Synced',
          st.proxyStatus.upstox
            ? 'Market data (charts/quotes/options) 1-Yr Analytics server proxy se already LIVE hai. Holdings, funds aur orders yahan dekhne ke liye Broker Manager mein apna daily Upstox token save karein (3:30 AM IST expiry).'
            : 'Broker Manager mein apna Upstox token ya OAuth connect karein — phir yahan auto-sync ho jayega.'
        ));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Upstox account...' }));
      const hdr = { Authorization: `Bearer ${tok}` };
      const [pR, fR, hR, oR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/profile`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/funds`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/orders`, { headers: hdr }),
      ]);
      if (!pR.ok && !fR.ok && !hR.ok) {
        body.replaceChildren(missingBox('upstox', 'Upstox Session Expired / Error', extractErr(pR.ok ? fR : pR, `HTTP ${pR.status}`)));
        return;
      }
      const prof = pR.data?.data || {};
      const funds = fR.data?.data?.equity || fR.data?.data || {};
      const holdings = Array.isArray(hR.data?.data) ? hR.data.data : [];
      const orders = Array.isArray(oR.data?.data) ? oR.data.data : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('Account', prof.user_name || 'Connected', prof.email || ''),
          statCard('Available Margin', `₹${Number(funds.available_margin || 0).toLocaleString('en-IN')}`, `Used: ₹${Number(funds.used_margin || 0).toLocaleString('en-IN')}`),
          statCard('Holdings', String(holdings.length)),
          statCard("Today's Orders", String(orders.length)),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }, { label: 'P&L', cls: 'num' }],
          holdings.map((x) => {
            const pnl = (Number(x.last_price || 0) - Number(x.average_price || 0)) * Number(x.quantity || 0);
            return [
              { text: x.tradingsymbol || x.symbol || '-' },
              { text: String(x.quantity ?? 0), cls: 'num' },
              { text: `₹${Number(x.average_price || 0).toFixed(2)}`, cls: 'num' },
              { text: `₹${Number(x.last_price || 0).toFixed(2)}`, cls: 'num' },
              { text: `${pnl >= 0 ? '+' : ''}₹${pnl.toFixed(2)}`, cls: `num ${pnl >= 0 ? 'up' : 'down'}` },
            ];
          }),
        ),
      );
    }

    async function renderGroww() {
      const tok = readLs('groww_access_token');
      if (!tok) {
        body.replaceChildren(missingBox('groww', 'Groww Not Connected', 'Broker Manager → Groww API mein token generate/save karein (6:00 AM IST daily expiry), phir yahan holdings, margins, positions aur orders live dikhenge.'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Groww account...' }));
      const hdr = { Authorization: `Bearer ${tok}`, 'X-API-VERSION': '1.0', Accept: 'application/json' };
      const [uR, mR, hR, pR, oR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/user/detail`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/margins`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/positions`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/orders`, { headers: hdr }),
      ]);
      if (!uR.ok && !mR.ok && !hR.ok && !pR.ok && !oR.ok) {
        body.replaceChildren(missingBox('groww', 'Groww Session Expired / Error', extractErr(uR, `HTTP ${uR.status}`)));
        return;
      }
      const prof = uR.data?.payload || uR.data || {};
      const mar = mR.data?.payload || mR.data || {};
      const holdings = hR.data?.payload?.holdings || hR.data?.payload || [];
      const positions = pR.data?.payload?.positions || pR.data?.payload || [];
      const orders = oR.data?.payload?.orders || oR.data?.payload || [];
      const hArr = Array.isArray(holdings) ? holdings : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('UCC', prof.ucc || 'Connected', Array.isArray(prof.active_segments) ? prof.active_segments.join(', ') : ''),
          statCard('Clear Cash', `₹${Number(mar.clear_cash ?? 0).toLocaleString('en-IN')}`, `Margin Used: ₹${Number(mar.net_margin_used ?? 0).toLocaleString('en-IN')}`),
          statCard('Holdings', String(hArr.length)),
          statCard('Positions / Orders', `${Array.isArray(positions) ? positions.length : 0} / ${Array.isArray(orders) ? orders.length : 0}`),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }],
          hArr.map((x) => [
            { text: x.trading_symbol || x.tradingsymbol || x.isin || '-' },
            { text: String(x.quantity ?? 0), cls: 'num' },
            { text: `₹${Number(x.average_price ?? x.avg_price ?? 0).toFixed(2)}`, cls: 'num' },
            { text: `₹${Number(x.ltp ?? x.last_price ?? 0).toFixed(2)}`, cls: 'num' },
          ]),
        ),
      );
    }

    async function renderAngel() {
      const jwt = readLs('angel_access_token');
      const apiKey = readLs('angel_api_key');
      if (!jwt || !apiKey) {
        body.replaceChildren(missingBox('angel', 'Angel One Not Logged In', 'Broker Manager → Angel SmartAPI mein API Key + Client Code + MPIN + fresh 6-digit TOTP se login karein. Session encrypted vault mein sync hoga (MPIN save nahi hota).'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Angel One account...' }));
      const hdr = { Authorization: `Bearer ${jwt}`, 'X-PrivateKey': apiKey };
      const [fR, hR, oR, pR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/funds`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/orders`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/positions`, { headers: hdr }),
      ]);
      const ok = (fR.ok && fR.data?.status !== false) || (hR.ok && hR.data?.status !== false);
      if (!ok) {
        body.replaceChildren(missingBox('angel', 'Angel One Session Expired / Error', extractErr(fR, `HTTP ${fR.status}`)));
        return;
      }
      const f = fR.data?.data || {};
      const holdings = Array.isArray(hR.data?.data) ? hR.data.data : [];
      const orders = Array.isArray(oR.data?.data) ? oR.data.data : [];
      const positions = Array.isArray(pR.data?.data) ? pR.data.data : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('Client', readLs('angel_client_code') || 'Connected'),
          statCard('Available Cash', `₹${Number(f.availablecash || 0).toLocaleString('en-IN')}`, `Net: ₹${Number(f.net || 0).toLocaleString('en-IN')}`),
          statCard('Holdings', String(holdings.length)),
          statCard('Positions / Orders', `${positions.length} / ${orders.length}`),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }, { label: 'P&L', cls: 'num' }],
          holdings.map((x) => {
            const pnl = Number(x.profitandloss || 0);
            return [
              { text: x.tradingsymbol || '-' },
              { text: String(x.quantity ?? 0), cls: 'num' },
              { text: `₹${Number(x.averageprice || 0).toFixed(2)}`, cls: 'num' },
              { text: `₹${Number(x.ltp || 0).toFixed(2)}`, cls: 'num' },
              { text: `${pnl >= 0 ? '+' : ''}₹${pnl.toFixed(2)}`, cls: `num ${pnl >= 0 ? 'up' : 'down'}` },
            ];
          }),
        ),
      );
    }

    async function renderBinance() {
      const w3Key = readLs('binance_web3_api_key');
      const w3Sec = readLs('binance_web3_api_secret');
      const apiKey = readLs('binance_api_key');
      const apiSecret = readLs('binance_api_secret');
      if (w3Key && w3Sec) {
        body.replaceChildren(h('div', { class: 'muted', text: 'Verifying Binance Web3 API...' }));
        try {
          const callW3 = async (offsetMs = 0) => {
            const ep = '/api/v1/dex/balance/supported/chain';
            const ts = new Date(Date.now() + offsetMs).toISOString();
            const pre = `${ts}GET/build${ep}`;
            const enc = new TextEncoder();
            const k = await crypto.subtle.importKey('raw', enc.encode(w3Sec), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const sigBytes = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(pre)));
            let bin = ''; for (let i = 0; i < sigBytes.length; i++) bin += String.fromCharCode(sigBytes[i]);
            return safeFetchJson(`${CF_MARKET_PROXY}/api/binance-web3${ep}`, {
              headers: { Accept: 'application/json', 'X-OC-APIKEY': w3Key, 'X-OC-TIMESTAMP': ts, 'X-OC-SIGN': btoa(bin), 'X-OC-RECV-WINDOW': '60000' },
            });
          };
          let r = await callW3(0);
          if (r.data?.code === 40103) {
            const m = String(r.data?.msg || '').match(/serverTime=([0-9TZ:.\-+]+)/i);
            if (m) {
              const sMs = Date.parse(m[1].replace(/(\.\d{3})\d+Z$/i, '$1Z'));
              if (Number.isFinite(sMs)) r = await callW3(sMs - Date.now());
            }
          }
          if (!r.ok || (r.data && typeof r.data.code === 'number' && r.data.code !== 0)) {
            body.replaceChildren(missingBox('binance', 'Binance Web3 Error', extractErr(r, `HTTP ${r.status}`)));
            return;
          }
          const chains = Array.isArray(r.data?.data) ? r.data.data : [];
          body.replaceChildren(
            h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
              statCard('Mode', 'Web3 On-Chain', 'web3.binance.com/build'),
              statCard('Supported Chains', String(chains.length)),
            ),
            missingBox('binance', 'Binance Web3 Connected', 'Wallet balances, swap quotes, candles aur DeFi routes active hain. Manage tab Broker Manager mein open karein.'),
          );
          return;
        } catch (e) {
          body.replaceChildren(missingBox('binance', 'Binance Web3 Error', e?.message || 'Network error'));
          return;
        }
      }
      if (!apiKey || !apiSecret) {
        body.replaceChildren(missingBox('binance', 'Binance Not Connected', 'Broker Manager → Binance API mein Web3 API (web3.binance.com) ya 64-char Spot CEX API connect karein.'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Binance Spot balances...' }));
      try {
        const tR = await safeFetchJson(`${CF_MARKET_PROXY}/api/binance/api/v3/time`);
        const serverTs = Number(tR?.data?.serverTime) || Date.now();
        const qs = `timestamp=${serverTs}&recvWindow=5000`;
        const sig = await hmacSha256Hex(apiSecret, qs);
        const aR = await safeFetchJson(`${CF_MARKET_PROXY}/api/binance/api/v3/account?${qs}&signature=${sig}`, {
          headers: { 'X-MBX-APIKEY': apiKey },
        });
        if (!aR.ok) {
          body.replaceChildren(missingBox('binance', 'Binance API Error', extractErr(aR, `HTTP ${aR.status}`)));
          return;
        }
        const bals = (aR.data?.balances || []).filter((b) => parseFloat(b.free) > 0 || parseFloat(b.locked) > 0);
        body.replaceChildren(
          h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
            statCard('Status', 'Connected', 'Read-Only Spot'),
            statCard('Non-Zero Assets', String(bals.length)),
          ),
          simpleTable(
            [{ label: 'Asset' }, { label: 'Free', cls: 'num' }, { label: 'Locked', cls: 'num' }],
            bals.map((b) => [
              { text: b.asset },
              { text: parseFloat(b.free).toFixed(6), cls: 'num' },
              { text: parseFloat(b.locked).toFixed(6), cls: 'num' },
            ]),
          ),
        );
      } catch (e) {
        body.replaceChildren(missingBox('binance', 'Binance Request Failed', e?.message || 'Network error'));
      }
    }

    function renderVaultOnly(id, name, hasToken, desc) {
      const meta = readVaultMeta();
      body.replaceChildren(
        missingBox(
          id,
          `${name}: ${hasToken ? 'Credentials Saved' : 'Not Connected'}`,
          `${desc}${meta[id] ? ` (Vault saved: ${fmtIst(meta[id])})` : ''}`
        ),
      );
    }

    function renderTab() {
      updateInfoLine();
      if (st.tab === 'overview') return renderOverview();
      if (st.tab === 'upstox') return renderUpstox();
      if (st.tab === 'groww') return renderGroww();
      if (st.tab === 'angel') return renderAngel();
      if (st.tab === 'binance') return renderBinance();
      if (st.tab === 'dhan') return renderVaultOnly('dhan', 'Dhan HQ', Boolean(readLs('dhan_access_token')), 'Dhan credentials encrypted server vault mein sync hote hain. Cloud Worker proxy abhi deploy nahi hua hai — Broker Manager mein manage karein.');
      if (st.tab === 'zerodha') return renderVaultOnly('zerodha', 'Zerodha Kite', Boolean(readLs('kite_access_token')), 'Zerodha Kite credentials encrypted server vault mein sync hote hain. Cloud Worker proxy abhi deploy nahi hua hai — Broker Manager mein manage karein.');
    }

    requestVaultSync();
    checkProxyStatuses();
    renderTab();
    return {
      show() { requestVaultSync(); checkProxyStatuses(); renderTab(); },
      destroy() { window.removeEventListener('message', onParentMsg); el.replaceChildren(); },
    };
  },
};
