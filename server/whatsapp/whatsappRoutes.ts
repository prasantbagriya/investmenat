import express from 'express';
import type { WhatsAppAutomationManager } from './whatsappManager.ts';
import { sanitizeNotificationPrefs } from './notificationDispatcher.ts';

export interface WhatsAppRouteDeps {
  manager: WhatsAppAutomationManager;
  requireAuth: (
    req: express.Request,
    res: express.Response,
    allowLocalDevWithoutAdmin?: boolean
  ) => Promise<{ uid: string; email?: string } | null>;
  checkRateLimit: (bucket: string, key: string, max: number, windowMs: number) => boolean;
}

export function registerWhatsAppRoutes(app: express.Application, deps: WhatsAppRouteDeps) {
  const { manager, requireAuth, checkRateLimit } = deps;
  const router = express.Router();

  // Never allow caching of QR codes, statuses, or logs
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Status + QR (only when state === 'qr_ready') + runtime info
  router.get('/status', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const status = await manager.getStatus(user.uid);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed reading WhatsApp status') });
    }
  });

  // Start / resume WhatsApp Web session and emit QR if needed
  router.post('/connect', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_ctrl', user.uid, 10, 60_000)) {
      return res.status(429).json({ error: 'Too many connect requests. Please wait a minute.' });
    }
    try {
      const status = await manager.connect(user.uid);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed starting WhatsApp session') });
    }
  });

  // Force reconnect using saved LocalAuth session
  router.post('/reconnect', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_ctrl', user.uid, 10, 60_000)) {
      return res.status(429).json({ error: 'Too many reconnect requests. Please wait a minute.' });
    }
    try {
      const status = await manager.reconnect(user.uid);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed reconnecting WhatsApp session') });
    }
  });

  // Logout WhatsApp Web session and delete disk credentials
  router.post('/logout', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_ctrl', user.uid, 10, 60_000)) {
      return res.status(429).json({ error: 'Too many logout requests. Please wait a minute.' });
    }
    try {
      const status = await manager.logout(user.uid);
      res.json(status);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed logging out WhatsApp session') });
    }
  });

  // Get non-secret automation config & rules
  router.get('/config', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const config = await manager.getConfig(user.uid);
      res.json(config);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed reading automation config') });
    }
  });

  // Update non-secret automation config & rules
  router.put('/config', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_cfg', user.uid, 30, 60_000)) {
      return res.status(429).json({ error: 'Too many config updates.' });
    }
    try {
      const body = req.body || {};
      if (typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ error: 'Invalid request payload' });
      }
      const { config, rejectedRules } = await manager.saveConfig(user.uid, body);
      res.json({ config, rejectedRules });
    } catch (err: any) {
      res.status(400).json({ error: String(err?.message || 'Failed saving automation config') });
    }
  });

  // Activity logs
  router.get('/logs', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const limit = Number(req.query.limit || 80);
      const logs = await manager.dispatcher.getLogs(user.uid, limit);
      res.json({ logs });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed loading logs') });
    }
  });

  // Fallback unified notifications API (used when Firestore Admin is unavailable in local dev)
  router.get('/notifications', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const limit = Number(req.query.limit || 50);
      const notifications = await manager.dispatcher.getNotifications(user.uid, limit);
      res.json({ notifications });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed loading notifications') });
    }
  });

  router.post('/notifications/:id/read', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const id = String(req.params.id || '').trim().slice(0, 128);
      if (!id) return res.status(400).json({ error: 'Invalid notification ID' });
      const updated = await manager.dispatcher.markNotificationRead(user.uid, id);
      res.json({ ok: updated });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed marking notification read') });
    }
  });

  // Notification preferences bound to usersettings/{uid}.whatsappNotifications
  router.get('/notification-settings', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    try {
      const prefs = await manager.dispatcher.getPreferences(user.uid);
      res.json({ prefs });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed reading notification settings') });
    }
  });

  router.put('/notification-settings', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_cfg', user.uid, 30, 60_000)) {
      return res.status(429).json({ error: 'Too many updates.' });
    }
    try {
      const prefs = await manager.dispatcher.savePreferences(
        user.uid,
        sanitizeNotificationPrefs(req.body || {})
      );
      res.json({ prefs });
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Failed saving notification settings') });
    }
  });

  // End-to-end test notification through existing Notification Center + FCM pipeline
  router.post('/test-notification', async (req, res) => {
    const user = await requireAuth(req, res, true);
    if (!user) return;
    if (!checkRateLimit('wa_test_notif', user.uid, 6, 60_000)) {
      return res.status(429).json({ error: 'Rate limit exceeded for test notifications.' });
    }
    try {
      const result = await manager.dispatcher.dispatch({
        userId: user.uid,
        eventType: 'connected',
        title: 'WhatsApp Alert Test',
        body: 'This test notification uses your existing InvestMant notification center & push channel.',
        log: { direction: 'system', summary: 'User sent test notification', status: 'info' },
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: String(err?.message || 'Test notification failed') });
    }
  });

  app.use('/api/whatsapp', router);
}
