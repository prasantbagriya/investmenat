import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, BarChart3, X } from 'lucide-react';
import FundamentalsWidget from './charts/FundamentalsWidget';
import { syncAllBrokerVaultsToLocal } from '../utils/brokerVaultSync';

const QUICK_FA_SYMBOLS = [
  { label: 'Reliance', key: 'NSE_EQ|INE002A01018' },
  { label: 'TCS', key: 'NSE_EQ|INE467B01029' },
  { label: 'Infosys', key: 'NSE_EQ|INE009A01021' },
  { label: 'HDFC Bank', key: 'NSE_EQ|INE040A01034' },
  { label: 'ICICI Bank', key: 'NSE_EQ|INE090A01021' },
  { label: 'SBI', key: 'NSE_EQ|INE062A01020' },
  { label: 'Wipro', key: 'NSE_EQ|INE075A01022' },
];

export default function StockTerminal() {
  const navigate = useNavigate();
  const [showFundamentals, setShowFundamentals] = useState(false);
  const [faSymbol, setFaSymbol] = useState('NSE_EQ|INE002A01018');

  useEffect(() => {
    const syncVaultAndNotify = async () => {
      const res = await syncAllBrokerVaultsToLocal();
      const iframes = document.querySelectorAll('iframe[src*="/mws-charts/"]');
      iframes.forEach((f) => {
        try {
          (f as HTMLIFrameElement).contentWindow?.postMessage(
            { type: 'INVESTMANT_BROKER_VAULT_SYNCED', ok: res.ok, meta: res.meta, restored: res.restored },
            window.location.origin,
          );
        } catch {}
      });
    };
    syncVaultAndNotify();

    const onMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.data?.type === 'INVESTMANT_OPEN_BROKERS') {
        const b = String(ev.data?.broker || '').trim().toLowerCase();
        const valid = ['upstox', 'groww', 'angel', 'dhan', 'zerodha', 'binance'];
        navigate(valid.includes(b) ? `/brokers?tab=${b}` : '/brokers');
      } else if (ev.data?.type === 'INVESTMANT_SYNC_BROKER_VAULT') {
        syncVaultAndNotify();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [navigate]);

  return (
    <div className="fixed inset-0 z-[100] w-full h-[100dvh] bg-[#0f0f0f] flex overflow-hidden">
      {/* Live MWS Charts Trading Terminal (same engine as Live Chart with Chart AI, Heatmap, Alerts, 6-Broker Accounts) */}
      <div className="flex-1 h-full min-w-0 relative bg-[#0f0f0f]">
        <iframe
          src="/mws-charts/index.html?v=56"
          title="Stock Terminal — Live Trading Charts"
          className="w-full h-full border-0 block"
          allow="fullscreen"
        />

        {/* Quiet corner controls: Back + toggle real audited Financials drawer */}
        <div className="fixed right-2 bottom-[104px] sm:bottom-4 sm:right-auto sm:left-2 z-[110] flex flex-col sm:flex-row items-center gap-1.5">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="p-2 bg-[#1a1a1a]/90 hover:bg-[#262626] text-slate-200 rounded-lg border border-white/10 transition-colors cursor-pointer"
            title="Back to Home"
          >
            <ArrowLeft size={15} />
          </button>
          <button
            type="button"
            onClick={() => setShowFundamentals((v) => !v)}
            className={`px-2.5 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              showFundamentals
                ? 'bg-slate-100 text-slate-900 border-white'
                : 'bg-[#1a1a1a]/90 hover:bg-[#262626] text-slate-200 border-white/10'
            }`}
            title="Toggle Audited Fundamentals Drawer"
          >
            <BarChart3 size={14} />
            <span className="hidden sm:inline">Financials</span>
          </button>
        </div>
      </div>

      {/* Optional Slide-Over Audited Financials Drawer */}
      {showFundamentals && (
        <aside className="fixed inset-0 sm:static sm:w-[460px] lg:w-[540px] h-full bg-white border-l border-slate-200 z-[120] flex flex-col overflow-hidden shrink-0">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-200 bg-white shrink-0">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {QUICK_FA_SYMBOLS.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setFaSymbol(s.key)}
                  className={`shrink-0 px-2 py-1 rounded-md text-[11px] font-medium cursor-pointer ${
                    faSymbol === s.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowFundamentals(false)}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer shrink-0"
              title="Close Financials"
            >
              <X size={16} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <FundamentalsWidget instrumentKey={faSymbol} />
          </div>
        </aside>
      )}
    </div>
  );
}
