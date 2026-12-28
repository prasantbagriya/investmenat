// Left drawing toolbar + floating Favorites bar (TradingView layout). Called from App.renderLeft / App.renderFavBar.
// Order below the tool groups follows TradingView: Measure, Zoom In, (Zoom Out while zoomed), Magnet (weak / strong),
// Stay in drawing mode, Lock all drawings, Hide (drawings / indicators / positions and orders / all), Sync drawings, Remove.
// Magnet, stay, lock and hide apply to every chart in the layout; magnet / stay / lock are remembered in prefs.drawModes.
import { ICON, menu } from './ui.js';
import { TOOL_GROUPS, TOOLS } from '../drawings/tools.js';
import { TOOL_ICON, TOOLBAR_ICON, toolIcon } from '../drawings/icons.js';
import { esc, clamp } from '../core/util.js';

const CURSORS = ['cursor', 'cross', 'dot', 'eraser'];
const DEF_FAVS = ['trend', 'hline', 'fibret', 'rect', 'long', 'text'];

export function drawModes(app) {
  const m = app.prefs.drawModes || (app.prefs.drawModes = {});
  return Object.assign(m, { magnet: !!m.magnet, magnetMode: m.magnetMode === 'strong' ? 'strong' : 'weak', stay: !!m.stay, lockAll: !!m.lockAll, removeLocked: !!m.removeLocked });
}
const hideState = app => app._hide || (app._hide = { drawings: false, indicators: false, trading: false, mode: 'drawings' });

/** push the layout-wide modes onto every chart cell (new cells pick them up on the next render) */
export function applyDrawModes(app) {
  const m = drawModes(app), h = hideState(app);
  for (const c of app.cells || []) {
    const dm = c.drawings, ch = c.chart;
    dm.magnet = m.magnet; dm.magnetStrong = m.magnet && m.magnetMode === 'strong'; dm.stay = m.stay; dm.locked = m.lockAll;
    if (ch.hiddenDrawings !== h.drawings || ch.hiddenIndicators !== h.indicators || ch.hiddenTrading !== h.trading) {
      ch.hiddenDrawings = h.drawings; ch.hiddenIndicators = h.indicators; ch.hiddenTrading = h.trading;
      if (h.drawings && dm.sel) dm.deselect();
      ch.invalidate();
    }
  }
}

