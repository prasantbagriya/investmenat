// Multi-Asset Position Sizing, Safe Leverage/Liquidation, Indian F&O Charges, Kelly/Expectancy & DCA Calculator Panel.
import { h, put, fmt, QI } from '../../quant/ui.js';
import {
  ASSET_PROFILES,
  loadCalcPrefs,
  saveCalcPrefs,
  autoDetectProfile,
  getProfile,
  calcPositionSize,
  calcSafeLeverage,
  calcChargesIndia,
  calcRRAndExpectancy,
  calcAverageEntry,
} from '../../quant/positionCalc.js';

const curSym = (c) => (c === 'USD' ? '$' : '₹');
const fmtCur = (v, c = 'INR', dec = 0) => {
  if (!Number.isFinite(v)) return '—';
  return `${curSym(c)}${v.toLocaleString(c === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
};

export default {
  id: 'calc',
  title: 'Risk & Size Calc',
  area: 'bottom',
  icon: QI.indicators,
  mount(el, app) {
    el.classList.add('calc-root');
    let tab = 'size';
    let prefs = loadCalcPrefs();
    let activeProfile = autoDetectProfile(app.active()?.ins?.key || 'NSE:99926000');
    let lotOverride = 0;

    // Form state (auto-synced from active chart OR AI verdict card prefill)
    const st = {
      entry: 0,
      sl: 0,
      tp1: 0,
      side: 'LONG',
      chargesSeg: 'fo_futures',
      chargesQty: activeProfile.lotSize || 65,
      chargesExit: 0,
      winRate: 45,
      avgRR: 2.0,
      tradesPerMonth: 20,
      months: 6,
      legs: [
        { qty: 1, price: 0 },
        { qty: 1, price: 0 },
        { qty: 0, price: 0 },
      ],
    };

    function seedFromChart(force = false) {
      const c = app.active();
      if (!c?.ins) return;
      if (force || !st.entry) {
        activeProfile = autoDetectProfile(c.ins.key || c.ins.symbol);
        lotOverride = 0;
        const B = c.chart?.raw;
        const n = B?.close?.length || 0;
        const px = n ? B.close[n - 1] : 0;
        if (px > 0) {
          const dec = px < 10 ? 5 : px < 200 ? 2 : 2;
          const pct = activeProfile.market === 'forex' ? 0.004 : activeProfile.market === 'crypto' ? 0.02 : 0.008;
          st.entry = Number(px.toFixed(dec));
          st.sl = Number((px * (1 - pct)).toFixed(dec));
          st.tp1 = Number((px * (1 + pct * 2)).toFixed(dec));
          st.chargesExit = st.tp1;
          st.chargesQty = activeProfile.lotSize || (activeProfile.market === 'crypto' ? 1 : 100);
          st.legs[0] = { qty: 1, price: st.entry };
          st.legs[1] = { qty: 1, price: Number((px * 0.98).toFixed(dec)) };
        }
      }
    }
    seedFromChart(true);

    // Public hook used by ai.js ("Calc Size" button)
    function applyPrefill(pf) {
      if (!pf) return;
      if (pf.key) activeProfile = autoDetectProfile(pf.key);
      if (Number(pf.entry) > 0) st.entry = Number(pf.entry);
      if (Number(pf.sl) > 0) st.sl = Number(pf.sl);
      if (Number(pf.tp1) > 0) st.tp1 = Number(pf.tp1);
      if (pf.side) st.side = pf.side;
      tab = 'size';
      render();
    }
    app._calcApplyPrefill = applyPrefill;

    const headTabs = h('div', { class: 'calc-tabs' });
    const body = h('div', { class: 'calc-body' });
    el.append(headTabs, body);

    const TABS = [
      ['size', 'Position Size'],
      ['lev', 'Leverage & Liq'],
      ['charges', 'India Charges'],
      ['kelly', 'Kelly & Expectancy'],
      ['dca', 'DCA / Average'],
    ];

    function field(label, inputEl, hint = '') {
      return h('label', { class: 'calc-field' },
        h('span', { class: 'calc-lbl', text: label }),
        inputEl,
        hint ? h('small', { class: 'muted', style: 'font-size:10px', text: hint }) : null,
      );
    }

    function numBox(val, onChange, step = 'any', min = undefined) {
      return h('input', {
        class: 'input calc-in',
        type: 'number',
        step,
        ...(min !== undefined ? { min } : {}),
        value: Number.isFinite(val) ? String(val) : '',
        oninput: (e) => {
          const v = parseFloat(e.target.value);
          onChange(Number.isFinite(v) ? v : 0);
        },
      });
    }

    function kpi(label, value, sub = '', cls = '') {
      return h('div', { class: `calc-kpi ${cls}` },
        h('span', { class: 'muted', style: 'font-size:10.5px', text: label }),
        h('b', { class: 'calc-kv', text: value }),
        sub ? h('small', { class: 'muted', style: 'font-size:10px', text: sub }) : null,
      );
    }

    function renderTabs() {
      put(headTabs, [
        ...TABS.map(([id, label]) => h('button', {
          class: `mb-tab${tab === id ? ' on' : ''}`,
          text: label,
          onclick: () => { tab = id; render(); },
        })),
        h('span', { style: 'flex:1' }),
        h('button', {
          class: 'btn sm',
          text: 'Sync Chart',
          title: 'Load active chart symbol & price',
          onclick: () => { seedFromChart(true); render(); },
        }),
      ]);
    }

    function renderSizeTab() {
      const outWrap = h('div', { class: 'calc-out' });

      const updateOut = () => {
        const res = calcPositionSize({
          profileId: activeProfile.id,
          accountBalance: prefs.accountBalance,
          accountCurrency: prefs.accountCurrency,
          riskPct: prefs.riskPct,
          usdInr: prefs.usdInr,
          entry: st.entry,
          sl: st.sl,
          tp1: st.tp1,
          leverage: prefs.leverage,
          bufferPct: prefs.bufferPct,
          lotSizeOverride: lotOverride,
          takerFeePct: prefs.takerFeePct,
          cryptoMode: prefs.cryptoMode,
          eqMode: prefs.eqMode,
        });
        if (!res.valid) {
          put(outWrap, h('div', { class: 'calc-warn', text: res.reason }));
          return;
        }
        const c = res.accountCurrency;
        const levOk = res.levAnalysis?.valid ? res.levAnalysis.safety : 'SAFE';
        const cards = [
          kpi('Recommended Size', res.profile.market === 'india_index' ? `${res.lots} lot${res.lots === 1 ? '' : 's'}` : `${res.qty} ${res.unitLabel}`, res.profile.market === 'india_index' ? `${res.qty} qty (${lotOverride || res.profile.lotSize}/lot)` : `Notional ${fmtCur(res.notionalAcc, c, 0)}`, res.affordable && res.qty > 0 ? 'ok' : 'bad'),
          kpi('Actual Risk', fmtCur(res.actualRiskAcc, c, c === 'USD' ? 2 : 0), `Budget ${res.riskPct}% = ${fmtCur(res.targetRiskAcc, c, c === 'USD' ? 2 : 0)}`, res.actualRiskAcc <= res.targetRiskAcc * 1.1 ? '' : 'warn'),
          kpi('Margin Required', fmtCur(res.marginAcc, c, c === 'USD' ? 2 : 0), `${res.marginPctOfBal.toFixed(1)}% of balance @ ${res.userLev}x`, res.affordable ? '' : 'bad'),
          kpi('Est. Reward (TP1)', res.tp1 > 0 ? fmtCur(res.rewardAcc, c, c === 'USD' ? 2 : 0) : '—', res.rr > 0 ? `R:R 1:${res.rr.toFixed(2)} (BE ${res.beWr.toFixed(0)}%)` : 'Set TP1 for R:R', 'ok'),
          res.levAnalysis?.valid && (res.profile.market === 'crypto' || res.profile.market === 'forex' || res.profile.market === 'metal')
            ? kpi('Safe Max Leverage', `≤ ${res.levAnalysis.safeMaxLev}x`, `Rec ${res.levAnalysis.recommendedLev}x · Liq ${fmt.px(res.levAnalysis.liqPrice)}`, levOk === 'DANGER' ? 'bad' : levOk === 'TIGHT' ? 'warn' : 'ok')
            : kpi('Est. Charges / Fees', fmtCur(res.feeAcc, c, c === 'USD' ? 2 : 0), res.profile.market === 'crypto' ? `Round-trip ${prefs.takerFeePct}% taker` : 'Brokerage + STT + GST'),
        ];
        if (res.fxInfo) {
          cards.push(kpi('FX Pip Risk', `${res.fxInfo.pips.toFixed(1)} pips`, `$${res.fxInfo.pipValPerLotUsd.toFixed(2)}/pip/lot · $${res.fxInfo.pipValActualUsd.toFixed(2)} actual`));
        }
        put(outWrap, [
          h('div', { class: 'calc-side-bar' },
            h('span', { class: `calc-badge ${res.side === 'LONG' ? 'ok' : 'bad'}`, text: `${res.side} · ${res.profile.label}` }),
            res.levAnalysis?.valid && (res.profile.market === 'crypto' || res.profile.market === 'forex' || res.profile.market === 'metal')
              ? h('span', { class: `calc-badge ${levOk === 'SAFE' ? 'ok' : levOk === 'TIGHT' ? 'warn' : 'bad'}`, text: levOk === 'SAFE' ? 'Liq Safely Beyond SL' : levOk === 'TIGHT' ? 'Lev Tight — Lower It' : 'DANGER: Liq Hits Before SL!' })
              : null,
            h('span', { class: 'muted', style: 'font-size:10.5px', text: `SL Distance: ${res.slPct.toFixed(2)}% (${fmt.px(res.slPts)} pts)` }),
          ),
          h('div', { class: 'calc-kpis' }, cards),
          res.warning ? h('div', { class: 'calc-warn', text: `⚠ ${res.warning}` }) : null,
        ]);
      };

      const profSel = h('select', {
        class: 'select calc-in',
        onchange: (e) => {
          activeProfile = getProfile(e.target.value);
          lotOverride = 0;
          prefs = saveCalcPrefs({ leverage: activeProfile.defaultLev });
          render();
        },
      }, ASSET_PROFILES.map((p) => h('option', { value: p.id, text: p.label, ...(p.id === activeProfile.id ? { selected: true } : {}) })));

      const currSel = h('select', {
        class: 'select calc-in',
        onchange: (e) => {
          prefs = saveCalcPrefs({ accountCurrency: e.target.value });
          updateOut();
        },
      }, ['INR', 'USD'].map((c) => h('option', { value: c, text: c === 'INR' ? 'INR (₹)' : 'USD ($)', ...(c === prefs.accountCurrency ? { selected: true } : {}) })));

      const modeCtrl = activeProfile.market === 'crypto'
        ? h('select', { class: 'select calc-in', onchange: (e) => { prefs = saveCalcPrefs({ cryptoMode: e.target.value }); updateOut(); } }, [
          h('option', { value: 'futures', text: 'Futures (Lev)', ...(prefs.cryptoMode === 'futures' ? { selected: true } : {}) }),
          h('option', { value: 'spot', text: 'Spot (1x)', ...(prefs.cryptoMode === 'spot' ? { selected: true } : {}) }),
        ])
        : activeProfile.market === 'india_eq'
          ? h('select', { class: 'select calc-in', onchange: (e) => { prefs = saveCalcPrefs({ eqMode: e.target.value }); updateOut(); } }, [
            h('option', { value: 'intraday', text: 'MIS Intraday (5x)', ...(prefs.eqMode === 'intraday' ? { selected: true } : {}) }),
            h('option', { value: 'delivery', text: 'CNC Delivery (1x)', ...(prefs.eqMode === 'delivery' ? { selected: true } : {}) }),
          ])
          : null;

      const form = h('div', { class: 'calc-grid' }, [
        field('Market / Asset', profSel),
        field('Account Currency', currSel),
        field(`Capital (${curSym(prefs.accountCurrency)})`, numBox(prefs.accountBalance, (v) => { prefs = saveCalcPrefs({ accountBalance: v }); updateOut(); })),
        field('Risk % per Trade', numBox(prefs.riskPct, (v) => { prefs = saveCalcPrefs({ riskPct: v }); updateOut(); }, '0.25', '0.1'), 'Pro rule: 0.5%–1.5%'),
        field('Entry Price', numBox(st.entry, (v) => { st.entry = v; updateOut(); })),
        field('Stop Loss', numBox(st.sl, (v) => { st.sl = v; updateOut(); })),
        field('Target TP1', numBox(st.tp1, (v) => { st.tp1 = v; updateOut(); })),
        field('Leverage (x)', numBox(prefs.leverage, (v) => { prefs = saveCalcPrefs({ leverage: Math.max(1, v) }); updateOut(); }, '1', '1')),
        activeProfile.market === 'india_index'
          ? field('Lot Size (editable)', numBox(lotOverride || activeProfile.lotSize, (v) => { lotOverride = v; updateOut(); }, '1', '1'), 'Update if NSE revises lot')
          : field('USD/INR Rate', numBox(prefs.usdInr, (v) => { prefs = saveCalcPrefs({ usdInr: v }); updateOut(); }, '0.1', '1')),
        modeCtrl ? field('Mode', modeCtrl) : null,
      ]);

      put(body, [form, outWrap]);
      updateOut();
    }

    function renderLevTab() {
      const outWrap = h('div', { class: 'calc-out' });
      const updateLev = () => {
        const res = calcSafeLeverage({
          entry: st.entry,
          sl: st.sl,
          side: st.side,
          mmr: activeProfile.mmr || 0.004,
          bufferPct: prefs.bufferPct,
          userLev: prefs.leverage,
        });
        if (!res.valid) { put(outWrap, h('div', { class: 'calc-warn', text: res.reason })); return; }
        const maxDist = Math.max(res.slDistPct * 1.8, res.liqDistPct * 1.1, 1);
        const slBarPct = Math.min(100, (res.slDistPct / maxDist) * 100);
        const liqBarPct = Math.min(100, (res.liqDistPct / maxDist) * 100);
        put(outWrap, [
          h('div', { class: 'calc-kpis' }, [
            kpi('Safe Max Leverage', `≤ ${res.safeMaxLev}x`, `Buffer +${prefs.bufferPct}% past SL`, 'ok'),
            kpi('Recommended Lev', `${res.recommendedLev}x`, `Conservative (75% of max)`),
            kpi('Est. Liq Price (@ ' + res.userLev + 'x)', fmt.px(res.liqPrice), `${res.liqDistPct.toFixed(2)}% from Entry`, res.safety === 'SAFE' ? 'ok' : res.safety === 'TIGHT' ? 'warn' : 'bad'),
            kpi('SL vs Liq Status', res.safety, res.slHitBeforeLiq ? `Cushion +${res.cushionPct.toFixed(0)}% past SL` : 'LIQUIDATED BEFORE SL!', res.safety === 'SAFE' ? 'ok' : res.safety === 'TIGHT' ? 'warn' : 'bad'),
          ]),
          h('div', { class: 'calc-bar-wrap' },
            h('div', { class: 'muted', style: 'font-size:11px;margin-bottom:4px', text: `Distance from Entry: Stop Loss (${res.slDistPct.toFixed(2)}%) vs Liquidation (${res.liqDistPct.toFixed(2)}%)` }),
            h('div', { class: 'calc-dist-track' },
              h('div', { class: 'calc-dist-sl', style: `width:${slBarPct}%`, title: 'Stop Loss distance' }),
              h('div', { class: `calc-dist-liq ${res.safety.toLowerCase()}`, style: `left:${liqBarPct}%`, title: 'Liquidation price marker' }),
            ),
            h('div', { class: 'calc-dist-lbls' },
              h('span', { text: `Entry ${fmt.px(res.entry)}` }),
              h('span', { class: 'warn', text: `SL ${fmt.px(res.sl)}` }),
              h('span', { class: res.safety === 'SAFE' ? 'up' : 'down', text: `Liq ${fmt.px(res.liqPrice)}` }),
            ),
          ),
        ]);
      };

      const sideSel = h('select', { class: 'select calc-in', onchange: (e) => { st.side = e.target.value; updateLev(); } }, [
        h('option', { value: 'LONG', text: 'LONG (Buy)', ...(st.side === 'LONG' ? { selected: true } : {}) }),
        h('option', { value: 'SHORT', text: 'SHORT (Sell)', ...(st.side === 'SHORT' ? { selected: true } : {}) }),
      ]);
      const slider = h('input', {
        type: 'range', min: '1', max: '125', value: String(Math.min(125, Math.max(1, prefs.leverage))),
        class: 'calc-slider',
        oninput: (e) => { prefs = saveCalcPrefs({ leverage: Number(e.target.value) }); levTxt.textContent = `${prefs.leverage}x`; updateLev(); },
      });
      const levTxt = h('b', { text: `${prefs.leverage}x`, style: 'font-variant-numeric:tabular-nums' });

      put(body, [
        h('div', { class: 'calc-grid' }, [
          field('Direction', sideSel),
          field('Entry Price', numBox(st.entry, (v) => { st.entry = v; updateLev(); })),
          field('Stop Loss', numBox(st.sl, (v) => { st.sl = v; updateLev(); })),
          field('Safety Buffer %', numBox(prefs.bufferPct, (v) => { prefs = saveCalcPrefs({ bufferPct: Math.max(5, v) }); updateLev(); }, '5', '5'), 'Extra room past SL'),
          h('div', { class: 'calc-field', style: 'grid-column: span 2' },
            h('span', { class: 'calc-lbl' }, 'Test Leverage: ', levTxt),
            slider,
          ),
        ]),
        outWrap,
      ]);
      updateLev();
    }

    function renderChargesTab() {
      const outWrap = h('div', { class: 'calc-out' });
      const updateChg = () => {
        const res = calcChargesIndia({ qty: st.chargesQty, entry: st.entry, exit: st.chargesExit || st.tp1 || st.entry, segment: st.chargesSeg });
        const b = res.breakdown;
        put(outWrap, [
          h('div', { class: 'calc-kpis' }, [
            kpi('Gross P&L', fmtCur(res.grossPnl, 'INR', 2), `${st.chargesQty} qty`, res.grossPnl >= 0 ? 'ok' : 'bad'),
            kpi('Total Charges', fmtCur(res.total, 'INR', 2), 'Tax + Brokerage + GST', 'warn'),
            kpi('Net P&L', fmtCur(res.netPnl, 'INR', 2), 'After all deductions', res.netPnl >= 0 ? 'ok' : 'bad'),
            kpi('Breakeven Move', `+${res.breakevenPts.toFixed(2)} pts`, 'Min move to cover fees'),
          ]),
          h('div', { class: 'calc-mini-tbl' }, [
            ['Brokerage', b.brokerage], ['STT', b.stt], ['Exch Txn', b.exchTxn],
            ['GST (18%)', b.gst], ['Stamp Duty', b.stamp], ['SEBI Fees', b.sebi],
          ].map(([k, v]) => h('div', { class: 'calc-mini-row' }, h('span', { class: 'muted', text: k }), h('b', { text: fmtCur(v || 0, 'INR', 2) })))),
        ]);
      };

      const segSel = h('select', { class: 'select calc-in', onchange: (e) => { st.chargesSeg = e.target.value; updateChg(); } }, [
        ['fo_futures', 'F&O Futures'],
        ['fo_options', 'F&O Options (Premium)'],
        ['equity_intraday', 'Equity Intraday (MIS)'],
        ['equity_delivery', 'Equity Delivery (CNC)'],
      ].map(([v, l]) => h('option', { value: v, text: l, ...(st.chargesSeg === v ? { selected: true } : {}) })));

      put(body, [
        h('div', { class: 'calc-grid' }, [
          field('Segment', segSel),
          field('Total Qty', numBox(st.chargesQty, (v) => { st.chargesQty = v; updateChg(); }, '1', '1')),
          field('Buy / Entry Price', numBox(st.entry, (v) => { st.entry = v; updateChg(); })),
          field('Sell / Exit Price', numBox(st.chargesExit || st.tp1 || st.entry, (v) => { st.chargesExit = v; updateChg(); })),
        ]),
        outWrap,
      ]);
      updateChg();
    }

    function renderKellyTab() {
      const outWrap = h('div', { class: 'calc-out' });
      const updateK = () => {
        const res = calcRRAndExpectancy({
          winRatePct: st.winRate,
          avgRR: st.avgRR,
          riskPct: prefs.riskPct,
          startBalance: prefs.accountBalance,
          tradesPerMonth: st.tradesPerMonth,
          months: st.months,
        });
        const c = prefs.accountCurrency;
        const rows = res.timeline.slice(0, 12).map((m) => h('div', { class: 'calc-mini-row' },
          h('span', { class: 'muted', text: `Month ${m.month}` }),
          h('b', { class: m.gainPct >= 0 ? 'up' : 'down', text: `${fmtCur(m.balance, c, 0)} (${m.gainPct >= 0 ? '+' : ''}${m.gainPct.toFixed(1)}%)` }),
        ));
        put(outWrap, [
          h('div', { class: 'calc-kpis' }, [
            kpi('Breakeven WR%', `${res.beWr.toFixed(1)}%`, `At 1:${st.avgRR.toFixed(2)} R:R`),
            kpi('Expectancy / Trade', `${res.expectancyR >= 0 ? '+' : ''}${res.expectancyR.toFixed(2)} R`, res.profitable ? 'Positive Edge!' : 'Negative Edge — Fix WR/RR', res.profitable ? 'ok' : 'bad'),
            kpi('Quarter / Half Kelly', `${res.kellyQuarter.toFixed(1)}% / ${res.kellyHalf.toFixed(1)}%`, `Full Kelly ${res.kellyFull.toFixed(1)}%`),
            kpi('Est. Monthly Growth', `${res.monthlyEstPct >= 0 ? '+' : ''}${res.monthlyEstPct.toFixed(1)}%`, `${st.tradesPerMonth} trades @ ${prefs.riskPct}%`, res.monthlyEstPct >= 0 ? 'ok' : 'bad'),
          ]),
          h('div', { class: 'calc-mini-tbl' }, rows),
        ]);
      };

      put(body, [
        h('div', { class: 'calc-grid' }, [
          field('Win Rate (%)', numBox(st.winRate, (v) => { st.winRate = v; updateK(); }, '1', '1')),
          field('Avg R:R (Reward)', numBox(st.avgRR, (v) => { st.avgRR = v; updateK(); }, '0.1', '0.1')),
          field('Risk % / Trade', numBox(prefs.riskPct, (v) => { prefs = saveCalcPrefs({ riskPct: v }); updateK(); }, '0.25', '0.1')),
          field('Trades / Month', numBox(st.tradesPerMonth, (v) => { st.tradesPerMonth = v; updateK(); }, '1', '1')),
          field('Months', numBox(st.months, (v) => { st.months = v; updateK(); }, '1', '1')),
          field(`Capital (${curSym(prefs.accountCurrency)})`, numBox(prefs.accountBalance, (v) => { prefs = saveCalcPrefs({ accountBalance: v }); updateK(); })),
        ]),
        outWrap,
      ]);
      updateK();
    }

    function renderDcaTab() {
      const outWrap = h('div', { class: 'calc-out' });
      const updateD = () => {
        const res = calcAverageEntry(st.legs);
        const c = activeProfile.quote === 'INR' ? 'INR' : 'USD';
        put(outWrap, [
          h('div', { class: 'calc-kpis' }, [
            kpi('Weighted Avg Entry', fmt.px(res.avgPrice), 'Blended breakeven', 'ok'),
            kpi('Total Quantity', String(Number(res.totalQty.toFixed(4))), 'Sum of filled legs'),
            kpi('Total Capital Used', fmtCur(res.totalCost, c, 2), activeProfile.quote),
          ]),
        ]);
      };

      const rows = st.legs.map((leg, idx) => h('div', { class: 'calc-grid', style: 'grid-template-columns:repeat(3, minmax(0, 1fr))' }, [
        field(`Leg ${idx + 1} Qty`, numBox(leg.qty, (v) => { st.legs[idx].qty = v; updateD(); })),
        field(`Leg ${idx + 1} Price`, numBox(leg.price, (v) => { st.legs[idx].price = v; updateD(); })),
        idx === st.legs.length - 1
          ? h('div', { class: 'calc-field', style: 'justify-content:flex-end' },
            h('button', { class: 'btn sm', text: '+ Add Leg', onclick: () => { st.legs.push({ qty: 0, price: 0 }); render(); } }),
          )
          : h('div', {}),
      ]));
      put(body, [...rows, outWrap]);
      updateD();
    }

    function render() {
      renderTabs();
      if (tab === 'size') renderSizeTab();
      else if (tab === 'lev') renderLevTab();
      else if (tab === 'charges') renderChargesTab();
      else if (tab === 'kelly') renderKellyTab();
      else renderDcaTab();
    }

    const onSym = () => { seedFromChart(false); };
    app.on?.('symbol', onSym);
    render();
    return {
      show() { seedFromChart(false); render(); },
      destroy() { app.off?.('symbol', onSym); delete app._calcApplyPrefill; },
    };
  },
};
