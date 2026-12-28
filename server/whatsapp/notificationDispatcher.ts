import crypto from 'crypto';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import {
  type AppNotificationRecord,
  DEFAULT_NOTIFICATION_PREFS,
  type WhatsAppLogRecord,
  type WhatsAppNotificationEventType,
  type WhatsAppNotificationPrefs,
  getPrefGroupForEvent,
  getSeverityForEvent,
} from './types.ts';

export interface NotificationDispatchInput {
  userId: string;
  eventType: WhatsAppNotificationEventType;
  title: string;
  body: string;
  link?: string;
  meta?: Record<string, string | number | boolean>;
  log?: {
    direction: 'in' | 'out' | 'system';
    contact?: string;
    summary: string;
    status: 'ok' | 'skipped' | 'failed' | 'info';
    ruleId?: string;
    error?: string;
  };
}

export interface DispatcherDeps {
  isAdminReady: () => boolean;
  getDb?: () => Firestore;
  getMessagingClient?: () => Messaging;
}

const MAX_MEMORY_ITEMS = 120;

export function sanitizeNotificationPrefs(raw: any, base = DEFAULT_NOTIFICATION_PREFS): WhatsAppNotificationPrefs {
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
    connection: raw.connection !== undefined ? Boolean(raw.connection) : base.connection,
    incomingMessage: raw.incomingMessage !== undefined ? Boolean(raw.incomingMessage) : base.incomingMessage,
    autoReply: raw.autoReply !== undefined ? Boolean(raw.autoReply) : base.autoReply,
    errors: raw.errors !== undefined ? Boolean(raw.errors) : base.errors,
    sound: raw.sound !== undefined ? Boolean(raw.sound) : base.sound,
    vibration: raw.vibration !== undefined ? Boolean(raw.vibration) : base.vibration,
    androidPush: raw.androidPush !== undefined ? Boolean(raw.androidPush) : base.androidPush,
  };
}

