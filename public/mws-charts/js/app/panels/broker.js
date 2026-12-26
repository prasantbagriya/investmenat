// Multi-Broker Account Center for MWS Charts.
// Displays ALL 8 brokers connected in Broker Manager (/brokers) and synced via the
// owner-only encrypted Cloudflare D1 server vault: Upstox, FYERS, Groww, Angel One, Kotak Neo, Binance, Dhan, Zerodha.
// Fetches real live funds/margins/holdings/positions/orders from investmant-market-proxy.
// No orders are ever placed automatically; live order execution stays gated on /brokers or local server.

const CF_MARKET_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M2 7l7-4 7 4"/><path d="M3.5 7v7M7 7v7M11 7v7M14.5 7v7"/><path d="M2 15.5h14"/></svg>';

import { panelHead, tvTabs, iconBtn, TI } from '../../quant/ui.js';

const TABS = [
  ['overview', 'All Brokers'],
  ['upstox', 'Upstox'],
  ['fyers', 'FYERS'],
  ['groww', 'Groww'],
  ['angel', 'Angel One'],
  ['kotak', 'Kotak Neo'],
  ['binance', 'Binance'],
  ['dhan', 'Dhan'],
  ['zerodha', 'Zerodha'],
];

const BROKERS = [
  { id: 'upstox', name: 'Upstox', tokenKey: 'upstox_access_token', note: '1-Yr Analytics live · Trading token resets 3:30 AM IST' },
  { id: 'fyers', name: 'FYERS API v3', tokenKey: 'fyers_access_token', note: 'Cloud REST proxy v3 · Orders, GTT, Depth, Option Chain · Resets 6:30 AM IST' },
  { id: 'groww', name: 'Groww Trade API', tokenKey: 'groww_access_token', note: 'Cloud REST proxy v1.0 · Token resets 6:00 AM IST' },
  { id: 'angel', name: 'Angel One', tokenKey: 'angel_access_token', note: 'Cloud REST proxy live · Daily TOTP JWT' },
  { id: 'kotak', name: 'Kotak Neo', tokenKey: 'kotak_trading_token', note: 'Cloud REST proxy v2 · Daily TOTP + MPIN (not saved)' },
  { id: 'binance', name: 'Binance (Spot / Web3)', tokenKey: 'binance_api_key', altTokenKey: 'binance_web3_api_key', note: 'Spot CEX + Web3 On-Chain API' },
  { id: 'dhan', name: 'Dhan HQ', tokenKey: 'dhan_access_token', note: 'Cloud REST proxy live · Direct JWT + Client ID' },
  { id: 'zerodha', name: 'Zerodha Kite', tokenKey: 'kite_access_token', note: 'Cloud REST proxy live · Daily Kite Connect token' },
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
      proxyStatus: { upstox: null, fyers: null, groww: null, angel: null, kotak: null, dhan: null, zerodha: null },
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
    const actions = h('span', { class: 'broker-actions', style: 'display:inline-flex;align-items:center;gap:6px;' }, syncBtn, manageBtn);
    const refresh = iconBtn(TI.refresh, 'Refresh', () => { checkProxyStatuses(); renderTab(); });
    const body = h('div', { class: 'broker-body tvp-body', style: 'overflow:auto;padding:12px;' });
    const head = panelHead({
      title: 'Broker accounts',
      left: [h('span', { class: 'tvp-vsep' }), info],
      right: [actions, refresh],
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
      const [u, f, g, a, k, d, z] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/upstox/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/groww/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/angel/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kotak/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/dhan/status`).catch(() => null),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kite/status`).catch(() => null),
      ]);
      st.proxyStatus = {
        upstox: Boolean(u?.ok && u?.data?.analyticsConfigured),
        fyers: Boolean(f?.ok && f?.data?.proxyLive),
        groww: Boolean(g?.ok && g?.data?.proxyLive),
        angel: Boolean(a?.ok && a?.data?.proxyLive),
        kotak: Boolean(k?.ok && k?.data?.proxyLive),
        dhan: Boolean(d?.ok && d?.data?.proxyLive),
        zerodha: Boolean(z?.ok && z?.data?.proxyLive),
      };
      if (st.tab === 'overview') renderOverview();
    }

    function updateInfoLine() {
      const meta = readVaultMeta();
      const connectedCount = BROKERS.filter((b) => Boolean(readLs(b.tokenKey) || (b.altTokenKey && readLs(b.altTokenKey)) || (b.id === 'upstox' && st.proxyStatus.upstox))).length;
      const vaultCount = BROKERS.filter((b) => Boolean(meta[b.id] || (b.id === 'binance' && meta.binance_web3))).length;
      info.textContent = `${connectedCount}/${BROKERS.length} active · ${vaultCount} vaulted`;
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
        const vTs = meta[b.id] || (b.id === 'binance' ? meta.binance_web3 : null);
        const proxyOk = st.proxyStatus[b.id] ?? null;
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
            vTs ? h('div', { style: 'font-size:10.5px;color:var(--up);font-variant-numeric:tabular-nums;', text: `Vault saved: ${fmtIst(vTs)}` }) : null,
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

    async function renderFyers() {
      const appId = readLs('fyers_app_id');
      const tok = readLs('fyers_access_token');
      if (!appId || !tok) {
        body.replaceChildren(missingBox('fyers', 'FYERS Not Connected', 'Broker Manager → FYERS mein OAuth login ya daily token save karein (6:30 AM IST reset).'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading FYERS account...' }));
      const hdr = { Authorization: `${appId}:${tok}`, Accept: 'application/json' };
      const [pR, fR, hR, posR, oR, tR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/profile`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/funds`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/positions`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/orders`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/fyers/tradebook`, { headers: hdr }),
      ]);
      if (!pR.ok && !fR.ok && !hR.ok) {
        body.replaceChildren(missingBox('fyers', 'FYERS Session Expired / Error', extractErr(fR, `HTTP ${fR.status}`)));
        return;
      }
      const funds = Array.isArray(fR.data?.fund_limit) ? fR.data.fund_limit : [];
      const avail = funds.find((x) => Number(x.id) === 10)?.equityAmount ?? 0;
      const used = funds.find((x) => Number(x.id) === 2)?.equityAmount ?? 0;
      const hArr = Array.isArray(hR.data?.holdings) ? hR.data.holdings : [];
      const posArr = Array.isArray(posR.data?.netPositions) ? posR.data.netPositions : [];
      const ordArr = Array.isArray(oR.data?.orderBook) ? oR.data.orderBook : [];
      const trdArr = Array.isArray(tR.data?.tradeBook) ? tR.data.tradeBook : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('FY ID', pR.data?.data?.fy_id || 'Connected', pR.data?.data?.name || ''),
          statCard('Available Balance', `₹${Number(avail).toLocaleString('en-IN')}`, `Used: ₹${Number(used).toLocaleString('en-IN')}`),
          statCard('Holdings / Pos', `${hArr.length} / ${posArr.length}`),
          statCard('Orders / Trades', `${ordArr.length} / ${trdArr.length}`),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }],
          hArr.map((x) => [
            { text: x.symbol || '-' },
            { text: String(x.remainingQuantity ?? x.quantity ?? 0), cls: 'num' },
            { text: `₹${Number(x.costPrice ?? 0).toFixed(2)}`, cls: 'num' },
            { text: `₹${Number(x.ltp ?? 0).toFixed(2)}`, cls: 'num' },
          ]),
        ),
      );
    }

    async function renderKotak() {
      const tok = readLs('kotak_trading_token');
      const sid = readLs('kotak_trading_sid');
      const base = readLs('kotak_base_url');
      if (!tok || !sid || !base) {
        body.replaceChildren(missingBox('kotak', 'Kotak Neo Not Connected', 'Broker Manager → Kotak Neo mein TOTP + MPIN se login karein (MPIN save nahi hota).'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Kotak Neo account...' }));
      const hdr = { Auth: tok, Sid: sid, 'X-Kotak-Base-Url': base, Accept: 'application/json' };
      const [lR, hR, pR, oR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/kotak/limits`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kotak/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kotak/positions`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kotak/orders`, { headers: hdr }),
      ]);
      if (!lR.ok && !hR.ok && !pR.ok && !oR.ok) {
        body.replaceChildren(missingBox('kotak', 'Kotak Neo Session Expired / Error', extractErr(lR, `HTTP ${lR.status}`)));
        return;
      }
      const lim = Array.isArray(lR.data?.data) ? lR.data.data[0] : (lR.data?.Net !== undefined ? lR.data : (lR.data?.data || {}));
      const hArr = Array.isArray(hR.data?.data) ? hR.data.data : (Array.isArray(hR.data) ? hR.data : []);
      const pArr = Array.isArray(pR.data?.data) ? pR.data.data : [];
      const oArr = Array.isArray(oR.data?.data) ? oR.data.data : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('UCC', readLs('kotak_ucc') || 'Connected'),
          statCard('Cash (Net)', `₹${Number(lim?.Net ?? 0).toLocaleString('en-IN')}`, `Used: ₹${Number(lim?.MarginUsed ?? 0).toLocaleString('en-IN')}`),
          statCard('Holdings', String(hArr.length)),
          statCard('Positions / Orders', `${pArr.length} / ${oArr.length}`),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'Close', cls: 'num' }],
          hArr.map((x) => [
            { text: x.displaySymbol || x.symbol || '-' },
            { text: String(x.quantity ?? x.sellableQuantity ?? 0), cls: 'num' },
            { text: `₹${Number(x.averagePrice ?? 0).toFixed(2)}`, cls: 'num' },
            { text: `₹${Number(x.closingPrice ?? 0).toFixed(2)}`, cls: 'num' },
          ]),
        ),
      );
    }

    async function renderDhan() {
      const tok = readLs('dhan_access_token');
      const cid = readLs('dhan_client_id');
      if (!tok || !cid) {
        body.replaceChildren(missingBox('dhan', 'Dhan Not Connected', 'Broker Manager → Dhan HQ mein Client ID aur Access Token save karein.'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Dhan account...' }));
      const hdr = { 'access-token': tok, 'client-id': cid, Accept: 'application/json' };
      const [fR, hR, pR, oR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/dhan/funds`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/dhan/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/dhan/positions`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/dhan/orders`, { headers: hdr }),
      ]);
      if (!fR.ok && !hR.ok) {
        body.replaceChildren(missingBox('dhan', 'Dhan Session Expired / Error', extractErr(fR, `HTTP ${fR.status}`)));
        return;
      }
      const fd = fR.data?.data ?? fR.data ?? {};
      const hArr = Array.isArray(hR.data?.data) ? hR.data.data : (Array.isArray(hR.data) ? hR.data : []);
      const pArr = Array.isArray(pR.data?.data) ? pR.data.data : (Array.isArray(pR.data) ? pR.data : []);
      const oArr = Array.isArray(oR.data?.data) ? oR.data.data : (Array.isArray(oR.data) ? oR.data : []);
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('Available Margin', `₹${Number(fd.availabelBalance ?? fd.availableBalance ?? 0).toLocaleString('en-IN')}`, `Used: ₹${Number(fd.utilizedAmount ?? 0).toLocaleString('en-IN')}`),
          statCard('Holdings', String(hArr.length)),
          statCard('Positions / Orders', `${pArr.length} / ${oArr.length}`),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }],
          hArr.map((x) => [
            { text: x.tradingSymbol || '-' },
            { text: String(x.totalQty ?? 0), cls: 'num' },
            { text: `₹${Number(x.avgCostPrice ?? 0).toFixed(2)}`, cls: 'num' },
            { text: `₹${Number(x.lastTradedPrice ?? 0).toFixed(2)}`, cls: 'num' },
          ]),
        ),
      );
    }

    async function renderZerodha() {
      const apiKey = readLs('kite_api_key');
      const tok = readLs('kite_access_token');
      if (!apiKey || !tok) {
        body.replaceChildren(missingBox('zerodha', 'Zerodha Kite Not Connected', 'Broker Manager → Zerodha Kite mein API Key aur daily Access Token save karein.'));
        return;
      }
      body.replaceChildren(h('div', { class: 'muted', text: 'Loading Zerodha Kite account...' }));
      const hdr = { Authorization: `token ${apiKey}:${tok}`, Accept: 'application/json' };
      const [fR, hR, oR] = await Promise.all([
        safeFetchJson(`${CF_MARKET_PROXY}/api/kite/funds`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kite/holdings`, { headers: hdr }),
        safeFetchJson(`${CF_MARKET_PROXY}/api/kite/orders`, { headers: hdr }),
      ]);
      if (!fR.ok && !hR.ok) {
        body.replaceChildren(missingBox('zerodha', 'Zerodha Session Expired / Error', extractErr(fR, `HTTP ${fR.status}`)));
        return;
      }
      const eq = fR.data?.data?.equity || {};
      const avail = eq.net ?? eq.available?.live_balance ?? eq.available?.cash ?? 0;
      const used = eq.utilised?.debits ?? 0;
      const hArr = Array.isArray(hR.data?.data) ? hR.data.data : [];
      const oArr = Array.isArray(oR.data?.data) ? oR.data.data : [];
      body.replaceChildren(
        h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px;' },
          statCard('Available Margin', `₹${Number(avail).toLocaleString('en-IN')}`, `Used: ₹${Number(used).toLocaleString('en-IN')}`),
          statCard('Holdings', String(hArr.length)),
          statCard('Orders', String(oArr.length)),
        ),
        simpleTable(
          [{ label: 'Symbol' }, { label: 'Qty', cls: 'num' }, { label: 'Avg', cls: 'num' }, { label: 'LTP', cls: 'num' }],
          hArr.map((x) => [
            { text: x.tradingsymbol || '-' },
            { text: String(x.quantity ?? 0), cls: 'num' },
            { text: `₹${Number(x.average_price ?? 0).toFixed(2)}`, cls: 'num' },
            { text: `₹${Number(x.last_price ?? 0).toFixed(2)}`, cls: 'num' },
          ]),
        ),
      );
    }

    function renderTab() {
      updateInfoLine();
      if (st.tab === 'overview') return renderOverview();
      if (st.tab === 'upstox') return renderUpstox();
      if (st.tab === 'fyers') return renderFyers();
      if (st.tab === 'groww') return renderGroww();
      if (st.tab === 'angel') return renderAngel();
      if (st.tab === 'kotak') return renderKotak();
      if (st.tab === 'binance') return renderBinance();
      if (st.tab === 'dhan') return renderDhan();
      if (st.tab === 'zerodha') return renderZerodha();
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
