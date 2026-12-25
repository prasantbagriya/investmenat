// Isolated Multi-Account MT5 Live Panel (COMPLETELY SEPARATE from AI Demo $100K & Angel One!).
// Streams live positions/orders/deals/ticks, displays v32 AI Signals (HowToTrade 60 patterns + 10 cheat sheets + SMC),
// and provides strictly double-locked guarded Manual & Auto-Bot execution + instant STOP ALL kill switch.

import { panelHead, tvTabs, iconBtn, TI } from '../../quant/ui.js';

const TABS = [
  ['signals', 'AI Signals (v32)'],
  ['positions', 'Positions'],
  ['orders', 'Orders'],
  ['deals', 'History'],
  ['ticket', 'Order Ticket'],
  ['connect', 'Connect / Auto-Bot'],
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

const fmtNum = (v, d = 2) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—');
const money = (v, cur = 'USD') => (Number.isFinite(Number(v)) ? `${Number(v) < 0 ? '-' : ''}${cur === 'USD' ? '$' : cur + ' '}${Math.abs(Number(v)).toFixed(2)}` : '—');

export default {
  id: 'mt5live',
  title: 'MT5 Live Accounts',
  area: 'bottom',
  mount(el, app) {
    const st = {
      hubUrl: (localStorage.getItem('mws_local_mt5_url') || 'http://127.0.0.1:3000').replace(/\/$/, ''),
      adminToken: (sessionStorage.getItem('mws_mt5_admin_token') || '').trim(),
      tab: 'signals',
      accounts: [],
      signals: [],
      lastScanAt: '',
      selectedId: localStorage.getItem('mws_mt5_selected_acc') || '',
      detail: null,
      lastErr: '',
      timer: null,
      newTokenNote: null,
      ticket: { symbol: 'XAUUSDm', side: 'LONG', lots: '0.01', sl: '', tp: '', confirm: '' },
    };

    el.classList.add('broker', 'tvp');
    const tabs = tvTabs(TABS, st.tab, (k) => { st.tab = k; renderBody(); }, 'mt5live-tabs');
    const statusInfo = h('span', { class: 'tvp-note', text: 'Checking MT5 Hub…' });
    const accSelect = h('select', {
      class: 'btn sm',
      style: 'max-width:210px',
      onchange: (e) => {
        st.selectedId = e.target.value;
        localStorage.setItem('mws_mt5_selected_acc', st.selectedId);
        refresh();
      },
    });
    const killBtn = h('button', {
      class: 'btn sm',
      style: 'color:#ef4444;border-color:#ef4444',
      text: 'STOP ALL',
      title: 'Emergency stop: turn OFF Auto-Bot & LIVE mode on ALL MT5 accounts',
      onclick: async () => {
        try {
          await api('/api/mt5-hub/kill-all', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
          app.toast?.('Emergency STOP ALL triggered on MT5 Hub', 'ok');
          refresh();
        } catch (e) { app.toast?.(e.message, 'err'); }
      },
    });
    const refreshBtn = iconBtn(TI.refresh, 'Refresh MT5 Hub', () => refresh());
    const body = h('div', { class: 'tvp-body broker-body', style: 'padding:8px 10px' });
    const head = panelHead({ title: 'MT5 Live (Multi-Account · v32 Bot)', left: [accSelect, h('span', { class: 'tvp-vsep' }), statusInfo], right: [killBtn, refreshBtn] });
    el.append(head, tabs, body);

    async function api(path, opts = {}) {
      const headers = { ...(opts.headers || {}) };
      if (st.adminToken && !headers['X-MT5-Admin-Token']) headers['X-MT5-Admin-Token'] = st.adminToken;
      const r = await fetch(`${st.hubUrl}${path}`, { mode: 'cors', ...opts, headers });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      return j;
    }

    async function refresh() {
      try {
        const [list, sigRes] = await Promise.all([
          api('/api/mt5-hub/accounts'),
          api('/api/mt5-hub/signals').catch(() => ({ signals: [], finishedAt: '' })),
        ]);
        st.accounts = list.accounts || [];
        st.signals = sigRes.signals || [];
        st.lastScanAt = sigRes.finishedAt || '';
        st.lastErr = '';
        if (!st.selectedId && st.accounts.length) st.selectedId = st.accounts[0].accountId;
        if (st.selectedId && !st.accounts.some((a) => a.accountId === st.selectedId) && st.accounts.length) st.selectedId = st.accounts[0].accountId;
        accSelect.replaceChildren(...st.accounts.map((a) => h('option', {
          value: a.accountId,
          selected: a.accountId === st.selectedId,
          text: `${a.online ? '🟢' : '⚪'} ${a.label} (${a.autoTrade && a.allowLiveOrders ? 'AUTO' : a.allowLiveOrders ? 'LIVE' : 'RO'})`,
        })));
        if (st.selectedId) {
          st.detail = await api(`/api/mt5-hub/account/${encodeURIComponent(st.selectedId)}`);
          const a = st.detail.account;
          statusInfo.textContent = `${a.online ? 'ONLINE' : 'OFFLINE'} · ${a.autoTrade && a.allowLiveOrders ? 'AUTO ON' : a.allowLiveOrders ? 'LIVE' : 'READ-ONLY'} · Bal ${money(a.balance, a.currency)} · Eq ${money(a.equity, a.currency)} · Signals ${st.signals.length}`;
        } else {
          st.detail = null;
          statusInfo.textContent = `Signals ${st.signals.length} · Register an account in Connect tab`;
        }
      } catch (e) {
        st.lastErr = `MT5 Hub unreachable @ ${st.hubUrl} (${e.message})`;
        statusInfo.textContent = st.lastErr;
      }
      renderBody();
    }

    function metricsStrip(a) {
      if (!a) return null;
      const items = [
        ['Balance', money(a.balance, a.currency), ''],
        ['Equity', money(a.equity, a.currency), ''],
        ['P&L', money(a.profit, a.currency), Number(a.profit) > 0 ? 'up' : Number(a.profit) < 0 ? 'down' : ''],
        ['Free Margin', money(a.freeMargin, a.currency), ''],
        ['Lev', a.leverage ? `1:${a.leverage}` : '—', ''],
        ['Hub/EA Mode', a.allowLiveOrders ? 'LIVE' : 'READ-ONLY', a.allowLiveOrders ? 'down' : 'up'],
        ['Auto-Bot', a.autoTrade && a.allowLiveOrders ? `ON (${a.riskPct}%)` : 'OFF', a.autoTrade && a.allowLiveOrders ? 'down' : 'muted'],
      ];
      return h('div', { style: 'display:flex;gap:12px;flex-wrap:wrap;padding:6px 8px;border:1px solid var(--border);border-radius:6px;margin-bottom:8px;font-size:12px' },
        items.map(([k, v, cls]) => h('div', {}, h('div', { class: 'muted', style: 'font-size:10px', text: k }), h('b', { class: cls, text: v }))));
    }

    function renderSignals() {
      const a = st.detail?.account;
      const scanBtn = h('button', {
        class: 'btn sm primary',
        text: 'Scan Now (v32)',
        onclick: async () => {
          try {
            app.toast?.('Scanning all 7 FX/Metals pairs with v32 brain…', 'ok');
            await api('/api/mt5-hub/scan-now', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tf: '1H' }) });
            refresh();
          } catch (e) { app.toast?.(e.message, 'err'); }
        },
      });
      const bar = h('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px;font-size:11.5px;flex-wrap:wrap' },
        scanBtn,
        h('span', { class: 'muted', text: `Last scan: ${st.lastScanAt ? st.lastScanAt.slice(11, 19) + ' UTC' : 'pending…'} · Exact same v32 engine (HowToTrade 60 patterns + 10 cheat sheets + SMC)` }));
      if (!st.signals.length) return h('div', {}, bar, h('div', { class: 'empty', text: 'First v32 scan running… click Scan Now or wait ~5 seconds.' }));
      const tbl = h('div', { class: 'broker-scroll' }, h('table', { class: 'tbl broker-tbl' },
        h('thead', {}, h('tr', {}, ['Pair', 'Status', 'Score', 'SMC', 'MTF', 'Pattern', 'Entry', 'SL', 'TP1', 'TP2', 'Source', 'Action'].map((x) => h('th', { text: x })))),
        h('tbody', {}, st.signals.map((s) => {
          const stCls = s.statusLabel === 'LIVE READY' ? 'up' : s.statusLabel === 'ARM PLAN' ? '' : 'muted';
          const patTxt = s.smcDetail?.pattern && s.smcDetail.pattern !== 'None' ? `${s.smcDetail.pattern} [${s.smcDetail.patternState || ''}]` : '—';
          return h('tr', {},
            h('td', { class: 'l', text: `${s.display} ${s.tf}` }),
            h('td', { class: stCls, text: `${s.statusLabel}${s.action !== 'WAIT' ? ' · ' + s.action : ''}` }),
            h('td', { class: 'num', text: String(s.score ?? '—') }),
            h('td', { class: 'num', text: `${s.checklistPassed ?? 0}/${s.checklistTotal ?? 9}` }),
            h('td', { class: s.mtfAlign?.aligned ? 'up' : 'down', text: s.mtfAlign?.aligned ? 'OK' : 'CONFLICT' }),
            h('td', { text: patTxt }),
            h('td', { class: 'num', text: s.entry ? fmtNum(s.entry, s.entry < 10 ? 5 : 2) : '—' }),
            h('td', { class: 'num down', text: s.sl ? fmtNum(s.sl, s.sl < 10 ? 5 : 2) : '—' }),
            h('td', { class: 'num up', text: s.tp1 ? fmtNum(s.tp1, s.tp1 < 10 ? 5 : 2) : '—' }),
            h('td', { class: 'num up', text: s.tp2 ? fmtNum(s.tp2, s.tp2 < 10 ? 5 : 2) : '—' }),
            h('td', { class: 'muted', text: s.barSource || '—' }),
            h('td', {},
              h('button', { class: 'btn sm', text: 'Chart', onclick: () => app.setSymbol?.(`MT5:${s.display}`) }),
              ' ',
              h('button', {
                class: 'btn sm',
                disabled: !a?.allowLiveOrders || !s.sl || !(s.side === 'LONG' || s.side === 'SHORT'),
                title: a?.allowLiveOrders ? 'Pre-fill Order Ticket with exact Entry/SL/TP1' : 'Unlock LIVE mode to execute',
                text: 'Ticket',
                onclick: () => {
                  st.ticket = { symbol: s.display, side: s.side || 'LONG', lots: '0.01', sl: String(s.sl || ''), tp: String(s.tp1 || ''), confirm: '' };
                  st.tab = 'ticket';
                  renderBody();
                },
              }),
            ),
          );
        }))));
      return h('div', {}, bar, tbl);
    }

    function renderPositions() {
      const a = st.detail?.account;
      const rows = st.detail?.positions || [];
      if (!rows.length) return h('div', { class: 'empty', text: a?.online ? 'No open MT5 positions on this account.' : 'Account EA offline — attach InvestMant_MT5_Link v2.00 inside MT5.' });
      return h('div', { class: 'broker-scroll' }, h('table', { class: 'tbl broker-tbl' },
        h('thead', {}, h('tr', {}, ['Ticket', 'Symbol', 'Side', 'Lots', 'Open', 'Now', 'SL', 'TP', 'P&L', 'Action'].map((x) => h('th', { text: x })))),
        h('tbody', {}, rows.map((p) => h('tr', {},
          h('td', { class: 'num', text: p.ticket }), h('td', { class: 'l', text: p.symbol }),
          h('td', { class: p.side === 'LONG' ? 'up' : 'down', text: p.side }),
          h('td', { class: 'num', text: fmtNum(p.volume, 2) }),
          h('td', { class: 'num', text: fmtNum(p.openPrice, p.openPrice < 10 ? 5 : 2) }),
          h('td', { class: 'num', text: fmtNum(p.currentPrice, p.currentPrice < 10 ? 5 : 2) }),
          h('td', { class: 'num', text: p.sl ? fmtNum(p.sl, p.sl < 10 ? 5 : 2) : '—' }),
          h('td', { class: 'num', text: p.tp ? fmtNum(p.tp, p.tp < 10 ? 5 : 2) : '—' }),
          h('td', { class: `num ${p.profit > 0 ? 'up' : p.profit < 0 ? 'down' : ''}`, text: money(p.profit, a?.currency) }),
          h('td', {}, h('button', { class: 'btn sm', text: 'Chart', onclick: () => app.setSymbol?.(`MT5:${p.baseSymbol || p.symbol}`) }), ' ', h('button', {
            class: 'btn sm', disabled: !a?.allowLiveOrders, text: 'Close',
            onclick: async () => {
              if (prompt(`Type LIVE to close MT5 #${p.ticket} (${p.symbol}):`) !== 'LIVE') return;
              try {
                await api('/api/mt5-hub/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: a.accountId, kind: 'CLOSE_POS', ticket: p.ticket, confirmPhrase: 'LIVE' }) });
                app.toast?.(`Close queued #${p.ticket}`, 'ok');
              } catch (e) { app.toast?.(e.message, 'err'); }
            },
          })),
        )))));
    }

    function renderOrders() {
      const rows = st.detail?.orders || [];
      if (!rows.length) return h('div', { class: 'empty', text: 'No pending MT5 orders.' });
      return h('div', { class: 'broker-scroll' }, h('table', { class: 'tbl broker-tbl' },
        h('thead', {}, h('tr', {}, ['Ticket', 'Symbol', 'Type', 'Lots', 'Price', 'SL', 'TP'].map((x) => h('th', { text: x })))),
        h('tbody', {}, rows.map((o) => h('tr', {},
          h('td', { class: 'num', text: o.ticket }), h('td', { text: o.symbol }), h('td', { text: String(o.type) }),
          h('td', { class: 'num', text: fmtNum(o.volume, 2) }), h('td', { class: 'num', text: fmtNum(o.price, 5) }),
          h('td', { class: 'num', text: o.sl || '—' }), h('td', { class: 'num', text: o.tp || '—' }),
        )))));
    }

    function renderDeals() {
      const a = st.detail?.account;
      const rows = st.detail?.deals || [];
      if (!rows.length) return h('div', { class: 'empty', text: 'No closed deals in last 30 days.' });
      return h('div', { class: 'broker-scroll' }, h('table', { class: 'tbl broker-tbl' },
        h('thead', {}, h('tr', {}, ['Deal', 'Symbol', 'Side', 'Lots', 'Price', 'Comm', 'Swap', 'Profit'].map((x) => h('th', { text: x })))),
        h('tbody', {}, rows.map((d) => h('tr', {},
          h('td', { class: 'num', text: d.ticket }), h('td', { text: d.symbol }), h('td', { text: d.side }),
          h('td', { class: 'num', text: fmtNum(d.volume, 2) }), h('td', { class: 'num', text: fmtNum(d.price, 5) }),
          h('td', { class: 'num', text: money(d.commission, a?.currency) }), h('td', { class: 'num', text: money(d.swap, a?.currency) }),
          h('td', { class: `num ${d.profit > 0 ? 'up' : d.profit < 0 ? 'down' : ''}`, text: money(d.profit, a?.currency) }),
        )))));
    }

    function renderTicket() {
      const a = st.detail?.account;
      if (!a) return h('div', { class: 'empty', text: 'Select an MT5 account first.' });
      const symIn = h('input', { value: st.ticket.symbol, oninput: (e) => (st.ticket.symbol = e.target.value), placeholder: 'XAUUSDm' });
      const sideSel = h('select', { onchange: (e) => (st.ticket.side = e.target.value) }, h('option', { value: 'LONG', selected: st.ticket.side === 'LONG', text: 'BUY / LONG' }), h('option', { value: 'SHORT', selected: st.ticket.side === 'SHORT', text: 'SELL / SHORT' }));
      const lotsIn = h('input', { type: 'number', step: '0.01', min: '0.01', max: String(a.maxOrderLots || 0.1), value: st.ticket.lots, oninput: (e) => (st.ticket.lots = e.target.value) });
      const slIn = h('input', { value: st.ticket.sl, placeholder: 'Mandatory SL', oninput: (e) => (st.ticket.sl = e.target.value) });
      const tpIn = h('input', { value: st.ticket.tp, placeholder: 'TP price', oninput: (e) => (st.ticket.tp = e.target.value) });
      const cfIn = h('input', { value: st.ticket.confirm, placeholder: 'Type LIVE', oninput: (e) => (st.ticket.confirm = e.target.value) });
      return h('div', { style: 'max-width:560px;font-size:12px' },
        h('div', { class: a.allowLiveOrders ? 'down' : 'muted', style: 'margin-bottom:8px', text: a.allowLiveOrders ? `LIVE GUARDED (max ${a.maxOrderLots} lots, mandatory SL > 0)` : 'READ-ONLY: unlock Hub LIVE mode + EA InpAllowLiveOrders=true first.' }),
        h('div', { style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:8px' },
          h('label', {}, 'Symbol', symIn), h('label', {}, 'Side', sideSel), h('label', {}, `Lots (max ${a.maxOrderLots})`, lotsIn),
          h('label', {}, 'Stop Loss (req)', slIn), h('label', {}, 'Take Profit', tpIn), h('label', {}, 'Confirm ("LIVE")', cfIn)),
        h('button', {
          class: 'btn primary sm', disabled: !a.allowLiveOrders, text: 'Send Guarded MT5 Order',
          onclick: async () => {
            try {
              const r = await api('/api/mt5-hub/order', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ accountId: a.accountId, kind: 'OPEN_MARKET', symbol: st.ticket.symbol.trim(), side: st.ticket.side, lots: Number(st.ticket.lots), sl: Number(st.ticket.sl), tp: Number(st.ticket.tp) || 0, confirmPhrase: st.ticket.confirm.trim() }),
              });
              app.toast?.(`Order queued (${r.cmdId})`, 'ok');
              st.ticket.confirm = '';
              refresh();
            } catch (e) { app.toast?.(e.message, 'err'); }
          },
        }));
    }

    function renderConnect() {
      const hubIn = h('input', { value: st.hubUrl, style: 'min-width:260px' });
      const tokIn = h('input', { type: 'password', value: st.adminToken, placeholder: 'MT5 Hub Admin Token (data/admin.token)', style: 'min-width:220px' });
      const idIn = h('input', { placeholder: 'account_id' });
      const lblIn = h('input', { placeholder: 'Display Label' });
      const lotIn = h('input', { type: 'number', step: '0.01', value: '0.10', style: 'width:76px' });
      const cur = st.detail?.account;
      const riskIn = h('input', { type: 'number', step: '0.05', value: String(cur?.riskPct ?? 0.2), style: 'width:68px' });
      const maxRiskIn = h('input', { type: 'number', step: '5', value: String(cur?.maxRiskUsd ?? 100), style: 'width:72px' });
      const ddIn = h('input', { type: 'number', step: '0.25', value: String(cur?.dailyLossCapPct ?? 1.0), style: 'width:68px' });
      const maxLotIn = h('input', { type: 'number', step: '0.01', value: String(cur?.maxOrderLots ?? 0.1), style: 'width:72px' });
      return h('div', { style: 'font-size:12px;display:flex;flex-direction:column;gap:10px' },
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' },
          h('b', { text: 'MT5 Hub URL:' }), hubIn,
          h('b', { text: 'Admin Token:' }), tokIn,
          h('button', { class: 'btn sm primary', text: 'Save & Link Charts', onclick: () => {
            st.hubUrl = hubIn.value.trim().replace(/\/$/, '');
            st.adminToken = tokIn.value.trim();
            localStorage.setItem('mws_local_mt5_url', st.hubUrl);
            if (st.adminToken) sessionStorage.setItem('mws_mt5_admin_token', st.adminToken);
            else sessionStorage.removeItem('mws_mt5_admin_token');
            refresh();
          } }),
        ),
        cur ? h('div', { style: 'border:1px solid var(--border);border-radius:6px;padding:8px;display:flex;flex-direction:column;gap:6px' },
          h('b', { text: `v32 Bot Controls: ${cur.label}` }),
          h('div', { class: 'muted', text: `Hub LIVE: ${cur.hubAllowLive ? 'ON' : 'OFF'} · EA LIVE: ${cur.eaAllowLive ? 'ON' : 'OFF'} · Auto-Bot: ${cur.autoTrade ? 'ON' : 'OFF'} · EA Online: ${cur.online ? 'YES' : 'NO'}` }),
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' },
            h('label', {}, 'Risk % ', riskIn), h('label', {}, 'Max $ ', maxRiskIn), h('label', {}, 'DD Cap % ', ddIn), h('label', {}, 'Max Lots ', maxLotIn),
          ),
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
            h('button', {
              class: 'btn sm',
              text: cur.hubAllowLive ? 'Lock Hub READ-ONLY' : '1. Unlock Hub LIVE',
              onclick: async () => {
                const target = !cur.hubAllowLive;
                const cf = target ? prompt('Type ENABLE_LIVE (EA InpAllowLiveOrders must ALSO be true for real orders):') : '';
                if (target && cf !== 'ENABLE_LIVE') return;
                try {
                  await api('/api/mt5-hub/accounts/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: cur.accountId, allowLiveOrders: target, confirmPhrase: cf || '', maxOrderLots: Number(maxLotIn.value) || 0.1 }) });
                  refresh();
                } catch (e) { app.toast?.(e.message, 'err'); }
              },
            }),
            h('button', {
              class: `btn sm${cur.autoTrade ? '' : ' primary'}`,
              text: cur.autoTrade ? 'STOP Auto-Bot' : '2. Turn ON v32 Auto-Bot',
              onclick: async () => {
                const target = !cur.autoTrade;
                const cf = target ? prompt(`Type ENABLE_AUTO to auto-execute v32 LIVE READY signals on ${cur.label}: (Test on Exness Trial first — check FundedNext prop rules!)`) : '';
                if (target && cf !== 'ENABLE_AUTO') return;
                try {
                  await api('/api/mt5-hub/accounts/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: cur.accountId, autoTrade: target, confirmPhrase: cf || '', riskPct: Number(riskIn.value) || 0.2, maxRiskUsd: Number(maxRiskIn.value) || 100, dailyLossCapPct: Number(ddIn.value) || 1.0, maxOrderLots: Number(maxLotIn.value) || 0.1 }) });
                  app.toast?.(target ? 'v32 Auto-Bot ENABLED' : 'Auto-Bot STOPPED', 'ok');
                  refresh();
                } catch (e) { app.toast?.(e.message, 'err'); }
              },
            }),
          ),
        ) : null,
        h('div', { style: 'border:1px solid var(--border);border-radius:6px;padding:8px' },
          h('b', { text: 'Add Unlimited MT5 Accounts (Zero Passwords Saved!)' }),
          h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px' },
            idIn, lblIn, lotIn,
            h('button', {
              class: 'btn sm', text: '+ Generate Pair Token',
              onclick: async () => {
                try {
                  const r = await api('/api/mt5-hub/accounts/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: idIn.value.trim(), label: lblIn.value.trim(), maxOrderLots: Number(lotIn.value) || 0.1 }) });
                  st.newTokenNote = `Account '${r.account.accountId}' created! One-time PairToken: ${r.pairToken}`;
                  st.selectedId = r.account.accountId;
                  refresh();
                } catch (e) { app.toast?.(e.message, 'err'); }
              },
            }),
          ),
          st.newTokenNote ? h('div', { class: 'up', style: 'margin-top:6px;word-break:break-all;font-family:monospace', text: st.newTokenNote }) : null,
        ),
        h('div', { class: 'muted', text: 'Warning: Test Auto-Bot on Exness-MT5Trial6 FIRST. Always verify FundedNext EA / daily-drawdown / news rules before enabling LIVE or AUTO on any prop challenge account!' }),
      );
    }

    function renderBody() {
      const top = metricsStrip(st.detail?.account);
      let content;
      if (st.lastErr && st.tab !== 'connect') content = h('div', { class: 'empty', text: `${st.lastErr}` });
      else if (st.tab === 'signals') content = renderSignals();
      else if (st.tab === 'positions') content = renderPositions();
      else if (st.tab === 'orders') content = renderOrders();
      else if (st.tab === 'deals') content = renderDeals();
      else if (st.tab === 'ticket') content = renderTicket();
      else content = renderConnect();
      body.replaceChildren(...[top, content].filter(Boolean));
    }

    return {
      show() { refresh(); clearInterval(st.timer); st.timer = setInterval(refresh, 3000); },
      hide() { clearInterval(st.timer); st.timer = null; },
      destroy() { clearInterval(st.timer); },
    };
  },
};
