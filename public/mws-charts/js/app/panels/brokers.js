// In-chart Broker Account Link panel — aligned cleanly with MWS Charts UI.
// Shows live connection status for Upstox (incl. 1-year Worker Analytics token),
// Angel One, Dhan, Zerodha Kite, Binance, and MT5 Live, with one-tap Link/Manage.

const CF_MARKET_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';
const LINK_ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 10.5l3-3"/><path d="M6.2 12.8l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l2.2-2.2a2.6 2.6 0 0 1 3.7 0"/><path d="M11.8 5.2l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-2.2 2.2a2.6 2.6 0 0 1-3.7 0"/></svg>';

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

function openBrokerManager(brokerId = 'upstox') {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'INVESTMANT_OPEN_BROKERS', broker: brokerId }, window.location.origin);
    return;
  }
  window.open('https://investstment.web.app/#/brokers', '_blank', 'noopener,noreferrer');
}

function readToken(key) {
  try { return (localStorage.getItem(key) || '').trim(); } catch { return ''; }
}
function readVaultMeta() {
  try {
    const m = JSON.parse(localStorage.getItem('broker_vault_meta') || '{}');
    return m && typeof m === 'object' ? m : {};
  } catch { return {}; }
}
function requestVaultSync() {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'INVESTMANT_SYNC_BROKER_VAULT' }, window.location.origin);
  }
}

