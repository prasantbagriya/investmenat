// Symbol details: live price, session OHLC, Day & 52W ranges, SMA/RSI/returns (from /api/history),
// plus audited company financials & valuation ratios (from /api/fundamentals) for equities.
import { ICON } from '../ui.js';
import { esc, fmtPrice, fmtVol, fmtDateTime } from '../../core/util.js';

const CF_PROXY = 'https://investmant-market-proxy.prashantbagriya7877.workers.dev';

const INDEX_NAME_BY_KEY = {
  'NSE:99926000': 'NIFTY 50',
  'NSE:99926009': 'BANKNIFTY',
  'BSE:99919000': 'SENSEX',
};

function toYahooEquitySymbol(ins) {
  if (!ins) return null;
  const key = String(ins.key || '').toUpperCase().trim();
  const sym = String(ins.symbol || '').toUpperCase().trim();
  const exch = String(ins.exch || '').toUpperCase().trim();
  if (!key) return null;
  if (INDEX_NAME_BY_KEY[key]) return null;
  if (key.startsWith('MT5:') || key.startsWith('BINANCE:') || key.startsWith('MUDREX:') || key.startsWith('CRYPTO:')) return null;
  if (ins.type === 'FUT' || ins.type === 'OPT' || ins.type === 'IDX' || ins.type === 'INDEX') return null;
  if (/^\d{5,}$/.test(sym)) return null;
  const clean = sym.replace(/-EQ$/i, '').replace(/\.NS$|\.BO$/i, '').trim();
  if (!clean) return null;
  if (exch === 'BSE' || key.startsWith('BSE:')) return `${clean}.BO`;
  if (exch === 'NSE' || key.startsWith('NSE:')) return `${clean}.NS`;
  return clean;
}

function sma(arr, period) {
  if (!arr || arr.length < period) return null;
  let sum = 0;
  for (let i = arr.length - period; i < arr.length; i++) sum += arr[i];
  return sum / period;
}

function calcRsi(closes, period = 14) {
  if (!closes || closes.length <= period) return null;
  let gain = 0, loss = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  const avgGain = gain / period;
  const avgLoss = loss / period;
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcVol(closes) {
  if (!closes || closes.length < 30) return null;
  const slice = closes.slice(-Math.min(252, closes.length));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i - 1] > 0 && slice[i] > 0) rets.push(Math.log(slice[i] / slice[i - 1]));
  }
  if (rets.length < 15) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance * 252) * 100;
}

function retPct(closes, lookback) {
  if (!closes || closes.length <= lookback) return null;
  const cur = closes[closes.length - 1];
  const prev = closes[closes.length - 1 - lookback];
  return prev > 0 ? ((cur - prev) / prev) * 100 : null;
}

