import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  MessageCircle,
  QrCode,
  RefreshCw,
  LogOut,
  Plus,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Bell,
  Power,
  CheckCircle2,
  Clock,
  Save,
  Edit3,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type {
  UserSettings,
  WhatsAppAutomationConfig,
  WhatsAppConnectionState,
  WhatsAppLogEntry,
  WhatsAppNotificationPrefs,
  WhatsAppRule,
} from '../types';
import {
  whatsappApi,
  type WhatsAppStatusResponse,
} from '../services/whatsappApi';
import WhatsAppNotificationPrefsCard from './WhatsAppNotificationPrefsCard';

interface WhatsAppAutomationProps {
  user: any;
  userSettings: UserSettings | null;
  onUpdateUserSettings: (settings: Partial<UserSettings>) => Promise<void>;
  permission: NotificationPermission;
  onRequestPermission: () => Promise<boolean>;
  pushTokenSynced?: boolean;
  pushTokenError?: string | null;
  onSyncPushDevice?: () => Promise<boolean>;
}

type SectionTab = 'overview' | 'logs' | 'alerts';

const STATE_META: Record<
  WhatsAppConnectionState,
  { label: string; color: string; bg: string; dot: string }
> = {
  connected: { label: 'Connected', color: 'text-[#089981]', bg: 'bg-[#089981]/10', dot: 'bg-[#089981]' },
  qr_ready: { label: 'Scan QR', color: 'text-[#2962ff]', bg: 'bg-[#2962ff]/10', dot: 'bg-[#2962ff]' },
  initializing: { label: 'Starting...', color: 'text-[#2962ff]', bg: 'bg-[#2962ff]/10', dot: 'bg-[#2962ff]' },
  authenticated: { label: 'Syncing...', color: 'text-[#089981]', bg: 'bg-[#089981]/10', dot: 'bg-[#089981]' },
  reconnecting: { label: 'Reconnecting', color: 'text-[#f59e0b]', bg: 'bg-[#f59e0b]/10', dot: 'bg-[#f59e0b]' },
  auth_failure: { label: 'Session Expired', color: 'text-[#f23645]', bg: 'bg-[#f23645]/10', dot: 'bg-[#f23645]' },
  error: { label: 'Error', color: 'text-[#f23645]', bg: 'bg-[#f23645]/10', dot: 'bg-[#f23645]' },
  unavailable: { label: 'No Browser Runtime', color: 'text-[#6a6d78]', bg: 'bg-[#f0f3fa]', dot: 'bg-[#6a6d78]' },
  disconnected: { label: 'Disconnected', color: 'text-[#6a6d78]', bg: 'bg-[#f0f3fa]', dot: 'bg-[#6a6d78]' },
};

const EMPTY_RULE_FORM: Omit<WhatsAppRule, 'id'> = {
  name: '',
  enabled: true,
  matchType: 'contains',
  keyword: '',
  contactPhone: '',
  replyText: '',
  cooldownSec: undefined,
};

function fmtTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function WhatsAppAutomation({
  user,
  userSettings,
  onUpdateUserSettings,
  permission,
  onRequestPermission,
  pushTokenSynced,
  pushTokenError,
  onSyncPushDevice,
}: WhatsAppAutomationProps) {
  const [section, setSection] = useState<SectionTab>('overview');
  const [status, setStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [config, setConfig] = useState<WhatsAppAutomationConfig | null>(null);
  const [logs, setLogs] = useState<WhatsAppLogEntry[]>([]);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Rule editor state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [ruleForm, setRuleForm] = useState<Omit<WhatsAppRule, 'id'>>(EMPTY_RULE_FORM);

  const loadStatus = useCallback(async () => {
    try {
      const s = await whatsappApi.getStatus();
      setStatus(s);
      setBackendError(null);
    } catch (err: any) {
      setBackendError(err?.message || 'WhatsApp backend unreachable');
    }
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const c = await whatsappApi.getConfig();
      setConfig(c);
    } catch {
      // status call already surfaces backend reachability
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const res = await whatsappApi.getLogs(80);
      setLogs(res.logs || []);
    } catch {
      // ignore if unreachable
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await Promise.all([loadStatus(), loadConfig(), loadLogs()]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [loadStatus, loadConfig, loadLogs, user?.uid]);

  // Adaptive polling: fast during QR/connect transitions, relaxed when idle/connected
  useEffect(() => {
    const isTransitioning =
      status?.state === 'initializing' ||
      status?.state === 'qr_ready' ||
      status?.state === 'authenticated' ||
      status?.state === 'reconnecting';
    const intervalMs = isTransitioning ? 3000 : 12000;
    const timer = setInterval(() => {
      loadStatus();
      if (section === 'logs') loadLogs();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [status?.state, section, loadStatus, loadLogs]);

  const handleAction = async (action: 'connect' | 'reconnect' | 'logout') => {
    if (action === 'logout' && !window.confirm('Log out WhatsApp Web and remove saved session from server?')) {
      return;
    }
    setBusyAction(action);
    try {
      const next =
        action === 'connect'
          ? await whatsappApi.connect()
          : action === 'reconnect'
          ? await whatsappApi.reconnect()
          : await whatsappApi.logout();
      setStatus(next);
      setBackendError(null);
      if (action === 'connect') toast.success('Starting WhatsApp Web session...');
      if (action === 'reconnect') toast.success('Reconnecting session...');
      if (action === 'logout') toast.success('Logged out & cleared session.');
      loadLogs();
    } catch (err: any) {
      toast.error(err?.message || `Failed to ${action}`);
    } finally {
      setBusyAction(null);
    }
  };

  const persistConfig = async (next: WhatsAppAutomationConfig, successMsg?: string) => {
    setSavingConfig(true);
    try {
      const res = await whatsappApi.saveConfig(next);
      setConfig(res.config);
      if (res.rejectedRules > 0) {
        toast.error(`${res.rejectedRules} invalid/unsafe rule(s) skipped.`);
      } else if (successMsg) {
        toast.success(successMsg);
      }
      loadStatus();
      loadLogs();
    } catch (err: any) {
      toast.error(err?.message || 'Failed saving automation settings');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleRule = async (ruleId: string) => {
    if (!config) return;
    const nextRules = config.rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r));
    await persistConfig({ ...config, rules: nextRules });
  };

  const handleDeleteRule = async (ruleId: string) => {
    if (!config) return;
    const nextRules = config.rules.filter((r) => r.id !== ruleId);
    await persistConfig({ ...config, rules: nextRules }, 'Rule removed');
  };

  const openNewRule = () => {
    setEditingRuleId(null);
    setRuleForm(EMPTY_RULE_FORM);
    setShowRuleForm(true);
  };

  const openEditRule = (rule: WhatsAppRule) => {
    setEditingRuleId(rule.id);
    setRuleForm({
      name: rule.name,
      enabled: rule.enabled,
      matchType: rule.matchType,
      keyword: rule.keyword,
      contactPhone: rule.contactPhone || '',
      replyText: rule.replyText,
      cooldownSec: rule.cooldownSec,
    });
    setShowRuleForm(true);
  };

  const handleSubmitRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config) return;
    if (!ruleForm.replyText.trim()) {
      toast.error('Reply message is required');
      return;
    }
    if (ruleForm.matchType !== 'default' && !ruleForm.keyword.trim()) {
      toast.error('Keyword or pattern is required');
      return;
    }

    const entry: WhatsAppRule = {
      id: editingRuleId || `rule_${Date.now()}`,
      name: ruleForm.name.trim() || (ruleForm.matchType === 'default' ? 'Default Reply' : ruleForm.keyword.trim()),
      enabled: ruleForm.enabled,
      matchType: ruleForm.matchType,
      keyword: ruleForm.matchType === 'default' ? '' : ruleForm.keyword.trim(),
      contactPhone: ruleForm.contactPhone?.trim() || undefined,
      replyText: ruleForm.replyText.trim(),
      cooldownSec: ruleForm.cooldownSec,
    };

    const nextRules = editingRuleId
      ? config.rules.map((r) => (r.id === editingRuleId ? entry : r))
      : [entry, ...config.rules];

    await persistConfig({ ...config, rules: nextRules }, editingRuleId ? 'Rule updated' : 'Rule added');
    setShowRuleForm(false);
    setEditingRuleId(null);
    setRuleForm(EMPTY_RULE_FORM);
  };

  const handleSaveNotifPrefs = async (next: WhatsAppNotificationPrefs) => {
    await onUpdateUserSettings({ whatsappNotifications: next });
  };

  const stateMeta = useMemo(() => {
    const s = status?.state || 'disconnected';
    return STATE_META[s] || STATE_META.disconnected;
  }, [status?.state]);

  const activeRuleCount = config?.rules?.filter((r) => r.enabled).length || 0;

  return (
    <div className="w-full space-y-3 font-sans text-[#131722]">
      {/* Compact Header Card (.card-grid-br light tint + thin hairline border) */}
      <div className="card-grid-br rounded-xl border border-[#ebedf2] p-3 sm:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/90 border border-[#ebedf2] flex items-center justify-center text-[#131722] shrink-0">
              <MessageCircle size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[16px] font-semibold text-[#131722] leading-tight">
                  WhatsApp Automation
                </h1>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${stateMeta.bg} ${stateMeta.color}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${stateMeta.dot}`} />
                  {stateMeta.label}
                </span>
              </div>
              <p className="text-[12px] text-[#6a6d78] mt-0.5">
                {status?.account?.pushname
                  ? `${status.account.pushname}${status.account.maskedPhone ? ` · ${status.account.maskedPhone}` : ''}`
                  : 'Personal WhatsApp Web QR session · auto-reply & unified alerts'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {status?.state !== 'connected' && (
              <button
                type="button"
                disabled={Boolean(busyAction) || Boolean(backendError)}
                onClick={() => handleAction('connect')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2962ff] text-white text-[12px] font-medium hover:bg-[#1e53e5] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <QrCode size={14} />
                <span>{busyAction === 'connect' ? 'Starting...' : 'Connect / QR'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={Boolean(busyAction) || Boolean(backendError)}
              onClick={() => handleAction('reconnect')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#ebedf2] text-[#131722] text-[12px] font-medium hover:bg-[#f0f3fa] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw size={13} className={busyAction === 'reconnect' ? 'animate-spin' : ''} />
              <span>Reconnect</span>
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction) || Boolean(backendError)}
              onClick={() => handleAction('logout')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#ebedf2] text-[#f23645] text-[12px] font-medium hover:bg-[#f23645]/5 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <LogOut size={13} />
              <span>Logout</span>
            </button>
          </div>
        </div>

        {/* Metrics Strip — flat translucent tiles, no heavy nested borders */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-[#e8ebf2]">
          <div className="bg-white/75 rounded-lg px-3 py-2">
            <div className="text-[11px] text-[#6a6d78]">Received</div>
            <div className="text-[15px] font-semibold tabular-nums text-[#131722]">
              {status?.stats.receivedCount ?? 0}
            </div>
          </div>
          <div className="bg-white/75 rounded-lg px-3 py-2">
            <div className="text-[11px] text-[#6a6d78]">Auto-Replied</div>
            <div className="text-[15px] font-semibold tabular-nums text-[#089981]">
              {status?.stats.repliedCount ?? 0}
            </div>
          </div>
          <div className="bg-white/75 rounded-lg px-3 py-2">
            <div className="text-[11px] text-[#6a6d78]">Active Rules</div>
            <div className="text-[15px] font-semibold tabular-nums text-[#131722]">
              {activeRuleCount}
            </div>
          </div>
          <div className="bg-white/75 rounded-lg px-3 py-2">
            <div className="text-[11px] text-[#6a6d78]">Failed</div>
            <div className="text-[15px] font-semibold tabular-nums text-[#f23645]">
              {status?.stats.failedCount ?? 0}
            </div>
          </div>
        </div>
      </div>

      {/* Honest backend / runtime notice */}
      {(backendError || status?.lastError || (status && !status.runtime.persistentSessionSupported) || (status && !status.runtime.browserAvailable)) && (
        <div className="rounded-xl border border-[#ebedf2] bg-[#f23645]/[0.04] p-3 text-[12px] text-[#131722] flex items-start gap-2.5">
          <AlertTriangle size={16} className="text-[#f23645] shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <div className="font-semibold">
              {backendError
                ? 'Backend Not Connected'
                : status?.state === 'unavailable'
                ? 'Chromium Runtime Unavailable'
                : status?.lastError
                ? 'Session Notice'
                : 'Persistence Limitation'}
            </div>
            <div className="text-[#6a6d78] leading-snug break-words">
              {backendError || status?.lastError || status?.runtime.hostingNote}
            </div>
          </div>
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex items-center gap-1.5 border-b border-[#ebedf2] pb-2">
        {(
          [
            { id: 'overview', label: 'QR & Rules', icon: QrCode },
            { id: 'logs', label: `Logs (${logs.length})`, icon: Activity },
            { id: 'alerts', label: 'Alerts', icon: Bell },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSection(tab.id);
                if (tab.id === 'logs') loadLogs();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#131722] text-white'
                  : 'bg-white border border-[#ebedf2] text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa]'
              }`}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            loadStatus();
            loadConfig();
            loadLogs();
          }}
          className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#ebedf2] bg-white text-[11px] font-medium text-[#6a6d78] hover:text-[#131722] cursor-pointer"
        >
          <RefreshCw size={12} />
          <span className="hidden xs:inline">Refresh</span>
        </button>
      </div>

      {loading && !status && !backendError ? (
        <div className="bg-white border border-[#ebedf2] rounded-xl p-8 text-center text-[13px] text-[#6a6d78]">
          Loading WhatsApp automation status...
        </div>
      ) : section === 'overview' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Left column: QR Login & Session info */}
          <div className="lg:col-span-5 space-y-3">
            <div className="bg-white border border-[#ebedf2] rounded-xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[14px] font-semibold text-[#131722]">QR Code Login</h2>
                <span className="text-[11px] text-[#6a6d78]">
                  {status?.hasSavedSession ? 'Session saved on disk' : 'No saved session'}
                </span>
              </div>

              {status?.state === 'qr_ready' && status.qrDataUrl ? (
                <div className="flex flex-col items-center gap-2.5 py-2">
                  <div className="p-2.5 bg-white border border-[#ebedf2] rounded-xl">
                    <img
                      src={status.qrDataUrl}
                      alt="WhatsApp Web QR Code"
                      className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                    />
                  </div>
                  <p className="text-[12px] text-[#6a6d78] text-center max-w-xs">
                    Open WhatsApp on your phone → Linked Devices → Link a device and scan this QR code.
                  </p>
                </div>
              ) : status?.state === 'connected' ? (
                <div className="flex flex-col items-center gap-2 py-6 text-center">
                  <CheckCircle2 size={36} className="text-[#089981]" />
                  <div className="text-[14px] font-semibold text-[#131722]">
                    Personal WhatsApp Connected
                  </div>
                  <div className="text-[12px] text-[#6a6d78]">
                    {status.account?.pushname || 'Active session'}{' '}
                    {status.account?.maskedPhone ? `(${status.account.maskedPhone})` : ''}
                  </div>
                  <div className="text-[11px] text-[#6a6d78]">
                    Connected {fmtTime(status.connectedAt)}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2.5 py-6 text-center bg-[#f8f9fd] rounded-lg">
                  <QrCode size={32} className="text-[#6a6d78]" />
                  <div className="text-[13px] font-medium text-[#131722]">
                    {status?.state === 'initializing' || status?.state === 'reconnecting'
                      ? 'Preparing headless browser & QR...'
                      : status?.state === 'auth_failure'
                      ? 'Session expired — click Connect / QR'
                      : 'Click Connect / QR to link WhatsApp Web'}
                  </div>
                  <p className="text-[11px] text-[#6a6d78] max-w-[260px]">
                    Real QR generated by whatsapp-web.js LocalAuth. Credentials stay strictly on the Node.js server disk.
                  </p>
                </div>
              )}

              <div className="mt-3 pt-3 border-t border-[#ebedf2] grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <span className="text-[#6a6d78] block">Runtime Browser</span>
                  <span className="font-medium text-[#131722]">
                    {status?.runtime.browserAvailable
                      ? status.runtime.browserSource || 'Available'
                      : 'Unavailable'}
                  </span>
                </div>
                <div>
                  <span className="text-[#6a6d78] block">Reconnects</span>
                  <span className="font-medium tabular-nums text-[#131722]">
                    {status?.reconnectAttempts ?? 0} / 5
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[#6a6d78] block">Last Event</span>
                  <span className="font-medium text-[#131722]">{fmtTime(status?.lastEventAt)}</span>
                </div>
              </div>
            </div>

            {/* Auto-Reply Engine Controls */}
            {config && (
              <div className="bg-white border border-[#ebedf2] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Power size={15} className={config.enabled ? 'text-[#089981]' : 'text-[#6a6d78]'} />
                    <h2 className="text-[14px] font-semibold text-[#131722]">Auto-Reply Engine</h2>
                  </div>
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => persistConfig({ ...config, enabled: !config.enabled })}
                    className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                      config.enabled ? 'bg-[#089981]' : 'bg-[#d1d4dc]'
                    }`}
                    aria-label="Toggle auto-reply"
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        config.enabled ? 'translate-x-[18px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-[#6a6d78]">
                    Delay (s)
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={config.replyDelaySec}
                      onChange={(e) => setConfig({ ...config, replyDelaySec: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-[#ebedf2] bg-[#f8f9fd] px-2 py-1.5 text-[12px] text-[#131722] tabular-nums"
                    />
                  </label>
                  <label className="text-[11px] text-[#6a6d78]">
                    Cooldown (s)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      value={config.cooldownSec}
                      onChange={(e) => setConfig({ ...config, cooldownSec: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-[#ebedf2] bg-[#f8f9fd] px-2 py-1.5 text-[12px] text-[#131722] tabular-nums"
                    />
                  </label>
                  <label className="text-[11px] text-[#6a6d78]">
                    Max / min
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={config.maxRepliesPerMin}
                      onChange={(e) => setConfig({ ...config, maxRepliesPerMin: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-[#ebedf2] bg-[#f8f9fd] px-2 py-1.5 text-[12px] text-[#131722] tabular-nums"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center justify-between text-[12px] text-[#131722] cursor-pointer">
                    <span>Ignore group chats (@g.us)</span>
                    <input
                      type="checkbox"
                      checked={config.ignoreGroups}
                      onChange={(e) => setConfig({ ...config, ignoreGroups: e.target.checked })}
                      className="accent-[#2962ff] w-4 h-4"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[12px] text-[#131722] cursor-pointer">
                    <span>Ignore outgoing messages (anti-loop)</span>
                    <input
                      type="checkbox"
                      checked={config.ignoreOutgoing}
                      onChange={(e) => setConfig({ ...config, ignoreOutgoing: e.target.checked })}
                      className="accent-[#2962ff] w-4 h-4"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() => persistConfig(config, 'Engine settings saved')}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#131722] text-white text-[12px] font-medium hover:bg-[#2a2e39] disabled:opacity-50 cursor-pointer"
                >
                  <Save size={13} />
                  <span>{savingConfig ? 'Saving...' : 'Save Settings'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Right column: Reply Rules CRUD */}
          <div className="lg:col-span-7 bg-white border border-[#ebedf2] rounded-xl p-4 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#ebedf2]">
              <div>
                <h2 className="text-[14px] font-semibold text-[#131722]">Auto-Reply Rules</h2>
                <p className="text-[11px] text-[#6a6d78]">
                  Contact-specific rules match first, then keyword, then default. Use {'{{name}}'} for sender.
                </p>
              </div>
              <button
                type="button"
                disabled={!config}
                onClick={openNewRule}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#2962ff] text-white text-[12px] font-medium hover:bg-[#1e53e5] disabled:opacity-50 shrink-0 cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Rule</span>
              </button>
            </div>

            {showRuleForm && (
              <form
                onSubmit={handleSubmitRule}
                className="my-3 p-3 rounded-lg border border-[#ebedf2] bg-[#f8f9fd] space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#131722]">
                    {editingRuleId ? 'Edit Rule' : 'New Reply Rule'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRuleForm(false)}
                    className="p-1 text-[#6a6d78] hover:text-[#131722] cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Rule name (e.g., Price inquiry)"
                    value={ruleForm.name}
                    onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                    className="rounded-lg border border-[#ebedf2] bg-white px-2.5 py-1.5 text-[12px] text-[#131722]"
                  />
                  <select
                    value={ruleForm.matchType}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, matchType: e.target.value as WhatsAppRule['matchType'] })
                    }
                    className="rounded-lg border border-[#ebedf2] bg-white px-2.5 py-1.5 text-[12px] text-[#131722]"
                  >
                    <option value="contains">Contains keyword</option>
                    <option value="exact">Exact match</option>
                    <option value="regex">Regex (safe)</option>
                    <option value="default">Default fallback</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ruleForm.matchType !== 'default' && (
                    <input
                      type="text"
                      placeholder={ruleForm.matchType === 'regex' ? 'e.g. ^(hi|hello)$' : 'Keyword'}
                      value={ruleForm.keyword}
                      onChange={(e) => setRuleForm({ ...ruleForm, keyword: e.target.value })}
                      className="rounded-lg border border-[#ebedf2] bg-white px-2.5 py-1.5 text-[12px] text-[#131722]"
                    />
                  )}
                  <input
                    type="text"
                    placeholder="Contact phone (optional, digits)"
                    value={ruleForm.contactPhone || ''}
                    onChange={(e) => setRuleForm({ ...ruleForm, contactPhone: e.target.value })}
                    className="rounded-lg border border-[#ebedf2] bg-white px-2.5 py-1.5 text-[12px] text-[#131722]"
                  />
                </div>

                <textarea
                  rows={3}
                  placeholder="Reply text (supports {{name}})"
                  value={ruleForm.replyText}
                  onChange={(e) => setRuleForm({ ...ruleForm, replyText: e.target.value })}
                  className="w-full rounded-lg border border-[#ebedf2] bg-white px-2.5 py-1.5 text-[12px] text-[#131722]"
                />

                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-[#6a6d78]">
                    Cooldown override (s)
                    <input
                      type="number"
                      min={0}
                      max={3600}
                      placeholder="default"
                      value={ruleForm.cooldownSec ?? ''}
                      onChange={(e) =>
                        setRuleForm({
                          ...ruleForm,
                          cooldownSec: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                      className="w-20 rounded-md border border-[#ebedf2] bg-white px-2 py-1 text-[12px] text-[#131722] tabular-nums"
                    />
                  </label>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowRuleForm(false)}
                      className="px-3 py-1.5 rounded-lg border border-[#ebedf2] bg-white text-[12px] text-[#6a6d78] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingConfig}
                      className="px-3 py-1.5 rounded-lg bg-[#131722] text-white text-[12px] font-medium cursor-pointer disabled:opacity-50"
                    >
                      {editingRuleId ? 'Update' : 'Save Rule'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="mt-3 space-y-2 flex-1">
              {!config || config.rules.length === 0 ? (
                <div className="py-10 text-center text-[12px] text-[#6a6d78] bg-[#f8f9fd] rounded-lg">
                  No rules configured yet. Add a keyword, contact, or default reply rule.
                </div>
              ) : (
                config.rules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`rounded-lg border p-3 transition-colors ${
                      rule.enabled ? 'border-[#ebedf2] bg-white' : 'border-[#ebedf2] bg-[#f8f9fd] opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-[#131722]">{rule.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#f0f3fa] text-[10px] font-medium text-[#6a6d78] uppercase">
                            {rule.matchType}
                          </span>
                          {rule.contactPhone && (
                            <span className="px-1.5 py-0.5 rounded bg-[#2962ff]/10 text-[10px] font-medium text-[#2962ff]">
                              {rule.contactPhone}
                            </span>
                          )}
                        </div>
                        {rule.keyword && (
                          <div className="text-[11px] text-[#6a6d78] mt-0.5">
                            Trigger: <code className="font-mono text-[#131722]">{rule.keyword}</code>
                          </div>
                        )}
                        <div className="text-[12px] text-[#131722] mt-1 line-clamp-2">{rule.replyText}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleRule(rule.id)}
                          className={`px-2 py-1 rounded-md text-[10px] font-medium cursor-pointer ${
                            rule.enabled
                              ? 'bg-[#089981]/10 text-[#089981]'
                              : 'bg-[#e0e3eb] text-[#6a6d78]'
                          }`}
                        >
                          {rule.enabled ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditRule(rule)}
                          className="p-1.5 rounded-md text-[#6a6d78] hover:text-[#131722] hover:bg-[#f0f3fa] cursor-pointer"
                          aria-label="Edit rule"
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          className="p-1.5 rounded-md text-[#6a6d78] hover:text-[#f23645] hover:bg-[#f23645]/10 cursor-pointer"
                          aria-label="Delete rule"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-3 pt-2.5 border-t border-[#ebedf2] flex items-center gap-1.5 text-[11px] text-[#6a6d78]">
              <ShieldCheck size={13} className="text-[#089981] shrink-0" />
              <span>Duplicate IDs, outgoing messages, status broadcasts, and rapid loops are blocked automatically.</span>
            </div>
          </div>
        </div>
      ) : section === 'logs' ? (
        <div className="bg-white border border-[#ebedf2] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#ebedf2] flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[#131722]">Activity Logs</h2>
            <span className="text-[11px] text-[#6a6d78]">Sanitized · no credentials stored</span>
          </div>
          {logs.length === 0 ? (
            <div className="p-8 text-center text-[12px] text-[#6a6d78]">
              No WhatsApp automation events logged yet.
            </div>
          ) : (
            <div className="divide-y divide-[#ebedf2] max-h-[520px] overflow-y-auto">
              {logs.map((log) => (
                <div key={log.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 text-[12px]">
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase ${
                        log.status === 'ok'
                          ? 'bg-[#089981]/10 text-[#089981]'
                          : log.status === 'failed'
                          ? 'bg-[#f23645]/10 text-[#f23645]'
                          : 'bg-[#f0f3fa] text-[#6a6d78]'
                      }`}
                    >
                      {log.direction}
                    </span>
                    <span className="font-medium text-[#131722]">{log.eventType.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="flex-1 min-w-0 text-[#6a6d78] truncate">
                    {log.contact ? `${log.contact} · ` : ''}
                    <span className="text-[#131722]">{log.summary}</span>
                    {log.error && <span className="text-[#f23645]"> ({log.error})</span>}
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-[#6a6d78] shrink-0 tabular-nums">
                    <Clock size={11} />
                    <span>{fmtTime(log.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="w-full">
          <WhatsAppNotificationPrefsCard
            prefs={userSettings?.whatsappNotifications}
            onSave={handleSaveNotifPrefs}
            permission={permission}
            onRequestPermission={onRequestPermission}
            pushTokenSynced={pushTokenSynced}
            pushTokenError={pushTokenError}
            onSyncPushDevice={onSyncPushDevice}
            showTestButton
          />
        </div>
      )}
    </div>
  );
}
