import React, { useState } from 'react';
import { Bell, Smartphone, Volume2, Vibrate, AlertCircle, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import type { WhatsAppNotificationPrefs } from '../types';
import { DEFAULT_WA_NOTIFICATION_PREFS, whatsappApi } from '../services/whatsappApi';

interface WhatsAppNotificationPrefsCardProps {
  prefs?: WhatsAppNotificationPrefs | null;
  onSave: (next: WhatsAppNotificationPrefs) => Promise<void>;
  permission?: NotificationPermission;
  onRequestPermission?: () => Promise<boolean>;
  pushTokenSynced?: boolean;
  pushTokenError?: string | null;
  onSyncPushDevice?: () => Promise<boolean>;
  showTestButton?: boolean;
  compact?: boolean;
}

interface ToggleRowProps {
  label: string;
  desc: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (val: boolean) => void;
  icon?: React.ReactNode;
}

function ToggleRow({ label, desc, checked, disabled, onChange, icon }: ToggleRowProps) {
  return (
    <label
      className={`flex items-center justify-between gap-3 py-2.5 border-b border-[#ebedf2] last:border-b-0 ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        {icon && <span className="mt-0.5 text-[#6a6d78] shrink-0">{icon}</span>}
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-[#131722] leading-tight">{label}</div>
          <div className="text-[11px] text-[#6a6d78] leading-snug mt-0.5">{desc}</div>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          if (!disabled) onChange(!checked);
        }}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed ${
          checked ? 'bg-[#2962ff]' : 'bg-[#d1d4dc]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </button>
    </label>
  );
}

export default function WhatsAppNotificationPrefsCard({
  prefs,
  onSave,
  permission = 'default',
  onRequestPermission,
  pushTokenSynced = false,
  pushTokenError = null,
  onSyncPushDevice,
  showTestButton = false,
  compact = false,
}: WhatsAppNotificationPrefsCardProps) {
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [syncingPush, setSyncingPush] = useState(false);
  const current: WhatsAppNotificationPrefs = {
    ...DEFAULT_WA_NOTIFICATION_PREFS,
    ...(prefs || {}),
  };

  const updateKey = async (key: keyof WhatsAppNotificationPrefs, value: boolean) => {
    const next: WhatsAppNotificationPrefs = { ...current, [key]: value };
    setSaving(true);
    try {
      await onSave(next);
      // Mirror to backend memory fallback when Admin SDK isn't configured locally
      whatsappApi.saveNotificationSettings(next).catch(() => {});
    } catch (err: any) {
      toast.error(err?.message || 'Failed saving notification setting');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await whatsappApi.sendTestNotification();
      if (res.suppressed) {
        toast('Notification suppressed by current preferences.', { icon: 'ℹ️' });
      } else {
        toast.success(
          res.pushSent > 0
            ? `Test alert sent (${res.pushSent} push device(s)).`
            : 'Test alert added to Notification Center.'
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not reach backend for test alert');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className={`bg-white border border-[#ebedf2] rounded-xl ${compact ? 'p-3.5' : 'p-4'} font-sans`}>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#ebedf2]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#f0f3fa] flex items-center justify-center text-[#131722] shrink-0">
            <Bell size={16} />
          </div>
          <div className="min-w-0">
            <h3 className="text-[14px] font-semibold text-[#131722] leading-tight">
              WhatsApp & Push Alerts
            </h3>
            <p className="text-[11px] text-[#6a6d78]">
              Uses InvestMant Notification Center & existing FCM / Android channel.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {permission !== 'granted' && onRequestPermission ? (
            <button
              type="button"
              onClick={async () => {
                const ok = await onRequestPermission();
                if (ok) toast.success('Notifications enabled on this device');
                else toast.error('Notification permission denied');
              }}
              className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#2962ff] text-white hover:bg-[#1e53e5] transition-colors cursor-pointer"
            >
              Enable Push
            </button>
          ) : (
            permission === 'granted' &&
            !pushTokenSynced &&
            onSyncPushDevice && (
              <button
                type="button"
                disabled={syncingPush}
                onClick={async () => {
                  setSyncingPush(true);
                  try {
                    const ok = await onSyncPushDevice();
                    if (ok) toast.success('This device registered for push notifications');
                    else toast.error('Could not register push token on this device');
                  } finally {
                    setSyncingPush(false);
                  }
                }}
                className="px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#2962ff] text-white hover:bg-[#1e53e5] transition-colors cursor-pointer disabled:opacity-50"
              >
                {syncingPush ? 'Registering...' : 'Register Device'}
              </button>
            )
          )}
          {showTestButton && (
            <button
              type="button"
              disabled={testing}
              onClick={handleTest}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-[#ebedf2] bg-[#f8f9fd] text-[#131722] hover:bg-[#f0f3fa] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send size={12} />
              <span>{testing ? 'Sending...' : 'Test Alert'}</span>
            </button>
          )}
        </div>
      </div>

      <div className="mt-1">
        <ToggleRow
          label="Master notifications"
          desc="Enable or pause all WhatsApp automation alerts."
          checked={current.enabled}
          disabled={saving}
          onChange={(v) => updateKey('enabled', v)}
        />
        <ToggleRow
          label="Connection & session alerts"
          desc="Connected, QR required, disconnected, expired, reconnected, ON/OFF."
          checked={current.connection}
          disabled={saving || !current.enabled}
          onChange={(v) => updateKey('connection', v)}
        />
        <ToggleRow
          label="Incoming private messages"
          desc="Alert when a new personal message arrives."
          checked={current.incomingMessage}
          disabled={saving || !current.enabled}
          onChange={(v) => updateKey('incomingMessage', v)}
        />
        <ToggleRow
          label="Auto-reply confirmations"
          desc="Alert whenever a rule sends an automatic reply."
          checked={current.autoReply}
          disabled={saving || !current.enabled}
          onChange={(v) => updateKey('autoReply', v)}
        />
        <ToggleRow
          label="Errors & failures"
          desc="Alert on failed replies, reconnect limits, or engine errors."
          checked={current.errors}
          disabled={saving || !current.enabled}
          icon={<AlertCircle size={14} />}
          onChange={(v) => updateKey('errors', v)}
        />
        <ToggleRow
          label="Android / Web push"
          desc="Deliver via FCM & Capacitor Local Notifications."
          checked={current.androidPush}
          disabled={saving || !current.enabled}
          icon={<Smartphone size={14} />}
          onChange={(v) => updateKey('androidPush', v)}
        />
        <ToggleRow
          label="Notification sound"
          desc="Play default alert tone where supported."
          checked={current.sound}
          disabled={saving || !current.enabled}
          icon={<Volume2 size={14} />}
          onChange={(v) => updateKey('sound', v)}
        />
        <ToggleRow
          label="Vibration"
          desc="Vibrate on incoming WhatsApp alerts where supported."
          checked={current.vibration}
          disabled={saving || !current.enabled}
          icon={<Vibrate size={14} />}
          onChange={(v) => updateKey('vibration', v)}
        />
      </div>

      <div className="mt-2.5 pt-2.5 border-t border-[#ebedf2] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6a6d78]">
        <span>
          Device permission:{' '}
          <strong
            className={
              permission === 'granted'
                ? 'text-[#089981]'
                : permission === 'denied'
                ? 'text-[#f23645]'
                : 'text-[#131722]'
            }
          >
            {permission}
          </strong>
          {' · '}
          Push token:{' '}
          <strong className={pushTokenSynced ? 'text-[#089981]' : 'text-[#f23645]'}>
            {pushTokenSynced ? 'Registered' : 'Not registered'}
          </strong>
        </span>
        {saving && <span className="text-[#2962ff]">Saving...</span>}
        {pushTokenError && !pushTokenSynced && (
          <span className="w-full text-[10.5px] text-[#f23645] break-words">{pushTokenError}</span>
        )}
      </div>
    </div>
  );
}
