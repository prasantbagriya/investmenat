import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  TrendingUp, TrendingDown, Calendar, AlertTriangle, ChevronLeft, ChevronRight,
  Sparkles, Wallet, PiggyBank, ArrowUpRight, Coins
} from 'lucide-react';
import { 
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell
} from 'recharts';
import { Transaction, PendingPayment, SavingsGoal, BudgetLimit, Holding, Sip, Fd, CreditCardBill, EmiItem, PhysicalAsset } from '../types';
import { computeNetWorth } from '../utils/netWorth';
import { BrokerFunds } from '../hooks/useBrokerSync';

interface DashboardProps {
  transactions: Transaction[];
  pendingPayments: PendingPayment[];
  savingsGoals: SavingsGoal[];
  budgetLimits: BudgetLimit[];
  holdings: Holding[];
  sips: Sip[];
  fds: Fd[];
  ccBills?: CreditCardBill[];
  ccEmis?: EmiItem[];
  physicalAssets?: PhysicalAsset[];
  brokerFunds?: BrokerFunds | null;
  selectedMonth: string; // YYYY-MM
  onMonthChange: (month: string) => void;
  onNavigateToTab: (tab: string) => void;
  livePrices?: Record<string, { currentPrice: number; dayChange: number; name: string }>;
  userId?: string; // For user-scoped localStorage keys
}

