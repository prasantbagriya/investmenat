import {
  type WhatsAppAutomationConfig,
  type WhatsAppRule,
  type WhatsAppRuleMatchType,
  normalizeDigits,
} from './types.ts';

export interface IncomingWhatsAppMessage {
  id: string;
  from: string;
  to?: string;
  body: string;
  fromMe: boolean;
  isGroup: boolean;
  isStatus?: boolean;
  timestampMs?: number;
  senderName?: string;
}

export interface RuleDecision {
  shouldReply: boolean;
  reason:
    | 'matched'
    | 'automation_disabled'
    | 'ignore_outgoing'
    | 'ignore_group'
    | 'ignore_status'
    | 'empty_body'
    | 'duplicate_message'
    | 'bot_loop_guard'
    | 'no_matching_rule'
    | 'cooldown_active'
    | 'rate_limit_exceeded';
  rule?: WhatsAppRule;
  replyText?: string;
  delayMs: number;
}

const MAX_SEEN_IDS = 1000;
const MAX_REGEX_LEN = 120;
const ALLOWED_MATCH_TYPES = new Set<WhatsAppRuleMatchType>(['exact', 'contains', 'regex', 'default']);

/**
 * Rejects regex patterns that risk catastrophic backtracking (ReDoS).
 */
export function isSafeRegexPattern(pattern: string): boolean {
  if (typeof pattern !== 'string' || pattern.length === 0 || pattern.length > MAX_REGEX_LEN) {
    return false;
  }
  // Reject nested quantifiers like (a+)+, (.*)*, ([a-z]+){2,}
  if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(pattern)) return false;
  // Reject backreferences
  if (/\\[1-9]/.test(pattern)) return false;
  // Reject overlapping wildcards repeated ambiguously
  if (/(\.\*){3,}/.test(pattern)) return false;
  try {
    // eslint-disable-next-line no-new
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

export function validateAndSanitizeRule(raw: any, index = 0): WhatsAppRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const matchType: WhatsAppRuleMatchType = ALLOWED_MATCH_TYPES.has(raw.matchType)
    ? raw.matchType
    : 'contains';
  const keyword = typeof raw.keyword === 'string' ? raw.keyword.trim().slice(0, 120) : '';
  const replyText = typeof raw.replyText === 'string' ? raw.replyText.trim().slice(0, 2000) : '';
  if (!replyText) return null;
  if (matchType !== 'default' && !keyword) return null;
  if (matchType === 'regex' && !isSafeRegexPattern(keyword)) return null;

  const id =
    typeof raw.id === 'string' && raw.id.trim()
      ? raw.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
      : `rule_${Date.now()}_${index}`;
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 80)
      : matchType === 'default'
      ? 'Default Reply'
      : `Rule: ${keyword.slice(0, 32)}`;
  const contactPhone = normalizeDigits(typeof raw.contactPhone === 'string' ? raw.contactPhone : '');
  const cooldownSec =
    raw.cooldownSec === undefined || raw.cooldownSec === null || raw.cooldownSec === ''
      ? undefined
      : Math.max(0, Math.min(3600, Math.floor(Number(raw.cooldownSec) || 0)));

  return {
    id: id || `rule_${index}`,
    name,
    enabled: Boolean(raw.enabled ?? true),
    matchType,
    keyword: matchType === 'default' ? '' : keyword,
    ...(contactPhone ? { contactPhone: contactPhone.slice(0, 20) } : {}),
    replyText,
    ...(cooldownSec !== undefined ? { cooldownSec } : {}),
  };
}

