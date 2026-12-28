// Force TS Update
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import toast from 'react-hot-toast';
import {
  auth,
  db,
  signInWithGoogle,
  signInGuestAnonymously,
  logout as firebaseLogout,
  handleFirestoreError,
  OperationType,
  setAccessToken,
  getAccessToken,
  refreshGoogleTokenIfNeeded
} from './firebase';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  serverTimestamp,
  writeBatch,
  getDocs,
  Timestamp
} from 'firebase/firestore';
import { setDoc, updateDoc, deleteDoc } from './firebase-sync';
import { restoreFromCloud, initCloudSyncInterceptor, resetCloudSyncInterceptor } from './utils/cloudSync';
import { mergeWithFallback } from './utils/fallbackManager';
import { useFallbackSync } from './hooks/useFallbackSync';
import './services/demoCloudSync';
import { onAuthStateChanged, User } from 'firebase/auth';
import { motion, AnimatePresence } from 'motion/react';
import {
  LayoutDashboard, ArrowLeftRight, Clock, Target, Sliders, LogOut,
  Download, Coins, User as UserIcon, HelpCircle, TrendingUp, Bell, X,
  AlertTriangle, Landmark, Landmark as FdIcon, CalendarRange, Percent,
  Lock, ShieldCheck, RefreshCw, Key, FileSpreadsheet, Users, Settings, Compass, Briefcase, CheckCircle
} from 'lucide-react';

import {
  Holding, Sip, Fd, WatchlistItem, UserSettings, RealizedTrade, RecurringBill, BankAccount, CreditCardBill, EmiItem, PropFirmAccount, PropFirmPayout, PropFirmChallenge,
  Transaction, PendingPayment, SavingsGoal, BudgetLimit, ScheduledTask, AppNotification
} from './types';

const Dashboard = React.lazy(() => import('./components/Dashboard'));
const TransactionTracker = React.lazy(() => import('./components/TransactionTracker'));
const PendingPayments = React.lazy(() => import('./components/PendingPayments'));
const SavingsGoals = React.lazy(() => import('./components/SavingsGoals'));
const BudgetLimits = React.lazy(() => import('./components/BudgetLimits'));
const TasksSection = React.lazy(() => import('./components/TasksSection'));
const RecurringBills = React.lazy(() => import('./components/RecurringBills'));
const PortfolioTracker = React.lazy(() => import('./components/PortfolioTracker'));
const SipTracker = React.lazy(() => import('./components/SipTracker'));
const FdRdTracker = React.lazy(() => import('./components/FdRdTracker'));
const MarketView = React.lazy(() => import('./components/MarketView'));
const TaxCapitalGains = React.lazy(() => import('./components/TaxCapitalGains'));
const WealthForecaster = React.lazy(() => import('./components/WealthForecaster').then(m => ({ default: m.WealthForecaster })));
const GoogleSheetsSync = React.lazy(() => import('./components/GoogleSheetsSync'));
import { ErrorBoundary } from './components/ErrorBoundary';

const ContactsManager = React.lazy(() => import('./components/ContactsManager'));
const SettingsManager = React.lazy(() => import('./components/SettingsManager'));
const WhatsAppAutomation = React.lazy(() => import('./components/WhatsAppAutomation'));
const WorkspaceSuite = React.lazy(() => import('./components/WorkspaceSuite'));
const BrokerManager = React.lazy(() => import('./components/BrokerManager'));
import { proxyFetch } from './utils/proxyFetch';
const AnalyticsDashboard = React.lazy(() => import('./components/AnalyticsDashboard'));
const CreditCardsEMI = React.lazy(() => import('./components/CreditCardsEMI').then(m => ({ default: m.CreditCardsEMI })));
const BankProfiles = React.lazy(() => import('./components/BankProfiles'));
const PhysicalAssetsManager = React.lazy(() => import('./components/PhysicalAssetsManager'));
const StockTerminal = React.lazy(() => import('./components/StockTerminal'));
const ResearchTerminal = React.lazy(() => import('./components/ResearchTerminal'));
const LedgerPage = React.lazy(() => import('./components/Ledger/LedgerPage'));
const CryptoWalletView = React.lazy(() => import('./components/CryptoWalletView'));
const PanVerification = React.lazy(() => import('./components/QuickoWorkspace/PanVerification'));
const BankVerification = React.lazy(() => import('./components/QuickoWorkspace/BankVerification'));
const AadhaarVerification = React.lazy(() => import('./components/QuickoWorkspace/AadhaarVerification'));
const GstinSearch = React.lazy(() => import('./components/QuickoWorkspace/GstinSearch'));
const BrokerageParser = React.lazy(() => import('./components/QuickoWorkspace/BrokerageParser'));
const QuickoConnect = React.lazy(() => import('./components/QuickoWorkspace/QuickoConnect'));
const QuickoCallback = React.lazy(() => import('./components/QuickoWorkspace/QuickoCallback'));
import { exportFullLedgerToCSV } from './utils/csvExport';
import { useTaskReminder } from './utils/useTaskReminder';

const PropFirmDashboard = React.lazy(() => import('./components/propfirm/PropFirmDashboard.tsx'));
const PropFirmChallenges = React.lazy(() => import('./components/propfirm/PropFirmChallenges.tsx'));
const PropFirmAccounts = React.lazy(() => import('./components/propfirm/PropFirmAccounts.tsx'));
const PropFirmPayouts = React.lazy(() => import('./components/propfirm/PropFirmPayouts.tsx'));



import LoginScreen from './components/auth/LoginScreen';
import PinLockScreen from './components/auth/PinLockScreen';
import MigrationModal from './components/auth/MigrationModal';
import Header from './components/layout/Header';
import BottomNavigation from './components/layout/BottomNavigation';
import NotificationCenter from './components/layout/NotificationCenter';
import NavigationDrawer from './components/layout/NavigationDrawer';
import { useRecurringBills } from './hooks/useRecurringBills';
import { usePushNotifications } from './hooks/usePushNotifications';
import { whatsappApi } from './services/whatsappApi';
import { useSmsListener } from './hooks/useSmsListener';
import { useLivePrices } from './hooks/useLivePrices';
import { useSmsTracker } from './hooks/useSmsTracker';
import { useBrokerSync } from './hooks/useBrokerSync';
import { syncAllBrokerVaultsToLocal } from './utils/brokerVaultSync';
import { useBankAccounts } from './hooks/useBankAccounts';
import { usePhysicalAssets } from './hooks/usePhysicalAssets';
import { Capacitor } from '@capacitor/core';

// Website Pages
import WebsiteLayout from './website/WebsiteLayout';
import HomePage from './website/HomePage';
import AboutUs from './website/AboutUs';
import PrivacyPolicy from './website/PrivacyPolicy';
import TermsConditions from './website/TermsConditions';
import CookiesPolicy from './website/CookiesPolicy';
import ContactUs from './website/ContactUs';