export default function Dashboard({
  transactions,
  pendingPayments,
  savingsGoals,
  budgetLimits,
  holdings,
  sips,
  fds,
  ccBills = [],
  ccEmis = [],
  physicalAssets = [],
  brokerFunds = null,
  selectedMonth,
  onMonthChange,
  onNavigateToTab,
  livePrices = {},
  userId = 'default'
}: DashboardProps) {
  const lsPrefix = `dashboard_${userId}`;
  const [manualSavings, setManualSavings] = useState(() => Number(localStorage.getItem(`${lsPrefix}_manualSavings`) || 0));
  const [manualGold, setManualGold] = useState(() => Number(localStorage.getItem(`${lsPrefix}_manualGold`) || 0));
  const [manualProperty, setManualProperty] = useState(() => Number(localStorage.getItem(`${lsPrefix}_manualProperty`) || 0));
  const [manualCarLoan, setManualCarLoan] = useState(() => Number(localStorage.getItem(`${lsPrefix}_manualCarLoan`) || 0));
  const [manualHomeLoan, setManualHomeLoan] = useState(() => Number(localStorage.getItem(`${lsPrefix}_manualHomeLoan`) || 0));
  const [showPreferences, setShowPreferences] = useState(false);

  const saveAndSetSavings = (val: number) => {
    setManualSavings(val);
    localStorage.setItem(`${lsPrefix}_manualSavings`, String(val));
  };
  const saveAndSetGold = (val: number) => {
    setManualGold(val);
    localStorage.setItem(`${lsPrefix}_manualGold`, String(val));
  };
  const saveAndSetProperty = (val: number) => {
    setManualProperty(val);
    localStorage.setItem(`${lsPrefix}_manualProperty`, String(val));
  };
  const saveAndSetCarLoan = (val: number) => {
    setManualCarLoan(val);
    localStorage.setItem(`${lsPrefix}_manualCarLoan`, String(val));
  };
  const saveAndSetHomeLoan = (val: number) => {
    setManualHomeLoan(val);
    localStorage.setItem(`${lsPrefix}_manualHomeLoan`, String(val));
  };

  const monthLabel = useMemo(() => {
    const [year, month] = selectedMonth.split('-');
    const date = new Date(parseInt(year), parseInt(month) - 1, 1);
    return date.toLocaleDateString('default', { month: 'long', year: 'numeric' });
  }, [selectedMonth]);

  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);

  const monthlyTransactions = useMemo(() => {
    return transactions.filter(t => t.date.substring(0, 7) === selectedMonth);
  }, [transactions, selectedMonth]);

  const financialMonthlyStats = useMemo(() => {
    let income = 0;
    let expenses = 0;
    let autoBillsAmount = 0;
    
    monthlyTransactions.forEach(t => {
      if (t.type === 'income') {
        income += t.amount;
      } else if (t.type === 'expense') {
        expenses += t.amount;
        if (t.notes?.startsWith('Auto-paid bill:')) {
          autoBillsAmount += t.amount;
        }
      }
    });
    
    const generalExpenses = expenses - autoBillsAmount;
    const rate = income > 0 ? ((income - expenses) / income) * 100 : 0;
    
    return {
      income,
      expenses,
      autoBillsAmount,
      generalExpenses,
      savingsRate: Math.max(0, parseFloat(rate.toFixed(1)))
    };
  }, [monthlyTransactions]);

  const horizontalSpendingData = useMemo(() => {
    const categories: Record<string, number> = {};
    monthlyTransactions.forEach(t => {
      if (t.type === 'expense') {
        categories[t.category] = (categories[t.category] || 0) + t.amount;
      }
    });
    return Object.entries(categories)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [monthlyTransactions]);

  const holdingsValuation = useMemo(() => {
    let invested = 0;
    let current = 0;
    let costKnownInvested = 0;
    let costKnownCurrent = 0;

    holdings.forEach(h => {
      const priceKey = h.type === 'stock' ? `stock_${h.symbol}` : h.type === 'crypto' ? `crypto_${h.name || h.symbol}` : `mf_${h.schemeCode}`;
      const liveData = livePrices[priceKey];

      const currentPrice = liveData?.currentPrice || h.buyPrice;
      const val = currentPrice * h.quantity;
      current += val;

      if (h.buyPrice > 0) {
        const buyVal = h.buyPrice * h.quantity;
        invested += buyVal;
        costKnownInvested += buyVal;
        costKnownCurrent += val;
      }
    });

    const pnl = costKnownCurrent - costKnownInvested;
    const pnlPercent = costKnownInvested > 0 ? (pnl / costKnownInvested) * 100 : 0;

    return {
      invested,
      current,
      pnl,
      pnlPercent,
      brokerCash: Number(brokerFunds?.totalAvailable) || 0,
      brokerBreakdown: brokerFunds
        ? ([
            ['Upstox', brokerFunds.upstox?.available || 0],
            ['FYERS', brokerFunds.fyers?.available || 0],
            ['Groww', brokerFunds.groww?.available || 0],
            ['Dhan', brokerFunds.dhan?.available || 0],
            ['Angel', brokerFunds.angel?.available || 0],
            ['Kite', brokerFunds.zerodha?.available || 0],
            ['Kotak', brokerFunds.kotak?.available || 0],
          ] as Array<[string, number]>).filter(([, v]) => v > 0)
        : [],
    };
  }, [holdings, livePrices, brokerFunds]);

  const fdsValuation = useMemo(() => {
    return fds.reduce((sum, f) => sum + f.principal, 0);
  }, [fds]);

  const lifetimeLedgerCash = useMemo(() => {
    return transactions.reduce((acc, t) => {
      if (t.type === 'transfer') return acc;
      return (t.type === 'income' || t.type === 'refund') ? acc + t.amount : acc - t.amount;
    }, 0);
  }, [transactions]);

  const netWorthSummary = useMemo(() => {
    const res = computeNetWorth({
      holdings,
      livePrices,
      fds,
      physicalAssets,
      brokerFunds,
      pendingPayments,
      ccBills,
      ccEmis,
      ledgerCash: lifetimeLedgerCash,
      manualSavings,
      manualGold,
      manualProperty,
      manualCarLoan,
      manualHomeLoan,
    });
    return {
      assets: res.totalAssets,
      liabilities: res.totalLiabilities,
      netWorth: res.netWorth,
    };
  }, [holdings, livePrices, fds, brokerFunds, pendingPayments, manualSavings, manualGold, manualProperty, manualCarLoan, manualHomeLoan, lifetimeLedgerCash, ccBills, ccEmis, physicalAssets]);

  const activeSipsCount = sips.length;
  const pendingCollectionsCount = pendingPayments.filter(p => !p.completed && p.type === 'owed').length;
  
  const overdueCount = pendingPayments.filter(p => !p.completed && p.dueDate < todayStr).length;
  const unpaidCcBillsCount = ccBills.filter(b => !b.isPaid && b.dueDate >= todayStr).length;
  const overdueCcBillsCount = ccBills.filter(b => !b.isPaid && b.dueDate < todayStr).length;

  const activeEmis = ccEmis.filter(e => e.paidMonths < e.totalMonths);
  const totalMonthlyEmi = activeEmis.reduce((sum, e) => sum + e.emiAmount, 0);

  const recentTransactions = useMemo(() => {
    return [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      .slice(0, 5);
  }, [transactions]);

  const navigateMonth = (direction: 'prev' | 'next') => {
    const [year, month] = selectedMonth.split('-');
    let parsedYear = parseInt(year);
    let parsedMonth = parseInt(month);

    if (direction === 'prev') {
      parsedMonth -= 1;
      if (parsedMonth < 1) {
        parsedMonth = 12;
        parsedYear -= 1;
      }
    } else {
      parsedMonth += 1;
      if (parsedMonth > 12) {
        parsedMonth = 1;
        parsedYear += 1;
      }
    }

    onMonthChange(`${parsedYear}-${String(parsedMonth).padStart(2, '0')}`);
  };

  return (
    <div className="space-y-4" id="dashboard-tab">
      
      {/* Month Navigator Header */}
      <div className="flex flex-row justify-between items-center gap-3 bg-white p-3 rounded-xl border border-slate-200/80 shadow-2xs">
        <div>
          <h2 className="text-base font-semibold text-slate-900 tracking-tight">Overview</h2>
          <p className="text-xs text-slate-500">{monthLabel}</p>
        </div>
        
        <div className="flex items-center gap-1.5">
          <button 
            onClick={() => navigateMonth('prev')}
            className="p-1.5 text-slate-900 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Previous Month"
            title="Previous Month"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-xs font-medium font-mono tabular-nums text-slate-900 px-1.5 py-0.5 bg-slate-50 border border-slate-200/60 rounded-md">{selectedMonth}</span>
          <button 
            onClick={() => navigateMonth('next')}
            className="p-1.5 text-slate-900 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            aria-label="Next Month"
            title="Next Month"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Overdue alert banner */}
      {(overdueCount > 0 || overdueCcBillsCount > 0) && (
        <div className="bg-rose-50 border border-rose-200 text-rose-950 p-3 rounded-xl flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="text-rose-600 shrink-0" size={16} />
            <div>
              <span className="font-semibold text-rose-900">Overdue:</span> <span className="font-semibold underline tabular-nums">{overdueCount + overdueCcBillsCount} items</span> due.
            </div>
          </div>
          <button 
            onClick={() => onNavigateToTab(overdueCcBillsCount > 0 ? 'credit-cards' : 'pending')}
            className="text-xs font-medium bg-rose-900 hover:bg-rose-800 text-white px-3 py-1.5 rounded-xl transition-colors cursor-pointer shrink-0"
          >
            Settle now
          </button>
        </div>
      )}

      {/* Net Worth & Portfolio Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        
        {/* Net Worth Card (Assets - Liabilities) */}
        <div className="bg-white card-grid-br text-slate-900 rounded-xl p-5 border border-slate-200 flex flex-col justify-between space-y-4">
          <div>
            <span className="text-xs font-medium text-slate-500">Total Net Worth</span>
            <p className="text-3xl font-semibold tracking-tight text-slate-900 mt-1 font-mono tabular-nums">
              ₹{netWorthSummary.netWorth.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
            <div>
              <span className="text-slate-500 font-normal">Assets</span>
              <p className="font-medium text-slate-900 font-mono tabular-nums mt-0.5">
                ₹{netWorthSummary.assets.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </p>
            </div>
            <div>
              <span className="text-slate-500 font-normal">Liabilities</span>
              <p className="font-medium text-slate-900 font-mono tabular-nums mt-0.5">
                ₹{netWorthSummary.liabilities.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </p>
            </div>
          </div>

          <div className="pt-1">
            <button
              onClick={() => setShowPreferences(!showPreferences)}
              className="text-xs text-slate-500 hover:text-slate-900 font-medium transition-colors cursor-pointer"
            >
              {showPreferences ? 'Hide Manual' : 'Manual Balances →'}
            </button>
          </div>
        </div>

        {/* Portfolio Summary Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <span className="text-xs font-medium text-slate-500">Liquid Portfolio Value</span>
            <p className="text-2xl font-semibold text-slate-900 mt-1 font-mono tabular-nums">
              ₹{holdingsValuation.current.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs">
              <span className="text-slate-500">Invested: <strong className="text-slate-900 font-medium tabular-nums">₹{holdingsValuation.invested.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong></span>
              <span className="text-slate-300">•</span>
              <span className="text-slate-500">Broker Cash: <strong className="text-slate-900 font-medium tabular-nums">₹{holdingsValuation.brokerCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong></span>
            </div>
            {holdingsValuation.brokerBreakdown.length > 0 && (
              <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-1 text-[11px] text-slate-500 tabular-nums">
                {holdingsValuation.brokerBreakdown.map(([name, amt]) => (
                  <span key={name}>{name}: ₹{amt.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                ))}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-500">Absolute P&L</span>
              <p className={`font-semibold font-mono tabular-nums mt-0.5 ${holdingsValuation.pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {holdingsValuation.pnl >= 0 ? '+' : ''}₹{holdingsValuation.pnl.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </p>
            </div>
            <div className="text-right">
              <span className="text-slate-500">Yield</span>
              <p className={`font-semibold font-mono tabular-nums mt-0.5 ${holdingsValuation.pnl >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {holdingsValuation.pnl >= 0 ? '+' : ''}{holdingsValuation.pnlPercent.toFixed(2)}%
              </p>
            </div>
          </div>

          <button
            onClick={() => onNavigateToTab('portfolio')}
            className="w-full flex items-center justify-center gap-1.5 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 rounded-xl text-xs font-medium transition-colors cursor-pointer"
          >
            <span>View Holdings</span>
            <ArrowUpRight size={13} />
          </button>
        </div>

        {/* Monthly Cash Flow Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <span className="text-xs font-medium text-slate-500">Cash Flow</span>
            
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                <span className="text-xs text-slate-500 font-medium">Income</span>
                <p className="text-base font-semibold text-emerald-700 font-mono tabular-nums">₹{financialMonthlyStats.income.toLocaleString()}</p>
              </div>
              <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                <span className="text-xs text-slate-500 font-medium">Expenses</span>
                <p className="text-base font-semibold text-slate-950 font-mono tabular-nums">₹{financialMonthlyStats.expenses.toLocaleString()}</p>
              </div>
            </div>

            <div className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between items-center text-slate-500">
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Recurring bills
                </span>
                <span className="font-mono tabular-nums text-slate-950 font-medium">₹{financialMonthlyStats.autoBillsAmount.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between items-center text-slate-500 border-t border-slate-100 pt-1.5">
                <span className="flex items-center gap-1.5 text-slate-500">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" /> Other expenses
                </span>
                <span className="font-mono tabular-nums text-slate-950 font-medium">₹{financialMonthlyStats.generalExpenses.toLocaleString('en-IN')}</span>
              </div>
            </div>

          </div>

          <div className="pt-2 border-t border-slate-100">
            <div className="flex justify-between items-center text-xs font-medium text-slate-500 mb-1.5">
              <span>Savings Rate</span>
              <span className="text-slate-900 font-mono tabular-nums font-semibold">{financialMonthlyStats.savingsRate}%</span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div 
                className="h-full bg-slate-900 rounded-full transition-all"
                style={{ width: `${Math.min(financialMonthlyStats.savingsRate, 100)}%` }}
              />
            </div>
          </div>
        </div>

      </div>

      {/* Expandable Manual Assets Declarations */}
      <AnimatePresence>
        {showPreferences && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-5 gap-3 text-xs"
          >
            <div className="col-span-1 md:col-span-5 border-b border-slate-200 pb-2 flex justify-between items-end">
              <div>
                <h4 className="font-bold text-slate-900">Declare Physical Assets & Loans</h4>
                <p className="text-xs text-slate-900 mt-0.5">Ledger Cash (₹{lifetimeLedgerCash.toLocaleString()}) is automatically tracked in Net Worth.</p>
              </div>
            </div>
            
            <div>
              <label className="block text-slate-900 font-medium text-xs mb-1">External Savings (₹)</label>
              <input 
                type="number" 
                value={manualSavings} 
                onChange={(e) => saveAndSetSavings(parseFloat(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 font-mono tabular-nums text-slate-950 focus:outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="block text-slate-900 font-medium text-xs mb-1">Gold Reserves (₹)</label>
              <input 
                type="number" 
                value={manualGold} 
                onChange={(e) => saveAndSetGold(parseFloat(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 font-mono tabular-nums text-slate-950 focus:outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="block text-slate-900 font-medium text-xs mb-1">Property (₹)</label>
              <input 
                type="number" 
                value={manualProperty} 
                onChange={(e) => saveAndSetProperty(parseFloat(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 font-mono tabular-nums text-slate-950 focus:outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="block text-slate-900 font-medium text-xs mb-1">Car Loan (₹)</label>
              <input 
                type="number" 
                value={manualCarLoan} 
                onChange={(e) => saveAndSetCarLoan(parseFloat(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 font-mono tabular-nums text-rose-600 focus:outline-none focus:border-slate-400"
              />
            </div>

            <div>
              <label className="block text-slate-900 font-medium text-xs mb-1">Home Loan (₹)</label>
              <input 
                type="number" 
                value={manualHomeLoan} 
                onChange={(e) => saveAndSetHomeLoan(parseFloat(e.target.value) || 0)}
                className="w-full bg-white border border-slate-200 rounded-lg p-2 font-mono tabular-nums text-rose-600 focus:outline-none focus:border-slate-400"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick stats bar */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 bg-white border border-slate-200/80 p-3 rounded-xl text-xs">
        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50/60 border border-slate-100">
          <div className="w-7 h-7 rounded-md bg-white border border-slate-200/80 flex items-center justify-center text-slate-900 shrink-0 shadow-2xs">
            <PiggyBank size={14} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] text-slate-500 font-normal">SIP Plans</span>
            <p className="font-semibold text-slate-900 tabular-nums truncate">{activeSipsCount} active</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50/60 border border-slate-100">
          <div className="w-7 h-7 rounded-md bg-white border border-slate-200/80 flex items-center justify-center text-slate-900 shrink-0 shadow-2xs">
            <Calendar size={14} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] text-slate-500 font-normal">Receivables</span>
            <p className="font-semibold text-slate-900 tabular-nums truncate">{pendingCollectionsCount} pending</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50/60 border border-slate-100 cursor-pointer hover:bg-slate-100/70 transition-colors" onClick={() => onNavigateToTab('credit-cards')}>
          <div className="w-7 h-7 rounded-md bg-white border border-slate-200/80 flex items-center justify-center text-slate-900 shrink-0 shadow-2xs">
            <Wallet size={14} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] text-slate-500 font-normal">CC Bills</span>
            <p className="font-semibold text-slate-900 tabular-nums truncate">{unpaidCcBillsCount} due</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 p-2 rounded-lg bg-slate-50/60 border border-slate-100 cursor-pointer hover:bg-slate-100/70 transition-colors" onClick={() => onNavigateToTab('credit-cards')}>
          <div className="w-7 h-7 rounded-md bg-white border border-slate-200/80 flex items-center justify-center text-rose-600 shrink-0 shadow-2xs">
            <TrendingDown size={14} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] text-slate-500 font-normal">Running EMIs</span>
            <p className="font-semibold text-slate-900 tabular-nums truncate">{activeEmis.length} plans</p>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 flex items-center gap-2.5 p-2 rounded-lg bg-slate-50/60 border border-slate-100 cursor-pointer hover:bg-slate-100/70 transition-colors" onClick={() => onNavigateToTab('assets')}>
          <div className="w-7 h-7 rounded-md bg-white border border-slate-200/80 flex items-center justify-center text-slate-900 shrink-0 shadow-2xs">
            <Coins size={14} />
          </div>
          <div className="min-w-0">
            <span className="text-[11px] text-slate-500 font-normal">Physical Assets</span>
            <p className="font-semibold text-slate-900 tabular-nums truncate">{physicalAssets.length} tracked</p>
          </div>
        </div>
      </div>

      {/* Spending chart by Category & Recent Transactions list */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        
        {/* Horizontally oriented Recharts Bar Chart */}
        <div className="lg:col-span-3 bg-white p-5 rounded-xl border border-slate-200 space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-sm text-slate-900">Spending by Category</h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">Current Month</span>
          </div>

          {horizontalSpendingData.length === 0 ? (
            <div className="h-64 bg-slate-50 rounded-lg flex flex-col items-center justify-center text-slate-500 border border-dashed border-slate-200">
              <span className="text-xs">No expenses in {monthLabel}.</span>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart 
                  layout="vertical" 
                  data={horizontalSpendingData.slice(0, 5)} 
                  margin={{ left: 10, right: 30, top: 10, bottom: 5 }}
                >
                  <YAxis type="category" dataKey="name" stroke="#6a6d78" fontSize={11} width={80} tickLine={false} />
                  <XAxis type="number" stroke="#6a6d78" fontSize={11} tickLine={false} />
                  <Tooltip 
                    cursor={{ fill: '#f0f3fa' }}
                    contentStyle={{ fontSize: '11px', borderRadius: '6px', border: '1px solid #e0e3eb', boxShadow: 'none', color: '#131722' }}
                    formatter={(val: number) => [`₹${val.toLocaleString()}`, 'Spent']}
                  />
                  <Bar dataKey="value" fill="#131722" radius={[0, 4, 4, 0]}>
                    {horizontalSpendingData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={index === 0 ? '#131722' : index === 1 ? '#434651' : '#6a6d78'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Recent Transactions List on Right */}
        <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-slate-200 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex justify-between items-center mb-3">
              <h3 className="font-semibold text-sm text-slate-900">Recent Transactions</h3>
              <button 
                onClick={() => onNavigateToTab('transactions')}
                className="text-xs font-medium text-slate-900 hover:text-slate-900 border border-slate-200 hover:border-slate-300 rounded-xl py-1 px-2.5 transition-colors cursor-pointer"
              >
                View Ledger
              </button>
            </div>

            {recentTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No transactions yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {recentTransactions.map((t) => (
                  <div key={t.id} className="py-2.5 flex justify-between items-center first:pt-0 last:pb-0">
                    <div>
                      <p className="font-medium text-slate-950 leading-snug">{t.category}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">{t.date} {t.notes && `• ${t.notes}`}</p>
                    </div>
                    <span className={`font-semibold font-mono tabular-nums text-xs ${(t.type === 'income' || t.type === 'refund') ? 'text-emerald-600' : 'text-slate-950'}`}>
                      {t.type === 'transfer' ? '' : (t.type === 'income' || t.type === 'refund') ? '+' : '-'}₹{t.amount.toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-2 flex items-center justify-between text-xs text-slate-500">
            <span>Reconciled Ledger</span>
            <span className="font-mono tabular-nums text-[11px]">Audit Safe</span>
          </div>
        </div>

      </div>

    </div>
  );
}