export function shouldNotifyForEvent(
  prefs: WhatsAppNotificationPrefs,
  eventType: WhatsAppNotificationEventType
): boolean {
  if (!prefs.enabled) return false;
  const group = getPrefGroupForEvent(eventType);
  return Boolean(prefs[group]);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Reuses the existing Firebase Admin SDK instance, Firestore `fcmTokens` collection,
 * and `usersettings/{uid}.whatsappNotifications` preferences.
 * Never creates a duplicate FCM token system.
 */
export class WhatsAppNotificationDispatcher {
  private readonly isAdminReady: () => boolean;
  private readonly getDb: () => Firestore;
  private readonly getMessagingClient: () => Messaging;
  private readonly memoryNotifications = new Map<string, AppNotificationRecord[]>();
  private readonly memoryLogs = new Map<string, WhatsAppLogRecord[]>();
  private readonly memoryPrefs = new Map<string, WhatsAppNotificationPrefs>();

  constructor(deps: DispatcherDeps) {
    this.isAdminReady = deps.isAdminReady;
    this.getDb = deps.getDb || (() => getFirestore());
    this.getMessagingClient = deps.getMessagingClient || (() => getMessaging());
  }

  private pushMemory<T>(map: Map<string, T[]>, userId: string, item: T) {
    const existing = map.get(userId) || [];
    existing.unshift(item);
    if (existing.length > MAX_MEMORY_ITEMS) existing.length = MAX_MEMORY_ITEMS;
    map.set(userId, existing);
  }

  async getPreferences(userId: string): Promise<WhatsAppNotificationPrefs> {
    if (this.isAdminReady()) {
      try {
        const snap = await this.getDb().collection('usersettings').doc(userId).get();
        if (snap.exists) {
          const data = snap.data();
          if (data?.whatsappNotifications) {
            return sanitizeNotificationPrefs(data.whatsappNotifications);
          }
        }
      } catch (err: any) {
        console.warn('[WA-Notify] Failed reading usersettings prefs:', err?.message || err);
      }
    }
    return { ...(this.memoryPrefs.get(userId) || DEFAULT_NOTIFICATION_PREFS) };
  }

  async savePreferences(
    userId: string,
    rawPrefs: Partial<WhatsAppNotificationPrefs>
  ): Promise<WhatsAppNotificationPrefs> {
    const current = await this.getPreferences(userId);
    const merged = sanitizeNotificationPrefs(rawPrefs, current);
    this.memoryPrefs.set(userId, merged);

    if (this.isAdminReady()) {
      await this.getDb()
        .collection('usersettings')
        .doc(userId)
        .set({ id: userId, whatsappNotifications: merged }, { merge: true });
    }
    return merged;
  }

  async writeLog(entry: Omit<WhatsAppLogRecord, 'id' | 'createdAt'>): Promise<WhatsAppLogRecord> {
    const record: WhatsAppLogRecord = {
      ...entry,
      id: makeId('walog'),
      summary: String(entry.summary || '').slice(0, 500),
      ...(entry.contact ? { contact: String(entry.contact).slice(0, 64) } : {}),
      ...(entry.error ? { error: String(entry.error).slice(0, 300) } : {}),
      createdAt: new Date().toISOString(),
    };
    this.pushMemory(this.memoryLogs, entry.userId, record);

    if (this.isAdminReady()) {
      try {
        await this.getDb().collection('whatsappLogs').doc(record.id).set(record);
      } catch (err: any) {
        console.warn('[WA-Notify] Failed writing whatsappLogs:', err?.message || err);
      }
    }
    return record;
  }

  async dispatch(input: NotificationDispatchInput): Promise<{
    notification: AppNotificationRecord | null;
    pushSent: number;
    pushFailed: number;
    suppressed: boolean;
  }> {
    if (input.log) {
      await this.writeLog({
        userId: input.userId,
        eventType: input.eventType,
        ...input.log,
      });
    }

    const prefs = await this.getPreferences(input.userId);
    if (!shouldNotifyForEvent(prefs, input.eventType)) {
      return { notification: null, pushSent: 0, pushFailed: 0, suppressed: true };
    }

    const safeMeta: Record<string, string | number | boolean> = {};
    if (input.meta) {
      for (const [k, v] of Object.entries(input.meta).slice(0, 12)) {
        if (typeof v === 'string') safeMeta[k] = v.slice(0, 120);
        else if (typeof v === 'number' || typeof v === 'boolean') safeMeta[k] = v;
      }
    }

    const notification: AppNotificationRecord = {
      id: makeId('notif'),
      userId: input.userId,
      category: 'whatsapp',
      eventType: input.eventType,
      title: String(input.title || 'WhatsApp Automation').slice(0, 200),
      body: String(input.body || '').slice(0, 1000),
      severity: getSeverityForEvent(input.eventType),
      read: false,
      link: input.link || '/whatsapp',
      meta: safeMeta,
      createdAt: new Date().toISOString(),
    };

    this.pushMemory(this.memoryNotifications, input.userId, notification);

    let pushSent = 0;
    let pushFailed = 0;

    if (this.isAdminReady()) {
      const db = this.getDb();
      try {
        await db.collection('notifications').doc(notification.id).set(notification);
      } catch (err: any) {
        console.warn('[WA-Notify] Failed writing notifications doc:', err?.message || err);
      }

      if (prefs.androidPush) {
        try {
          const snap = await db.collection('fcmTokens').where('userId', '==', input.userId).get();
          const tokens: string[] = [];
          const docRefs: FirebaseFirestore.DocumentReference[] = [];
          snap.forEach((d) => {
            const tok = d.data()?.token || d.id;
            if (typeof tok === 'string' && tok.length > 0 && tok.length <= 4096) {
              tokens.push(tok);
              docRefs.push(d.ref);
            }
          });

          if (tokens.length > 0) {
            const messaging = this.getMessagingClient();
            const appOrigin = (process.env.PUBLIC_APP_URL || 'https://investstment.web.app').replace(/\/+$/, '');
            const absoluteLink = `${appOrigin}/#${(notification.link || '/whatsapp').replace(/^#?/, '')}`;
            const response = await messaging.sendEachForMulticast({
              tokens,
              notification: {
                title: notification.title,
                body: notification.body,
              },
              data: {
                category: 'whatsapp',
                type: 'whatsapp',
                eventType: notification.eventType,
                notificationId: notification.id,
                url: '/#/whatsapp',
                sound: String(prefs.sound),
                vibrate: String(prefs.vibration),
              },
              android: {
                priority: 'high',
                notification: {
                  channelId: 'investmant_alerts',
                  ...(prefs.sound ? { sound: 'default' } : {}),
                  defaultVibrateTimings: prefs.vibration,
                },
              },
              webpush: {
                headers: {
                  Urgency: 'high',
                },
                notification: {
                  icon: `${appOrigin}/pwa-192x192.png`,
                  badge: `${appOrigin}/pwa-192x192.png`,
                  tag: notification.id,
                },
                fcmOptions: { link: absoluteLink },
              },
            });

            pushSent = response.successCount;
            pushFailed = response.failureCount;

            // Prune dead/unregistered FCM tokens from existing fcmTokens collection
            const deletions: Promise<any>[] = [];
            response.responses.forEach((res, idx) => {
              const code = (res.error as any)?.code || '';
              if (!res.success) {
                console.warn('[WA-Notify] FCM token delivery failed:', code || res.error?.message);
              }
              if (
                !res.success &&
                (code === 'messaging/registration-token-not-registered' ||
                  code === 'messaging/invalid-registration-token')
              ) {
                deletions.push(docRefs[idx].delete().catch(() => {}));
              }
            });
            if (deletions.length > 0) await Promise.all(deletions);
          }
        } catch (err: any) {
          console.warn('[WA-Notify] FCM multicast failed:', err?.message || err);
        }
      }
    }

    return { notification, pushSent, pushFailed, suppressed: false };
  }

  async getNotifications(userId: string, limit = 50): Promise<AppNotificationRecord[]> {
    const capped = Math.max(1, Math.min(100, Math.floor(limit)));
    if (this.isAdminReady()) {
      try {
        const snap = await this.getDb()
          .collection('notifications')
          .where('userId', '==', userId)
          .limit(capped * 2)
          .get();
        const items: AppNotificationRecord[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        return items.slice(0, capped);
      } catch (err: any) {
        console.warn('[WA-Notify] Failed listing notifications:', err?.message || err);
      }
    }
    return (this.memoryNotifications.get(userId) || []).slice(0, capped);
  }

  async markNotificationRead(userId: string, notificationId: string): Promise<boolean> {
    const now = new Date().toISOString();
    const list = this.memoryNotifications.get(userId);
    if (list) {
      const target = list.find((n) => n.id === notificationId);
      if (target) {
        target.read = true;
        target.readAt = now;
      }
    }
    if (this.isAdminReady()) {
      const ref = this.getDb().collection('notifications').doc(notificationId);
      const snap = await ref.get();
      if (!snap.exists || snap.data()?.userId !== userId) return false;
      await ref.update({ read: true, readAt: now });
      return true;
    }
    return Boolean(list?.some((n) => n.id === notificationId));
  }

  async getLogs(userId: string, limit = 80): Promise<WhatsAppLogRecord[]> {
    const capped = Math.max(1, Math.min(200, Math.floor(limit)));
    if (this.isAdminReady()) {
      try {
        const snap = await this.getDb()
          .collection('whatsappLogs')
          .where('userId', '==', userId)
          .limit(capped * 2)
          .get();
        const items: WhatsAppLogRecord[] = [];
        snap.forEach((d) => items.push({ id: d.id, ...(d.data() as any) }));
        items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        return items.slice(0, capped);
      } catch (err: any) {
        console.warn('[WA-Notify] Failed listing whatsappLogs:', err?.message || err);
      }
    }
    return (this.memoryLogs.get(userId) || []).slice(0, capped);
  }
}
