import { auth } from '../firebase';
import { proxyFetch } from '../utils/proxyFetch';
import type {
  AppNotification,
  WhatsAppAutomationConfig,
  WhatsAppConnectionState,
  WhatsAppLogEntry,
  WhatsAppNotificationPrefs,
} from '../types';

export const DEFAULT_WA_NOTIFICATION_PREFS: WhatsAppNotificationPrefs = {
  enabled: true,
  connection: true,
  incomingMessage: true,
  autoReply: true,
  errors: true,
  sound: true,
  vibration: true,
  androidPush: true,
};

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
  runtime: {
    browserAvailable: boolean;
    browserSource: string | null;
    sessionDir: string;
    persistentSessionSupported: boolean;
    hostingNote: string;
    firebaseAdminReady: boolean;
  };
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const user = auth.currentUser;
    if (user) {
      const token = await user.getIdToken();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
  } catch {
    // Allow local dev loopback when Firebase Admin isn't configured
  }
  return headers;
}

async function waRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await proxyFetch(`/api/whatsapp${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
    cache: 'no-store',
  });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'WhatsApp backend returned non-JSON response. Make sure the Express backend (npm run dev / node server.js) is running and VITE_BACKEND_URL is configured.'
    );
  }
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
    };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export const whatsappApi = {
  getStatus: () => waRequest<WhatsAppStatusResponse>('/status'),
  connect: () => waRequest<WhatsAppStatusResponse>('/connect', { method: 'POST' }),
  reconnect: () => waRequest<WhatsAppStatusResponse>('/reconnect', { method: 'POST' }),
  logout: () => waRequest<WhatsAppStatusResponse>('/logout', { method: 'POST' }),
  getConfig: () => waRequest<WhatsAppAutomationConfig>('/config'),
  saveConfig: (config: Partial<WhatsAppAutomationConfig>) =>
    waRequest<{ config: WhatsAppAutomationConfig; rejectedRules: number }>('/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  getLogs: (limit = 80) => waRequest<{ logs: WhatsAppLogEntry[] }>(`/logs?limit=${limit}`),
  getNotifications: (limit = 50) =>
    waRequest<{ notifications: AppNotification[] }>(`/notifications?limit=${limit}`),
  markNotificationRead: (id: string) =>
    waRequest<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
    }),
  getNotificationSettings: () =>
    waRequest<{ prefs: WhatsAppNotificationPrefs }>('/notification-settings'),
  saveNotificationSettings: (prefs: Partial<WhatsAppNotificationPrefs>) =>
    waRequest<{ prefs: WhatsAppNotificationPrefs }>('/notification-settings', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    }),
  sendTestNotification: () =>
    waRequest<{ notification: AppNotification | null; pushSent: number; pushFailed: number; suppressed: boolean }>(
      '/test-notification',
      { method: 'POST' }
    ),
};
