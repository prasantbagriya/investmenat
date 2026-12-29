// Give the service worker access to Firebase Messaging.
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.7.1/firebase-messaging-compat.js');

// Initialize the Firebase app in the service worker by passing in the messagingSenderId.
firebase.initializeApp({
  projectId: "investstment",
  appId: "1:1004464827659:web:6499bf9b094606097e860e",
  apiKey: "AIzaSyDjRd6povzISgW0I3wQ0cAW5mE6z4ZYQnQ",
  authDomain: "investstment.firebaseapp.com",
  storageBucket: "investstment.firebasestorage.app",
  messagingSenderId: "1004464827659",
  measurementId: "G-ZLGVHHMKE8"
});

// Retrieve an instance of Firebase Messaging so that it can handle background messages.
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message');
  
  const data = payload.data || {};
  const isWhatsApp = data.category === 'whatsapp' || data.type === 'whatsapp';
  const isTrade = data.category === 'trade' || data.type === 'trade' || data.category === 'alert' || data.type === 'alert';
  const silent = data.sound === 'false' && data.vibrate === 'false';
  const notificationTitle =
    data.title ||
    payload.notification?.title ||
    (isWhatsApp ? 'WhatsApp Automation' : isTrade ? 'InvestMant Trade Alert' : 'Task Overdue!');
  const notificationOptions = {
    body:
      data.body ||
      payload.notification?.body ||
      (isWhatsApp ? 'New WhatsApp automation event.' : isTrade ? 'Trade update received.' : 'A task due time has completed.'),
    icon: '/pwa-192x192.png', // PWA Icon
    badge: '/pwa-192x192.png', // PWA Icon
    data,
    silent,
    requireInteraction: isTrade,
    ...(silent || data.vibrate === 'false' ? {} : { vibrate: [200, 100, 200] }),
    tag: data.notificationId || data.eventType || undefined,
    actions: isWhatsApp
      ? [{ action: 'open_whatsapp', title: 'Open WhatsApp Auto' }]
      : isTrade
      ? [{ action: 'open_charts', title: 'Open Charts' }]
      : [
          { action: 'mark_paid', title: '✅ Mark Paid' },
          { action: 'remind_later', title: '⏰ Remind Later' }
        ]
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// Handle clicking of background push notifications
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  let targetUrl = '/';
  
  if (event.action === 'mark_paid' && data.id) {
    targetUrl = `/#action=mark_paid&id=${encodeURIComponent(String(data.id))}&type=${encodeURIComponent(String(data.type || 'payment'))}`;
  } else if (event.action === 'remind_later' && data.id) {
    targetUrl = `/#action=remind_later&id=${encodeURIComponent(String(data.id))}&type=${encodeURIComponent(String(data.type || 'payment'))}`;
  } else if (event.action === 'open_whatsapp' || data.category === 'whatsapp' || data.type === 'whatsapp') {
    targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/#/whatsapp';
  } else if (event.action === 'open_charts' || data.category === 'trade' || data.type === 'trade' || data.category === 'alert' || data.type === 'alert') {
    targetUrl = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/#/charts';
  } else if (typeof data.url === 'string' && data.url.startsWith('/')) {
    targetUrl = data.url;
  }

  // Handle URL redirect inside the client environment
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          try {
            if ('navigate' in client) await client.navigate(targetUrl);
          } catch (_) {
            // fallback to focus
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
