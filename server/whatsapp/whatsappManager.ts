import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import qrcode from 'qrcode';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  type WhatsAppAutomationConfig,
  type WhatsAppConnectionState,
  type WhatsAppRuntimeInfo,
  type WhatsAppStatusResponse,
  createDefaultConfig,
  maskPhone,
  sanitizeUidForFile,
} from './types.ts';
import { WhatsAppRuleEngine, sanitizeAutomationConfig } from './ruleEngine.ts';
import { WhatsAppNotificationDispatcher } from './notificationDispatcher.ts';

interface BrowserDetection {
  executablePath: string | null;
  source: string | null;
}

interface UserSessionContext {
  userId: string;
  clientId: string;
  state: WhatsAppConnectionState;
  client: any | null;
  qrDataUrl: string | null;
  account: WhatsAppStatusResponse['account'];
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  reconnectAttempts: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  pendingReplyTimers: Set<ReturnType<typeof setTimeout>>;
  manualDisconnect: boolean;
  wasPreviouslyConnected: boolean;
  stats: WhatsAppStatusResponse['stats'];
  engine: WhatsAppRuleEngine;
  config: WhatsAppAutomationConfig | null;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAYS_MS = [5_000, 10_000, 20_000, 40_000, 60_000];

function detectBrowserExecutable(): BrowserDetection {
  const envPath = (process.env.WHATSAPP_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || '').trim();
  if (envPath && fs.existsSync(envPath)) {
    return { executablePath: envPath, source: 'env:WHATSAPP_CHROME_PATH' };
  }

  const candidates: Array<{ p: string; label: string }> =
    process.platform === 'win32'
      ? [
          { p: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', label: 'system:chrome' },
          { p: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe', label: 'system:chrome-x86' },
          { p: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', label: 'system:edge' },
          { p: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe', label: 'system:edge' },
        ]
      : process.platform === 'darwin'
      ? [
          { p: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', label: 'system:chrome' },
          { p: '/Applications/Chromium.app/Contents/MacOS/Chromium', label: 'system:chromium' },
        ]
      : [
          { p: '/usr/bin/chromium', label: 'system:chromium' },
          { p: '/usr/bin/chromium-browser', label: 'system:chromium' },
          { p: '/usr/bin/google-chrome', label: 'system:chrome' },
          { p: '/usr/bin/google-chrome-stable', label: 'system:chrome' },
        ];

  for (const c of candidates) {
    if (fs.existsSync(c.p)) return { executablePath: c.p, source: c.label };
  }
  return { executablePath: null, source: null };
}

function makeClientId(userId: string): string {
  // Stable, path-safe ID without exposing raw emails or special chars on filesystem
  const safe = sanitizeUidForFile(userId).slice(0, 20);
  const hash = crypto.createHash('sha256').update(userId).digest('hex').slice(0, 10);
  return `wa_${safe}_${hash}`;
}

export class WhatsAppAutomationManager {
  private readonly sessionDir: string;
  private readonly configDir: string;
  private readonly sessionsIndexFile: string;
  private readonly isAdminReady: () => boolean;
  private readonly getDb: () => Firestore;
  public readonly dispatcher: WhatsAppNotificationDispatcher;
  private readonly sessions = new Map<string, UserSessionContext>();
  private readonly browserInfo: BrowserDetection;
  private whatsappLibCache: any | null = null;
  private shuttingDown = false;

  constructor(opts: {
    isAdminReady: () => boolean;
    sessionDir?: string;
    configDir?: string;
    getDb?: () => Firestore;
  }) {
    this.isAdminReady = opts.isAdminReady;
    this.getDb = opts.getDb || (() => getFirestore());
    this.sessionDir = path.resolve(opts.sessionDir || process.env.WHATSAPP_SESSION_DIR || path.join(process.cwd(), 'data', 'whatsapp-auth'));
    this.configDir = path.resolve(opts.configDir || process.env.WHATSAPP_CONFIG_DIR || path.join(process.cwd(), 'data', 'whatsapp-config'));
    this.sessionsIndexFile = path.join(this.configDir, 'sessions.json');
    this.browserInfo = detectBrowserExecutable();
    this.dispatcher = new WhatsAppNotificationDispatcher({
      isAdminReady: this.isAdminReady,
      getDb: this.getDb,
    });
  }

  private ensureDirs() {
    fs.mkdirSync(this.sessionDir, { recursive: true });
    fs.mkdirSync(this.configDir, { recursive: true });
  }

  getRuntimeInfo(): WhatsAppRuntimeInfo {
    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.FUNCTION_TARGET);
    const isRenderFree = Boolean(process.env.RENDER) && !this.sessionDir.startsWith('/var/data');
    let hostingNote = 'Persistent local filesystem ready.';
    if (isServerless) {
      hostingNote = 'Serverless runtime detected — persistent headless Chrome sessions require a stateful Node.js server or container with a mounted volume.';
    } else if (isRenderFree) {
      hostingNote = 'Render detected without a persistent disk mount at /var/data — WhatsApp Web sessions reset on redeploy unless a Render Disk is attached at WHATSAPP_SESSION_DIR.';
    } else if (!this.browserInfo.executablePath) {
      hostingNote = 'No Chromium/Chrome executable found. Install Chromium or set WHATSAPP_CHROME_PATH (or run Dockerfile.whatsapp).';
    }
    return {
      browserAvailable: Boolean(this.browserInfo.executablePath),
      browserSource: this.browserInfo.source,
      sessionDir: this.sessionDir,
      persistentSessionSupported: !isServerless && !isRenderFree,
      hostingNote,
      firebaseAdminReady: this.isAdminReady(),
    };
  }

  private getOrCreateCtx(userId: string): UserSessionContext {
    let ctx = this.sessions.get(userId);
    if (!ctx) {
      ctx = {
        userId,
        clientId: makeClientId(userId),
        state: this.browserInfo.executablePath ? 'disconnected' : 'unavailable',
        client: null,
        qrDataUrl: null,
        account: null,
        connectedAt: null,
        lastEventAt: null,
        lastError: this.browserInfo.executablePath
          ? null
          : 'No Chromium/Chrome binary found on this server. Set WHATSAPP_CHROME_PATH or deploy with Dockerfile.whatsapp.',
        reconnectAttempts: 0,
        reconnectTimer: null,
        pendingReplyTimers: new Set(),
        manualDisconnect: false,
        wasPreviouslyConnected: false,
        stats: { receivedCount: 0, repliedCount: 0, skippedCount: 0, failedCount: 0 },
        engine: new WhatsAppRuleEngine(),
        config: null,
      };
      this.sessions.set(userId, ctx);
    }
    return ctx;
  }

  private hasSavedAuthFolder(clientId: string): boolean {
    const authPath = path.join(this.sessionDir, `session-${clientId}`);
    return fs.existsSync(authPath);
  }

  private readSessionsIndex(): Record<string, { clientId: string; lastConnectedAt: string }> {
    try {
      if (!fs.existsSync(this.sessionsIndexFile)) return {};
      const parsed = JSON.parse(fs.readFileSync(this.sessionsIndexFile, 'utf-8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeSessionsIndex(index: Record<string, { clientId: string; lastConnectedAt: string }>) {
    try {
      this.ensureDirs();
      const tmp = `${this.sessionsIndexFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(index, null, 2), 'utf-8');
      fs.renameSync(tmp, this.sessionsIndexFile);
    } catch (err: any) {
      console.warn('[WA-Manager] Failed persisting sessions index:', err?.message || err);
    }
  }

  private trackSessionForBootResume(userId: string, clientId: string) {
    const idx = this.readSessionsIndex();
    idx[userId] = { clientId, lastConnectedAt: new Date().toISOString() };
    this.writeSessionsIndex(idx);
  }

  private removeSessionFromBootResume(userId: string) {
    const idx = this.readSessionsIndex();
    if (idx[userId]) {
      delete idx[userId];
      this.writeSessionsIndex(idx);
    }
  }

  private getConfigFilePath(userId: string): string {
    return path.join(this.configDir, `${makeClientId(userId)}.json`);
  }

  async getConfig(userId: string): Promise<WhatsAppAutomationConfig> {
    const ctx = this.getOrCreateCtx(userId);
    if (ctx.config) return ctx.config;

    if (this.isAdminReady()) {
      try {
        const snap = await this.getDb().collection('whatsappAutomation').doc(userId).get();
        if (snap.exists) {
          const { config } = sanitizeAutomationConfig(userId, snap.data());
          ctx.config = config;
          return config;
        }
      } catch (err: any) {
        console.warn('[WA-Manager] Failed loading Firestore config:', err?.message || err);
      }
    }

    try {
      const fp = this.getConfigFilePath(userId);
      if (fs.existsSync(fp)) {
        const parsed = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        const { config } = sanitizeAutomationConfig(userId, parsed);
        ctx.config = config;
        return config;
      }
    } catch (err: any) {
      console.warn('[WA-Manager] Failed loading local config:', err?.message || err);
    }

    const def = createDefaultConfig(userId);
    ctx.config = def;
    return def;
  }

  async saveConfig(
    userId: string,
    raw: any
  ): Promise<{ config: WhatsAppAutomationConfig; rejectedRules: number }> {
    const ctx = this.getOrCreateCtx(userId);
    const prev = await this.getConfig(userId);
    const { config, rejectedRules } = sanitizeAutomationConfig(userId, raw, prev);
    ctx.config = config;

    // Persist locally (atomic write) — non-secret config only!
    try {
      this.ensureDirs();
      const fp = this.getConfigFilePath(userId);
      const tmp = `${fp}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf-8');
      fs.renameSync(tmp, fp);
    } catch (err: any) {
      console.warn('[WA-Manager] Failed saving local config:', err?.message || err);
    }

    // Persist in Firestore owner-only whatsappAutomation/{userId}
    if (this.isAdminReady()) {
      try {
        await this.getDb().collection('whatsappAutomation').doc(userId).set(config, { merge: true });
      } catch (err: any) {
        console.warn('[WA-Manager] Failed saving Firestore config:', err?.message || err);
      }
    }

    // Dispatch notification when master automation toggle changes
    if (prev.enabled !== config.enabled) {
      if (!config.enabled) this.clearPendingReplies(ctx);
      await this.dispatcher.dispatch({
        userId,
        eventType: config.enabled ? 'automation_enabled' : 'automation_disabled',
        title: config.enabled ? 'WhatsApp Auto-Reply Enabled' : 'WhatsApp Auto-Reply Disabled',
        body: config.enabled
          ? `Monitoring private messages with ${config.rules.filter((r) => r.enabled).length} active rule(s).`
          : 'Automatic replies are paused. Incoming messages will not trigger replies.',
        log: {
          direction: 'system',
          summary: config.enabled ? 'Auto-reply enabled by user' : 'Auto-reply disabled by user',
          status: 'info',
        },
      });
    }

    return { config, rejectedRules };
  }

  private clearPendingReplies(ctx: UserSessionContext) {
    for (const t of ctx.pendingReplyTimers) clearTimeout(t);
    ctx.pendingReplyTimers.clear();
  }

  private clearReconnectTimer(ctx: UserSessionContext) {
    if (ctx.reconnectTimer) {
      clearTimeout(ctx.reconnectTimer);
      ctx.reconnectTimer = null;
    }
  }

  async getStatus(userId: string): Promise<WhatsAppStatusResponse> {
    const ctx = this.getOrCreateCtx(userId);
    const config = await this.getConfig(userId);
    return {
      state: ctx.state,
      qrDataUrl: ctx.state === 'qr_ready' ? ctx.qrDataUrl : null,
      account: ctx.account,
      connectedAt: ctx.connectedAt,
      lastEventAt: ctx.lastEventAt,
      lastError: ctx.lastError,
      reconnectAttempts: ctx.reconnectAttempts,
      hasSavedSession: this.hasSavedAuthFolder(ctx.clientId),
      stats: { ...ctx.stats },
      automationEnabled: config.enabled,
      runtime: this.getRuntimeInfo(),
    };
  }

  private async loadWhatsAppLib(): Promise<any> {
    if (this.whatsappLibCache) return this.whatsappLibCache;
    const mod: any = await import('whatsapp-web.js');
    this.whatsappLibCache = mod.default || mod;
    return this.whatsappLibCache;
  }

  async connect(userId: string, opts?: { isReconnect?: boolean }): Promise<WhatsAppStatusResponse> {
    const ctx = this.getOrCreateCtx(userId);
    if (!this.browserInfo.executablePath) {
      ctx.state = 'unavailable';
      ctx.lastError = 'No Chromium/Chrome binary available on this server. Set WHATSAPP_CHROME_PATH or deploy Dockerfile.whatsapp.';
      await this.dispatcher.dispatch({
        userId,
        eventType: 'engine_error',
        title: 'WhatsApp Runtime Unavailable',
        body: ctx.lastError,
        log: { direction: 'system', summary: ctx.lastError, status: 'failed' },
      });
      return this.getStatus(userId);
    }

    if (ctx.client && (ctx.state === 'initializing' || ctx.state === 'qr_ready' || ctx.state === 'authenticated' || ctx.state === 'connected')) {
      return this.getStatus(userId);
    }

    this.ensureDirs();
    this.clearReconnectTimer(ctx);
    ctx.manualDisconnect = false;
    ctx.qrDataUrl = null;
    ctx.lastError = null;
    ctx.state = opts?.isReconnect ? 'reconnecting' : 'initializing';
    ctx.lastEventAt = new Date().toISOString();

    await this.destroyClientOnly(ctx);

    try {
      const wa = await this.loadWhatsAppLib();
      const { Client, LocalAuth } = wa;

      const client = new Client({
        authStrategy: new LocalAuth({
          dataPath: this.sessionDir,
          clientId: ctx.clientId,
        }),
        puppeteer: {
          headless: true,
          executablePath: this.browserInfo.executablePath,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--disable-gpu',
          ],
        },
      });

      ctx.client = client;
      this.wireClientEvents(ctx, client, Boolean(opts?.isReconnect));

      // Initialize asynchronously so HTTP /connect returns immediately and frontend polls QR/status
      client.initialize().catch(async (err: any) => {
        if (ctx.manualDisconnect || this.shuttingDown) return;
        const msg = String(err?.message || err).slice(0, 300);
        ctx.state = 'error';
        ctx.lastError = msg;
        ctx.lastEventAt = new Date().toISOString();
        ctx.client = null;
        await this.dispatcher.dispatch({
          userId,
          eventType: 'engine_error',
          title: 'WhatsApp Engine Error',
          body: msg,
          log: { direction: 'system', summary: `Init failed: ${msg}`, status: 'failed', error: msg },
        });
      });

      return this.getStatus(userId);
    } catch (err: any) {
      const msg = String(err?.message || err).slice(0, 300);
      ctx.state = 'error';
      ctx.lastError = msg;
      ctx.lastEventAt = new Date().toISOString();
      await this.dispatcher.dispatch({
        userId,
        eventType: 'engine_error',
        title: 'WhatsApp Engine Error',
        body: msg,
        log: { direction: 'system', summary: msg, status: 'failed', error: msg },
      });
      return this.getStatus(userId);
    }
  }

  private wireClientEvents(ctx: UserSessionContext, client: any, isReconnect: boolean) {
    const { userId } = ctx;

    client.on('qr', async (qrString: string) => {
      try {
        ctx.qrDataUrl = await qrcode.toDataURL(qrString, { width: 280, margin: 2 });
        ctx.state = 'qr_ready';
        ctx.lastEventAt = new Date().toISOString();
        await this.dispatcher.dispatch({
          userId,
          eventType: 'qr_required',
          title: 'WhatsApp QR Login Required',
          body: 'Open InvestMant → WhatsApp Automation and scan the QR code from your phone.',
          log: { direction: 'system', summary: 'QR code generated for WhatsApp Web login', status: 'info' },
        });
      } catch (err: any) {
        ctx.lastError = String(err?.message || err).slice(0, 200);
      }
    });

    client.on('authenticated', () => {
      ctx.state = 'authenticated';
      ctx.qrDataUrl = null;
      ctx.lastEventAt = new Date().toISOString();
      this.trackSessionForBootResume(userId, ctx.clientId);
    });

    client.on('ready', async () => {
      const info = client.info || {};
      ctx.state = 'connected';
      ctx.qrDataUrl = null;
      ctx.lastError = null;
      ctx.reconnectAttempts = 0;
      ctx.connectedAt = new Date().toISOString();
      ctx.lastEventAt = ctx.connectedAt;
      ctx.account = {
        pushname: typeof info.pushname === 'string' ? info.pushname.slice(0, 80) : null,
        maskedPhone: maskPhone(info.wid?.user || info.me?.user || null),
        platform: typeof info.platform === 'string' ? info.platform.slice(0, 40) : null,
      };
      this.trackSessionForBootResume(userId, ctx.clientId);

      const reconnected = isReconnect || ctx.wasPreviouslyConnected;
      ctx.wasPreviouslyConnected = true;

      await this.dispatcher.dispatch({
        userId,
        eventType: reconnected ? 'session_reconnected' : 'connected',
        title: reconnected ? 'WhatsApp Session Reconnected' : 'WhatsApp Connected',
        body: ctx.account.pushname
          ? `Connected as ${ctx.account.pushname}${ctx.account.maskedPhone ? ` (${ctx.account.maskedPhone})` : ''}.`
          : 'Personal WhatsApp Web session is active.',
        log: {
          direction: 'system',
          contact: ctx.account.maskedPhone || undefined,
          summary: reconnected ? 'Session reconnected successfully' : 'WhatsApp Web connected',
          status: 'ok',
        },
      });
    });

    client.on('auth_failure', async (reason: string) => {
      ctx.state = 'auth_failure';
      ctx.qrDataUrl = null;
      ctx.lastError = `Session expired / authentication failed: ${String(reason || 'unknown').slice(0, 180)}`;
      ctx.lastEventAt = new Date().toISOString();
      this.clearReconnectTimer(ctx);
      this.removeSessionFromBootResume(userId);
      await this.dispatcher.dispatch({
        userId,
        eventType: 'session_expired',
        title: 'WhatsApp Session Expired',
        body: 'Please scan a fresh QR code in InvestMant to reconnect your personal WhatsApp account.',
        log: {
          direction: 'system',
          summary: ctx.lastError,
          status: 'failed',
          error: ctx.lastError,
        },
      });
    });

    client.on('disconnected', async (reason: string) => {
      ctx.lastEventAt = new Date().toISOString();
      this.clearPendingReplies(ctx);
      ctx.qrDataUrl = null;
      ctx.client = null;
      const reasonStr = String(reason || 'disconnected').slice(0, 160);

      if (ctx.manualDisconnect || this.shuttingDown) {
        ctx.state = 'disconnected';
        ctx.account = null;
        return;
      }

      ctx.state = 'disconnected';
      ctx.lastError = `Disconnected: ${reasonStr}`;

      await this.dispatcher.dispatch({
        userId,
        eventType: 'disconnected',
        title: 'WhatsApp Disconnected',
        body: `Session closed (${reasonStr}).`,
        log: { direction: 'system', summary: `Disconnected: ${reasonStr}`, status: 'info' },
      });

      if (reasonStr.toUpperCase() === 'LOGOUT') {
        this.removeSessionFromBootResume(userId);
        return;
      }

      this.scheduleReconnect(ctx);
    });

    client.on('message_create', async (msg: any) => {
      await this.handleIncomingMessage(ctx, msg);
    });
  }

  private scheduleReconnect(ctx: UserSessionContext) {
    if (ctx.manualDisconnect || this.shuttingDown) return;
    if (ctx.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      ctx.state = 'error';
      ctx.lastError = `Auto-reconnect stopped after ${MAX_RECONNECT_ATTEMPTS} attempts.`;
      this.dispatcher.dispatch({
        userId: ctx.userId,
        eventType: 'engine_error',
        title: 'WhatsApp Reconnect Failed',
        body: ctx.lastError,
        log: { direction: 'system', summary: ctx.lastError, status: 'failed', error: ctx.lastError },
      }).catch(() => {});
      return;
    }

    const delay = RECONNECT_DELAYS_MS[Math.min(ctx.reconnectAttempts, RECONNECT_DELAYS_MS.length - 1)];
    ctx.reconnectAttempts += 1;
    ctx.state = 'reconnecting';
    this.clearReconnectTimer(ctx);
    ctx.reconnectTimer = setTimeout(() => {
      ctx.reconnectTimer = null;
      this.connect(ctx.userId, { isReconnect: true }).catch(() => {});
    }, delay);
  }

  private async handleIncomingMessage(ctx: UserSessionContext, msg: any) {
    try {
      const msgId = msg?.id?._serialized || msg?.id?.id || '';
      const from = String(msg?.from || '');
      const isGroup = from.endsWith('@g.us');
      const isStatus = from === 'status@broadcast' || Boolean(msg?.isStatus);
      const fromMe = Boolean(msg?.fromMe);
      const body = String(msg?.body || '');

      let senderName = '';
      if (!fromMe && !isGroup && !isStatus) {
        try {
          const contact = await msg.getContact?.();
          senderName = contact?.pushname || contact?.name || '';
        } catch {
          senderName = '';
        }
      }

      const config = await this.getConfig(ctx.userId);
      const decision = ctx.engine.evaluate(config, {
        id: msgId,
        from,
        to: msg?.to,
        body,
        fromMe,
        isGroup,
        isStatus,
        timestampMs: Number(msg?.timestamp || 0) * 1000 || Date.now(),
        senderName,
      });

      const maskedSender = maskPhone(from) || (isGroup ? 'Group' : 'Contact');

      // Notify on valid incoming private messages (even if auto-reply is off)
      if (!fromMe && !isGroup && !isStatus && decision.reason !== 'duplicate_message' && decision.reason !== 'bot_loop_guard') {
        ctx.stats.receivedCount += 1;
        await this.dispatcher.dispatch({
          userId: ctx.userId,
          eventType: 'incoming_message',
          title: `WhatsApp: ${senderName || maskedSender}`,
          body: body ? body.slice(0, 180) : '[Media / non-text message]',
          meta: { sender: maskedSender },
          log: {
            direction: 'in',
            contact: maskedSender,
            summary: body ? body.slice(0, 140) : '[Media]',
            status: 'info',
          },
        });
      }

      if (!decision.shouldReply || !decision.replyText || !decision.rule) {
        if (['cooldown_active', 'rate_limit_exceeded', 'no_matching_rule'].includes(decision.reason)) {
          ctx.stats.skippedCount += 1;
        }
        return;
      }

      const targetReply = decision.replyText;
      const ruleId = decision.rule.id;
      const ruleName = decision.rule.name;

      const timer = setTimeout(async () => {
        ctx.pendingReplyTimers.delete(timer);
        if (!ctx.client || ctx.state !== 'connected' || ctx.manualDisconnect || this.shuttingDown) return;
        try {
          const sent = await ctx.client.sendMessage(from, targetReply);
          const sentId = sent?.id?._serialized || sent?.id?.id;
          ctx.engine.recordBotSentMessageId(sentId);
          ctx.engine.recordReplySent(from);
          ctx.stats.repliedCount += 1;

          await this.dispatcher.dispatch({
            userId: ctx.userId,
            eventType: 'auto_reply_sent',
            title: 'Auto-Reply Sent',
            body: `Replied to ${senderName || maskedSender} via "${ruleName}".`,
            meta: { ruleId, contact: maskedSender },
            log: {
              direction: 'out',
              contact: maskedSender,
              ruleId,
              summary: `Rule "${ruleName}": ${targetReply.slice(0, 120)}`,
              status: 'ok',
            },
          });
        } catch (err: any) {
          ctx.stats.failedCount += 1;
          const errMsg = String(err?.message || err).slice(0, 240);
          await this.dispatcher.dispatch({
            userId: ctx.userId,
            eventType: 'auto_reply_failed',
            title: 'Auto-Reply Failed',
            body: `Could not reply to ${senderName || maskedSender}: ${errMsg}`,
            meta: { ruleId, contact: maskedSender },
            log: {
              direction: 'out',
              contact: maskedSender,
              ruleId,
              summary: `Failed sending reply for "${ruleName}"`,
              status: 'failed',
              error: errMsg,
            },
          });
        }
      }, decision.delayMs);

      ctx.pendingReplyTimers.add(timer);
    } catch (err: any) {
      console.warn('[WA-Manager] Error processing incoming message:', err?.message || err);
    }
  }

  async reconnect(userId: string): Promise<WhatsAppStatusResponse> {
    const ctx = this.getOrCreateCtx(userId);
    ctx.reconnectAttempts = 0;
    ctx.manualDisconnect = false;
    return this.connect(userId, { isReconnect: true });
  }

  private async destroyClientOnly(ctx: UserSessionContext) {
    this.clearPendingReplies(ctx);
    const client = ctx.client;
    ctx.client = null;
    if (client) {
      try {
        await client.destroy();
      } catch {
        // ignore already closed browser
      }
    }
  }

  async logout(userId: string): Promise<WhatsAppStatusResponse> {
    const ctx = this.getOrCreateCtx(userId);
    ctx.manualDisconnect = true;
    this.clearReconnectTimer(ctx);
    this.clearPendingReplies(ctx);

    const client = ctx.client;
    ctx.client = null;
    if (client) {
      try {
        await client.logout();
      } catch {
        // continue with destroy & local session removal
      }
      try {
        await client.destroy();
      } catch {
        // ignore
      }
    }

    // Delete LocalAuth session directory for this user only
    const authPath = path.join(this.sessionDir, `session-${ctx.clientId}`);
    try {
      if (fs.existsSync(authPath)) {
        fs.rmSync(authPath, { recursive: true, force: true });
      }
    } catch (err: any) {
      console.warn('[WA-Manager] Failed cleaning auth folder:', err?.message || err);
    }

    this.removeSessionFromBootResume(userId);
    ctx.engine.reset();
    ctx.state = this.browserInfo.executablePath ? 'disconnected' : 'unavailable';
    ctx.qrDataUrl = null;
    ctx.account = null;
    ctx.connectedAt = null;
    ctx.reconnectAttempts = 0;
    ctx.wasPreviouslyConnected = false;
    ctx.lastEventAt = new Date().toISOString();

    await this.dispatcher.dispatch({
      userId,
      eventType: 'disconnected',
      title: 'WhatsApp Logged Out',
      body: 'Your WhatsApp Web session was logged out and removed from server storage.',
      log: { direction: 'system', summary: 'User logged out and cleared saved session', status: 'info' },
    });

    return this.getStatus(userId);
  }

  async resumeSavedSessionsOnBoot() {
    if (!this.browserInfo.executablePath) return;
    if (process.env.WHATSAPP_DISABLE_AUTO_RESUME === 'true') return;
    const index = this.readSessionsIndex();
    for (const [userId, meta] of Object.entries(index)) {
      if (this.hasSavedAuthFolder(meta.clientId)) {
        console.log(`[WA-Manager] Resuming persisted WhatsApp session for clientId=${meta.clientId}`);
        this.connect(userId, { isReconnect: true }).catch(() => {});
      }
    }
  }

  async shutdown() {
    this.shuttingDown = true;
    const jobs: Promise<void>[] = [];
    for (const ctx of this.sessions.values()) {
      this.clearReconnectTimer(ctx);
      jobs.push(this.destroyClientOnly(ctx));
    }
    await Promise.allSettled(jobs);
  }
}