export function renderLeftBar(app) {
  const el = document.getElementById('leftbar'); if (!el) return;
  applyDrawModes(app);
  const cell = app.activeCell, dm = cell?.drawings, ch = cell?.chart;
  const cur = dm?.tool || 'cursor', last = app.prefs.lastTool || {}, m = drawModes(app), hs = hideState(app);
  let html = `<button class="lt lt-hidebar" data-x="hidebar" title="Hide drawing tools" aria-label="Hide drawing tools"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button><div class="lt-sep"></div>`;
  for (const g of TOOL_GROUPS) {
    if (g.id === 'cursor') {
      const ci = CURSORS.includes(cur) ? cur : (last.cursor || 'cross');
      html += `<button class="lt${CURSORS.includes(cur) ? ' on' : ''}" data-group="cursor" data-tool="${ci}" title="${esc(g.items.find(i => i.id === ci)?.name || 'Cursor')}">${ICON[ci]}<span class="more"></span></button>`;
      continue;
    }
    // like TradingView the group button shows the tool it will start: the active one, else the last one used
    const on = g.items.some(i => i.id === cur), toolId = on ? cur : (g.items.some(i => i.id === last[g.id]) ? last[g.id] : g.items[0].id);
    html += `<button class="lt${on ? ' on' : ''}" data-group="${esc(g.id)}" data-tool="${toolId}" title="${esc(TOOLS[toolId].name)}">${toolIcon(toolId, ICON[g.id])}<span class="more"></span></button>`;
  }
  const zoomed = !!ch?.zoomStack?.length, anyHidden = hs.drawings || hs.indicators || hs.trading;
  html += `<div class="lt-sep"></div><button class="lt${cur === 'datepricerange' ? ' on' : ''}" data-tool="datepricerange" title="Measure (Shift + click on chart)">${TOOLBAR_ICON.ruler}</button>
    <button class="lt${cur === 'zoomin' ? ' on' : ''}" data-x="zoomin" title="Zoom In (drag a range on the chart)">${TOOLBAR_ICON.zoomIn}</button>
    ${zoomed ? `<button class="lt" data-x="zoomout" title="Zoom Out">${TOOLBAR_ICON.zoomOut}</button>` : ''}
    <div class="lt-sep"></div>
    <button class="lt${m.magnet ? ' on' : ''}" data-x="magnet" data-flyout="magnet" title="${m.magnetMode === 'strong' ? 'Strong' : 'Weak'} magnet">${m.magnetMode === 'strong' ? TOOLBAR_ICON.magnetStrong : TOOLBAR_ICON.magnetWeak}<span class="more"></span></button>
    <button class="lt${m.stay ? ' on' : ''}" data-x="stay" title="Stay in drawing mode">${TOOLBAR_ICON.stay}</button>
    <button class="lt${m.lockAll ? ' on' : ''}" data-x="lock" title="${m.lockAll ? 'Unlock' : 'Lock'} all drawings">${m.lockAll ? TOOLBAR_ICON.lockAll : TOOLBAR_ICON.unlockAll}</button>
    <button class="lt${anyHidden ? ' on' : ''}" data-x="hide" data-flyout="hide" title="${anyHidden ? 'Show' : 'Hide'} ${hs.mode === 'all' ? 'all' : hs.mode === 'trading' ? 'positions and orders' : hs.mode}">${anyHidden ? TOOLBAR_ICON.eyeOffDraw : TOOLBAR_ICON.eyeDraw}<span class="more"></span></button>
    <button class="lt${app.ws?.sync.drawings ? ' on' : ''}" data-x="link" title="Sync drawings to all charts with the same symbol">${TOOLBAR_ICON.link}</button>
    <div class="lt-sep"></div><button class="lt" data-x="trash" data-flyout="trash" title="Remove objects">${TOOLBAR_ICON.trash}<span class="more"></span></button>
    <div style="flex:1"></div><button class="lt${app.prefs.favBar !== false ? ' on' : ''}" data-x="favs" title="${app.prefs.favBar !== false ? 'Hide' : 'Show'} favorite drawing tools toolbar">${ICON.star}</button>`;
  el.innerHTML = html;

  const favs = new Set(app.prefs.favTools || DEF_FAVS);
  const save = () => { app.savePrefs(); applyDrawModes(app); renderLeftBar(app); };
  const groupMenu = b => {
    const g = TOOL_GROUPS.find(x => x.id === b.dataset.group);
    menu(b, [{ head: g.name }, ...g.items.map(it => ({ label: it.name, icon: g.id === 'cursor' ? (ICON[it.id] ? it.id : undefined) : TOOL_ICON[it.id], key: it.key, on: cur === it.id,
      star: g.id === 'cursor' ? undefined : favs.has(it.id),
      onStar: () => { favs.has(it.id) ? favs.delete(it.id) : favs.add(it.id); app.prefs.favTools = [...favs]; app.savePrefs(); app.renderFavBar(); },
      action: () => { app.prefs.lastTool = { ...(app.prefs.lastTool || {}), [g.id]: it.id }; app.savePrefs(); app.setTool(it.id); } }))], { right: true });
  };
  const counts = () => ({ nd: dm ? dm.items.filter(d => m.removeLocked || !d.locked).length : 0, ni: ch ? ch.indicators.size : 0 });
  const removeDrawings = () => { app.history(cell); dm.removeAll(m.removeLocked); };
  const removeIndicators = () => { app.history(cell); for (const id of [...ch.indicators.keys()]) ch.removeIndicator(id); app.dirty(cell); };
  const toggleHide = k => {
    if (k === 'all') { const v = !(hs.drawings && hs.indicators && hs.trading); hs.drawings = hs.indicators = hs.trading = v; }
    else hs[k] = !hs[k];
    hs.mode = k; applyDrawModes(app); renderLeftBar(app);
  };
  const flyout = b => {
    const x = b.dataset.flyout;
    if (x === 'magnet') return menu(b, [
      { label: 'Weak magnet', icon: TOOLBAR_ICON.magnetWeak, on: m.magnet && m.magnetMode === 'weak', action: () => { m.magnet = !(m.magnet && m.magnetMode === 'weak'); m.magnetMode = 'weak'; save(); } },
      { label: 'Strong magnet', icon: TOOLBAR_ICON.magnetStrong, on: m.magnet && m.magnetMode === 'strong', action: () => { m.magnet = !(m.magnet && m.magnetMode === 'strong'); m.magnetMode = 'strong'; save(); } }], { right: true });
    if (x === 'hide') return menu(b, [
      { label: (hs.drawings ? 'Show' : 'Hide') + ' drawings', on: hs.drawings, action: () => toggleHide('drawings') },
      { label: (hs.indicators ? 'Show' : 'Hide') + ' indicators', on: hs.indicators, action: () => toggleHide('indicators') },
      { label: (hs.trading ? 'Show' : 'Hide') + ' positions and orders', on: hs.trading, action: () => toggleHide('trading') },
      { label: (hs.drawings && hs.indicators && hs.trading ? 'Show' : 'Hide') + ' all', on: hs.drawings && hs.indicators && hs.trading, action: () => toggleHide('all') }], { right: true });
    if (x === 'trash') {
      const { nd, ni } = counts(), pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
      return menu(b, [
        { label: `Remove ${pl(nd, 'drawing')}`, disabled: !nd, action: removeDrawings },
        { label: `Remove ${pl(ni, 'indicator')}`, disabled: !ni, action: removeIndicators },
        { label: `Remove ${pl(nd, 'drawing')} & ${pl(ni, 'indicator')}`, disabled: !nd && !ni, action: () => { app.history(cell); dm.removeAll(m.removeLocked); for (const id of [...ch.indicators.keys()]) ch.removeIndicator(id); app.dirty(cell); } },
        { sep: 1 },
        { label: 'Always remove locked drawings', on: m.removeLocked, action: () => { m.removeLocked = !m.removeLocked; save(); } }], { right: true });
    }
  };
  const isTouchOrMobile = () => window.matchMedia?.('(max-width: 760px), (hover: none)').matches;
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.group && e.target.closest('.more')) return groupMenu(b);
    if (b.dataset.flyout && e.target.closest('.more')) return flyout(b);
    // On mobile/touch, tapping an already-active tool group button opens its submenu right beside it (TradingView style)
    if (b.dataset.group && isTouchOrMobile() && b.classList.contains('on')) return groupMenu(b);
    if (b.dataset.tool) return app.setTool(b.dataset.tool);
    if (!dm) return;
    const x = b.dataset.x;
    if (x === 'hidebar') return app.toggleLeft?.(false);
    if (x === 'zoomin') return app.setTool(cur === 'zoomin' ? 'cursor' : 'zoomin');
    if (x === 'zoomout') { dm.zoomOut(); return renderLeftBar(app); }
    if (x === 'magnet') { m.magnet = !m.magnet; return save(); }
    if (x === 'stay') { m.stay = !m.stay; return save(); }
    if (x === 'lock') { m.lockAll = !m.lockAll; save(); app.emit('drawmodes'); const s = dm.selected(); if (s) app.drawBar?.(cell, s); return; }
    if (x === 'hide') return toggleHide(hs.mode || 'drawings');
    if (x === 'link') { app.ws.sync.drawings = !app.ws.sync.drawings; app.dirty(); return renderLeftBar(app); }
    if (x === 'favs') { app.prefs.favBar = app.prefs.favBar === false; app.savePrefs(); return renderLeftBar(app); }
    if (x === 'trash') { const { nd } = counts(); if (nd) removeDrawings(); return; }   // TradingView: the button itself removes the drawings
  };
  el.oncontextmenu = e => { const b = e.target.closest('[data-group], [data-flyout]'); if (b) { e.preventDefault(); b.dataset.group ? groupMenu(b) : flyout(b); } };
  // press and hold opens the flyout (the click that ends the hold must not also toggle the button)
  el.onpointerdown = e => { clearTimeout(el._holdT); el._held = false; const b = e.target.closest('[data-group], [data-flyout]'); if (b && !e.target.closest('.more')) el._holdT = setTimeout(() => { el._held = true; b.dataset.group ? groupMenu(b) : flyout(b); }, 450); };
  el.onpointerup = () => clearTimeout(el._holdT);
  if (!el._holdGuard) { el._holdGuard = true; el.addEventListener('click', e => { if (el._held) { el._held = false; e.stopImmediatePropagation(); } }, true); }
  renderFavBarEl(app);
}