export function sanitizeAutomationConfig(
  userId: string,
  raw: any,
  existing?: WhatsAppAutomationConfig
): { config: WhatsAppAutomationConfig; rejectedRules: number } {
  const base = existing || {
    userId,
    enabled: false,
    replyDelaySec: 2,
    cooldownSec: 60,
    ignoreGroups: true,
    ignoreOutgoing: true,
    maxRepliesPerMin: 10,
    rules: [],
  };

  let rejectedRules = 0;
  let rules: WhatsAppRule[] = base.rules;
  if (Array.isArray(raw?.rules)) {
    rules = [];
    for (const [idx, item] of raw.rules.slice(0, 50).entries()) {
      const parsed = validateAndSanitizeRule(item, idx);
      if (parsed) rules.push(parsed);
      else rejectedRules += 1;
    }
  }

  const replyDelaySec =
    raw?.replyDelaySec !== undefined
      ? Math.max(0, Math.min(60, Math.floor(Number(raw.replyDelaySec) || 0)))
      : base.replyDelaySec;
  const cooldownSec =
    raw?.cooldownSec !== undefined
      ? Math.max(0, Math.min(3600, Math.floor(Number(raw.cooldownSec) || 0)))
      : base.cooldownSec;
  const maxRepliesPerMin =
    raw?.maxRepliesPerMin !== undefined
      ? Math.max(1, Math.min(60, Math.floor(Number(raw.maxRepliesPerMin) || 10)))
      : base.maxRepliesPerMin;

  return {
    config: {
      userId,
      enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : base.enabled,
      replyDelaySec,
      cooldownSec,
      ignoreGroups: raw?.ignoreGroups !== undefined ? Boolean(raw.ignoreGroups) : base.ignoreGroups,
      ignoreOutgoing: raw?.ignoreOutgoing !== undefined ? Boolean(raw.ignoreOutgoing) : base.ignoreOutgoing,
      maxRepliesPerMin,
      rules,
      updatedAt: new Date().toISOString(),
    },
    rejectedRules,
  };
}

export function matchesRule(rule: WhatsAppRule, msg: IncomingWhatsAppMessage): boolean {
  if (!rule.enabled) return false;

  const senderDigits = normalizeDigits(msg.from);
  if (rule.contactPhone) {
    const targetDigits = normalizeDigits(rule.contactPhone);
    if (!targetDigits || !senderDigits) return false;
    // Allow matching full digits or trailing 10 digits (country code tolerance)
    if (senderDigits !== targetDigits && !senderDigits.endsWith(targetDigits)) {
      return false;
    }
  }

  const text = (msg.body || '').trim();
  const lowerText = text.toLowerCase();
  const lowerKw = (rule.keyword || '').trim().toLowerCase();

  switch (rule.matchType) {
    case 'exact':
      return lowerText === lowerKw;
    case 'contains':
      return Boolean(lowerKw) && lowerText.includes(lowerKw);
    case 'regex':
      if (!isSafeRegexPattern(rule.keyword)) return false;
      try {
        const re = new RegExp(rule.keyword, 'i');
        return re.test(text.slice(0, 1000));
      } catch {
        return false;
      }
    case 'default':
      return true;
    default:
      return false;
  }
}

export function pickBestRule(
  rules: WhatsAppRule[],
  msg: IncomingWhatsAppMessage
): WhatsAppRule | null {
  const active = rules.filter((r) => r.enabled);
  // Priority: contact-specific non-default > general non-default > contact-specific default > general default
  const ordered = [
    ...active.filter((r) => Boolean(r.contactPhone) && r.matchType !== 'default'),
    ...active.filter((r) => !r.contactPhone && r.matchType !== 'default'),
    ...active.filter((r) => Boolean(r.contactPhone) && r.matchType === 'default'),
    ...active.filter((r) => !r.contactPhone && r.matchType === 'default'),
  ];
  for (const rule of ordered) {
    if (matchesRule(rule, msg)) return rule;
  }
  return null;
}

export function renderReplyTemplate(template: string, msg: IncomingWhatsAppMessage): string {
  const sender = (msg.senderName || 'there').trim().slice(0, 60);
  return template.replace(/\{\{\s*name\s*\}\}/gi, sender).slice(0, 2000);
}

/**
 * Stateful anti-loop, duplicate-ID, cooldown, and sliding-window rate limiter per user session.
 */
export class WhatsAppRuleEngine {
  private seenMessageIds = new Set<string>();
  private seenOrder: string[] = [];
  private botSentIds = new Set<string>();
  private botSentOrder: string[] = [];
  private lastReplyByChat = new Map<string, number>();
  private replyTimestampsByChat = new Map<string, number[]>();