async function hashPIN(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Background fallback sync worker
  useFallbackSync(user);

  // Business States
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [pendingPayments, setPendingPayments] = useState<PendingPayment[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [budgetLimits, setBudgetLimits] = useState<BudgetLimit[]>([]);

  // New InvestMant States
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [realizedTrades, setRealizedTrades] = useState<RealizedTrade[]>([]);
  const [sips, setSips] = useState<Sip[]>([]);
  const [fds, setFds] = useState<Fd[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [ccBills, setCcBills] = useState<CreditCardBill[]>([]);
  const [ccEmis, setCcEmis] = useState<EmiItem[]>([]);

  // Prop Firm States
  const [propFirmAccounts, setPropFirmAccounts] = useState<PropFirmAccount[]>([]);
  const [propFirmPayouts, setPropFirmPayouts] = useState<PropFirmPayout[]>([]);
  const [propFirmChallenges, setPropFirmChallenges] = useState<PropFirmChallenge[]>([]);

  const uniqueFirmNames = useMemo(() => Array.from(new Set([
    ...propFirmChallenges.map(c => c.firmName),
    ...propFirmAccounts.map(a => a.firmName),
    ...propFirmPayouts.map(p => p.firmName)
  ])).filter(Boolean).sort(), [propFirmChallenges, propFirmAccounts, propFirmPayouts]);

  // Track if we've already applied the initial PIN lock so it doesn't randomly lock on reconnections
  const hasAppliedInitialLock = useRef(false);

  // Security Locking States
  const [isLocked, setIsLocked] = useState(false);
  const [pinValue, setPinValue] = useState('');
  const [pinSetupActive, setPinSetupActive] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');

  const { recurringBills, handleAddRecurringBill, handleEditRecurringBill, handleDeleteRecurringBill } = useRecurringBills(user);
  const { handleAddBankAccount, handleEditBankAccount, handleDeleteBankAccount } = useBankAccounts(user);
  const { physicalAssets, handleAddPhysicalAsset, handleEditPhysicalAsset, handleDeletePhysicalAsset } = usePhysicalAssets(user);

  const { brokerFunds, brokerHoldings, brokerOrders, brokerRealizedTrades, isSyncing, refreshBrokerData } = useBrokerSync(user?.uid);

  // Restore connected broker tokens from owner server vault on login so Dashboard & Portfolio sync on any device
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    syncAllBrokerVaultsToLocal()
      .then((res) => {
        if (!cancelled && res.restored.length > 0) {
          refreshBrokerData();
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.uid]);

  const unifiedHoldings = useMemo(() => {
    return [...holdings, ...(brokerHoldings || [])];
  }, [holdings, brokerHoldings]);

  // Capacitor Background SMS Listener
  useSmsListener(async (smsText) => {
    if (!user) return;
    try {
      const response = await proxyFetch('/api/parse-sms-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: smsText,
          pendingPayments: pendingPayments.filter(p => !p.completed),
          recurringBills,
          bankAccounts
        })
      });
      if (response.ok) {
        const parsed = await response.json();
        if (parsed.amount && parsed.amount > 0) {
          await handleAddTransaction({
            type: parsed.type === 'CR' || parsed.type === 'income' ? 'income' : 'expense',
            category: parsed.category || 'Others',
            amount: parsed.amount,
            date: new Date().toISOString().split('T')[0],
            notes: parsed.description || `[${parsed.merchant || 'Auto-SMS'}] ${smsText.substring(0, 30)}...`,
            bankAccountId: parsed.matched_bank_account_id || undefined
          });

          // Auto-pay logic
          if (parsed.matched_pending_id) {
            const p = pendingPayments.find(x => x.id === parsed.matched_pending_id);
            if (p) await handleEditPayment(p.id, { completed: true });
          } else if (parsed.matched_recurring_id) {
            const b = recurringBills.find(x => x.id === parsed.matched_recurring_id);
            if (b) {
              const nextDate = new Date(b.nextDueDate);
              if (b.frequency === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
              else nextDate.setFullYear(nextDate.getFullYear() + 1);
              await handleEditRecurringBill(b.id, { nextDueDate: nextDate.toISOString().split('T')[0] });
            }
          }
          // Trigger a silent visual toast or notification (optional)
        }
      }
    } catch (e) {
      console.error('Background SMS Parsing failed:', e);
    }
  });

  const { livePrices, refreshPrices, loadingPrices } = useLivePrices(unifiedHoldings, watchlist);

  // Workspace controller: 'ledger' (Daily Finance) vs 'investmant' (Investment Suite)
  const [currentWorkspace, setCurrentWorkspace] = useState<'ledger' | 'investmant' | 'research' | 'crypto' | 'quicko' | 'propfirm'>('ledger');

  // Tab & month controller
  const navigate = useNavigate();
  const location = useLocation();
  const activeTab = location.pathname.split('/')[1] || (currentWorkspace === 'ledger' ? 'dashboard' : currentWorkspace === 'research' ? 'market-data' : currentWorkspace === 'crypto' ? 'crypto-wallet' : currentWorkspace === 'quicko' ? 'quicko-kyc' : currentWorkspace === 'propfirm' ? 'propfirm-dashboard' : 'portfolio');
  const setActiveTab = (tab: string) => navigate(`/${tab}`);

  // Scroll to top on route change & keep currentWorkspace synced
  useEffect(() => {
    window.scrollTo(0, 0);
    const p = location.pathname;
    if (p.startsWith('/market') || p === '/terminal') {
      setCurrentWorkspace('research');
    } else if (p.startsWith('/portfolio') || p.startsWith('/watchlist') || p === '/sips' || p === '/fds' || p === '/brokers') {
      setCurrentWorkspace('investmant');
    } else if (p.startsWith('/crypto-')) {
      setCurrentWorkspace('crypto');
    } else if (p.startsWith('/quicko')) {
      setCurrentWorkspace('quicko');
    } else if (p.startsWith('/propfirm-')) {
      setCurrentWorkspace('propfirm');
    } else if (['/dashboard', '/transactions', '/pending', '/ledger', '/savings', '/budgets', '/tasks', '/whatsapp', '/analytics', '/bank-profiles', '/credit-cards', '/assets', '/contacts', '/settings', '/workspace', '/recurring-bills'].some((r) => p.startsWith(r))) {
      setCurrentWorkspace('ledger');
    }
  }, [location.pathname]);
  const [selectedMonth, setSelectedMonth] = useState<string>(
    new Date().toISOString().substring(0, 7)
  );

  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);
  const [appNotifications, setAppNotifications] = useState<AppNotification[]>([]);
  const seenAppNotifIdsRef = useRef<Set<string>>(new Set());
  const appNotifsInitializedRef = useRef(false);
  const userSettingsRef = useRef<UserSettings | null>(null);
  const [activeToasts, setActiveToasts] = useState<{ id: string; title: string; message: string }[]>([]);
  const { permission, tokenSynced, tokenError, syncPushDevice, requestPermission, sendNotification } = usePushNotifications();

  useEffect(() => {
    userSettingsRef.current = userSettings;
  }, [userSettings]);

  // Unified Firestore listener for WhatsApp & system notifications (reuses NotificationCenter + push hook)
  useEffect(() => {
    if (!user || user.uid.startsWith('guest_offline_')) {
      setAppNotifications([]);
      seenAppNotifIdsRef.current.clear();
      appNotifsInitializedRef.current = false;
      return;
    }

    const notifQuery = query(collection(db, 'notifications'), where('userId', '==', user.uid));
    const unsubscribeNotifs = onSnapshot(
      notifQuery,
      (snapshot) => {
        const items: AppNotification[] = [];
        snapshot.forEach((d) => items.push({ id: d.id, ...(d.data() as any) } as AppNotification));
        items.sort((a, b) => {
          const ta = typeof a.createdAt?.toMillis === 'function' ? a.createdAt.toMillis() : new Date(a.createdAt || 0).getTime();
          const tb = typeof b.createdAt?.toMillis === 'function' ? b.createdAt.toMillis() : new Date(b.createdAt || 0).getTime();
          return tb - ta;
        });
        const capped = items.slice(0, 50);

        if (!appNotifsInitializedRef.current) {
          capped.forEach((n) => seenAppNotifIdsRef.current.add(n.id));
          appNotifsInitializedRef.current = true;
        } else {
          const prefs = userSettingsRef.current?.whatsappNotifications;
          for (const n of capped) {
            if (!seenAppNotifIdsRef.current.has(n.id)) {
              seenAppNotifIdsRef.current.add(n.id);
              if (!n.read && n.category === 'whatsapp' && prefs?.enabled !== false) {
                const silent = prefs?.sound === false && prefs?.vibration === false;
                toast(n.title, { icon: n.severity === 'error' ? '⚠️' : '💬' });
                // Always fire OS / Android LocalNotification (tagged by n.id to dedupe with background FCM push)
                if (prefs?.androidPush !== false) {
                  sendNotification(n.title, {
                    body: n.body,
                    silent,
                    tag: n.id,
                    data: {
                      category: 'whatsapp',
                      url: n.link || '/#/whatsapp',
                      sound: String(prefs?.sound !== false),
                      vibrate: String(prefs?.vibration !== false),
                    },
                  });
                }
              }
            }
          }
        }
        setAppNotifications(capped);
      },
      (err) => console.warn('Could not subscribe to notifications:', err)
    );

    return () => {
      unsubscribeNotifs();
    };
  }, [user, sendNotification]);

  const handleMarkNotificationRead = useCallback(async (id: string) => {
    const nowIso = new Date().toISOString();
    setAppNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true, readAt: nowIso } : n)));
    if (!user || user.uid.startsWith('guest_offline_')) return;
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true, readAt: nowIso });
    } catch {
      whatsappApi.markNotificationRead(id).catch(() => {});
    }
  }, [user]);

  const handleMarkAllNotificationsRead = useCallback(async () => {
    const unread = appNotifications.filter((n) => !n.read);
    if (unread.length === 0) return;
    const nowIso = new Date().toISOString();
    setAppNotifications((prev) => prev.map((n) => (n.read ? n : { ...n, read: true, readAt: nowIso })));
    if (!user || user.uid.startsWith('guest_offline_')) return;
    try {
      const batch = writeBatch(db);
      unread.slice(0, 50).forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { read: true, readAt: nowIso });
      });
      await batch.commit();
    } catch {
      await Promise.allSettled(unread.slice(0, 20).map((n) => whatsappApi.markNotificationRead(n.id)));
    }
  }, [appNotifications, user]);

  // Snooze modal state
  const [snoozingTask, setSnoozingTask] = useState<{ id: string; title: string } | null>(null);
  const [snoozeDate, setSnoozeDate] = useState('');
  const [snoozeTime, setSnoozeTime] = useState('');

  // Listen for SIP Notifications
  useEffect(() => {
    const handleSipNotification = (e: any) => {
      const { sipName } = e.detail;
      sendNotification(`SIP Auto-Debit Reminder`, {
        body: `We will notify you 2 days prior to "${sipName}" SIP auto-debit window!`,
        requireInteraction: true
      });
    };
    window.addEventListener('sip-notification-trigger', handleSipNotification);
    return () => window.removeEventListener('sip-notification-trigger', handleSipNotification);
  }, [sendNotification]);

  // Migration structures for offline guest data to Google Firebase
  const [pendingMigrationData, setPendingMigrationData] = useState<any | null>(null);
  const [migrationProgress, setMigrationProgress] = useState<string>('');

  // Advanced Custom settings state for Welcome screen OAuth
  const [showCustomLoginConfig, setShowCustomLoginConfig] = useState(false);
  const [customLoginClientId, setCustomLoginClientId] = useState(() => localStorage.getItem('custom_google_client_id') || import.meta.env.VITE_GOOGLE_CLIENT_ID || '');
  const [customLoginClientSecret, setCustomLoginClientSecret] = useState('');
  const [loginManualToken, setLoginManualToken] = useState('');

  const handleCustomOauthLogin = () => {
    if (!customLoginClientId) {
      toast.error("Please enter a valid Google Client ID.");
      return;
    }
    localStorage.setItem('custom_google_client_id', customLoginClientId.trim());
    localStorage.removeItem('custom_google_client_secret');

    const redirectUri = window.location.origin;
    const scopes = encodeURIComponent('https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/contacts https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/documents https://www.googleapis.com/auth/presentations');

    const oauthUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${customLoginClientId.trim()}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=token&scope=${scopes}&prompt=consent`;

    const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;

    if (isMobile) {
      localStorage.setItem('oauth_trigger_guest_sign_in', 'true');
      localStorage.setItem('oauth_return_tab', 'settings');
      window.location.href = oauthUrl;
      return;
    }

    const size = "width=600,height=700,left=150,top=100";
    const authWindow = window.open(oauthUrl, 'GoogleCustomOAuthLogin', size);
    if (authWindow) {
      handleGuestSignIn();
    } else {
      if (confirm("Popup blocked! Would you like to use redirect instead to connect Google services?")) {
        localStorage.setItem('oauth_trigger_guest_sign_in', 'true');
        localStorage.setItem('oauth_return_tab', 'settings');
        window.location.href = oauthUrl;
      }
    }
  };

  const handleApplyLoginManualToken = () => {
    if (!loginManualToken) {
      toast.error("Please paste a valid Google Access Token.");
      return;
    }
    setAccessToken(loginManualToken.trim());
    localStorage.setItem('custom_google_access_token', loginManualToken.trim());
    window.dispatchEvent(new Event('google-token-changed'));
    handleGuestSignIn();
    toast.success("✅ Manual Access Token applied! Dynamic syncing is now enabled for your Session.");
  };

  // Sound alarms for overdue events
  const handleTaskOverdueClientAlert = useCallback((task: ScheduledTask) => {
    const isAlreadyToasted = activeToasts.some(t => t.id === task.id);
    if (isAlreadyToasted) return;

    setActiveToasts((prev) => [
      ...prev,
      {
        id: task.id,
        title: task.title,
        message: `⏰ [${task.title}] — Attention required immediately!`
      }
    ]);

    try {
      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gainNode = audioCtx.createGain();
      
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(800, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1200, audioCtx.currentTime + 0.1);
      
      gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
      gainNode.gain.linearRampToValueAtTime(0.3, audioCtx.currentTime + 0.05);
      gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.25);
      
      osc.connect(gainNode);
      gainNode.connect(audioCtx.destination);
      
      osc.start();
      osc.stop(audioCtx.currentTime + 0.25);
    } catch (e) {
      console.log('Audio notification sound bypassed.');
    }

    sendNotification(`Task Overdue: ${task.title}`, {
      body: `This task requires your attention immediately!`,
      tag: `task_overdue_${task.id}`,
      requireInteraction: true
    });
  }, [activeToasts, sendNotification]);

  const { tasks: scheduledTasks } = useTaskReminder(user?.uid, handleTaskOverdueClientAlert);

  // Google OAuth implicit callback URL hash parse listener
  useEffect(() => {
    const handleHashAndToken = () => {
      const hash = window.location.hash;
      if (hash && hash.includes('access_token=')) {
        const params = new URLSearchParams(hash.substring(1));
        const token = params.get('access_token');
        if (token) {
          setAccessToken(token);
          // Clean URL parameters immediately but PRESERVE the hash for HashRouter!
          window.history.replaceState(null, '', window.location.pathname + window.location.hash);
          console.log("🎯 Google Implicit access token grabbed and stored.");

          // Check for redirect state:
          const targetService = localStorage.getItem('oauth_target_service');
          if (targetService) {
            localStorage.setItem(`google_${targetService}_linked`, 'true');
            localStorage.removeItem('oauth_target_service');
            console.log(`✅ Automatically linked ${targetService} from redirect state.`);
          }

          // Dispatch custom event to notify all listening components
          window.dispatchEvent(new Event('google-token-changed'));

          const shouldTriggerGuest = localStorage.getItem('oauth_trigger_guest_sign_in');
          if (shouldTriggerGuest) {
            localStorage.removeItem('oauth_trigger_guest_sign_in');
            handleGuestSignIn();
          }

          const returnTab = localStorage.getItem('oauth_return_tab');
          if (returnTab) {
            localStorage.removeItem('oauth_return_tab');
            setActiveTab(returnTab);
          }

          // If this window is a popup authentication child, notify the opener layout and close
          if (window.opener) {
            try {
              window.opener.postMessage({ type: 'OAUTH_AUTH_SUCCESS', token }, window.location.origin);
              window.close();
            } catch (err) {
              console.error("Popup window opener communicate error:", err);
            }
          }
        }
      }
    };

    handleHashAndToken();
    window.addEventListener('hashchange', handleHashAndToken);
    return () => window.removeEventListener('hashchange', handleHashAndToken);
  }, []);

  // PWA Notification Action handler — processes hash actions from Service Worker
  // E.g. user taps "Mark Paid" on a push notification → SW opens /#action=mark_paid&id=...
  useEffect(() => {
    if (!user || !pendingPayments.length) return;

    const processNotificationAction = async () => {
      const hash = window.location.hash;
      if (!hash.includes('action=')) return;

      const params = new URLSearchParams(hash.replace('#', '?'));
      const action = params.get('action');
      const id = params.get('id');

      if (!action || !id) return;

      // Clean action from hash by resetting router to root, avoiding React Router crash
      window.history.replaceState(null, '', window.location.pathname + '#/');

      const payment = pendingPayments.find(p => p.id === id);

      if (action === 'mark_paid' && payment) {
        try {
          await handleAddTransaction({
            type: payment.type === 'owed' ? 'refund' : 'expense',
            category: 'Others',
            amount: payment.amount,
            date: new Date().toISOString().split('T')[0],
            notes: `Settled (notification): ${payment.person} - ${payment.notes || ''}`
          });
          await handleEditPayment(id, { completed: true });
          toast.success(`✅ ${payment.person} - marked as paid!`);
        } catch (err) {
          console.error('Notification action mark_paid failed:', err);
          toast.error('Failed to mark as paid. Please try in-app.');
        }
      } else if (action === 'remind_later') {
        // Push due date by 1 day
        if (payment) {
          const tomorrow = new Date();
          tomorrow.setDate(tomorrow.getDate() + 1);
          const newDate = tomorrow.toISOString().split('T')[0];
          try {
            await handleEditPayment(id, { dueDate: newDate });
            toast.success(`⏰ Reminder rescheduled to ${newDate}.`);
          } catch (err) {
            console.error('Notification action remind_later failed:', err);
          }
        }
      }
    };

    processNotificationAction();
    window.addEventListener('hashchange', processNotificationAction);
    return () => window.removeEventListener('hashchange', processNotificationAction);
  }, [user, pendingPayments]);

  // Frame cross-tab popup listener
  useEffect(() => {
    const handleOauthMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS' && typeof event.data?.token === 'string' && event.data.token.length > 0) {
        setAccessToken(event.data.token);
        // Dispatch custom event to trigger instant status updates in layout
        window.dispatchEvent(new Event('google-token-changed'));
        console.log("🎉 Custom Google login received from popup listener successfully.");
      }
    };
    window.addEventListener('message', handleOauthMessage);
    return () => window.removeEventListener('message', handleOauthMessage);
  }, []);

  // Auto Logout timer - 30 minutes of complete inactivity
  useEffect(() => {
    if (!user) return;
    let logoutTimer: NodeJS.Timeout;

    const resetInactivityTimer = () => {
      clearTimeout(logoutTimer);
      logoutTimer = setTimeout(() => {
        if (userSettings?.pin) {
          setIsLocked(true);
          hasAppliedInitialLock.current = false; // Reset lock tracking
          sessionStorage.removeItem('investmant_unlocked');
        }
      }, 30 * 60 * 1000); // 30 mins
    };

    const trackedEvents = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    trackedEvents.forEach(e => window.addEventListener(e, resetInactivityTimer));
    resetInactivityTimer();

    return () => {
      clearTimeout(logoutTimer);
      trackedEvents.forEach(e => window.removeEventListener(e, resetInactivityTimer));
    };
  }, [user, userSettings]); // userSettings added to prevent stale closure reading old PIN config


  useEffect(() => {
    const handleGoogleTrigger = () => {
      handleGoogleSignIn();
    };
    const handleOpenNav = () => {
      setIsNavDrawerOpen(true);
    };
    window.addEventListener('trigger-google-sign-in', handleGoogleTrigger);
    window.addEventListener('open-nav-drawer', handleOpenNav);
    return () => {
      window.removeEventListener('trigger-google-sign-in', handleGoogleTrigger);
      window.removeEventListener('open-nav-drawer', handleOpenNav);
    };
  }, []);

  useEffect(() => {
    // NOTE: We intentionally do NOT bypass Firebase auth for offline mode.
    // isOfflineMode only controls the UI experience. Firebase auth runs always.
    const isOfflineUI = localStorage.getItem('isOfflineMode') === 'true';
    if (isOfflineUI) {
      const guestId = localStorage.getItem('guest_user_id') || ('guest_offline_' + Math.random().toString(36).substring(2, 11));
      localStorage.setItem('guest_user_id', guestId);
      setUser({
        uid: guestId,
        email: 'guest@investmant.local',
        displayName: 'Guest Account',
        isAnonymous: true,
        emailVerified: false,
        photoURL: ''
      } as any);
      setAuthLoading(false);
      // Still subscribe to Firebase auth in background for auto-migration
      // (so if Firebase user exists, we can offer migration)
    }

    const unsubscribe = onAuthStateChanged(auth, async (usr) => {
      if (usr) {
        // Evaluate if there is offline guest data that we should ask the user to migrate/link
        const guestId = localStorage.getItem('guest_user_id');
        if (guestId) {
          const guestTxs = JSON.parse(localStorage.getItem(`tx_${guestId}`) || '[]');
          const guestPay = JSON.parse(localStorage.getItem(`pay_${guestId}`) || '[]');
          const guestGoals = JSON.parse(localStorage.getItem(`goals_${guestId}`) || '[]');
          const guestLimits = JSON.parse(localStorage.getItem(`limits_${guestId}`) || '[]');
          const guestHoldings = JSON.parse(localStorage.getItem(`holdings_${guestId}`) || '[]');
          const guestRealized = JSON.parse(localStorage.getItem(`realized_trades_${guestId}`) || '[]');
          const guestSips = JSON.parse(localStorage.getItem(`sips_${guestId}`) || '[]');
          const guestFds = JSON.parse(localStorage.getItem(`fds_${guestId}`) || '[]');
          const guestWatch = JSON.parse(localStorage.getItem(`watchlist_${guestId}`) || '[]');
          const guestSettings = JSON.parse(localStorage.getItem(`settings_${guestId}`) || 'null');

          const hasData = guestTxs.length || guestPay.length || guestGoals.length || guestLimits.length ||
            guestHoldings.length || guestRealized.length || guestSips.length || guestFds.length ||
            guestWatch.length;

          if (hasData) {
            setPendingMigrationData({
              uid: usr.uid,
              guestId,
              data: {
                transactions: guestTxs,
                pendingPayments: guestPay,
                savingsGoals: guestGoals,
                budgetLimits: guestLimits,
                holdings: guestHoldings,
                realizedTrades: guestRealized,
                sips: guestSips,
                fds: guestFds,
                watchlist: guestWatch,
                userSettings: guestSettings
              }
            });
          } else {
            localStorage.removeItem('isOfflineMode');
            localStorage.removeItem('guest_user_id');
          }
        }
      }
      if (usr) {
        setUser(usr);
      } else if (localStorage.getItem('isOfflineMode') !== 'true') {
        setUser(null);
      }
      setAuthLoading(false);

      if (usr && !usr.uid.startsWith('guest_offline_')) {
        localStorage.removeItem('isOfflineMode');
        localStorage.removeItem('guest_user_id');
        // Proactively refresh Google OAuth token on initial load
        refreshGoogleTokenIfNeeded(usr.uid).catch(console.error);
        // ✅ Activate cloud sync interceptor for this logged-in user
        initCloudSyncInterceptor(usr.uid);
        // ✅ Restore any cloud-saved localStorage data
        restoreFromCloud(usr.uid).catch(console.error);
      }

      // Check and restore return tab after OAuth redirect
      const returnTab = localStorage.getItem('oauth_return_tab');
      if (returnTab) {
        localStorage.removeItem('oauth_return_tab');
        setActiveTab(returnTab);
      }
    });
    return () => unsubscribe();
  }, []);

  // Proactive Session Keep-Alive: Keep Google Firebase session permanently logged in
  useEffect(() => {
    if (!user || user.uid.startsWith('guest_offline_')) return;

    const tokenRefreshTimer = setInterval(async () => {
      try {
        if (auth.currentUser) {
          await auth.currentUser.getIdToken(true);
        }
      } catch (err) {
        console.warn('[Firebase Auth] Proactive keep-alive token refresh error:', err);
      }
    }, 15 * 60 * 1000);

    const handleVisibility = async () => {
      if (document.visibilityState === 'visible' && auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(false);
        } catch (err) {
          console.warn('[Firebase Auth] Visibility token check failed:', err);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleVisibility);

    return () => {
      clearInterval(tokenRefreshTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleVisibility);
    };
  }, [user]);

  // Firestore syncs
  useEffect(() => {
    if (!user) {
      setTransactions([]);
      setPendingPayments([]);
      setSavingsGoals([]);
      setBudgetLimits([]);
      setHoldings([]);
      setSips([]);
      setFds([]);
      setWatchlist([]);
      setUserSettings(null);
      setIsLocked(false);
      setBankAccounts([]);
      setCcBills([]);
      setCcEmis([]);
      return;
    }

    if (user.uid.startsWith('guest_offline_')) {
      const loadLocalData = () => {
        setTransactions(JSON.parse(localStorage.getItem(`tx_${user.uid}`) || '[]'));
        setPendingPayments(JSON.parse(localStorage.getItem(`pay_${user.uid}`) || '[]'));
        setSavingsGoals(JSON.parse(localStorage.getItem(`goals_${user.uid}`) || '[]'));
        setBudgetLimits(JSON.parse(localStorage.getItem(`limits_${user.uid}`) || '[]'));
        setHoldings(JSON.parse(localStorage.getItem(`holdings_${user.uid}`) || '[]'));
        setRealizedTrades(JSON.parse(localStorage.getItem(`realized_trades_${user.uid}`) || '[]'));
        setSips(JSON.parse(localStorage.getItem(`sips_${user.uid}`) || '[]'));
        setFds(JSON.parse(localStorage.getItem(`fds_${user.uid}`) || '[]'));
        setWatchlist(JSON.parse(localStorage.getItem(`watchlist_${user.uid}`) || '[]'));
        setBankAccounts(JSON.parse(localStorage.getItem(`bankAccounts_${user.uid}`) || '[]'));
        setCcBills(JSON.parse(localStorage.getItem(`ccbills_${user.uid}`) || '[]'));
        setCcEmis(JSON.parse(localStorage.getItem(`ccemis_${user.uid}`) || '[]'));
        setPropFirmChallenges(JSON.parse(localStorage.getItem(`propFirmChallenges_${user.uid}`) || '[]'));
        setPropFirmAccounts(JSON.parse(localStorage.getItem(`propFirmAccounts_${user.uid}`) || '[]'));
        setPropFirmPayouts(JSON.parse(localStorage.getItem(`propFirmPayouts_${user.uid}`) || '[]'));

        const savedSettings: UserSettings = JSON.parse(localStorage.getItem(`settings_${user.uid}`) || 'null') || {
          id: user.uid,
          smartApiAppName: 'Guest Account',
          smartApiRedirectUrl: 'https://guest.online/',
          smartApiPostbackUrl: '-',
          smartApiPrimaryIp: '127.0.0.1',
          smartApiSecondaryIp: '-',
          smartApiKey: '',
          smartApiClientId: '',
          smartApiTotpSecret: '',
          smartApiIsActive: false
        };
        setUserSettings(savedSettings);
        if (savedSettings.pin && sessionStorage.getItem('investmant_unlocked') !== 'true') {
          setIsLocked(true);
        } else {
          setIsLocked(false);
          if (savedSettings.pin) sessionStorage.setItem('investmant_unlocked', 'true');
        }
      };
      loadLocalData();
      return () => { };
    }

    // Subscribe UserSettings (PIN lock profile)
    const unsubscribeSettings = onSnapshot(
      doc(db, 'usersettings', user.uid),
      (snapshot) => {
        if (snapshot.exists()) {
          const sets = snapshot.data() as UserSettings;
          setUserSettings(sets);
          if (sets.pin && !hasAppliedInitialLock.current) {
            if (sessionStorage.getItem('investmant_unlocked') !== 'true') {
              setIsLocked(true); // Secure Lock is on initially
            }
            hasAppliedInitialLock.current = true;
          }
        } else {
          // Preset default credentials for the user in firestore on initial signup
          const defaultSets: UserSettings = {
            id: user.uid,
            smartApiAppName: '',
            smartApiRedirectUrl: '',
            smartApiPostbackUrl: '',
            smartApiPrimaryIp: '',
            smartApiSecondaryIp: '',
            smartApiKey: '',
            smartApiClientId: '',
            smartApiTotpSecret: '',
            smartApiIsActive: false
          };
          setDoc(doc(db, 'usersettings', user.uid), defaultSets)
            .then(() => {
              setUserSettings(defaultSets);
            })
            .catch(err => console.warn('Error auto-seeding user settings:', err));
          setIsLocked(false);
        }
      },
      (error) => console.warn('Could not read user PIN settings:', error)
    );

    // Standard transactions
    const txQuery = query(collection(db, 'transactions'), where('userId', '==', user.uid));
    const unsubscribeTx = onSnapshot(
      txQuery,
      (snapshot) => {
        const txs: Transaction[] = [];
        snapshot.forEach((d) => txs.push({ id: d.id, ...d.data() } as Transaction));
        setTransactions(mergeWithFallback(user, 'tx', txs));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'transactions')
    );

    // Bank Accounts
    const bankAccountsQuery = query(collection(db, 'bankAccounts'), where('userId', '==', user.uid));
    const unsubscribeBankAccounts = onSnapshot(
      bankAccountsQuery,
      (snapshot) => {
        const banks: BankAccount[] = [];
        snapshot.forEach((d) => banks.push({ id: d.id, ...d.data() } as BankAccount));
        setBankAccounts(mergeWithFallback(user, 'bankAccounts', banks));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'bankAccounts')
    );

    // CC Bills
    const billsQuery = query(collection(db, 'ccbills'), where('userId', '==', user.uid));
    const unsubscribeBills = onSnapshot(
      billsQuery,
      (snapshot) => {
        const bills: CreditCardBill[] = [];
        snapshot.forEach((d) => bills.push({ id: d.id, ...d.data() } as CreditCardBill));
        setCcBills(mergeWithFallback(user, 'ccbills', bills));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'ccbills')
    );

    // CC EMIs
    const emisQuery = query(collection(db, 'ccemis'), where('userId', '==', user.uid));
    const unsubscribeEmis = onSnapshot(
      emisQuery,
      (snapshot) => {
        const items: EmiItem[] = [];
        snapshot.forEach((d) => items.push({ id: d.id, ...d.data() } as EmiItem));
        setCcEmis(mergeWithFallback(user, 'ccemis', items));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'ccemis')
    );

    // Pending payments
    const payQuery = query(collection(db, 'pendingPayments'), where('userId', '==', user.uid));
    const unsubscribePay = onSnapshot(
      payQuery,
      (snapshot) => {
        const p: PendingPayment[] = [];
        snapshot.forEach((d) => p.push({ id: d.id, ...d.data() } as PendingPayment));
        setPendingPayments(mergeWithFallback(user, 'pay', p));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'pendingPayments')
    );

    // Savings goals
    const goalQuery = query(collection(db, 'savingsGoals'), where('userId', '==', user.uid));
    const unsubscribeGoals = onSnapshot(
      goalQuery,
      (snapshot) => {
        const g: SavingsGoal[] = [];
        snapshot.forEach((d) => g.push({ id: d.id, ...d.data() } as SavingsGoal));
        setSavingsGoals(mergeWithFallback(user, 'goals', g));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'savingsGoals')
    );

    // Budget Limits
    const limitQuery = query(collection(db, 'budgetLimits'), where('userId', '==', user.uid));
    const unsubscribeLimits = onSnapshot(
      limitQuery,
      (snapshot) => {
        const l: BudgetLimit[] = [];
        snapshot.forEach((d) => l.push({ id: d.id, ...d.data() } as BudgetLimit));
        setBudgetLimits(mergeWithFallback(user, 'limits', l));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'budgetLimits')
    );

    // Holdings (Stocks & MFs)
    const holdingsQuery = query(collection(db, 'holdings'), where('userId', '==', user.uid));
    const unsubscribeHoldings = onSnapshot(
      holdingsQuery,
      (snapshot) => {
        const h: Holding[] = [];
        snapshot.forEach((d) => h.push({ id: d.id, ...d.data() } as Holding));
        setHoldings(mergeWithFallback(user, 'holdings', h));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'holdings')
    );

    // SIPs
    const sipsQuery = query(collection(db, 'sips'), where('userId', '==', user.uid));
    const unsubscribeSips = onSnapshot(
      sipsQuery,
      (snapshot) => {
        const s: Sip[] = [];
        snapshot.forEach((d) => s.push({ id: d.id, ...d.data() } as Sip));
        setSips(mergeWithFallback(user, 'sips', s));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'sips')
    );

    // FDs
    const fdsQuery = query(collection(db, 'fds'), where('userId', '==', user.uid));
    const unsubscribeFds = onSnapshot(
      fdsQuery,
      (snapshot) => {
        const f: Fd[] = [];
        snapshot.forEach((d) => f.push({ id: d.id, ...d.data() } as Fd));
        setFds(mergeWithFallback(user, 'fds', f));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'fds')
    );

    // Watchlist items
    const watchlistQuery = query(collection(db, 'watchlist'), where('userId', '==', user.uid));
    const unsubscribeWatchlist = onSnapshot(
      watchlistQuery,
      (snapshot) => {
        const w: WatchlistItem[] = [];
        snapshot.forEach((d) => w.push({ id: d.id, ...d.data() } as WatchlistItem));
        setWatchlist(mergeWithFallback(user, 'watchlist', w));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'watchlist')
    );

    // Realized Trades
    const realizedQuery = query(collection(db, 'realizedTrades'), where('userId', '==', user.uid));
    const unsubscribeRealized = onSnapshot(
      realizedQuery,
      (snapshot) => {
        const rt: RealizedTrade[] = [];
        snapshot.forEach((d) => rt.push({ id: d.id, ...d.data() } as RealizedTrade));
        setRealizedTrades(mergeWithFallback(user, 'realized_trades', rt));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'realizedTrades')
    );

    // Prop Firm
    const propFirmAccQuery = query(collection(db, 'propFirmAccounts'), where('userId', '==', user.uid));
    const unsubscribePropFirmAcc = onSnapshot(
      propFirmAccQuery,
      (snapshot) => {
        const accs: PropFirmAccount[] = [];
        snapshot.forEach((d) => accs.push({ id: d.id, ...d.data() } as PropFirmAccount));
        setPropFirmAccounts(mergeWithFallback(user, 'propFirmAccounts', accs));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'propFirmAccounts')
    );

    const propFirmPayoutQuery = query(collection(db, 'propFirmPayouts'), where('userId', '==', user.uid));
    const unsubscribePropFirmPayouts = onSnapshot(
      propFirmPayoutQuery,
      (snapshot) => {
        const payouts: PropFirmPayout[] = [];
        snapshot.forEach((d) => payouts.push({ id: d.id, ...d.data() } as PropFirmPayout));
        setPropFirmPayouts(mergeWithFallback(user, 'propFirmPayouts', payouts));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'propFirmPayouts')
    );

    const propFirmChallengeQuery = query(collection(db, 'propFirmChallenges'), where('userId', '==', user.uid));
    const unsubscribePropFirmChallenges = onSnapshot(
      propFirmChallengeQuery,
      (snapshot) => {
        const challenges: PropFirmChallenge[] = [];
        snapshot.forEach((d) => challenges.push({ id: d.id, ...d.data() } as PropFirmChallenge));
        setPropFirmChallenges(mergeWithFallback(user, 'propFirmChallenges', challenges));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'propFirmChallenges')
    );

    return () => {
      unsubscribeSettings();
      unsubscribeTx();
      unsubscribePay();
      unsubscribeGoals();
      unsubscribeLimits();
      unsubscribeHoldings();
      unsubscribeSips();
      unsubscribeFds();
      unsubscribeWatchlist();
      unsubscribeRealized();
      unsubscribeBankAccounts();
      unsubscribeBills();
      unsubscribeEmis();
      unsubscribePropFirmAcc();
      unsubscribePropFirmPayouts();
      unsubscribePropFirmChallenges();
    };
  }, [user]);

  // mutations
  const handleAddTransaction = async (txData: Omit<Transaction, 'id' | 'userId'> & { id?: string }) => {
    if (!user) return;

    // Adjust Bank Account balance if linked
    if (txData.bankAccountId) {
      const bank = bankAccounts.find(b => b.id === txData.bankAccountId);
      if (bank) {
        let diff = 0;
        if (txData.type === 'income' || txData.type === 'refund') diff = txData.amount;
        else if (txData.type === 'expense' || txData.type === 'cash_withdrawal' || txData.type === 'transfer') diff = -txData.amount;
        try {
          if (bank.accountType === 'Crypto Wallet') {
            const cur = txData.currency || bank.currency || 'USDT';
            const cb = { ...(bank.cryptoBalances || {}) };
            cb[cur] = (cb[cur] || 0) + diff;
            await handleEditBankAccount(bank.id, { cryptoBalances: cb });
          } else {
            await handleEditBankAccount(bank.id, { currentBalance: Number(bank.currentBalance || 0) + diff });
          }
        } catch (err) {
          console.warn("Failed to update bank balance", err);
        }
      }
    }
    if (txData.toBankAccountId && txData.type === 'transfer') {
      const toBank = bankAccounts.find(b => b.id === txData.toBankAccountId);
      if (toBank) {
        try {
          if (toBank.accountType === 'Crypto Wallet') {
            const cur = txData.currency || toBank.currency || 'USDT';
            const cb = { ...(toBank.cryptoBalances || {}) };
            cb[cur] = (cb[cur] || 0) + txData.amount;
            await handleEditBankAccount(toBank.id, { cryptoBalances: cb });
          } else {
            await handleEditBankAccount(toBank.id, { currentBalance: Number(toBank.currentBalance || 0) + txData.amount });
          }
        } catch (err) {
          console.warn("Failed to update destination bank balance", err);
        }
      }
    }

    if (user.uid.startsWith('guest_offline_')) {
      const newTx: Transaction = {
        ...txData,
        id: txData.id || 'tx_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...transactions, newTx];
      setTransactions(updated);
      localStorage.setItem(`tx_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docId = txData.id || doc(collection(db, 'transactions')).id;
    const docRef = doc(db, 'transactions', docId);
    await setDoc(docRef, { ...txData, id: docId, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleEditTransaction = async (id: string, txData: Partial<Transaction>) => {
    if (!user) return;

    // Adjust bank balance for amount/type changes on linked accounts
    const oldTx = transactions.find(t => t.id === id);
    if (oldTx) {
      // Create a helper to apply a diff to a bank, handling crypto properly
      const applyDiff = async (bankId: string, diff: number, currency: string | undefined) => {
        if (diff === 0) return;
        const bank = bankAccounts.find(b => b.id === bankId);
        if (!bank) return;
        try {
          if (bank.accountType === 'Crypto Wallet') {
            const cur = currency || bank.currency || 'USDT';
            const cb = { ...(bank.cryptoBalances || {}) };
            cb[cur] = (cb[cur] || 0) + diff;
            // Immediate update to state context to prevent race conditions during sequential awaits
            bank.cryptoBalances = cb; 
            await handleEditBankAccount(bank.id, { cryptoBalances: cb });
          } else {
            bank.currentBalance = Number(bank.currentBalance || 0) + diff;
            await handleEditBankAccount(bank.id, { currentBalance: bank.currentBalance });
          }
        } catch (err) {
          console.warn("Failed to update bank balance in edit", err);
        }
      };

      // Reverse old
      if (oldTx.bankAccountId) {
        const oldType = oldTx.type;
        let diff = 0;
        if (oldType === 'income') diff = -oldTx.amount;
        else if (oldType === 'expense' || oldType === 'cash_withdrawal' || oldType === 'transfer') diff = oldTx.amount;
        await applyDiff(oldTx.bankAccountId, diff, oldTx.currency);
      }
      if (oldTx.toBankAccountId && oldTx.type === 'transfer') {
        await applyDiff(oldTx.toBankAccountId, -oldTx.amount, oldTx.currency);
      }

      // Apply new
      const newType = txData.type ?? oldTx.type;
      const newAmount = txData.amount ?? oldTx.amount;
      const newCurrency = txData.currency !== undefined ? txData.currency : oldTx.currency;
      const newBankId = txData.bankAccountId !== undefined ? txData.bankAccountId : oldTx.bankAccountId;
      const newToBankId = txData.toBankAccountId !== undefined ? txData.toBankAccountId : oldTx.toBankAccountId;

      if (newBankId) {
        let diff = 0;
        if (newType === 'income') diff = newAmount;
        else if (newType === 'expense' || newType === 'cash_withdrawal' || newType === 'transfer') diff = -newAmount;
        await applyDiff(newBankId, diff, newCurrency);
      }
      if (newToBankId && newType === 'transfer') {
        await applyDiff(newToBankId, newAmount, newCurrency);
      }
    }

    if (user.uid.startsWith('guest_offline_')) {
      const updated = transactions.map(t => t.id === id ? { ...t, ...txData } as Transaction : t);
      setTransactions(updated);
      localStorage.setItem(`tx_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await updateDoc(doc(db, 'transactions', id), txData);
  };


  const handleDeleteTransaction = async (id: string) => {
    if (!user) return;
    const tx = transactions.find(t => t.id === id);
    if (tx) {
      if (tx.bankAccountId) {
        const bank = bankAccounts.find(b => b.id === tx.bankAccountId);
        if (bank) {
          let diff = 0;
          if (tx.type === 'income') diff = -tx.amount;
          else if (tx.type === 'expense' || tx.type === 'cash_withdrawal' || tx.type === 'transfer') diff = tx.amount;
          try {
            if (bank.accountType === 'Crypto Wallet') {
              const cur = tx.currency || bank.currency || 'USDT';
              const cb = { ...(bank.cryptoBalances || {}) };
              cb[cur] = (cb[cur] || 0) + diff;
              await handleEditBankAccount(bank.id, { cryptoBalances: cb });
            } else {
              await handleEditBankAccount(bank.id, { currentBalance: Number(bank.currentBalance || 0) + diff });
            }
          } catch (err) {
            console.warn("Failed to update bank balance", err);
          }
        }
      }
      if (tx.toBankAccountId && tx.type === 'transfer') {
        const toBank = bankAccounts.find(b => b.id === tx.toBankAccountId);
        if (toBank) {
          try {
            if (toBank.accountType === 'Crypto Wallet') {
              const cur = tx.currency || toBank.currency || 'USDT';
              const cb = { ...(toBank.cryptoBalances || {}) };
              cb[cur] = (cb[cur] || 0) - tx.amount;
              await handleEditBankAccount(toBank.id, { cryptoBalances: cb });
            } else {
              await handleEditBankAccount(toBank.id, { currentBalance: Number(toBank.currentBalance || 0) - tx.amount });
            }
          } catch (err) {
            console.warn("Failed to update destination bank balance", err);
          }
        }
      }
    }

    if (user.uid.startsWith('guest_offline_')) {
      const updated = transactions.filter(t => t.id !== id);
      setTransactions(updated);
      localStorage.setItem(`tx_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'transactions', id));
  };

  const handleAddPayment = async (payData: Omit<PendingPayment, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newPay: PendingPayment = {
        ...payData,
        id: 'pay_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...pendingPayments, newPay];
      setPendingPayments(updated);
      localStorage.setItem(`pay_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'pendingPayments'));
    await setDoc(docRef, { ...payData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleEditPayment = async (id: string, payData: Partial<PendingPayment>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = pendingPayments.map(p => p.id === id ? { ...p, ...payData } as PendingPayment : p);
      setPendingPayments(updated);
      localStorage.setItem(`pay_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await updateDoc(doc(db, 'pendingPayments', id), payData);
  };

  const handleDeletePayment = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = pendingPayments.filter(p => p.id !== id);
      setPendingPayments(updated);
      localStorage.setItem(`pay_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'pendingPayments', id));
  };

  const handleAddGoal = async (goalData: Omit<SavingsGoal, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newGoal: SavingsGoal = {
        ...goalData,
        id: 'goal_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...savingsGoals, newGoal];
      setSavingsGoals(updated);
      localStorage.setItem(`goals_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'savingsGoals'));
    await setDoc(docRef, { ...goalData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleEditGoal = async (id: string, goalData: Partial<SavingsGoal>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = savingsGoals.map(g => g.id === id ? { ...g, ...goalData } as SavingsGoal : g);
      setSavingsGoals(updated);
      localStorage.setItem(`goals_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await updateDoc(doc(db, 'savingsGoals', id), goalData);
  };

  const handleDeleteGoal = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = savingsGoals.filter(g => g.id !== id);
      setSavingsGoals(updated);
      localStorage.setItem(`goals_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'savingsGoals', id));
  };

  const handleAddLimit = async (limitData: Omit<BudgetLimit, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newLimit: BudgetLimit = {
        ...limitData,
        id: 'limit_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...budgetLimits, newLimit];
      setBudgetLimits(updated);
      localStorage.setItem(`limits_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'budgetLimits'));
    await setDoc(docRef, { ...limitData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleDeleteLimit = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = budgetLimits.filter(l => l.id !== id);
      setBudgetLimits(updated);
      localStorage.setItem(`limits_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'budgetLimits', id));
  };

  // ==========================================
  // PUSH NOTIFICATION EFFECTS
  // ==========================================
  useEffect(() => {
    // Request permission once user signs in
    if (user && permission === 'default') {
      requestPermission();
    }
  }, [user, permission, requestPermission]);

  useEffect(() => {
    const isNative = Capacitor.isNativePlatform();
    const hasPermission = permission === 'granted' || (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
    if (!user || (!isNative && !hasPermission)) return;

    const todayStr = new Date().toISOString().split('T')[0];

    // Check due bills
    const dueBills = recurringBills.filter(b => b.nextDueDate <= todayStr);
    dueBills.forEach(b => {
      const isIncome = b.type === 'income';
      const storageKey = `notif_bill_${b.id}_${todayStr}`;
      if (!localStorage.getItem(storageKey)) {
        sendNotification(`${isIncome ? 'Income Due' : 'Bill Due'}: ${b.title}`, {
          body: `Amount: ₹${b.amount?.toLocaleString() || b.amount}\nClick to manage via Notification Center`,
          tag: storageKey
        });
        localStorage.setItem(storageKey, 'true');
      }
    });

    // Check due pending payments
    const duePayments = pendingPayments.filter(p => !p.completed && p.dueDate <= todayStr);
    duePayments.forEach(p => {
      const isOwed = p.type === 'owed';
      const storageKey = `notif_pay_${p.id}_${todayStr}`;
      if (!localStorage.getItem(storageKey)) {
        sendNotification(`Pending ${isOwed ? 'Collection' : 'Payment'} Due: ${p.person}`, {
          body: `Amount: ₹${p.amount?.toLocaleString() || p.amount}\nClick to manage via Notification Center`,
          tag: storageKey
        });
        localStorage.setItem(storageKey, 'true');
      }
    });

  }, [recurringBills, pendingPayments, user, sendNotification, permission]);


  const handleAddTask = async (taskData: { title: string; description: string; dueDate: Date }): Promise<string> => {
    if (!user) return '';
    if (user.uid.startsWith('guest_offline_')) {
      const rawTasks = JSON.parse(localStorage.getItem(`tasks_${user.uid}`) || '[]');
      const newId = 'task_' + Math.random().toString(36).substring(2, 11);
      const newTask = {
        id: newId,
        userId: user.uid,
        title: taskData.title,
        description: taskData.description,
        dueDate: taskData.dueDate.toISOString(),
        status: 'pending',
        notified: false
      };
      const updated = [...rawTasks, newTask];
      localStorage.setItem(`tasks_${user.uid}`, JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
      return newId;
    }
    const docRef = doc(collection(db, 'tasks'));
    await setDoc(docRef, {
      id: docRef.id,
      userId: user.uid,
      title: taskData.title,
      description: taskData.description,
      dueDate: Timestamp.fromDate(taskData.dueDate),
      status: 'pending',
      notified: false,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  };

  const handleCompleteTask = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const rawTasks = JSON.parse(localStorage.getItem(`tasks_${user.uid}`) || '[]');
      const updated = rawTasks.map((t: any) => t.id === id ? { ...t, status: 'completed' } : t);
      localStorage.setItem(`tasks_${user.uid}`, JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
      return;
    }
    await updateDoc(doc(db, 'tasks', id), { status: 'completed' });
  };

  const handleUpdateTask = async (id: string, updates: Partial<ScheduledTask>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const rawTasks = JSON.parse(localStorage.getItem(`tasks_${user.uid}`) || '[]');
      const updated = rawTasks.map((t: any) => t.id === id ? { ...t, ...updates } : t);
      localStorage.setItem(`tasks_${user.uid}`, JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
      return;
    }
    await updateDoc(doc(db, 'tasks', id), updates);
  };

  const handleDeleteTask = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const rawTasks = JSON.parse(localStorage.getItem(`tasks_${user.uid}`) || '[]');
      const updated = rawTasks.filter((t: any) => t.id !== id);
      localStorage.setItem(`tasks_${user.uid}`, JSON.stringify(updated));
      window.dispatchEvent(new Event('storage'));
      return;
    }
    await deleteDoc(doc(db, 'tasks', id));
  };

  // Holding mutations
  const handleAddHolding = async (holdingData: Omit<Holding, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newHolding: Holding = {
        ...holdingData,
        id: 'h_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...holdings, newHolding];
      setHoldings(updated);
      localStorage.setItem(`holdings_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'holdings'));
    await setDoc(docRef, { ...holdingData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleDeleteHolding = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = holdings.filter(h => h.id !== id);
      setHoldings(updated);
      localStorage.setItem(`holdings_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'holdings', id));
  };

  const handleUpdateHolding = async (id: string, updatedData: Partial<Holding>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = holdings.map(h => h.id === id ? { ...h, ...updatedData } : h);
      setHoldings(updated);
      localStorage.setItem(`holdings_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(db, 'holdings', id);
    await updateDoc(docRef, updatedData);
  };

  const handleAddRealizedTrade = async (tradeData: Omit<RealizedTrade, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newTrade: RealizedTrade = {
        ...tradeData,
        id: 'rt_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...realizedTrades, newTrade];
      setRealizedTrades(updated);
      localStorage.setItem(`realized_trades_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'realizedTrades'));
    await setDoc(docRef, { ...tradeData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleAddToWatchlist = async (wData: Omit<WatchlistItem, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newW: WatchlistItem = {
        ...wData,
        id: 'w_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...watchlist, newW];
      setWatchlist(updated);
      localStorage.setItem(`watchlist_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'watchlist'));
    await setDoc(docRef, { ...wData, id: docRef.id, userId: user.uid });
  };

  const handleRemoveFromWatchlist = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = watchlist.filter(w => w.id !== id);
      setWatchlist(updated);
      localStorage.setItem(`watchlist_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'watchlist', id));
  };

  // SIP mutations
  const handleAddSip = async (sData: Omit<Sip, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newSip: Sip = {
        ...sData,
        id: 's_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...sips, newSip];
      setSips(updated);
      localStorage.setItem(`sips_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'sips'));
    await setDoc(docRef, { ...sData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleDeleteSip = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = sips.filter(s => s.id !== id);
      setSips(updated);
      localStorage.setItem(`sips_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'sips', id));
  };

  const handleEditSip = async (id: string, updates: Partial<Sip>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = sips.map(s => s.id === id ? { ...s, ...updates } : s);
      setSips(updated);
      localStorage.setItem(`sips_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await updateDoc(doc(db, 'sips', id), updates);
  };

  // FD mutations
  const handleAddFd = async (fData: Omit<Fd, 'id' | 'userId'>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const newFd: Fd = {
        ...fData,
        id: 'f_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      };
      const updated = [...fds, newFd];
      setFds(updated);
      localStorage.setItem(`fds_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(collection(db, 'fds'));
    await setDoc(docRef, { ...fData, id: docRef.id, userId: user.uid, createdAt: serverTimestamp() });
  };

  const handleDeleteFd = async (id: string) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = fds.filter(f => f.id !== id);
      setFds(updated);
      localStorage.setItem(`fds_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await deleteDoc(doc(db, 'fds', id));
  };

  const handleEditFd = async (id: string, updates: Partial<Fd>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = fds.map(f => f.id === id ? { ...f, ...updates } : f);
      setFds(updated);
      localStorage.setItem(`fds_${user.uid}`, JSON.stringify(updated));
      return;
    }
    await updateDoc(doc(db, 'fds', id), updates);
  };

  // SmartAPI settings update
  const handleUpdateSmartApiSettings = async (settingsData: Partial<UserSettings>) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = { ...userSettings, ...settingsData } as UserSettings;
      setUserSettings(updated);
      localStorage.setItem(`settings_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const docRef = doc(db, 'usersettings', user.uid);
    await setDoc(docRef, { id: user.uid, ...settingsData }, { merge: true });
  };

  // Google Sheets integration overwrite mutations
  const handleOverwriteTransactions = async (newTrans: Omit<Transaction, 'id' | 'userId'>[]) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = newTrans.map(t => ({
        ...t,
        id: 'tx_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      } as Transaction));
      setTransactions(updated);
      localStorage.setItem(`tx_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const batch = writeBatch(db);
    const q = query(collection(db, 'transactions'), where('userId', '==', user.uid));
    const snap = await getDocs(q);
    snap.forEach((d) => batch.delete(d.ref));
    newTrans.forEach((t) => {
      const docRef = doc(collection(db, 'transactions'));
      batch.set(docRef, { ...t, id: docRef.id, userId: user.uid });
    });
    await batch.commit();
  };

  const handleOverwriteHoldings = async (newHoldings: Omit<Holding, 'id' | 'userId'>[]) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = newHoldings.map(h => ({
        ...h,
        id: 'h_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      } as Holding));
      setHoldings(updated);
      localStorage.setItem(`holdings_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const batch = writeBatch(db);
    const q = query(collection(db, 'holdings'), where('userId', '==', user.uid));
    const snap = await getDocs(q);
    snap.forEach((d) => batch.delete(d.ref));
    newHoldings.forEach((h) => {
      const docRef = doc(collection(db, 'holdings'));
      batch.set(docRef, { ...h, id: docRef.id, userId: user.uid });
    });
    await batch.commit();
  };

  const handleOverwriteSips = async (newSips: Omit<Sip, 'id' | 'userId'>[]) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = newSips.map(s => ({
        ...s,
        id: 's_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      } as Sip));
      setSips(updated);
      localStorage.setItem(`sips_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const batch = writeBatch(db);
    const q = query(collection(db, 'sips'), where('userId', '==', user.uid));
    const snap = await getDocs(q);
    snap.forEach((d) => batch.delete(d.ref));
    newSips.forEach((s) => {
      const docRef = doc(collection(db, 'sips'));
      batch.set(docRef, { ...s, id: docRef.id, userId: user.uid });
    });
    await batch.commit();
  };

  const handleOverwriteFds = async (newFds: Omit<Fd, 'id' | 'userId'>[]) => {
    if (!user) return;
    if (user.uid.startsWith('guest_offline_')) {
      const updated = newFds.map(f => ({
        ...f,
        id: 'f_' + Math.random().toString(36).substring(2, 11),
        userId: user.uid
      } as Fd));
      setFds(updated);
      localStorage.setItem(`fds_${user.uid}`, JSON.stringify(updated));
      return;
    }
    const batch = writeBatch(db);
    const q = query(collection(db, 'fds'), where('userId', '==', user.uid));
    const snap = await getDocs(q);
    snap.forEach((d) => batch.delete(d.ref));
    newFds.forEach((f) => {
      const docRef = doc(collection(db, 'fds'));
      batch.set(docRef, { ...f, id: docRef.id, userId: user.uid });
    });
    await batch.commit();
  };

  // PIN security operations
  const handleSavePin = async () => {
    if (!user) return;
    if (newPin.length !== 4 || isNaN(parseInt(newPin))) {
      toast.error('PIN must be 4 digits numeric.');
      return;
    }
    if (newPin !== confirmPin) {
      toast.error('PIN confirms mismatch.');
      return;
    }
    const hashedPin = await hashPIN(newPin);
    if (user.uid.startsWith('guest_offline_')) {
      const updated = { ...userSettings, pin: hashedPin } as UserSettings;
      setUserSettings(updated);
      localStorage.setItem(`settings_${user.uid}`, JSON.stringify(updated));
      setPinSetupActive(false);
      setNewPin('');
      setConfirmPin('');
      toast.success('Security PIN configured successfully!');
      return;
    }
    const docRef = doc(db, 'usersettings', user.uid);
    await setDoc(docRef, { id: user.uid, pin: hashedPin }, { merge: true });
    setPinSetupActive(false);
    setNewPin('');
    setConfirmPin('');
    toast.success('Security PIN configured successfully!');
  };

  const handleVerifyUnlock = async () => {
    if (userSettings && userSettings.pin) {
      const hashedInput = await hashPIN(pinValue);
      if (pinValue === userSettings.pin || hashedInput === userSettings.pin) {
        // Auto-migrate plaintext PIN to hashed PIN
        if (pinValue === userSettings.pin && !user.uid.startsWith('guest_offline_')) {
           setDoc(doc(db, 'usersettings', user.uid), { id: user.uid, pin: hashedInput }, { merge: true });
        }
        setIsLocked(false);
        setPinValue('');
        sessionStorage.setItem('investmant_unlocked', 'true');
      } else {
        toast.error('Oops, security authorization invalid. Retry PIN entry.');
        setPinValue('');
      }
    }
  };

  const handleBiometricUnlock = () => {
    setIsLocked(false);
    setPinValue('');
    sessionStorage.setItem('investmant_unlocked', 'true');
  };

  const handleNumpadPress = (num: string) => {
    if (pinValue.length < 4) {
      const nextPin = pinValue + num;
      setPinValue(nextPin);
      // Auto trigger verification if enters 4 digit
      if (nextPin.length === 4) {
        setTimeout(async () => {
          if (userSettings) {
            const hashedInput = await hashPIN(nextPin);
            if (nextPin === userSettings.pin || hashedInput === userSettings.pin) {
              if (nextPin === userSettings.pin && !user?.uid.startsWith('guest_offline_')) {
                 setDoc(doc(db, 'usersettings', user?.uid!), { id: user?.uid, pin: hashedInput }, { merge: true });
              }
              setIsLocked(false);
              setPinValue('');
              sessionStorage.setItem('investmant_unlocked', 'true');
            } else {
              toast.error('Incorrect security PIN. Access denied.');
              setPinValue('');
            }
          }
        }, 150);
      }
    }
  };

  // Sign-In Google action wrapper
  const handleGoogleSignIn = () => {
    localStorage.removeItem('isOfflineMode');
    signInWithGoogle().catch((err) => {
      console.error(err);
      const errorMsg = err?.message || '';
      if (errorMsg.includes('unauthorized-domain')) {
        toast.error('Domain Not Authorized: Please add this website URL to Firebase Console -> Authentication -> Settings -> Authorized Domains.');
      } else {
        toast.error(`Authentication Error: ${errorMsg}\n\nMake sure popups are allowed and try again.`);
      }
    });
  };

  const handleMigrateGuestData = async () => {
    if (!pendingMigrationData || !user) return;
    setMigrationProgress('Migrating details to cloud...');
    try {
      const targetUid = user.uid;
      const { data } = pendingMigrationData;

      // Firestore Batch write
      const batch = writeBatch(db);

      // Migrate transactions
      data.transactions.forEach((tx: any) => {
        const docRef = doc(collection(db, 'transactions'));
        const { id, userId, ...rest } = tx;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate pendingPayments
      data.pendingPayments.forEach((pay: any) => {
        const docRef = doc(collection(db, 'pendingPayments'));
        const { id, userId, ...rest } = pay;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate savingsGoals
      data.savingsGoals.forEach((goal: any) => {
        const docRef = doc(collection(db, 'savingsGoals'));
        const { id, userId, ...rest } = goal;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate budgetLimits
      data.budgetLimits.forEach((lim: any) => {
        const docRef = doc(collection(db, 'budgetLimits'));
        const { id, userId, ...rest } = lim;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate holdings
      data.holdings.forEach((h: any) => {
        const docRef = doc(collection(db, 'holdings'));
        const { id, userId, ...rest } = h;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate realizedTrades
      data.realizedTrades.forEach((rt: any) => {
        const docRef = doc(collection(db, 'realizedTrades'));
        const { id, userId, ...rest } = rt;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate sips
      data.sips.forEach((s: any) => {
        const docRef = doc(collection(db, 'sips'));
        const { id, userId, ...rest } = s;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate fds
      data.fds.forEach((f: any) => {
        const docRef = doc(collection(db, 'fds'));
        const { id, userId, ...rest } = f;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate watchlist
      data.watchlist.forEach((w: any) => {
        const docRef = doc(collection(db, 'watchlist'));
        const { id, userId, ...rest } = w;
        batch.set(docRef, { ...rest, id: docRef.id, userId: targetUid });
      });

      // Migrate settings if there is custom settings
      if (data.userSettings) {
        const docRef = doc(db, 'usersettings', targetUid);
        const { id, ...rest } = data.userSettings;
        batch.set(docRef, { ...rest, id: targetUid }, { merge: true });
      }

      await batch.commit();

      // Clear local memory data
      const oldGuestId = pendingMigrationData.guestId;
      localStorage.removeItem(`tx_${oldGuestId}`);
      localStorage.removeItem(`pay_${oldGuestId}`);
      localStorage.removeItem(`goals_${oldGuestId}`);
      localStorage.removeItem(`limits_${oldGuestId}`);
      localStorage.removeItem(`holdings_${oldGuestId}`);
      localStorage.removeItem(`realized_trades_${oldGuestId}`);
      localStorage.removeItem(`sips_${oldGuestId}`);
      localStorage.removeItem(`fds_${oldGuestId}`);
      localStorage.removeItem(`watchlist_${oldGuestId}`);
      localStorage.removeItem(`settings_${oldGuestId}`);
      localStorage.removeItem('isOfflineMode');
      localStorage.removeItem('guest_user_id');

      setPendingMigrationData(null);
      setMigrationProgress('');
      toast.success('Congratulations! All your guest data has been successfully migrated to your Google Account. Offline mode deactivated and secured in Cloud Firestore.');
    } catch (e: any) {
      console.error(e);
      setMigrationProgress('');
      toast.error('Error during data migration: ' + e.message);
    }
  };

  const handleCancelMigration = () => {
    localStorage.removeItem('isOfflineMode');
    localStorage.removeItem('guest_user_id');
    setPendingMigrationData(null);
  };

  const handleGuestSignIn = () => {
    let guestId = localStorage.getItem('guest_user_id');
    if (!guestId) {
      guestId = 'guest_offline_' + Math.random().toString(36).substring(2, 11);
      localStorage.setItem('guest_user_id', guestId);
    }
    const guestUserObj = {
      uid: guestId,
      email: 'guest@investmant.local',
      displayName: 'Guest Account',
      isAnonymous: true,
      emailVerified: false,
      photoURL: ''
    } as any;

    localStorage.setItem('isOfflineMode', 'true');
    setUser(guestUserObj);
    setAuthLoading(false);
  };

  const handleLogout = () => {
    localStorage.removeItem('isOfflineMode');
    resetCloudSyncInterceptor();
    hasAppliedInitialLock.current = false;
    firebaseLogout().then(() => {
      setUser(null);
    }).catch((err) => {
      console.warn("Logout error:", err);
      setUser(null);
    });
  };

  // Fullscreen Loading spinner
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center">
        <div className="h-10 w-10 border-4 border-slate-300 border-t-slate-900 rounded-full animate-spin" />
        <p className="mt-2 text-xs font-bold text-slate-900">Loading...</p>
      </div>
    );
  }

  // Login / Public Website View
  if (!user) {
    const isNative = Capacitor.isNativePlatform();
    
    return (
      <React.Suspense fallback={
        <div className="min-h-screen bg-slate-900 flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-500"></div>
        </div>
      }>
        <Routes>
          {!isNative && (
            <Route element={<WebsiteLayout />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/about" element={<AboutUs />} />
              <Route path="/privacy" element={<PrivacyPolicy />} />
              <Route path="/terms" element={<TermsConditions />} />
              <Route path="/cookies" element={<CookiesPolicy />} />
              <Route path="/contact" element={<ContactUs />} />
            </Route>
          )}
          <Route path="/market" element={<div className="h-screen w-screen overflow-hidden"><ResearchTerminal livePrices={livePrices} holdings={unifiedHoldings} userSettings={userSettings} onUpdateSettings={handleUpdateSmartApiSettings} /></div>} />
          <Route path="/terminal" element={<div className="h-[100dvh] w-screen overflow-hidden bg-[#0f0f0f]"><StockTerminal /></div>} />
          <Route path="/login" element={
            <LoginScreen
              handleGuestSignIn={handleGuestSignIn}
              handleGoogleSignIn={handleGoogleSignIn}
              showCustomLoginConfig={showCustomLoginConfig}
              setShowCustomLoginConfig={setShowCustomLoginConfig}
              customLoginClientId={customLoginClientId}
              setCustomLoginClientId={setCustomLoginClientId}
              handleCustomOauthLogin={handleCustomOauthLogin}
              loginManualToken={loginManualToken}
              setLoginManualToken={setLoginManualToken}
              handleApplyLoginManualToken={handleApplyLoginManualToken}
            />
          } />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <Toaster position="bottom-center" />
      </React.Suspense>
    );
  }

  // Interactive Local PIN Lock Dialog
  if (isLocked && userSettings?.pin) {
    return (
      <PinLockScreen
        pinValue={pinValue}
        setPinValue={setPinValue}
        handleNumpadPress={handleNumpadPress}
        handleLogout={handleLogout}
        handleUnlock={handleBiometricUnlock}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col overflow-x-hidden selection:bg-slate-900 selection:text-white">
      <Toaster position="top-right" toastOptions={{ className: 'text-sm font-bold', style: { borderRadius: '12px', background: '#334155', color: '#fff' } }} />

      {/* Top Navigation */}
      {activeTab !== 'market' && (
        <Header
          user={user}
          currentWorkspace={currentWorkspace}
          setCurrentWorkspace={setCurrentWorkspace}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          exportFullLedgerToCSV={() => exportFullLedgerToCSV(transactions, unifiedHoldings, sips, fds)}
          pinSetupActive={pinSetupActive}
          setPinSetupActive={setPinSetupActive}
          userSettings={userSettings}
          handleLogout={handleLogout}
          onOpenNotifications={() => setIsNotificationOpen(true)}
          onOpenNavDrawer={() => setIsNavDrawerOpen(true)}
          unreadCount={
            recurringBills.filter(b => b.nextDueDate <= new Date().toISOString().split('T')[0]).length +
            pendingPayments.filter(p => !p.completed && p.dueDate <= new Date().toISOString().split('T')[0]).length +
            appNotifications.filter(n => !n.read).length
          }
        />
      )}

      {/* PIN Lock Settings Form (Expandable Popover Dialog) */}
      <AnimatePresence>
        {pinSetupActive && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-white border-b border-slate-200 bg-linear-to-b from-slate-50 to-white py-2.5 px-2.5 z-40 relative shadow-sm"
          >
            <div className="max-w-xs mx-auto flex flex-col gap-3 text-xs ">
              <div className="text-center">
                <h4 className="font-semibold text-slate-950 flex items-center justify-center gap-1 text-sm">
                  <Lock size={14} className="text-slate-900" />
                  {userSettings?.pin ? 'Modify Security Lock PIN' : 'Initialize App Protection PIN'}
                </h4>
                <p className="text-xs text-slate-900 mt-0.5">Protect your investment sheets. Input exactly 4 digits.</p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-900 font-bold text-xs mb-1">Choose 4-digit pin</label>
                  <input
                    type="password"
                    maxLength={4}
                    placeholder="••••"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-center"
                  />
                </div>

                <div>
                  <label className="block text-slate-900 font-bold text-xs mb-1">Confirm pin</label>
                  <input
                    type="password"
                    maxLength={4}
                    placeholder="••••"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                    className="w-full bg-white border border-slate-200 rounded-lg p-1.5 font-bold text-center"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-2 mt-1">
                <button
                  type="button"
                  onClick={() => setPinSetupActive(false)}
                  className="px-2.5 py-1.5 border border-slate-200 text-slate-900 rounded-xl text-xs font-medium cursor-pointer hover:bg-slate-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSavePin}
                  className="px-2.5 py-1.5 bg-slate-900 text-white rounded-xl text-xs font-medium cursor-pointer hover:bg-slate-800 active:bg-slate-950 transition-colors"
                >
                  Save PIN
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Sticky Bar - Redesigned to show the Workspace Switcher + Horizontally scrollable row containing all tabs */}
      {location.pathname !== '/market' && location.pathname !== '/terminal' && (
        <BottomNavigation
          currentWorkspace={currentWorkspace}
          setCurrentWorkspace={setCurrentWorkspace}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
        />
      )}

      {/* Primary Display Content Container */}
      <main className={`w-full grow ${location.pathname === '/market' || location.pathname === '/terminal' ? '' : 'w-full mx-auto px-2 sm:px-3 lg:px-4 mt-3 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-6'}`}>
        <div className="transition-all duration-300 h-full">
          <ErrorBoundary>
            <React.Suspense fallback={<div className="flex h-64 items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-emerald-500"></div></div>}>
              <Routes>
                <Route path="/about" element={<AboutUs />} />
                <Route path="/privacy" element={<PrivacyPolicy />} />
                <Route path="/terms" element={<TermsConditions />} />
                <Route path="/cookies" element={<CookiesPolicy />} />
                <Route path="/contact" element={<ContactUs />} />

                {/* Quicko OAuth Callback Route */}
                <Route path="/quicko-callback" element={
                  <React.Suspense fallback={<div className="flex h-screen items-center justify-center bg-gray-900 text-white"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-emerald-500"></div></div>}>
                    <QuickoCallback />
                  </React.Suspense>
                } />

                <Route path="/" element={<Navigate to={currentWorkspace === 'ledger' ? '/dashboard' : currentWorkspace === 'research' ? '/market-data' : currentWorkspace === 'crypto' ? '/crypto-wallet' : currentWorkspace === 'quicko' ? '/quicko-kyc' : currentWorkspace === 'propfirm' ? '/propfirm-dashboard' : '/portfolio'} replace />} />
                <Route path="/crypto-wallet" element={<CryptoWalletView activeTab="dashboard" />} />
                <Route path="/crypto-send" element={<CryptoWalletView activeTab="send" />} />
                <Route path="/crypto-receive" element={<CryptoWalletView activeTab="receive" />} />
                <Route path="/crypto-security" element={<CryptoWalletView activeTab="security" />} />
                <Route path="/quicko" element={<Navigate to="/quicko-kyc" replace />} />
                <Route path="/quicko-kyc" element={<div className="p-2 sm:p-3"><PanVerification /></div>} />
                <Route path="/quicko-bank" element={<div className="p-2 sm:p-3"><BankVerification /></div>} />
                <Route path="/quicko-aadhaar" element={<div className="p-2 sm:p-3"><AadhaarVerification /></div>} />
                <Route path="/quicko-gstin" element={<div className="p-2 sm:p-3"><GstinSearch /></div>} />
                <Route path="/quicko-brokerage" element={<div className="p-2 sm:p-3"><BrokerageParser /></div>} />
                <Route path="/quicko-connect" element={<div className="p-2 sm:p-3"><QuickoConnect /></div>} />
                <Route path="/dashboard" element={<Dashboard
                  transactions={transactions}
                  pendingPayments={pendingPayments}
                  savingsGoals={savingsGoals}
                  budgetLimits={budgetLimits}
                  holdings={unifiedHoldings}
                  sips={sips}
                  fds={fds}
                  ccBills={ccBills}
                  ccEmis={ccEmis}
                  physicalAssets={physicalAssets}
                  brokerFunds={brokerFunds}
                  selectedMonth={selectedMonth}
                  onMonthChange={setSelectedMonth}
                  onNavigateToTab={setActiveTab}
                  livePrices={livePrices}
                  userId={user?.uid}
                />} />

                <Route path="/analytics" element={<AnalyticsDashboard
                  transactions={transactions}
                  bankAccounts={bankAccounts}
                  holdings={unifiedHoldings}
                  fds={fds}
                  sips={sips}
                  pendingPayments={pendingPayments}
                  brokerFunds={brokerFunds}
                  ccBills={ccBills}
                  ccEmis={ccEmis}
                  livePrices={livePrices}
                />} />

                <Route path="/portfolio" element={<PortfolioTracker
                  holdings={unifiedHoldings}
                  realizedTrades={[...realizedTrades, ...(brokerRealizedTrades || [])]}
                  watchlist={watchlist}
                  onAddHolding={handleAddHolding}
                  onDeleteHolding={handleDeleteHolding}
                  onUpdateHolding={handleUpdateHolding}
                  onAddRealizedTrade={handleAddRealizedTrade}
                  onAddToWatchlist={handleAddToWatchlist}
                  onRemoveFromWatchlist={handleRemoveFromWatchlist}
                  userSettings={userSettings}
                  onUpdateSmartApiSettings={handleUpdateSmartApiSettings}
                  livePrices={livePrices}
                  refreshPrices={refreshPrices}
                  loadingPrices={loadingPrices}
                  brokerFunds={brokerFunds}
                  brokerOrders={brokerOrders}
                  isSyncingBrokerData={isSyncing}
                  onRefreshBrokerData={refreshBrokerData}
                />} />

                <Route path="/watchlist" element={<PortfolioTracker
                  holdings={unifiedHoldings}
                  realizedTrades={[...realizedTrades, ...(brokerRealizedTrades || [])]}
                  watchlist={watchlist}
                  onAddHolding={handleAddHolding}
                  onDeleteHolding={handleDeleteHolding}
                  onUpdateHolding={handleUpdateHolding}
                  onAddRealizedTrade={handleAddRealizedTrade}
                  onAddToWatchlist={handleAddToWatchlist}
                  onRemoveFromWatchlist={handleRemoveFromWatchlist}
                  userSettings={userSettings}
                  onUpdateSmartApiSettings={handleUpdateSmartApiSettings}
                  livePrices={livePrices}
                  refreshPrices={refreshPrices}
                  loadingPrices={loadingPrices}
                  brokerFunds={brokerFunds}
                  brokerOrders={brokerOrders}
                  isSyncingBrokerData={isSyncing}
                  onRefreshBrokerData={refreshBrokerData}
                  initialTab="watchlist"
                />} />

                <Route path="/market-data" element={<MarketView />} />
                <Route path="/market" element={<ResearchTerminal livePrices={livePrices} holdings={unifiedHoldings} userSettings={userSettings} onUpdateSettings={handleUpdateSmartApiSettings} />} />
                <Route path="/terminal" element={<StockTerminal />} />

                <Route path="/sips" element={<SipTracker
                  sips={sips}
                  onAddSip={handleAddSip}
                  onDeleteSip={handleDeleteSip}
                  onEditSip={handleEditSip}
                />} />

                <Route path="/fds" element={<FdRdTracker
                  fds={fds}
                  onAddFd={handleAddFd}
                  onDeleteFd={handleDeleteFd}
                  onEditFd={handleEditFd}
                />} />

                <Route path="/tax" element={<TaxCapitalGains
                  holdings={unifiedHoldings}
                  livePrices={livePrices}
                  userSettings={userSettings}
                  onUpdateSettings={handleUpdateSmartApiSettings}
                />} />

                <Route path="/forecaster" element={<WealthForecaster
                  fds={fds}
                  sips={sips}
                  holdings={unifiedHoldings}
                  livePrices={livePrices}
                  physicalAssets={physicalAssets}
                  bankAccounts={bankAccounts}
                />} />

                <Route path="/transactions" element={<TransactionTracker
                  transactions={transactions}
                  onAddTransaction={handleAddTransaction}
                  onEditTransaction={handleEditTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                  pendingPayments={pendingPayments}
                  recurringBills={recurringBills}
                  bankAccounts={bankAccounts}
                  onAddBankAccount={handleAddBankAccount}
                  onEditBankAccount={handleEditBankAccount}
                  onDeleteBankAccount={handleDeleteBankAccount}
                  onAutoPayPending={async (id) => {
                    const p = pendingPayments.find(x => x.id === id);
                    if (p) await handleEditPayment(id, { completed: true });
                  }}
                  onAutoPayRecurring={async (id) => {
                    const b = recurringBills.find(x => x.id === id);
                    if (b) {
                      await handleAddTransaction({
                        type: b.type || 'expense',
                        category: b.category,
                        amount: b.amount,
                        date: new Date().toISOString().split('T')[0],
                        notes: b.type === 'income' ? `Auto-logged income: ${b.title}` : `Auto-paid bill: ${b.title}`,
                        bankAccountId: b.bankAccountId
                      });
                      const nextDate = new Date(b.nextDueDate);
                      if (b.frequency === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
                      else nextDate.setFullYear(nextDate.getFullYear() + 1);
                      await handleEditRecurringBill(b.id, { nextDueDate: nextDate.toISOString().split('T')[0] });
                    }
                  }}
                />} />

                <Route path="/pending" element={<PendingPayments
                  user={user}
                  pendingPayments={pendingPayments}
                  onAddPayment={handleAddPayment}
                  onEditPayment={handleEditPayment}
                  onDeletePayment={handleDeletePayment}
                  onNavigateToTab={setActiveTab}
                  bankAccounts={bankAccounts}
                  onAddGlobalTransaction={handleAddTransaction}
                  onDeleteGlobalTransaction={handleDeleteTransaction}
                />} />

                <Route path="/ledger" element={<LedgerPage user={user} />} />

                <Route path="/savings" element={<SavingsGoals
                  savingsGoals={savingsGoals}
                  onAddGoal={handleAddGoal}
                  onEditGoal={handleEditGoal}
                  onDeleteGoal={handleDeleteGoal}
                />} />

                <Route path="/credit-cards" element={<CreditCardsEMI user={user} ccBills={ccBills} ccEmis={ccEmis} bankAccounts={bankAccounts} onAddGlobalTransaction={handleAddTransaction} />} />

                <Route path="/bank-profiles" element={<BankProfiles
                  bankAccounts={bankAccounts}
                  transactions={transactions}
                  onAddBankAccount={handleAddBankAccount}
                  onEditBankAccount={handleEditBankAccount}
                  onDeleteBankAccount={handleDeleteBankAccount}
                  onNavigateToTab={setActiveTab}
                  onAddTransaction={handleAddTransaction}
                />} />

                <Route path="/assets" element={<PhysicalAssetsManager
                  assets={physicalAssets}
                  onAdd={handleAddPhysicalAsset}
                  onEdit={handleEditPhysicalAsset}
                  onDelete={handleDeletePhysicalAsset}
                />} />

                <Route path="/budgets" element={<BudgetLimits
                  budgetLimits={budgetLimits}
                  transactions={transactions}
                  onAddLimit={handleAddLimit}
                  onDeleteLimit={handleDeleteLimit}
                  selectedMonth={selectedMonth}
                  onMonthChange={setSelectedMonth}
                />} />

                <Route path="/sheets" element={<GoogleSheetsSync
                  transactions={transactions}
                  holdings={unifiedHoldings}
                  sips={sips}
                  fds={fds}
                  userSettings={userSettings}
                  onUpdateUserSettings={handleUpdateSmartApiSettings}
                  onReloadData={() => {
                    console.log('Google Sheets Sync completed data refresh.');
                  }}
                  onNavigateToTab={setActiveTab}
                  onOverwriteTransactions={handleOverwriteTransactions}
                  onOverwriteHoldings={handleOverwriteHoldings}
                  onOverwriteSips={handleOverwriteSips}
                  onOverwriteFds={handleOverwriteFds}
                />} />

                <Route path="/contacts" element={<ContactsManager
                  user={user}
                  pendingPayments={pendingPayments}
                  transactions={transactions}
                  onAddPayment={handleAddPayment}
                  onNavigateToTab={setActiveTab}
                />} />

                <Route path="/settings" element={<SettingsManager
                  user={user}
                  userSettings={userSettings}
                  onUpdateUserSettings={handleUpdateSmartApiSettings}
                  onNavigateToTab={setActiveTab}
                  notificationPermission={permission}
                  onRequestNotificationPermission={requestPermission}
                  pushTokenSynced={tokenSynced}
                  pushTokenError={tokenError}
                  onSyncPushDevice={syncPushDevice}
                />} />

                <Route path="/whatsapp" element={<WhatsAppAutomation
                  user={user}
                  userSettings={userSettings}
                  onUpdateUserSettings={handleUpdateSmartApiSettings}
                  permission={permission}
                  onRequestPermission={requestPermission}
                  pushTokenSynced={tokenSynced}
                  pushTokenError={tokenError}
                  onSyncPushDevice={syncPushDevice}
                />} />

                <Route path="/tasks" element={<TasksSection
                  tasks={scheduledTasks}
                  onAddTask={handleAddTask}
                  onCompleteTask={handleCompleteTask}
                  onDeleteTask={handleDeleteTask}
                  onUpdateTask={handleUpdateTask}
                  userEmail={user?.email || ''}
                />} />

                <Route path="/recurring-bills" element={<RecurringBills
                  recurringBills={recurringBills}
                  bankAccounts={bankAccounts}
                  onAddBill={handleAddRecurringBill}
                  onEditBill={handleEditRecurringBill}
                  onDeleteBill={handleDeleteRecurringBill}
                />} />

                <Route path="/workspace" element={<WorkspaceSuite
                  user={user}
                  onNavigateToTab={setActiveTab}
                />} />

                <Route path="/brokers" element={<BrokerManager
                  user={user}
                />} />

                <Route path="/propfirm-dashboard" element={<PropFirmDashboard accounts={propFirmAccounts} payouts={propFirmPayouts} challenges={propFirmChallenges} />} />
                <Route path="/propfirm-challenges" element={<PropFirmChallenges user={user} challenges={propFirmChallenges} setChallenges={setPropFirmChallenges} accounts={propFirmAccounts} setAccounts={setPropFirmAccounts} firmNames={uniqueFirmNames} />} />
                <Route path="/propfirm-accounts" element={<PropFirmAccounts user={user} accounts={propFirmAccounts} setAccounts={setPropFirmAccounts} firmNames={uniqueFirmNames} payouts={propFirmPayouts} />} />
                <Route path="/propfirm-payouts" element={<PropFirmPayouts user={user} payouts={propFirmPayouts} accounts={propFirmAccounts} setPayouts={setPropFirmPayouts} setAccounts={setPropFirmAccounts} bankAccounts={bankAccounts} onAddTransaction={handleAddTransaction} firmNames={uniqueFirmNames} />} />

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </React.Suspense>
          </ErrorBoundary>
        </div>

      </main>

      {/* Toasts overlay notifications on overdue task alarms */}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-1 max-w-sm w-full pointer-events-none">
        <AnimatePresence>
          {activeToasts.map((toast) => (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 30, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.15 } }}
              className="bg-slate-900 text-white rounded-lg p-2 shadow-xl border border-slate-700 pointer-events-auto flex gap-1.5 items-start justify-between"
            >
              <div className="grow space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-400">
                  <AlertTriangle className="w-4 h-4 text-indigo-400 shrink-0" />
                  <span>DUE RELEASE WARNING</span>
                </div>
                <p className="text-xs font-medium leading-relaxed text-slate-100">
                  {toast.message}
                </p>
              </div>
              <div className="flex flex-col gap-1 ml-2">
                <button
                  onClick={() => {
                    setSnoozingTask({ id: toast.id, title: toast.title });
                    const now = new Date();
                    setSnoozeDate(now.toISOString().substring(0, 10));
                    setSnoozeTime(now.toTimeString().substring(0, 5));
                    setActiveToasts((prev) => prev.filter((t) => t.id !== toast.id));
                  }}
                  className="px-2 py-1 text-xs font-medium bg-slate-800 text-slate-200 hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                >
                  Snooze
                </button>
                <button
                  onClick={() => setActiveToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-slate-500 hover:text-white p-1 hover:bg-slate-800 rounded-xl transition-all cursor-pointer flex justify-center items-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Snooze Modal */}
      <AnimatePresence>
        {snoozingTask && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-100 flex items-center justify-center bg-black/60 p-4"
          >
            <motion.div initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} className="bg-white rounded-2xl p-4 w-full max-w-xs shadow-xl space-y-3">
              <h3 className="font-bold text-slate-900">Snooze Task</h3>
              <p className="text-xs text-slate-900">Select a new date and time for: <br /><b className="text-slate-950">{snoozingTask.title}</b></p>
              <div className="space-y-2 pt-1">
                <input type="date" value={snoozeDate} onChange={e => setSnoozeDate(e.target.value)} className="w-full text-sm p-2 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-400" />
                <input type="time" value={snoozeTime} onChange={e => setSnoozeTime(e.target.value)} className="w-full text-sm p-2 border border-slate-200 rounded-xl focus:outline-none focus:border-slate-400" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 mt-2">
                <button onClick={() => setSnoozingTask(null)} className="px-3 py-1.5 text-xs font-medium text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer">Cancel</button>
                <button
                  onClick={async () => {
                    if (!snoozeDate || !snoozeTime) return toast.error("Please select date and time.");
                    try {
                      const d = new Date(`${snoozeDate}T${snoozeTime}`);
                      await updateDoc(doc(db, 'tasks', snoozingTask.id), {
                        dueDate: Timestamp.fromDate(d),
                        notified: false
                      });
                      setActiveToasts((prev) => prev.filter(t => t.id !== snoozingTask.id));
                      setSnoozingTask(null);
                    } catch (e) { toast.error("Failed to snooze: " + e); }
                  }}
                  className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-xl hover:bg-slate-800 font-medium cursor-pointer">
                  Save & Snooze
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <NotificationCenter
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
        recurringBills={recurringBills}
        pendingPayments={pendingPayments}
        appNotifications={appNotifications}
        onMarkNotificationRead={handleMarkNotificationRead}
        onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
        onPayBill={async (b) => {
          await handleAddTransaction({
            type: b.type || 'expense',
            category: b.category,
            amount: b.amount,
            date: new Date().toISOString().split('T')[0],
            notes: b.type === 'income' ? `Auto-logged income: ${b.title}` : `Auto-paid bill: ${b.title}`,
            bankAccountId: b.bankAccountId
          });
          const nextDate = new Date(b.nextDueDate);
          if (b.frequency === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
          else nextDate.setFullYear(nextDate.getFullYear() + 1);
          await handleEditRecurringBill(b.id, { nextDueDate: nextDate.toISOString().split('T')[0] });
        }}
        onSkipBill={async (b, customDate) => {
          let nextDateStr = '';
          if (customDate) {
            nextDateStr = customDate;
          } else {
            const nextDate = new Date(b.nextDueDate);
            if (b.frequency === 'monthly') nextDate.setMonth(nextDate.getMonth() + 1);
            else nextDate.setFullYear(nextDate.getFullYear() + 1);
            nextDateStr = nextDate.toISOString().split('T')[0];
          }
          await handleEditRecurringBill(b.id, { nextDueDate: nextDateStr });
        }}
        onPayPending={async (p) => {
          try {
            await handleAddTransaction({
              type: p.type === 'owed' ? 'refund' : 'expense',
              category: 'Others',
              amount: p.amount,
              date: new Date().toISOString().split('T')[0],
              notes: `Settled pending: ${p.person} - ${p.notes || ''}`
            });
            await handleEditPayment(p.id, { completed: true });
          } catch (err) {
            console.error("Failed to pay pending:", err);
            toast.error("Failed to mark as paid");
          }
        }}
        onRejectPending={async (p) => {
          await handleDeletePayment(p.id);
        }}
        onReschedulePending={async (p, newDate) => {
          await handleEditPayment(p.id, { dueDate: newDate });
        }}
      />

      <NavigationDrawer
        isOpen={isNavDrawerOpen}
        onClose={() => setIsNavDrawerOpen(false)}
        currentWorkspace={currentWorkspace}
        setCurrentWorkspace={setCurrentWorkspace}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
      />

      {/* MODAL: Guest to Cloud Firestore Database Migration Wizard */}
      <MigrationModal
        pendingMigrationData={pendingMigrationData}
        user={user}
        migrationProgress={migrationProgress}
        handleCancelMigration={handleCancelMigration}
        handleMigrateGuestData={handleMigrateGuestData}
      />

    </div>
  );
}