/** floating "Favorites" drawing toolbar (TradingView): starred tools, draggable anywhere on screen, position + orientation + visibility in prefs */
export function renderFavBarEl(app) {
  const host = document.getElementById('app') || document.body;
  const mainEl = document.getElementById('main');
  if (!host) return;
  let bar = document.getElementById('favbar');
  const favs = (app.prefs.favTools || DEF_FAVS).filter(t => TOOLS[t]);
  if (app.prefs.favBar === false || !favs.length) { bar?.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'favbar'; host.append(bar); }
  else if (bar.parentElement !== host) host.append(bar);

  const isVert = app.prefs.favBarDir === 'v';
  bar.classList.toggle('vertical', isVert);
  const mr = mainEl?.getBoundingClientRect?.() || { left: 52, top: 44 };
  const rawPos = app.prefs.favBarPos;
  const pos = !rawPos
    ? { x: Math.round(mr.left + 12), y: Math.round(mr.top + 8) }
    : rawPos.v === 2
      ? { x: Number(rawPos.x) || 0, y: Number(rawPos.y) || 0 }
      : { x: Math.round(mr.left + (Number(rawPos.x) || 0)), y: Math.round(mr.top + (Number(rawPos.y) || 0)) };

  const place = (x, y) => {
    const W = window.innerWidth || document.documentElement.clientWidth || 0;
    const H = window.innerHeight || document.documentElement.clientHeight || 0;
    const bw = bar.offsetWidth || 0;
    const bh = bar.offsetHeight || 0;
    const nx = clamp(Math.round(x), 0, Math.max(0, W - bw));
    const ny = clamp(Math.round(y), 0, Math.max(0, H - bh));
    bar.style.left = nx + 'px';
    bar.style.top = ny + 'px';
    return { x: nx, y: ny };
  };
  const cur = app.activeCell?.drawings.tool;
  const gripChar = isVert ? '⋯' : '⋮⋮';
  bar.innerHTML = `<span class="fb-grip" title="Drag anywhere (double-click to rotate)">${gripChar}</span>` + favs.map(t => `<button class="fb-btn${cur === t ? ' on' : ''}" data-tool="${t}" title="${esc(TOOLS[t].name)}">${toolIcon(t)}</button>`).join('');
  place(pos.x, pos.y);

  bar.onclick = e => { const b = e.target.closest('[data-tool]'); if (b) app.setTool(cur === b.dataset.tool ? 'cursor' : b.dataset.tool); };
  const grip = bar.querySelector('.fb-grip');
  grip.ondblclick = e => {
    e.preventDefault();
    e.stopPropagation();
    app.prefs.favBarDir = isVert ? 'h' : 'v';
    const r = bar.getBoundingClientRect();
    app.prefs.favBarPos = { x: Math.round(r.left), y: Math.round(r.top), v: 2 };
    app.savePrefs();
    renderFavBarEl(app);
  };
  const startDrag = e => {
    if (e.button != null && e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target.closest('button')) return;
    e.preventDefault();
    const r = bar.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const pid = e.pointerId;
    const targetEl = e.currentTarget;
    bar.classList.add('dragging');
    try { targetEl.setPointerCapture?.(pid); } catch {}
    const mv = ev => {
      if (pid != null && ev.pointerId != null && ev.pointerId !== pid) return;
      place(ev.clientX - sx, ev.clientY - sy);
    };
    const stop = ev => {
      if (pid != null && ev?.pointerId != null && ev.pointerId !== pid) return;
      bar.classList.remove('dragging');
      try { targetEl.releasePointerCapture?.(pid); } catch {}
      removeEventListener('pointermove', mv);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
      const fr = bar.getBoundingClientRect();
      app.prefs.favBarPos = { x: Math.round(fr.left), y: Math.round(fr.top), v: 2 };
      app.savePrefs();
    };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  };
  grip.onpointerdown = startDrag;
  bar.onpointerdown = e => { if (e.target === bar) startDrag(e); };

  if (!app._favResizeBound) {
    app._favResizeBound = true;
    addEventListener('resize', () => {
      const b = document.getElementById('favbar');
      if (!b) return;
      const r = b.getBoundingClientRect();
      const W = window.innerWidth || document.documentElement.clientWidth || 0;
      const H = window.innerHeight || document.documentElement.clientHeight || 0;
      b.style.left = clamp(Math.round(r.left), 0, Math.max(0, W - b.offsetWidth)) + 'px';
      b.style.top = clamp(Math.round(r.top), 0, Math.max(0, H - b.offsetHeight)) + 'px';
    });
  }
}

/** hide / show drawings, indicators or positions on every chart (chart context menu, left toolbar) */
export function setHidden(app, k, v) { const h = hideState(app); h[k] = !!v; applyDrawModes(app); renderLeftBar(app); }
