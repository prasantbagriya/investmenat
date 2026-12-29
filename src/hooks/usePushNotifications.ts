import { useState, useEffect, useCallback, useRef } from 'react';
import { getMessaging, getToken, onMessage } from 'firebase/messaging';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { app, db, auth } from '../firebase';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const VAPID_KEY =
  'BBID7d5bsQ8KqrEfVPUwdVogI8u7Un9mZP1WTEA6R8BfTxL_8m9Dx2Q1IO4dYVFr70b56hSjCCqinHM3Y-_J6gU';
const ALERT_CHANNEL_ID = 'investmant_alerts';
const FCM_SW_SCOPE = '/firebase-cloud-messaging-push-scope';

async function ensureFcmServiceWorker(): Promise<ServiceWorkerRegistration | undefined> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return undefined;
  try {
    // Use Firebase's dedicated scope so VitePWA's root self-destroying /sw.js never unregisters or overrides it.
    const existing = await navigator.serviceWorker.getRegistration(FCM_SW_SCOPE);
    if (existing) {
      await existing.update().catch(() => {});
      return existing;
    }
    const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: FCM_SW_SCOPE,
    });
    if (!reg.active) {
      await new Promise<void>((resolve) => {
        const sw = reg.installing || reg.waiting;
        if (!sw) return resolve();
        const onState = () => {
          if (sw.state === 'activated' || sw.state === 'redundant') {
            sw.removeEventListener('statechange', onState);
            resolve();
          }
        };
        sw.addEventListener('statechange', onState);
        setTimeout(resolve, 4000);
      });
    }
    return reg;
  } catch (e) {
    console.warn('[push] Could not register firebase-messaging-sw.js:', e);
    return undefined;
  }
}

async function syncFcmToken(
  swReg?: ServiceWorkerRegistration
): Promise<{ token: string | null; error: string | null }> {
  if (Capacitor.isNativePlatform()) return { token: null, error: null };
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return { token: null, error: null };
  }
  const uid = auth.currentUser?.uid;
  if (!uid || uid.startsWith('guest_offline_')) {
    return { token: null, error: null };
  }
  try {
    const reg = swReg || (await ensureFcmServiceWorker());
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      ...(reg ? { serviceWorkerRegistration: reg } : {}),
    });
    if (!token) {
      return { token: null, error: 'Browser did not return an FCM push token.' };
    }
    await setDoc(
      doc(db, 'fcmTokens', token),
      {
        token,
        userId: uid,
        deviceType: /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
          ? 'Mobile Web / PWA'
          : 'Desktop Web',
        registeredAt: serverTimestamp(),
        lastActive: serverTimestamp(),
      },
      { merge: true }
    );
    return { token, error: null };
  } catch (e: any) {
    const msg = String(e?.message || e || 'FCM token sync failed');
    console.warn('[push] FCM token sync failed:', msg);
    return { token: null, error: msg };
  }
}

