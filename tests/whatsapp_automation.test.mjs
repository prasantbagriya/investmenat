import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import express from 'express';

import {
  WhatsAppRuleEngine,
  isSafeRegexPattern,
  sanitizeAutomationConfig,
  validateAndSanitizeRule,
} from '../server/whatsapp/ruleEngine.ts';
import {
  WhatsAppNotificationDispatcher,
  sanitizeNotificationPrefs,
  shouldNotifyForEvent,
} from '../server/whatsapp/notificationDispatcher.ts';
import { registerWhatsAppRoutes } from '../server/whatsapp/whatsappRoutes.ts';
import { maskPhone } from '../server/whatsapp/types.ts';

function makeConfig(overrides = {}) {
  return {
    userId: 'uid_alice',
    enabled: true,
    replyDelaySec: 2,
    cooldownSec: 60,
    ignoreGroups: true,
    ignoreOutgoing: true,
    maxRepliesPerMin: 5,
    rules: [
      {
        id: 'r_default',
        name: 'Fallback',
        enabled: true,
        matchType: 'default',
        keyword: '',
        replyText: 'Thanks {{name}}, I will get back soon.',
      },
      {
        id: 'r_price',
        name: 'Price',
        enabled: true,
        matchType: 'contains',
        keyword: 'price',
        replyText: 'Pricing is on our website!',
      },
      {
        id: 'r_vip',
        name: 'VIP Contact',
        enabled: true,
        matchType: 'exact',
        keyword: 'hi',
        contactPhone: '9876543210',
        replyText: 'Hey VIP {{name}}!',
        cooldownSec: 0,
      },
    ],
    ...overrides,
  };
}

test('maskPhone hides middle digits cleanly', () => {
  assert.equal(maskPhone('919876543210@c.us'), '+91••••3210');
  assert.equal(maskPhone('1234'), '***1234');
  assert.equal(maskPhone(''), null);
});

test('ruleEngine rejects unsafe ReDoS regex patterns', () => {
  assert.equal(isSafeRegexPattern('^(hi|hello)$'), true);
  assert.equal(isSafeRegexPattern('(a+)+$'), false);
  assert.equal(isSafeRegexPattern('(.*)*'), false);
  assert.equal(isSafeRegexPattern('(a)\\1+'), false);
  assert.equal(isSafeRegexPattern('a'.repeat(130)), false);

  const badRule = validateAndSanitizeRule({
    matchType: 'regex',
    keyword: '(a+)+',
    replyText: 'boom',
  });
  assert.equal(badRule, null);
});

test('ruleEngine enforces priority, template, ignore rules, dedupe, loop guard, cooldown & rate limit', () => {
  const engine = new WhatsAppRuleEngine();
  const cfg = makeConfig();
  const t0 = 1_700_000_000_000;

  // Contact-specific exact match beats general rules
  const vip = engine.evaluate(cfg, {
    id: 'm1',
    from: '919876543210@c.us',
    body: 'hi',
    fromMe: false,
    isGroup: false,
    senderName: 'Rohan',
  }, t0);
  assert.equal(vip.shouldReply, true);
  assert.equal(vip.rule?.id, 'r_vip');
  assert.equal(vip.replyText, 'Hey VIP Rohan!');
  engine.recordReplySent('919876543210@c.us', t0);

  // Duplicate message ID blocked
  const dup = engine.evaluate(cfg, {
    id: 'm1',
    from: '919876543210@c.us',
    body: 'hi',
    fromMe: false,
    isGroup: false,
  }, t0 + 100);
  assert.equal(dup.shouldReply, false);
  assert.equal(dup.reason, 'duplicate_message');

  // Bot-sent message ID loop guard
  engine.recordBotSentMessageId('bot_m99');
  const loop = engine.evaluate(cfg, {
    id: 'bot_m99',
    from: '919876543210@c.us',
    body: 'price',
    fromMe: false,
    isGroup: false,
  }, t0 + 200);
  assert.equal(loop.shouldReply, false);
  assert.equal(loop.reason, 'bot_loop_guard');

  // Ignore group chats
  const grp = engine.evaluate(cfg, {
    id: 'm2',
    from: '120363000000@g.us',
    body: 'price please',
    fromMe: false,
    isGroup: true,
  }, t0 + 300);
  assert.equal(grp.shouldReply, false);
  assert.equal(grp.reason, 'ignore_group');

  // Ignore outgoing messages
  const out = engine.evaluate(cfg, {
    id: 'm3',
    from: '919999988888@c.us',
    body: 'price',
    fromMe: true,
    isGroup: false,
  }, t0 + 400);
  assert.equal(out.shouldReply, false);
  assert.equal(out.reason, 'ignore_outgoing');

  // Ignore status broadcasts
  const status = engine.evaluate(cfg, {
    id: 'm4',
    from: 'status@broadcast',
    body: 'hello',
    fromMe: false,
    isGroup: false,
    isStatus: true,
  }, t0 + 500);
  assert.equal(status.shouldReply, false);
  assert.equal(status.reason, 'ignore_status');

  // Keyword match + cooldown
  const kw = engine.evaluate(cfg, {
    id: 'm5',
    from: '919999911111@c.us',
    body: 'What is the PRICE today?',
    fromMe: false,
    isGroup: false,
  }, t0 + 1000);
  assert.equal(kw.shouldReply, true);
  assert.equal(kw.rule?.id, 'r_price');
  engine.recordReplySent('919999911111@c.us', t0 + 1000);

  const cd = engine.evaluate(cfg, {
    id: 'm6',
    from: '919999911111@c.us',
    body: 'hello',
    fromMe: false,
    isGroup: false,
  }, t0 + 5000);
  assert.equal(cd.shouldReply, false);
  assert.equal(cd.reason, 'cooldown_active');

  // Rate limit per minute with cooldown=0
  const fastCfg = makeConfig({ cooldownSec: 0, maxRepliesPerMin: 2 });
  engine.recordReplySent('918888811111@c.us', t0 + 10_000);
  engine.recordReplySent('918888811111@c.us', t0 + 11_000);
  const limited = engine.evaluate(fastCfg, {
    id: 'm7',
    from: '918888811111@c.us',
    body: 'any question',
    fromMe: false,
    isGroup: false,
  }, t0 + 12_000);
  assert.equal(limited.shouldReply, false);
  assert.equal(limited.reason, 'rate_limit_exceeded');
});

