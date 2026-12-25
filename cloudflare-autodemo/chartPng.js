// High-fidelity MWS Charts PNG renderer powered by @resvg/resvg-wasm + bundled Roboto TTF fonts.
// Produces crisp 1280x720 screenshots matching the live MWS Charts dark theme & demoChartOverlay.js UI.

import { Resvg, initWasm } from '@resvg/resvg-wasm';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm';
import fontRegular from './fonts/Roboto-Regular.ttf';
import fontMedium from './fonts/Roboto-Medium.ttf';
import { buildMwsChartSvg, formatFullTradePlanCaption, isShortTimeframe } from './chartSvg.js';

export { buildMwsChartSvg, formatFullTradePlanCaption, isShortTimeframe };

let _initPromise = null;

async function ensureResvgReady() {
  if (!_initPromise) {
    _initPromise = initWasm(resvgWasm);
  }
  await _initPromise;
}

export async function renderTradeChartPng(phase, trade = {}, bars = [], { istTime = '' } = {}) {
  await ensureResvgReady();
  const svg = buildMwsChartSvg(phase, trade, bars, { istTime });
  const resvg = new Resvg(svg, {
    background: '#0f0f0f',
    fitTo: { mode: 'width', value: 1280 },
    font: {
      fontBuffers: [new Uint8Array(fontRegular), new Uint8Array(fontMedium)],
      loadSystemFonts: false,
      defaultFontFamily: 'Roboto',
    },
  });
  const rendered = resvg.render();
  const png = rendered.asPng();
  resvg.free?.();
  return png;
}