function fmtMoney(v, cur = 'INR') {
  if (v == null || !Number.isFinite(v)) return '—';
  const sign = v < 0 ? '−' : '';
  const abs = Math.abs(v);
  if (cur === 'INR') {
    const cr = abs / 1e7;
    if (cr >= 1000) return `${sign}₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 0 })} cr`;
    if (cr >= 1) return `${sign}₹${cr.toLocaleString('en-IN', { maximumFractionDigits: 1 })} cr`;
    return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  }
  if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
  if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
  if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function pctHtml(v, dec = 2) {
  if (v == null || !Number.isFinite(v)) return '<span>—</span>';
  const cls = v >= 0 ? 'up' : 'down';
  return `<span class="${cls}">${v >= 0 ? '+' : ''}${v.toFixed(dec)}%</span>`;
}

function rangeBarHtml(low, high, cur) {
  if (!(high > low) || cur == null || !Number.isFinite(cur)) return '';
  const p = Math.max(0, Math.min(100, ((cur - low) / (high - low)) * 100));
  return `<div style="padding:2px 10px 8px">
    <div style="height:5px;border-radius:999px;background:var(--bg3);position:relative;overflow:visible">
      <div style="position:absolute;left:0;top:0;bottom:0;width:${p.toFixed(1)}%;border-radius:999px;background:var(--accent)"></div>
      <div style="position:absolute;top:-3px;left:${p.toFixed(1)}%;width:11px;height:11px;margin-left:-5.5px;border-radius:50%;background:var(--text);border:2px solid var(--bg)"></div>
    </div>
    <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-top:4px;font-variant-numeric:tabular-nums">
      <span>${fmtPrice(low)}</span><span>${p.toFixed(0)}%</span><span>${fmtPrice(high)}</span>
    </div>
  </div>`;
}

function miniBarChart(rows, cur) {
  const recent = rows.filter(r => Number.isFinite(r.revenue) || Number.isFinite(r.netIncome)).slice(-4);
  if (!recent.length) return '';
  const maxVal = Math.max(1, ...recent.map(r => Math.max(Math.abs(r.revenue || 0), Math.abs(r.netIncome || 0))));
  return `<div style="padding:6px 10px 4px;display:grid;grid-template-columns:repeat(${recent.length},minmax(0,1fr));gap:6px">
    ${recent.map(r => {
      const revH = Math.max(2, Math.round((Math.abs(r.revenue || 0) / maxVal) * 44));
      const patH = Math.max(2, Math.round((Math.abs(r.netIncome || 0) / maxVal) * 44));
      const patColor = (r.netIncome || 0) >= 0 ? 'var(--up)' : 'var(--down)';
      const fy = String(r.date || '').slice(0, 4);
      return `<div style="display:flex;flex-direction:column;align-items:center;gap:3px" title="FY${esc(fy)} · Rev ${esc(fmtMoney(r.revenue, cur))} · Profit ${esc(fmtMoney(r.netIncome, cur))}">
        <div style="height:46px;display:flex;align-items:flex-end;gap:3px">
          <div style="width:10px;height:${revH}px;background:var(--accent);border-radius:2px 2px 0 0;opacity:.85"></div>
          <div style="width:10px;height:${patH}px;background:${patColor};border-radius:2px 2px 0 0"></div>
        </div>
        <span style="font-size:10px;color:var(--muted);font-variant-numeric:tabular-nums">FY${esc(fy.slice(2))}</span>
      </div>`;
    }).join('')}
  </div>
  <div style="display:flex;gap:12px;padding:0 10px 6px;font-size:10px;color:var(--muted)">
    <span style="display:inline-flex;align-items:center;gap:4px"><i style="width:8px;height:8px;background:var(--accent);border-radius:2px;display:inline-block"></i>Revenue</span>
    <span style="display:inline-flex;align-items:center;gap:4px"><i style="width:8px;height:8px;background:var(--up);border-radius:2px;display:inline-block"></i>Net Profit</span>
  </div>`;
}

export default {
  id: 'details',
  title: 'Symbol details',
  area: 'right',
  icon: ICON.details,
  mount(el, app) {
    let key = null;
    let reqId = 0;
    let off = null;
    let stats = null;
    let fa = null;
    let tick = {};
    let loading = false;
    let errMsg = '';

    async function refresh() {
      const c = app.active();
      const ins = c?.ins;
      if (!ins) {
        el.innerHTML = '<div class="empty">Open a chart symbol to view live details.</div>';
        return;
      }
      const nextKey = ins.key;
      if (key !== nextKey) {
        off?.();
        key = nextKey;
        stats = null;
        fa = null;
        tick = { ...(app.live.ticks.get(key) || {}) };
        off = app.live.on('tick:' + key, t => {
          Object.assign(tick, t);
          draw();
        });
      }
      const myReq = ++reqId;
      loading = true;
      errMsg = '';
      draw();

      const yahooSym = toYahooEquitySymbol(ins);
      const histPromise = app.api.get('/api/history?key=' + encodeURIComponent(nextKey) + '&tf=1D');
      const faPromise = yahooSym
        ? fetch(`${CF_PROXY}/api/fundamentals?symbol=${encodeURIComponent(yahooSym)}`, { signal: AbortSignal.timeout(9000) })
            .then(r => (r.ok ? r.json() : null))
            .catch(() => null)
        : Promise.resolve(null);

      const [histRes, faRes] = await Promise.allSettled([histPromise, faPromise]);
      if (myReq !== reqId || key !== nextKey) return;

      if (histRes.status === 'fulfilled' && Array.isArray(histRes.value?.bars) && histRes.value.bars.length > 0) {
        const bars = histRes.value.bars;
        const n = bars.length;
        const last = bars[n - 1];
        const prev = bars[n - 2] || last;
        const closes = bars.map(b => Number(b[4] ?? b.close ?? 0)).filter(x => Number.isFinite(x) && x > 0);
        const vols = bars.map(b => Number(b[5] ?? b.volume ?? 0));
        const yearBars = bars.slice(-Math.min(252, n));
        const h52 = Math.max(...yearBars.map(b => Number(b[2] ?? b.high ?? 0)));
        const l52 = Math.min(...yearBars.map(b => Number(b[3] ?? b.low ?? Infinity)));
        const avgVol20 = vols.length ? vols.slice(-Math.min(20, vols.length)).reduce((a, b) => a + b, 0) / Math.min(20, vols.length) : 0;
        const open = Number(last[1] ?? last.open ?? 0);
        const high = Number(last[2] ?? last.high ?? 0);
        const low = Number(last[3] ?? last.low ?? 0);
        const close = Number(last[4] ?? last.close ?? 0);
        const prevClose = Number(prev[4] ?? prev.close ?? close);
        const vol = Number(last[5] ?? last.volume ?? 0);
        stats = {
          ltp: close, open, high, low, prevClose, vol, avgVol20, h52, l52,
          sma20: sma(closes, 20),
          sma50: sma(closes, 50),
          sma200: sma(closes, 200),
          rsi14: calcRsi(closes, 14),
          volatility: calcVol(closes),
          ret1m: retPct(closes, 21),
          ret3m: retPct(closes, 63),
          ret6m: retPct(closes, 126),
          ret1y: retPct(closes, 252),
          barsCount: n,
          src: histRes.value.source || 'Live 1D History',
        };
      } else {
        errMsg = histRes.status === 'rejected' ? (histRes.reason?.message || 'Market history unavailable') : 'No daily bars returned';
      }

      if (faRes.status === 'fulfilled' && faRes.value && (faRes.value.annual?.length || faRes.value.quarterly?.length)) {
        fa = faRes.value;
      } else {
        fa = null;
      }

      loading = false;
      draw();
    }

    function draw() {
      const i = app.active()?.ins;
      if (!i) return;
      const dec = i.tick && i.tick < 0.01 ? 4 : 2;
      const ltp = Number.isFinite(tick.ltp) ? tick.ltp : stats?.ltp;
      const prevClose = Number.isFinite(tick.close) ? tick.close : stats?.prevClose;
      const open = Number.isFinite(tick.open) ? tick.open : stats?.open;
      const high = Number.isFinite(tick.high) ? tick.high : stats?.high;
      const low = Number.isFinite(tick.low) ? tick.low : stats?.low;
      const vol = Number.isFinite(tick.vol) ? tick.vol : stats?.vol;
      const ch = ltp != null && prevClose ? ltp - prevClose : null;
      const chPct = ch != null && prevClose ? (ch / prevClose) * 100 : null;
      const row = (k, v) => `<span class="k">${esc(k)}</span><span style="font-variant-numeric:tabular-nums">${v ?? '—'}</span>`;

      let trendText = '—';
      if (ltp != null && stats?.sma50 != null && stats?.sma200 != null) {
        if (ltp > stats.sma50 && stats.sma50 > stats.sma200) trendText = '<span class="up">Uptrend</span>';
        else if (ltp < stats.sma50 && stats.sma50 < stats.sma200) trendText = '<span class="down">Downtrend</span>';
        else trendText = 'Sideways / Mixed';
      }

      let faHtml = '';
      const yahooSym = toYahooEquitySymbol(i);
      if (fa && Array.isArray(fa.annual) && fa.annual.length > 0) {
        const cur = fa.currency || 'INR';
        const latest = [...fa.annual].reverse().find(r => r.revenue != null || r.netIncome != null) || fa.annual[fa.annual.length - 1];
        const latestBs = [...fa.annual].reverse().find(r => r.totalAssets != null || r.equity != null) || latest;
        const latestCf = [...fa.annual].reverse().find(r => r.operatingCashFlow != null || r.freeCashFlow != null) || latest;
        const shares = latestBs?.shares || latest?.shares || null;
        const mcap = shares && ltp ? shares * ltp : null;
        const eps = shares && latest?.netIncome != null ? latest.netIncome / shares : null;
        const pe = eps && eps > 0 && ltp ? ltp / eps : null;
        const bvps = shares && latestBs?.equity > 0 ? latestBs.equity / shares : null;
        const pb = bvps && bvps > 0 && ltp ? ltp / bvps : null;
        const ev = mcap != null && latestBs?.totalDebt != null ? mcap + (latestBs.totalDebt || 0) - (latestBs.cash || 0) : null;
        const evEbitda = ev != null && latest?.ebitda > 0 ? ev / latest.ebitda : null;
        const roe = latest?.netIncome != null && latestBs?.equity > 0 ? (latest.netIncome / latestBs.equity) * 100 : null;
        const de = latestBs?.totalDebt != null && latestBs?.equity > 0 ? latestBs.totalDebt / latestBs.equity : null;
        const opm = latest?.operatingIncome != null && latest?.revenue > 0 ? (latest.operatingIncome / latest.revenue) * 100 : null;
        const npm = latest?.netIncome != null && latest?.revenue > 0 ? (latest.netIncome / latest.revenue) * 100 : null;
        const ocfPat = latestCf?.operatingCashFlow != null && latest?.netIncome > 0 ? latestCf.operatingCashFlow / latest.netIncome : null;
        const qRows = (fa.quarterly || []).slice(-4).reverse();

        faHtml = `<div class="section-t">Valuation & Ratios (${esc((latest.date || '').slice(0, 4))})</div>
          <div class="kv">
            ${row('Market Cap', esc(fmtMoney(mcap, cur)))}
            ${row('P/E Ratio', pe != null ? pe.toFixed(1) + 'x' : '—')}
            ${row('P/B Ratio', pb != null ? pb.toFixed(2) + 'x' : '—')}
            ${row('EV / EBITDA', evEbitda != null ? evEbitda.toFixed(1) + 'x' : '—')}
            ${row('EPS', eps != null ? (cur === 'INR' ? '₹' : '$') + eps.toFixed(2) : '—')}
            ${row('ROE', roe != null ? `${roe.toFixed(1)}%` : '—')}
            ${row('Debt / Equity', de != null ? de.toFixed(2) : '—')}
            ${row('Operating Margin', opm != null ? `${opm.toFixed(1)}%` : '—')}
            ${row('Net Margin', npm != null ? `${npm.toFixed(1)}%` : '—')}
            ${row('OCF / Net Profit', ocfPat != null ? ocfPat.toFixed(2) + 'x' : '—')}
          </div>
          <div class="section-t">Annual Financials</div>
          ${miniBarChart(fa.annual, cur)}
          <div class="kv">
            ${row('Revenue', esc(fmtMoney(latest.revenue, cur)))}
            ${row('EBITDA', esc(fmtMoney(latest.ebitda, cur)))}
            ${row('Net Profit', esc(fmtMoney(latest.netIncome, cur)))}
            ${row('Operating Cash Flow', esc(fmtMoney(latestCf.operatingCashFlow, cur)))}
            ${row('Free Cash Flow', esc(fmtMoney(latestCf.freeCashFlow, cur)))}
            ${row('Total Debt', esc(fmtMoney(latestBs.totalDebt, cur)))}
            ${row('Cash & Equiv.', esc(fmtMoney(latestBs.cash, cur)))}
            ${row('Total Equity', esc(fmtMoney(latestBs.equity, cur)))}
          </div>
          ${qRows.length ? `<div class="section-t">Recent Quarters</div>
            <div style="padding:0 10px 6px"><table class="tbl" style="font-size:11.5px">
              <thead><tr><th>Period</th><th>Revenue</th><th>Profit</th></tr></thead>
              <tbody>${qRows.map(q => `<tr><td>${esc((q.date || '').slice(0, 7))}</td><td>${esc(fmtMoney(q.revenue, cur))}</td><td>${esc(fmtMoney(q.netIncome, cur))}</td></tr>`).join('')}</tbody>
            </table></div>` : ''}`;
      } else if (yahooSym && loading) {
        faHtml = '<div class="section-t">Financials</div><div class="muted" style="font-size:11.5px;padding:6px 10px">Loading audited statements…</div>';
      } else if (yahooSym) {
        faHtml = '<div class="section-t">Financials</div><div class="muted" style="font-size:11.5px;padding:6px 10px">Audited statements unavailable for this ticker.</div>';
      }

      const displaySym = INDEX_NAME_BY_KEY[String(i.key || '').toUpperCase()] || i.display || i.symbol || i.key;
      el.innerHTML = `<div style="padding:12px 10px 6px;border-bottom:1px solid var(--border)">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div style="min-width:0">
              <div style="font-size:17px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(displaySym)}</div>
              <div class="muted" style="font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(i.name || displaySym)} · ${esc(i.exch || 'MKT')} · ${esc(i.type || 'SPOT')}</div>
            </div>
            <button class="btn sm" data-act="refresh" title="Reload symbol details">${loading ? '…' : 'Refresh'}</button>
          </div>
          <div style="font-size:24px;font-weight:600;margin-top:8px;font-variant-numeric:tabular-nums">
            ${ltp != null ? fmtPrice(ltp, dec) : '—'}
            ${ch != null ? `<span style="font-size:13px;font-weight:500" class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${fmtPrice(ch, dec)} (${chPct >= 0 ? '+' : ''}${chPct.toFixed(2)}%)</span>` : ''}
          </div>
          <div class="muted" style="font-size:11px;margin-top:2px">
            ${tick.t ? `Live tick ${fmtDateTime(tick.t)} IST` : loading ? 'Fetching live bars…' : stats ? `${stats.barsCount} daily bars · ${esc(stats.src)}` : esc(errMsg || 'Waiting for data')}
          </div>
        </div>

        ${low != null && high != null && high > low ? `<div class="section-t">Day Range</div>${rangeBarHtml(low, high, ltp)}` : ''}
        ${stats?.l52 != null && stats?.h52 != null && stats.h52 > stats.l52 ? `<div class="section-t">52-Week Range</div>${rangeBarHtml(stats.l52, stats.h52, ltp)}` : ''}

        <div class="section-t">Session</div>
        <div class="kv">
          ${row('Open', open != null ? fmtPrice(open, dec) : '—')}
          ${row('High', high != null ? fmtPrice(high, dec) : '—')}
          ${row('Low', low != null ? fmtPrice(low, dec) : '—')}
          ${row('Prev Close', prevClose != null ? fmtPrice(prevClose, dec) : '—')}
          ${row('Volume', vol ? fmtVol(vol) : '—')}
          ${row('20D Avg Vol', stats?.avgVol20 ? fmtVol(stats.avgVol20) : '—')}
          ${row('Volatility (Ann.)', stats?.volatility != null ? `${stats.volatility.toFixed(1)}%` : '—')}
          ${row('From 52W High', stats?.h52 && ltp ? pctHtml((ltp / stats.h52 - 1) * 100, 1) : '—')}
        </div>

        <div class="section-t">Technicals & Returns</div>
        <div class="kv">
          ${row('Trend (SMA 50/200)', trendText)}
          ${row('RSI (14)', stats?.rsi14 != null ? stats.rsi14.toFixed(1) : '—')}
          ${row('SMA 20', stats?.sma20 != null ? fmtPrice(stats.sma20, dec) : '—')}
          ${row('SMA 50', stats?.sma50 != null ? fmtPrice(stats.sma50, dec) : '—')}
          ${row('SMA 200', stats?.sma200 != null ? fmtPrice(stats.sma200, dec) : '—')}
          ${row('1M Return', pctHtml(stats?.ret1m, 2))}
          ${row('3M Return', pctHtml(stats?.ret3m, 2))}
          ${row('6M Return', pctHtml(stats?.ret6m, 2))}
          ${row('1Y Return', pctHtml(stats?.ret1y, 2))}
        </div>

        ${faHtml}

        <div class="section-t">Instrument</div>
        <div class="kv">
          ${row('Symbol', esc(i.symbol || displaySym))}
          ${row('Exchange', esc(i.exch || '—'))}
          ${row('Key', esc(i.key || '—'))}
          ${i.lot ? row('Lot size', i.lot) : ''}
          ${i.tick ? row('Tick size', i.tick) : ''}
          ${i.expiry ? row('Expiry', esc(i.expiry)) : ''}
          ${i.strike ? row('Strike', fmtPrice(i.strike)) : ''}
          ${i.option ? row('Option', esc(i.option)) : ''}
        </div>
        <p class="muted" style="font-size:10.5px;padding:4px 10px 14px;line-height:1.45">
          Live market bars via active chart feed${fa ? ' · Financials via Yahoo Finance Fundamentals Timeseries (audited filings).' : ' · Company statements apply to equities (NSE/BSE/US stocks).'}
        </p>`;

      el.querySelector('[data-act="refresh"]')?.addEventListener('click', () => refresh());
    }

    const offS = app.on('symbol', () => { if (el.offsetParent) refresh(); });
    return { show: refresh, destroy() { off?.(); offS(); reqId++; } };
  },
};