test('sanitizeAutomationConfig bounds delay/cooldown/rules and counts rejected rules', () => {
  const { config, rejectedRules } = sanitizeAutomationConfig('uid_1', {
    enabled: true,
    replyDelaySec: 999,
    cooldownSec: -5,
    maxRepliesPerMin: 500,
    rules: [
      { matchType: 'exact', keyword: 'ok', replyText: 'Got it!' },
      { matchType: 'regex', keyword: '(x+)+', replyText: 'bad' },
      { matchType: 'contains', keyword: '', replyText: 'missing kw' },
    ],
  });
  assert.equal(config.replyDelaySec, 60);
  assert.equal(config.cooldownSec, 0);
  assert.equal(config.maxRepliesPerMin, 60);
  assert.equal(config.rules.length, 1);
  assert.equal(rejectedRules, 2);
});

test('notificationDispatcher gates all 11 event types, filters fcmTokens by userId, and prunes dead tokens', async () => {
  const allEvents = [
    'connected',
    'qr_required',
    'disconnected',
    'session_expired',
    'incoming_message',
    'auto_reply_sent',
    'auto_reply_failed',
    'automation_enabled',
    'automation_disabled',
    'session_reconnected',
    'engine_error',
  ];

  const prefs = sanitizeNotificationPrefs({ incomingMessage: false });
  assert.equal(shouldNotifyForEvent(prefs, 'incoming_message'), false);
  assert.equal(shouldNotifyForEvent(prefs, 'connected'), true);
  assert.equal(shouldNotifyForEvent(prefs, 'engine_error'), true);
  assert.equal(
    allEvents.every((e) => typeof shouldNotifyForEvent({ ...prefs, enabled: false }, e) === 'boolean' && !shouldNotifyForEvent({ ...prefs, enabled: false }, e)),
    true
  );

  // Mock Firestore & FCM
  const saved = { notifications: new Map(), logs: new Map() };
  const deletedTokens = [];
  let multicastPayload = null;
  const fcmDocs = [
    { id: 'tok_alice_live', data: () => ({ token: 'tok_alice_live', userId: 'uid_alice' }), ref: { delete: async () => deletedTokens.push('tok_alice_live') } },
    { id: 'tok_alice_dead', data: () => ({ token: 'tok_alice_dead', userId: 'uid_alice' }), ref: { delete: async () => deletedTokens.push('tok_alice_dead') } },
    { id: 'tok_bob_other', data: () => ({ token: 'tok_bob_other', userId: 'uid_bob' }), ref: { delete: async () => deletedTokens.push('tok_bob_other') } },
  ];

  const mockDb = {
    collection(name) {
      if (name === 'usersettings') {
        return { doc: () => ({ get: async () => ({ exists: true, data: () => ({ whatsappNotifications: { enabled: true, connection: true, incomingMessage: true, autoReply: true, errors: true, sound: true, vibration: false, androidPush: true } }) }) }) };
      }
      if (name === 'fcmTokens') {
        return {
          where(field, op, val) {
            assert.equal(field, 'userId');
            assert.equal(op, '==');
            return {
              get: async () => {
                const matched = fcmDocs.filter((d) => d.data().userId === val);
                return { forEach: (cb) => matched.forEach(cb) };
              },
            };
          },
        };
      }
      return {
        doc: (id) => ({
          set: async (docData) => {
            saved[name === 'notifications' ? 'notifications' : 'logs'].set(id, docData);
          },
        }),
      };
    },
  };

  const mockMessaging = {
    async sendEachForMulticast(payload) {
      multicastPayload = payload;
      return {
        successCount: 1,
        failureCount: 1,
        responses: [
          { success: true },
          { success: false, error: { code: 'messaging/registration-token-not-registered' } },
        ],
      };
    },
  };

  const dispatcher = new WhatsAppNotificationDispatcher({
    isAdminReady: () => true,
    getDb: () => mockDb,
    getMessagingClient: () => mockMessaging,
  });

  const res = await dispatcher.dispatch({
    userId: 'uid_alice',
    eventType: 'connected',
    title: 'WhatsApp Connected',
    body: 'Connected successfully',
    log: { direction: 'system', summary: 'Connected', status: 'ok' },
  });

  assert.equal(res.suppressed, false);
  assert.equal(res.pushSent, 1);
  assert.equal(res.pushFailed, 1);
  assert.deepEqual(multicastPayload.tokens, ['tok_alice_live', 'tok_alice_dead']);
  assert.equal(multicastPayload.android.notification.channelId, 'investmant_alerts');
  assert.equal(multicastPayload.data.vibrate, 'false');
  assert.equal(multicastPayload.data.url, '/#/whatsapp');
  assert.equal(multicastPayload.webpush.headers.Urgency, 'high');
  assert.equal(multicastPayload.webpush.fcmOptions.link, 'https://investstment.web.app/#/whatsapp');
  assert.deepEqual(deletedTokens, ['tok_alice_dead']);
  assert.equal(saved.notifications.size, 1);
  assert.equal(saved.logs.size, 1);
});