  recordBotSentMessageId(msgId?: string | null) {
    if (!msgId) return;
    if (this.botSentIds.has(msgId)) return;
    this.botSentIds.add(msgId);
    this.botSentOrder.push(msgId);
    while (this.botSentOrder.length > MAX_SEEN_IDS) {
      const oldest = this.botSentOrder.shift();
      if (oldest) this.botSentIds.delete(oldest);
    }
  }

  private markSeen(msgId: string): boolean {
    if (this.seenMessageIds.has(msgId)) return false;
    this.seenMessageIds.add(msgId);
    this.seenOrder.push(msgId);
    while (this.seenOrder.length > MAX_SEEN_IDS) {
      const oldest = this.seenOrder.shift();
      if (oldest) this.seenMessageIds.delete(oldest);
    }
    return true;
  }

  recordReplySent(chatId: string, nowMs = Date.now()) {
    this.lastReplyByChat.set(chatId, nowMs);
    const list = (this.replyTimestampsByChat.get(chatId) || []).filter((t) => nowMs - t < 60_000);
    list.push(nowMs);
    this.replyTimestampsByChat.set(chatId, list);
  }

  evaluate(
    config: WhatsAppAutomationConfig,
    msg: IncomingWhatsAppMessage,
    nowMs = Date.now()
  ): RuleDecision {
    const delayMs = Math.max(0, Math.min(60, config.replyDelaySec || 0)) * 1000;

    if (!msg.id) {
      return { shouldReply: false, reason: 'empty_body', delayMs };
    }
    if (this.botSentIds.has(msg.id)) {
      return { shouldReply: false, reason: 'bot_loop_guard', delayMs };
    }
    if (!this.markSeen(msg.id)) {
      return { shouldReply: false, reason: 'duplicate_message', delayMs };
    }
    if (msg.isStatus || msg.from === 'status@broadcast') {
      return { shouldReply: false, reason: 'ignore_status', delayMs };
    }
    if (config.ignoreOutgoing && msg.fromMe) {
      return { shouldReply: false, reason: 'ignore_outgoing', delayMs };
    }
    if (config.ignoreGroups && (msg.isGroup || msg.from.endsWith('@g.us'))) {
      return { shouldReply: false, reason: 'ignore_group', delayMs };
    }
    if (!config.enabled) {
      return { shouldReply: false, reason: 'automation_disabled', delayMs };
    }
    if (!msg.body || !msg.body.trim()) {
      return { shouldReply: false, reason: 'empty_body', delayMs };
    }

    const rule = pickBestRule(config.rules, msg);
    if (!rule) {
      return { shouldReply: false, reason: 'no_matching_rule', delayMs };
    }

    // Prevent exact self-echo loop if incoming body equals configured reply text (rare multi-device loops)
    const rendered = renderReplyTemplate(rule.replyText, msg);
    if (msg.fromMe && msg.body.trim() === rendered.trim()) {
      return { shouldReply: false, reason: 'bot_loop_guard', delayMs };
    }

    const cooldownSec = rule.cooldownSec !== undefined ? rule.cooldownSec : config.cooldownSec;
    const lastReplyAt = this.lastReplyByChat.get(msg.from) || 0;
    if (cooldownSec > 0 && nowMs - lastReplyAt < cooldownSec * 1000) {
      return { shouldReply: false, reason: 'cooldown_active', rule, delayMs };
    }

    const recentInWindow = (this.replyTimestampsByChat.get(msg.from) || []).filter(
      (t) => nowMs - t < 60_000
    );
    this.replyTimestampsByChat.set(msg.from, recentInWindow);
    const maxPerMin = Math.max(1, Math.min(60, config.maxRepliesPerMin || 10));
    if (recentInWindow.length >= maxPerMin) {
      return { shouldReply: false, reason: 'rate_limit_exceeded', rule, delayMs };
    }

    return {
      shouldReply: true,
      reason: 'matched',
      rule,
      replyText: rendered,
      delayMs,
    };
  }

  reset() {
    this.seenMessageIds.clear();
    this.seenOrder = [];
    this.botSentIds.clear();
    this.botSentOrder = [];
    this.lastReplyByChat.clear();
    this.replyTimestampsByChat.clear();
  }
}
