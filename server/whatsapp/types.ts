export type WhatsAppConnectionState =
  | 'disconnected'
  | 'initializing'
  | 'qr_ready'
  | 'authenticated'
  | 'connected'
  | 'reconnecting'
  | 'auth_failure'
  | 'error'
  | 'unavailable';

export type WhatsAppNotificationEventType =
  | 'connected'
  | 'qr_required'
  | 'disconnected'
  | 'session_expired'
  | 'incoming_message'
  | 'auto_reply_sent'
  | 'auto_reply_failed'
  | 'automation_enabled'
  | 'automation_disabled'
  | 'session_reconnected'
  | 'engine_error';

export type WhatsAppRuleMatchType = 'exact' | 'contains' | 'regex' | 'default';

export interface WhatsAppRule {
  id: string;
  name: string;
  enabled: boolean;
  matchType: WhatsAppRuleMatchType;
  keyword: string;
  contactPhone?: string;
  replyText: string;
  cooldownSec?: number;
}

export interface WhatsAppAutomationConfig {
  userId: string;
  enabled: boolean;
  replyDelaySec: number;
  cooldownSec: number;
  ignoreGroups: boolean;
  ignoreOutgoing: boolean;
  maxRepliesPerMin: number;
  rules: WhatsAppRule[];
  updatedAt?: string;
}

export interface WhatsAppNotificationPrefs {
  enabled: boolean;
  connection: boolean;
  incomingMessage: boolean;
  autoReply: boolean;
  errors: boolean;
  sound: boolean;
  vibration: boolean;
  androidPush: boolean;
}

export interface WhatsAppLogRecord {
  id: string;
  userId: string;
  eventType: WhatsAppNotificationEventType | string;
  direction: 'in' | 'out' | 'system';
  contact?: string;
  summary: string;
  status: 'ok' | 'skipped' | 'failed' | 'info';
  ruleId?: string;
  error?: string;
  createdAt: string;
}

export interface AppNotificationRecord {
  id: string;
  userId: string;
  category: 'whatsapp' | 'system' | 'billing';
  eventType: WhatsAppNotificationEventType | string;
  title: string;
  body: string;
  severity: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  link?: string;
  meta?: Record<string, string | number | boolean>;
  createdAt: string;
  readAt?: string;
}

export interface WhatsAppRuntimeInfo {
  browserAvailable: boolean;
  browserSource: string | null;
  sessionDir: string;
  persistentSessionSupported: boolean;
  hostingNote: string;
  firebaseAdminReady: boolean;
}

export interface WhatsAppStatusResponse {
  state: WhatsAppConnectionState;
  qrDataUrl: string | null;
  account: {
    pushname: string | null;
    maskedPhone: string | null;
    platform: string | null;
  } | null;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  reconnectAttempts: number;
  hasSavedSession: boolean;
  stats: {
    receivedCount: number;
    repliedCount: number;
    skippedCount: number;
    failedCount: number;
  };
  automationEnabled: boolean;
  runtime: WhatsAppRuntimeInfo;
}

export const DEFAULT_NOTIFICATION_PREFS: WhatsAppNotificationPrefs = {
  enabled: true,
  connection: true,
  incomingMessage: true,
  autoReply: true,
  errors: true,
  sound: true,
  vibration: true,
  androidPush: true,
};

export function createDefaultConfig(userId: string): WhatsAppAutomationConfig {
  return {
    userId,
    enabled: false,
    replyDelaySec: 2,
    cooldownSec: 60,
    ignoreGroups: true,
    ignoreOutgoing: true,
    maxRepliesPerMin: 10,
    rules: [],
    updatedAt: new Date().toISOString(),
  };
}

export function normalizeDigits(input?: string | null): string {
  if (!input || typeof input !== 'string') return '';
  return input.replace(/@.*$/, '').replace(/\D/g, '');
}

export function maskPhone(input?: string | null): string | null {
  const digits = normalizeDigits(input);
  if (!digits) return null;
  if (digits.length <= 4) return `***${digits}`;
  return `+${digits.slice(0, Math.min(2, digits.length - 4))}••••${digits.slice(-4)}`;
}

export function sanitizeUidForFile(uid: string): string {
  return String(uid || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'unknown';
}

export function getPrefGroupForEvent(
  eventType: WhatsAppNotificationEventType
): keyof Pick<WhatsAppNotificationPrefs, 'connection' | 'incomingMessage' | 'autoReply' | 'errors'> {
  switch (eventType) {
    case 'connected':
    case 'qr_required':
    case 'disconnected':
    case 'session_expired':
    case 'session_reconnected':
    case 'automation_enabled':
    case 'automation_disabled':
      return 'connection';
    case 'incoming_message':
      return 'incomingMessage';
    case 'auto_reply_sent':
      return 'autoReply';
    case 'auto_reply_failed':
    case 'engine_error':
      return 'errors';
  }
}

export function getSeverityForEvent(
  eventType: WhatsAppNotificationEventType
): AppNotificationRecord['severity'] {
  switch (eventType) {
    case 'connected':
    case 'session_reconnected':
    case 'auto_reply_sent':
    case 'automation_enabled':
      return 'success';
    case 'qr_required':
    case 'disconnected':
    case 'session_expired':
    case 'automation_disabled':
      return 'warning';
    case 'auto_reply_failed':
    case 'engine_error':
      return 'error';
    case 'incoming_message':
    default:
      return 'info';
  }
}