test('whatsappRoutes enforce auth (401) and never expose session credentials', async () => {
  const app = express();
  app.use(express.json());
  const fakeDispatcher = {
    getLogs: async () => [],
    getNotifications: async () => [],
    markNotificationRead: async () => true,
    getPreferences: async () => ({ enabled: true, connection: true, incomingMessage: true, autoReply: true, errors: true, sound: true, vibration: true, androidPush: true }),
    savePreferences: async (_u, p) => p,
    dispatch: async () => ({ notification: null, pushSent: 0, pushFailed: 0, suppressed: false }),
  };
  const fakeManager = {
    dispatcher: fakeDispatcher,
    getStatus: async () => ({
      state: 'disconnected',
      qrDataUrl: null,
      account: null,
      connectedAt: null,
      lastEventAt: null,
      lastError: null,
      reconnectAttempts: 0,
      hasSavedSession: false,
      stats: { receivedCount: 0, repliedCount: 0, skippedCount: 0, failedCount: 0 },
      automationEnabled: false,
      runtime: { browserAvailable: false, browserSource: null, sessionDir: '/var/data', persistentSessionSupported: true, hostingNote: '', firebaseAdminReady: false },
    }),
    connect: async () => fakeManager.getStatus(),
    reconnect: async () => fakeManager.getStatus(),
    logout: async () => fakeManager.getStatus(),
    getConfig: async (uid) => sanitizeAutomationConfig(uid, {}).config,
    saveConfig: async (uid, body) => sanitizeAutomationConfig(uid, body),
  };

  registerWhatsAppRoutes(app, {
    manager: fakeManager,
    requireAuth: async (req, res) => {
      if (req.headers.authorization === 'Bearer valid') return { uid: 'uid_alice' };
      res.status(401).json({ error: 'Authentication required' });
      return null;
    },
    checkRateLimit: () => true,
  });

  const server = app.listen(0);
  const { port } = server.address();
  try {
    const rUnauth = await fetch(`http://127.0.0.1:${port}/api/whatsapp/status`);
    assert.equal(rUnauth.status, 401);

    const rAuth = await fetch(`http://127.0.0.1:${port}/api/whatsapp/status`, {
      headers: { Authorization: 'Bearer valid' },
    });
    assert.equal(rAuth.status, 200);
    assert.equal(rAuth.headers.get('cache-control'), 'no-store');
    const json = await rAuth.json();
    assert.equal('authState' in json, false);
    assert.equal('creds' in json, false);
    assert.equal('cookies' in json, false);

    const rCfg = await fetch(`http://127.0.0.1:${port}/api/whatsapp/config`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer valid', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        rules: [{ matchType: 'regex', keyword: '(a+)+', replyText: 'unsafe' }],
      }),
    });
    assert.equal(rCfg.status, 200);
    const cfgJson = await rCfg.json();
    assert.equal(cfgJson.rejectedRules, 1);
  } finally {
    server.close();
  }
});

test('firestore.rules protects WhatsApp and notification collections strictly', () => {
  const rules = fs.readFileSync('firestore.rules', 'utf-8');
  assert.match(rules, /'whatsappNotifications'/);
  assert.match(rules, /match \/notifications\/\{id\}/);
  assert.match(rules, /allow create: if false;/);
  assert.match(rules, /match \/whatsappAutomation\/\{userId\}/);
  assert.match(rules, /match \/whatsappLogs\/\{id\}/);
  assert.match(rules, /allow create, update: if false;/);
});
