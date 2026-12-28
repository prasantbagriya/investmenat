import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { Bell, X, CheckCircle, Calendar, AlertTriangle, Check, MessageCircle, CheckCheck } from 'lucide-react';
import { RecurringBill, PendingPayment, AppNotification } from '../../types';

interface NotificationCenterProps {
  isOpen: boolean;
  onClose: () => void;
  recurringBills: RecurringBill[];
  pendingPayments: PendingPayment[];
  appNotifications?: AppNotification[];
  onMarkNotificationRead?: (id: string) => Promise<void>;
  onMarkAllNotificationsRead?: () => Promise<void>;
  onPayBill: (bill: RecurringBill) => Promise<void>;
  onSkipBill: (bill: RecurringBill, newDate?: string) => Promise<void>;
  onPayPending: (payment: PendingPayment) => Promise<void>;
  onRejectPending: (payment: PendingPayment) => Promise<void>;
  onReschedulePending: (payment: PendingPayment, newDate: string) => Promise<void>;
}

function formatNotifTime(val: any): string {
  if (!val) return '';
  const d =
    typeof val?.toDate === 'function'
      ? val.toDate()
      : new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function NotificationCenter({
  isOpen,
  onClose,
  recurringBills,
  pendingPayments,
  appNotifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onPayBill,
  onSkipBill,
  onPayPending,
  onRejectPending,
  onReschedulePending
}: NotificationCenterProps) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'all' | 'dues' | 'whatsapp'>('all');
  const todayStr = useMemo(() => new Date().toISOString().split('T')[0], []);
  
  const dueBills = useMemo(() => {
    return recurringBills.filter(b => b.nextDueDate <= todayStr);
  }, [recurringBills, todayStr]);

  const duePayments = useMemo(() => {
    return pendingPayments.filter(p => !p.completed && p.dueDate <= todayStr);
  }, [pendingPayments, todayStr]);

  const unreadAppCount = useMemo(() => {
    return appNotifications.filter(n => !n.read).length;
  }, [appNotifications]);

  const [rescheduleData, setRescheduleData] = useState<{id: string, date: string} | null>(null);
  const [skipData, setSkipData] = useState<{id: string, date: string} | null>(null);

  const duesCount = dueBills.length + duePayments.length;
  const totalNotifications = duesCount + unreadAppCount;
  const showDues = filter === 'all' || filter === 'dues';
  const showApp = filter === 'all' || filter === 'whatsapp';
  const visibleEmpty =
    (!showDues || duesCount === 0) && (!showApp || appNotifications.length === 0);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50"
          />

          {/* Slide Over Panel */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 h-full w-full max-w-sm bg-slate-50 shadow-2xl z-50 flex flex-col border-l border-slate-200"
          >
            {/* Header */}
            <div className="bg-white border-b border-[#e0e3eb] shrink-0">
              <div className="flex items-center justify-between p-4 pb-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Bell size={18} className="text-[#131722]" />
                    {totalNotifications > 0 && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-[#f23645] rounded-full border border-white" />
                    )}
                  </div>
                  <h2 className="font-semibold text-[#131722] text-[15px]">Notifications</h2>
                </div>
                <div className="flex items-center gap-1">
                  {unreadAppCount > 0 && onMarkAllNotificationsRead && (
                    <button
                      onClick={() => onMarkAllNotificationsRead()}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#2962ff] hover:bg-[#2962ff]/10 rounded-lg cursor-pointer"
                    >
                      <CheckCheck size={13} />
                      <span>Mark read</span>
                    </button>
                  )}
                  <button
                    onClick={onClose}
                    className="p-1.5 text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa] rounded-lg transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>
              <div className="flex gap-1.5 px-4 pb-3">
                {(
                  [
                    { id: 'all', label: `All (${duesCount + unreadAppCount})` },
                    { id: 'dues', label: `Dues (${duesCount})` },
                    { id: 'whatsapp', label: `WhatsApp (${unreadAppCount})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilter(t.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                      filter === t.id
                        ? 'bg-[#131722] text-white'
                        : 'bg-[#f0f3fa] text-[#6a6d78] hover:text-[#131722]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Content List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
              {visibleEmpty ? (
                <div className="h-full flex flex-col items-center justify-center text-[#6a6d78] space-y-2">
                  <Bell size={34} />
                  <p className="text-[13px] font-medium">All caught up</p>
                </div>
              ) : (
                <>
                  {/* Unified WhatsApp & System Notifications */}
                  {showApp &&
                    appNotifications.map((n) => {
                      const barColor =
                        n.severity === 'error'
                          ? 'bg-[#f23645]'
                          : n.severity === 'success'
                          ? 'bg-[#089981]'
                          : n.severity === 'warning'
                          ? 'bg-[#f59e0b]'
                          : 'bg-[#2962ff]';
                      return (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.read && onMarkNotificationRead) {
                              await onMarkNotificationRead(n.id);
                            }
                            if (n.link) {
                              navigate(n.link.startsWith('/') ? n.link : `/${n.link}`);
                              onClose();
                            }
                          }}
                          className={`bg-white border rounded-xl p-3 relative overflow-hidden cursor-pointer transition-colors hover:border-[#2962ff]/40 ${
                            n.read ? 'border-[#e0e3eb] opacity-75' : 'border-[#2962ff]/30'
                          }`}
                        >
                          <div className={`absolute left-0 top-0 bottom-0 w-1 ${barColor}`} />
                          <div className="pl-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <MessageCircle size={13} className="text-[#2962ff] shrink-0" />
                                <h4 className="font-semibold text-[12px] text-[#131722] truncate">
                                  {n.title}
                                </h4>
                                {!n.read && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#2962ff] shrink-0" />
                                )}
                              </div>
                              <span className="text-[10px] text-[#6a6d78] tabular-nums shrink-0">
                                {formatNotifTime(n.createdAt)}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6a6d78] mt-1 leading-snug line-clamp-3">
                              {n.body}
                            </p>
                          </div>
                        </div>
                      );
                    })}

                  {/* Due Bills & Salaries */}
                  {showDues && dueBills.map(b => {
                    const isIncome = b.type === 'income';
                    return (
                      <div key={b.id} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm relative overflow-hidden">
                        <div className={`absolute left-0 top-0 bottom-0 w-1 ${isIncome ? 'bg-emerald-500' : 'bg-orange-500'}`} />
                        <div className="pl-1">
                          <h4 className="font-bold text-sm text-slate-950">
                            {isIncome ? 'Salary / Income Due' : 'Bill Due'}: {b.title}
                          </h4>
                          <p className="text-xs font-mono tabular-nums font-bold text-slate-900 mt-1">
                            Amount: <span className={isIncome ? 'text-emerald-600' : 'text-rose-600'}>
                              {isIncome ? '+' : '-'}₹{b.amount.toLocaleString()}
                            </span>
                          </p>
                          {skipData?.id === b.id ? (
                            <div className="mt-3 bg-slate-50 p-2 rounded-lg border border-slate-200 flex items-center gap-1">
                              <input 
                                type="date" 
                                min={todayStr}
                                value={skipData.date}
                                onChange={(e) => setSkipData({ id: b.id, date: e.target.value })}
                                className="flex-1 text-xs px-2 py-1.5 border border-slate-300 rounded-xl focus:outline-none"
                              />
                              <button 
                                onClick={() => {
                                  onSkipBill(b, skipData.date);
                                  setSkipData(null);
                                }}
                                className="bg-slate-900 text-white p-1.5 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                              >
                                <Check size={14} />
                              </button>
                              <button 
                                onClick={() => setSkipData(null)}
                                className="bg-slate-200 text-slate-900 p-1.5 rounded-xl hover:bg-slate-300 transition-colors cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <div className="mt-3 flex gap-2">
                              <button
                                onClick={() => onPayBill(b)}
                                className="flex-1 flex justify-center items-center gap-1 text-xs font-medium capitalize py-2 rounded-xl text-white bg-slate-900 hover:bg-slate-800 active:bg-slate-950 transition-colors cursor-pointer shadow-xs"
                              >
                                <CheckCircle size={14} /> {isIncome ? 'Received' : 'Paid'}
                              </button>
                              <button
                                onClick={() => setSkipData({ id: b.id, date: todayStr })}
                                className="flex-1 flex justify-center items-center gap-1 text-xs font-medium capitalize py-2 rounded-xl bg-slate-100 text-slate-900 hover:bg-slate-200 active:bg-slate-300 transition-colors cursor-pointer"
                              >
                                <Calendar size={14} /> Shift / Skip
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Due Pending Payments (Future One-off) */}
                  {showDues && duePayments.map(p => {
                    const isOwedToMe = p.type === 'owed';
                    const isRescheduling = rescheduleData?.id === p.id;
                    
                    return (
                      <div key={p.id} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm relative overflow-hidden">
                        <div className={`absolute left-0 top-0 bottom-0 w-1 ${isOwedToMe ? 'bg-slate-900' : 'bg-rose-500'}`} />
                        <div className="pl-1">
                          <h4 className="font-bold text-sm text-slate-950 flex items-center gap-1">
                            <AlertTriangle size={14} className={isOwedToMe ? 'text-indigo-500' : 'text-rose-500'} />
                            {isOwedToMe ? 'Pending Income Due' : 'Pending Payment Due'}
                          </h4>
                          <p className="text-xs font-semibold text-slate-900 mt-0.5">Person: {p.person}</p>
                          <p className="text-xs font-mono tabular-nums font-bold text-slate-900 mt-1">
                            Amount: <span className={isOwedToMe ? 'text-slate-900' : 'text-rose-600'}>
                              {isOwedToMe ? '+' : '-'}₹{p.amount.toLocaleString()}
                            </span>
                          </p>

                          {isRescheduling ? (
                            <div className="mt-3 bg-slate-50 p-2 rounded-lg border border-slate-200 flex items-center gap-1">
                              <input 
                                type="date" 
                                min={todayStr}
                                value={rescheduleData.date}
                                onChange={(e) => setRescheduleData({ id: p.id, date: e.target.value })}
                                className="flex-1 text-xs px-2 py-1.5 border border-slate-300 rounded-xl focus:outline-none"
                              />
                              <button 
                                onClick={() => {
                                  onReschedulePending(p, rescheduleData.date);
                                  setRescheduleData(null);
                                }}
                                className="bg-slate-900 text-white p-1.5 rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
                              >
                                <Check size={14} />
                              </button>
                              <button 
                                onClick={() => setRescheduleData(null)}
                                className="bg-slate-200 text-slate-900 p-2 rounded-xl hover:bg-slate-300 transition-colors cursor-pointer"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ) : (
                            <div className="mt-3 grid grid-cols-3 gap-1.5">
                              <button
                                onClick={() => onPayPending(p)}
                                className="flex justify-center items-center gap-1 text-xs font-medium capitalize py-2 rounded-xl text-white bg-slate-900 hover:bg-slate-800 active:bg-slate-950 transition-colors cursor-pointer shadow-xs"
                              >
                                <CheckCircle size={12} /> {isOwedToMe ? 'Got it' : 'Paid'}
                              </button>
                              <button
                                onClick={() => setRescheduleData({ id: p.id, date: todayStr })}
                                className="flex justify-center items-center gap-1 text-xs font-medium capitalize py-2 rounded-xl bg-slate-100 text-slate-900 hover:bg-slate-200 active:bg-slate-300 transition-colors cursor-pointer"
                              >
                                <Calendar size={12} /> Shift
                              </button>
                              <button
                                onClick={() => onRejectPending(p)}
                                className="flex justify-center items-center gap-1 text-xs font-medium capitalize py-2 rounded-xl border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <X size={12} /> Reject
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