async function ensureNativeChannel() {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.createChannel({
      id: ALERT_CHANNEL_ID,
      name: 'InvestMant Trade & News Alerts',
      description: 'High-priority BUY/SELL setup & Forex Factory Red-Folder alerts',
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
    });
  } catch (e) {
    console.warn('[push] createChannel failed:', e);
  }
}

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [tokenSynced, setTokenSynced] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const swRegRef = useRef<ServiceWorkerRegistration | undefined>(undefined);

  const syncPushDevice = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      await ensureNativeChannel();
      const status = await LocalNotifications.checkPermissions();
      const granted = status.display === 'granted';
      setPermission(granted ? 'granted' : status.display === 'denied' ? 'denied' : 'default');
      setTokenSynced(granted);
      setTokenError(granted ? null : 'Notification permission required.');
      return granted;
    }
    const reg = swRegRef.current || (await ensureFcmServiceWorker());
    swRegRef.current = reg;
    const res = await syncFcmToken(reg);
    setTokenSynced(Boolean(res.token));
    setTokenError(res.error);
    return Boolean(res.token);
  }, []);

  const sendNotification = useCallback(async (title: string, options?: NotificationOptions) => {
    if (Capacitor.isNativePlatform()) {
      try {
        await ensureNativeChannel();
        const st = await LocalNotifications.checkPermissions();
        if (st.display !== 'granted') {
          const req = await LocalNotifications.requestPermissions();
          if (req.display !== 'granted') return;
        }
        const d = (options?.data || {}) as Record<string, any>;
        const wantSound = options?.silent ? false : d.sound !== 'false';
        const wantVibrate = options?.silent ? false : d.vibrate !== 'false';
        await LocalNotifications.schedule({
          notifications: [
            {
              id: Math.floor(Math.random() * 200000) + 1,
              title,
              body: options?.body || '',
              channelId: ALERT_CHANNEL_ID,
              schedule: { at: new Date(Date.now() + 250) },
              smallIcon: 'ic_launcher',
              iconColor: d.category === 'whatsapp' ? '#2962ff' : '#10b981',
              extra: d,
              ...(wantSound ? {} : { sound: undefined }),
            },
          ],
        });
        if (wantVibrate && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try { navigator.vibrate([150, 80, 150]); } catch {}
        }
      } catch (e) {
        console.error('Failed to send native local notification', e);
      }
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) return;

    if (Notification.permission === 'granted') {
      try {
        const reg =
          swRegRef.current ||
          (await ensureFcmServiceWorker()) ||
          (await navigator.serviceWorker?.getRegistration());
        if (reg && typeof reg.showNotification === 'function') {
          const d = (options?.data || {}) as Record<string, any>;
          const silent = Boolean(options?.silent);
          const vibrate = !silent && d.vibrate !== 'false' ? [200, 100, 200] : undefined;
          await reg.showNotification(title, {
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            ...(vibrate ? { vibrate } : {}),
            renotify: options?.tag ? false : true,
            requireInteraction: false,
            ...options,
          } as NotificationOptions);
          return;
        }
      } catch (e) {
        console.warn('[push] SW showNotification failed, falling back:', e);
      }
      try {
        const notification = new Notification(title, {
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          ...options,
        });
        notification.onclick = function () {
          window.focus();
          this.close();
        };
      } catch (e) {
        console.error('Failed to send web notification', e);
      }
    }
  }, []);

  const requestPermission = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        await ensureNativeChannel();
        const status = await LocalNotifications.requestPermissions();
        if (status.display === 'granted') {
          setPermission('granted');
          await sendNotification('InvestMant Mobile Alerts Active', {
            body: 'Trade setups & Forex Factory Red-Folder alerts will appear here.',
          });
          return true;
        }
        setPermission('denied');
        return false;
      } catch (e) {
        console.error('Error requesting native notification permission', e);
        return false;
      }
    }

    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      const reg = await ensureFcmServiceWorker();
      swRegRef.current = reg;
      const res = await syncFcmToken(reg);
      setTokenSynced(Boolean(res.token));
      setTokenError(res.error);
      await sendNotification('InvestMant Alerts Active', {
        body: res.token
          ? 'Mobile & browser push alerts enabled on this device.'
          : 'Local alerts active. Push token sync needs sign-in.',
        tag: 'push_enabled_confirm',
      });
      return true;
    }
    return false;
  }, [sendNotification]);

  useEffect(() => {
    const init = async () => {
      if (Capacitor.isNativePlatform()) {
        await ensureNativeChannel();
        try {
          const status = await LocalNotifications.checkPermissions();
          if (status.display === 'granted') {
            setPermission('granted');
            setTokenSynced(true);
          } else if (status.display === 'denied') {
            setPermission('denied');
          }
        } catch (e) {
          console.error(e);
        }
      } else {
        const reg = await ensureFcmServiceWorker();
        swRegRef.current = reg;
        if ('Notification' in window) {
          setPermission(Notification.permission);
          if (Notification.permission === 'granted' && auth.currentUser?.uid) {
            const res = await syncFcmToken(reg);
            setTokenSynced(Boolean(res.token));
            setTokenError(res.error);
          }
        }
      }
    };
    init();

    // Re-sync FCM token as soon as Firebase Auth restores or switches the signed-in user
    const unsubAuth = onAuthStateChanged(auth, (u) => {
      if (!Capacitor.isNativePlatform() && u && !u.uid.startsWith('guest_offline_')) {
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          syncFcmToken(swRegRef.current).then((res) => {
            setTokenSynced(Boolean(res.token));
            setTokenError(res.error);
          });
        }
      } else if (!u) {
        setTokenSynced(false);
      }
    });

    // Bridge alerts & permission requests from same-origin embedded MWS Charts iframe
    const onIframeMsg = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      const d = ev?.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'INVESTMANT_NOTIFY' && d.title) {
        sendNotification(String(d.title).slice(0, 120), {
          body: String(d.body || '').slice(0, 400),
          tag: d.tag ? String(d.tag).slice(0, 64) : `${d.kind || 'alert'}_${String(d.title).slice(0, 24)}`,
        });
      } else if (d.type === 'INVESTMANT_NOTIFY_PERM_REQ' && ev.source) {
        requestPermission().then((ok) => {
          try {
            (ev.source as Window).postMessage(
              { type: 'INVESTMANT_NOTIFY_PERM_RES', granted: ok },
              ev.origin
            );
          } catch {}
        });
      }
    };
    window.addEventListener('message', onIframeMsg);

    let unsubscribe: (() => void) | undefined;
    if (!Capacitor.isNativePlatform()) {
      try {
        const messaging = getMessaging(app);
        unsubscribe = onMessage(messaging, (payload) => {
          console.log('[usePushNotifications] Foreground message received:', payload);
          const data = payload.data || {};
          const notificationTitle = data.title || payload.notification?.title || 'InvestMant Alert';
          const silent = data.sound === 'false' && data.vibrate === 'false';
          sendNotification(notificationTitle, {
            body: data.body || payload.notification?.body,
            icon: payload.notification?.image || '/pwa-192x192.png',
            data,
            silent,
            tag: data.notificationId || data.eventType || undefined,
          });
        });
      } catch (err) {
        console.warn('Firebase messaging not fully supported in this environment:', err);
      }
    }

    return () => {
      unsubAuth();
      window.removeEventListener('message', onIframeMsg);
      unsubscribe?.();
    };
  }, [sendNotification, requestPermission]);

  return { permission, tokenSynced, tokenError, syncPushDevice, requestPermission, sendNotification };
}