export default {
  id: 'brokers',
  title: 'Broker link',
  area: 'right',
  icon: LINK_ICON,
  mount(el, app) {
    el.style.cssText = 'display:flex;flex-direction:column;height:100%;overflow:auto;background:var(--bg);color:var(--text);font-size:12.5px;';
    const wrap = h('div', { style: 'padding:12px;display:flex;flex-direction:column;gap:10px;' });
    el.append(wrap);

    let analyticsOk = null;
    let showUpstoxPaste = false;

    async function checkAnalyticsStatus() {
      try {
        const r = await fetch(`${CF_MARKET_PROXY}/api/upstox/status`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!r.ok) { analyticsOk = false; return; }
        const d = await r.json();
        analyticsOk = Boolean(d?.analyticsConfigured);
      } catch {
        analyticsOk = false;
      }
      render();
    }

    function brokerRow({ id, name, sub, ok, statusTxt, actions }) {
      const dotCol = ok ? 'var(--up)' : 'var(--muted)';
      return h('div', {
        style: 'display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg2);',
      },
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;' },
          h('div', { style: 'min-width:0;display:flex;flex-direction:column;gap:2px;' },
            h('div', { style: 'display:flex;align-items:center;gap:6px;font-weight:600;color:var(--text);' },
              h('span', { style: `width:7px;height:7px;border-radius:50%;background:${dotCol};flex-shrink:0;` }),
              h('span', { text: name }),
            ),
            h('div', { style: 'font-size:11px;color:var(--muted);line-height:1.35;', text: sub }),
          ),
          h('span', {
            style: `font-size:11px;font-weight:500;white-space:nowrap;color:${ok ? 'var(--up)' : 'var(--muted)'};`,
            text: statusTxt,
          }),
        ),
        actions?.length ? h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;' }, actions) : null,
      );
    }

    function render() {
      const upxTok = readToken('upstox_access_token');
      const fyTok = readToken('fyers_access_token');
      const gwTok = readToken('groww_access_token');
      const angTok = readToken('angel_access_token');
      const knTok = readToken('kotak_trading_token');
      const dhanTok = readToken('dhan_access_token');
      const kiteTok = readToken('kite_access_token');
      const binKey = readToken('binance_api_key') || readToken('binance_web3_api_key');
      const vMeta = readVaultMeta();
      const vTag = (id) => vMeta[id] ? ' · Vault synced' : '';

      const upxLive = Boolean(upxTok || analyticsOk);
      const upxSub = upxTok
        ? `OAuth trading token saved (expires 3:30 AM IST)${vTag('upstox')}`
        : analyticsOk
          ? `1-year Analytics proxy live (quotes, bars, option chain)${vTag('upstox')}`
          : 'Not connected — connect OAuth or Analytics token';

      const tokInput = showUpstoxPaste ? h('input', {
        class: 'input',
        type: 'password',
        placeholder: 'eyJ0eXAiOiJKV1Qi...',
        value: upxTok,
        style: 'width:100%;height:30px;font-size:12px;',
      }) : null;

      wrap.replaceChildren(
        h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid var(--border);' },
          h('div', {},
            h('div', { style: 'font-weight:600;font-size:13px;', text: 'Connected broker accounts' }),
            h('div', { style: 'font-size:11px;color:var(--muted);', text: 'Link accounts to stream live prices & trade' }),
          ),
          h('div', { style: 'display:flex;gap:6px;flex-shrink:0;' },
            h('button', { class: 'btn sm', type: 'button', text: 'Accounts', onclick: () => app.openBottom?.('broker') }),
            h('button', { class: 'btn sm', type: 'button', text: 'Manage all', onclick: () => openBrokerManager('upstox') }),
          ),
        ),
        brokerRow({
          id: 'upstox',
          name: 'Upstox',
          sub: upxSub,
          ok: upxLive,
          statusTxt: upxTok ? 'Trading' : analyticsOk ? 'Live data' : analyticsOk === null ? 'Checking...' : 'Off',
          actions: [
            h('button', { class: 'btn sm primary', type: 'button', text: upxTok ? 'Reconnect' : 'Link Upstox', onclick: () => openBrokerManager('upstox') }),
            h('button', { class: 'btn sm', type: 'button', text: showUpstoxPaste ? 'Hide token' : 'Paste token', onclick: () => { showUpstoxPaste = !showUpstoxPaste; render(); } }),
            upxTok ? h('button', { class: 'btn sm', type: 'button', text: 'Clear', onclick: () => { try { localStorage.removeItem('upstox_access_token'); } catch {} app.toast?.('Upstox browser token cleared', 'info'); render(); } }) : null,
          ],
        }),
        showUpstoxPaste ? h('div', { style: 'display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg);margin-top:-4px;' },
          h('div', { style: 'font-size:11px;color:var(--muted);', text: 'Save Upstox Access Token locally in this browser:' }),
          tokInput,
          h('button', {
            class: 'btn sm primary',
            type: 'button',
            text: 'Save token',
            onclick: () => {
              const v = (tokInput?.value || '').trim();
              if (!v) { app.toast?.('Paste a valid token first', 'warn'); return; }
              try { localStorage.setItem('upstox_access_token', v); } catch {}
              showUpstoxPaste = false;
              app.toast?.('Upstox token saved — refreshing chart feed', 'ok');
              render();
            },
          }),
        ) : null,
        brokerRow({
          id: 'fyers',
          name: 'FYERS API v3',
          sub: fyTok ? `Access token saved (resets 6:30 AM IST)${vTag('fyers')}` : 'OAuth login · Orders, GTT, Depth, Option Chain',
          ok: Boolean(fyTok),
          statusTxt: fyTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: fyTok ? 'Manage' : 'Link FYERS', onclick: () => openBrokerManager('fyers') }),
          ],
        }),
        brokerRow({
          id: 'kotak',
          name: 'Kotak Neo',
          sub: knTok ? `Session active (TOTP + MPIN)${vTag('kotak')}` : 'Connect Trade API v2 (MPIN never saved)',
          ok: Boolean(knTok),
          statusTxt: knTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: knTok ? 'Manage' : 'Link Kotak', onclick: () => openBrokerManager('kotak') }),
          ],
        }),
        brokerRow({
          id: 'groww',
          name: 'Groww Trade API',
          sub: gwTok ? `Access token saved (expires 6:00 AM IST)${vTag('groww')}` : 'Connect Groww API key/secret, TOTP, or daily token',
          ok: Boolean(gwTok),
          statusTxt: gwTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: gwTok ? 'Manage' : 'Link Groww', onclick: () => openBrokerManager('groww') }),
          ],
        }),
        brokerRow({
          id: 'angel',
          name: 'Angel One',
          sub: angTok ? `SmartAPI session active${vTag('angel')}` : 'Connect SmartAPI for live orders & holdings',
          ok: Boolean(angTok),
          statusTxt: angTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: 'Link', onclick: () => openBrokerManager('angel') }),
            h('button', { class: 'btn sm', type: 'button', text: 'Open panel', onclick: () => app.openBottom?.('broker') }),
          ],
        }),
        brokerRow({
          id: 'dhan',
          name: 'Dhan',
          sub: dhanTok ? `Access token saved${vTag('dhan')}` : 'Connect DhanHQ client ID & token',
          ok: Boolean(dhanTok),
          statusTxt: dhanTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: 'Link Dhan', onclick: () => openBrokerManager('dhan') }),
          ],
        }),
        brokerRow({
          id: 'zerodha',
          name: 'Zerodha Kite',
          sub: kiteTok ? `Kite session active${vTag('zerodha')}` : 'Connect Kite API key & secret',
          ok: Boolean(kiteTok),
          statusTxt: kiteTok ? 'Connected' : 'Off',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: 'Link Kite', onclick: () => openBrokerManager('zerodha') }),
          ],
        }),
        brokerRow({
          id: 'binance',
          name: 'Binance',
          sub: readToken('binance_web3_api_key')
            ? `Web3 API saved (web3.binance.com)${vMeta.binance_web3 ? ' · Vault synced' : ''}`
            : binKey
              ? `Spot API key saved${vTag('binance')}`
              : 'Spot/futures public feed live · Link Spot or Web3 API',
          ok: Boolean(binKey),
          statusTxt: binKey ? 'Linked' : 'Public feed',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: 'Manage', onclick: () => openBrokerManager('binance') }),
          ],
        }),
        brokerRow({
          id: 'mt5',
          name: 'MT5 Live Accounts',
          sub: 'Multi-account bridge (manual token required)',
          ok: false,
          statusTxt: 'Bridge',
          actions: [
            h('button', { class: 'btn sm', type: 'button', text: 'Open MT5 panel', onclick: () => app.openBottom?.('mt5live') }),
          ],
        }),
      );
    }

    const onParentMsg = (ev) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'INVESTMANT_BROKER_VAULT_SYNCED') render();
    };
    window.addEventListener('message', onParentMsg);
    requestVaultSync();
    render();
    checkAnalyticsStatus();
    return {
      show() { requestVaultSync(); render(); checkAnalyticsStatus(); },
      destroy() { window.removeEventListener('message', onParentMsg); el.replaceChildren(); },
    };
  },
};
