// Panel registry: metadata here, code loaded lazily on first open.
import { ICON } from '../ui.js';
const P = (id, title, area, icon, load, extra = {}) => ({ id, title, area, icon, load, ...extra });
const LINK_BROKER_ICON = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 10.5l3-3"/><path d="M6.2 12.8l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l2.2-2.2a2.6 2.6 0 0 1 3.7 0"/><path d="M11.8 5.2l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-2.2 2.2a2.6 2.6 0 0 1-3.7 0"/></svg>';
export const PANELS = [
  P('watchlist', 'Watchlist, details and news', 'right', ICON.watchlist, () => import('./watchlist.js?v=58')),
  P('alerts', 'Alerts', 'right', ICON.alert, () => import('./alerts.js?v=47')),
  P('objects', 'Object tree and data window', 'right', ICON.objects, () => import('./objects.js')),
  P('ai', 'Chart assistant', 'right', ICON.ai, () => import('./ai.js?v=62')),
  P('brokers', 'Link broker account', 'right', LINK_BROKER_ICON, () => import('./brokers.js?v=51')),
  P('details', 'Symbol details', 'right', ICON.details, () => import('./details.js?v=55')),
  P('depth', 'Market depth', 'right', ICON.depth, () => import('./depth.js')),
  P('trade', 'Order panel (paper)', 'right', ICON.trade, () => import('./trade.js')),
  P('calendar', 'Economic calendar', 'right', ICON.calendar, () => import('./calendar.js')),
  P('news', 'News', 'right', ICON.news, () => import('./news.js?v=61')),
  P('screener', 'Screener', 'bottom', ICON.search, () => import('./screener.js')),
  P('builder', 'Strategy builder', 'bottom', ICON.indicators, () => import('./builder.js')),
  P('tester', 'Strategy tester', 'bottom', ICON.indicators, () => import('./tester.js')),
  P('paper', 'Paper trading', 'bottom', ICON.paper, () => import('./paper.js?v=58')),
  P('autodemo', 'AI Demo ($100K FX)', 'bottom', ICON.ai, () => import('../../autodemo/demoPanel.js?v=59')),
  P('mt5live', 'MT5 Live Accounts', 'bottom', ICON.trade, () => import('./mt5Live.js?v=58')),
  P('broker', 'Broker account', 'bottom', ICON.trade, () => import('./broker.js?v=53')),
  P('options', 'Options', 'bottom', ICON.candles, () => import('./options.js')),
  P('heatmap', 'Heatmap', 'bottom', ICON.layout, () => import('./heatmap.js?v=56')),
  P('calc', 'Risk & Size Calc', 'bottom', ICON.calc, () => import('./calculator.js')),
  P('script', 'Script editor', 'bottom', ICON.console, () => import('./script.js?v=58')),
  P('journal', 'Journal', 'bottom', ICON.paper, () => import('./journal.js?v=57')),
  P('portfolio', 'Portfolio', 'bottom', ICON.paper, () => import('./portfolio.js?v=58')),
  P('console', 'Logs', 'bottom', ICON.console, () => import('./console.js')),
];
