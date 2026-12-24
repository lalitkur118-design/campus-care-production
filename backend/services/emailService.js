
import nodemailer from 'nodemailer';
import { logger } from '../lib/logger.js';
import { metrics } from '../lib/metrics.js';
import { sendAlert } from '../lib/alerts.js';
import { redisClient, redisReady } from '../lib/redis.js';

let override = null;

// Tests can inject a fake email provider.
export function setEmailProvider(fn) {
  override = fn;
}

export const MAX_ACCOUNTS = 4;

export function smtpAccounts(env = process.env) {
  const accounts = [];

  for (let n = 1; n <= MAX_ACCOUNTS; n += 1) {
    const suffix = n === 1 ? '' : `_${n}`;
    const user = (env[`SMTP_USER${suffix}`] || '').trim();
    const pass = env[`SMTP_PASS${suffix}`] || '';

    if (user && pass) {
      accounts.push({
        id: n,
        user,
        pass,
        host: env[`SMTP_HOST${suffix}`] || env.SMTP_HOST
      });
    }
  }

  return accounts.filter(account => account.host);
}

// Brevo configuration
export function brevoConfigured(env = process.env) {
  return Boolean(
    env.BREVO_API_KEY?.trim() &&
    env.BREVO_SENDER_EMAIL?.trim()
  );
}

export function emailConfigured() {
  return Boolean(
    override ||
    brevoConfigured() ||
    smtpAccounts().length
  );
}

const transporters = new Map();
const stats = new Map();
let cursor = 0;

let transportFactory = options =>
  nodemailer.createTransport(options);

export function __setTransportFactoryForTests(factory) {
  transportFactory = factory ||
    (options => nodemailer.createTransport(options));

  transporters.clear();
  stats.clear();
  recentSends.clear();
  cursor = 0;
}

const record = id => {
  if (!stats.has(id)) {
    stats.set(id, {
      sent: 0,
      failed: 0,
      consecutiveFailures: 0,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastErrorKind: null,
      cooldownUntil: 0,
      cooldownReason: null,
      dayKey: '',
      dayCount: 0
    });
  }

  return stats.get(id);
};

const dayKey = (now = Date.now()) =>
  new Date(now).toISOString().slice(0, 10);

const maskEmail = value => {
  const [name = '', domain = ''] = String(value).split('@');
  return `${name.slice(0, 1)}***@${domain}`;
};

function getTransporter(account) {
  if (!transporters.has(account.id)) {
    transporters.set(
      account.id,
      transportFactory({
        host: account.host,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: {
          user: account.user,
          pass: account.pass
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000
      })
    );
  }

  return transporters.get(account.id);
}

export function isAccountProblem(error) {
  const code = Number(error?.responseCode);
  const message = String(error?.message || '');

  if (
    error?.code === 'EAUTH' ||
    [535, 534, 454, 421, 450, 451, 452].includes(code)
  ) {
    return true;
  }

  return /daily user sending limit|sending limit|quota|too many (messages|recipients|connections)|rate limit|exceeded/i.test(message);
}

export function classifyError(error) {
  const code = Number(error?.responseCode);
  const message = String(error?.message || '');

  if (error?.code === 'EAUTH' || code === 535 || code === 534) {
    return 'auth';
  }

  if (isAccountProblem(error)) {
    return 'limit';
  }

  if (code >= 500 && code < 600) {
    return 'recipient';
  }

  if (
    /^(ETIMEDOUT|ECONNECTION|ECONNRESET|ESOCKET|ECONNREFUSED|EDNS|ENOTFOUND|EAI_AGAIN)$/.test(String(error?.code || '')) ||
    /timeout|timed out|socket|connection/i.test(message)
  ) {
    return 'network';
  }

  return 'other';
}

async function sentToday(account, now) {
  const key = dayKey(now);
  const state = record(account.id);

  if (redisReady()) {
    try {
      return Number(
        await redisClient().get(
          `${process.env.REDIS_KEY_PREFIX || 'cc:'}email:sent:${key}:${account.id}`
        )
      ) || 0;
    } catch {
      // Use local counter.
    }
  }

  return state.dayKey === key ? state.dayCount : 0;
}

async function countSent(account, now) {
  const key = dayKey(now);
  const state = record(account.id);

  if (state.dayKey !== key) {
    state.dayKey = key;
    state.dayCount = 0;
  }

  state.dayCount += 1;

  if (redisReady()) {
    try {
      const redisKey =
        `${process.env.REDIS_KEY_PREFIX || 'cc:'}email:sent:${key}:${account.id}`;

      await redisClient().incr(redisKey);
      await redisClient().expire(redisKey, 172800);
    } catch {
      // Local counter remains available.
    }
  }
}

const dailyLimit = () =>
  Number(process.env.SMTP_DAILY_LIMIT || 0);

async function pickAccounts(accounts, now) {
  const start = cursor % accounts.length;
  cursor += 1;

  const ordered = accounts.map(
    (_, index) => accounts[(start + index) % accounts.length]
  );

  const ready = [];

  for (const account of ordered) {
    if (record(account.id).cooldownUntil > now) continue;

    if (
      dailyLimit() &&
      await sentToday(account, now) >= dailyLimit()
    ) {
      continue;
    }

    ready.push(account);
  }

  return ready;
}

function noteSuccess(account, now) {
  const state = record(account.id);

  state.sent += 1;
  state.consecutiveFailures = 0;
  state.lastSuccessAt = new Date(now).toISOString();
  state.cooldownReason =
    state.cooldownUntil > now ? state.cooldownReason : null;

  metrics.inc('campus_care_email_sent_total', {
    account: String(account.id)
  });
}

function noteFailure(account, kind, now) {
  const state = record(account.id);

  state.failed += 1;
  state.lastFailureAt = new Date(now).toISOString();
  state.lastErrorKind = kind;

  metrics.inc('campus_care_email_failed_total', {
    account: String(account.id),
    kind
  });

  if (kind === 'recipient') return;

  state.consecutiveFailures += 1;

  const long =
    Number(process.env.SMTP_ACCOUNT_COOLDOWN_MINUTES || 60) * 60000;

  const short =
    Number(process.env.SMTP_FAILURE_COOLDOWN_MINUTES || 5) * 60000;

  if (kind === 'auth' || kind === 'limit') {
    state.cooldownUntil = now + long;
    state.cooldownReason =
      kind === 'auth' ? 'login refused' : 'sending limit reached';

    transporters.delete(account.id);
  } else if (
    state.consecutiveFailures >=
    Number(process.env.SMTP_FAILURE_THRESHOLD || 3)
  ) {
    state.cooldownUntil = now + short;
    state.cooldownReason = 'repeated failures';

    transporters.delete(account.id);
  }
}

export function emailHealth(now = Date.now()) {
  if (override && !smtpAccounts().length && !brevoConfigured()) {
    return {
      configured: true,
      status: 'ok',
      mode: 'custom provider',
      accounts: []
    };
  }

  if (brevoConfigured()) {
    return {
      configured: true,
      status: 'ok',
      mode: 'brevo_api',
      provider: 'Brevo',
      accounts: []
    };
  }

  const accounts = smtpAccounts();

  if (!accounts.length) {
    return {
      configured: false,
      status: 'not_configured',
      accounts: []
    };
  }

  const list = accounts.map(account => {
    const state = record(account.id);
    const cooling = state.cooldownUntil > now;

    return {
      id: account.id,
      mailbox: maskEmail(account.user),
      status: cooling
        ? 'cooling_down'
        : state.consecutiveFailures > 0
          ? 'degraded'
          : 'healthy',
      cooldownSeconds: cooling
        ? Math.ceil((state.cooldownUntil - now) / 1000)
        : 0,
      cooldownReason: cooling ? state.cooldownReason : null,
      sent: state.sent,
      failed: state.failed,
      sentToday:
        state.dayKey === dayKey(now) ? state.dayCount : 0,
      dailyLimit: dailyLimit() || null,
      consecutiveFailures: state.consecutiveFailures,
      lastSuccessAt: state.lastSuccessAt,
      lastFailureAt: state.lastFailureAt,
      lastErrorKind: state.lastErrorKind
    };
  });

  const usable = list.filter(
    account => account.status !== 'cooling_down'
  ).length;

  return {
    configured: true,
    status:
      usable === list.length
        ? 'ok'
        : usable > 0
          ? 'degraded'
          : 'down',
    usable,
    total: list.length,
    accounts: list
  };
}

export function refreshEmailMetrics() {
  for (const account of emailHealth().accounts) {
    metrics.set(
      'campus_care_email_account_up',
      account.status === 'cooling_down' ? 0 : 1,
      { account: String(account.id) }
    );

    metrics.set(
      'campus_care_email_sent_today',
      account.sentToday,
      { account: String(account.id) }
    );
  }
}

// Email deduplication
const recentSends = new Map();

const dedupeMs = () =>
  Number(process.env.EMAIL_DEDUPE_SECONDS ?? 20) * 1000;

const pause = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

// Brevo HTTPS API
async function sendViaBrevo({
  to,
  subject,
  text,
  html,
  messageId,
  purpose
}) {
  const started = Date.now();

  try {
    const response = await fetch(
      'https://api.brevo.com/v3/smtp/email',
      {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'api-key': process.env.BREVO_API_KEY,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          sender: {
            name: process.env.BREVO_SENDER_NAME || 'Campus Care',
            email: process.env.BREVO_SENDER_EMAIL.trim()
          },
          to: [{ email: to }],
          subject,
          ...(text ? { textContent: text } : {}),
          ...(html ? { htmlContent: html } : {}),
          ...(messageId
            ? {
                headers: {
                  'X-Campus-Care-Event': String(messageId)
                }
              }
            : {})
        }),
        signal: AbortSignal.timeout(15000)
      }
    );

    if (!response.ok) {
      logger.warn('Brevo email failed', {
        purpose,
        provider: 'brevo',
        to: maskEmail(to),
        status: response.status,
        durationMs: Date.now() - started
      });

      metrics.inc('campus_care_email_failed_total', {
        account: 'brevo',
        kind: response.status === 429 ? 'limit' : 'api_error'
      });

      return {
        sent: false,
        permanent:
          response.status >= 400 && response.status < 500,
        error: `Brevo API failed with HTTP ${response.status}`
      };
    }

    const result = await response.json().catch(() => ({}));

    metrics.inc('campus_care_email_sent_total', {
      account: 'brevo'
    });

    logger.info('email delivered', {
      purpose,
      provider: 'brevo',
      to: maskEmail(to),
      durationMs: Date.now() - started
    });

    return {
      sent: true,
      messageId: result.messageId || '',
      provider: 'brevo'
    };
  } catch (error) {
    logger.warn('Brevo email request failed', {
      purpose,
      provider: 'brevo',
      to: maskEmail(to),
      code:
        error?.name === 'TimeoutError'
          ? 'ETIMEDOUT'
          : 'NETWORK_ERROR'
    });

    metrics.inc('campus_care_email_failed_total', {
      account: 'brevo',
      kind: 'network'
    });

    return {
      sent: false,
      permanent: false,
      error: 'Brevo email delivery failed'
    };
  }
}

export async function sendEmail({
  to,
  subject,
  text,
  html,
  messageId,
  dedupeKey,
  purpose = 'notification'
}) {
  if (!emailConfigured()) {
    return {
      sent: false,
      error: 'Email provider is not configured'
    };
  }

  if (dedupeKey && dedupeMs() > 0) {
    const seen = recentSends.get(dedupeKey);

    if (seen && Date.now() - seen < dedupeMs()) {
      metrics.inc('campus_care_email_deduplicated_total');

      return {
        sent: true,
        deduplicated: true
      };
    }
  }

  const started = Date.now();

  if (override) {
    try {
      const info = await override({ to, subject, text, html });

      if (dedupeKey) {
        recentSends.set(dedupeKey, Date.now());
      }

      return {
        sent: true,
        messageId: info?.messageId || ''
      };
    } catch (error) {
      return {
        sent: false,
        permanent: false,
        error: String(error.message || error).slice(0, 300)
      };
    }
  }

  // Prefer Brevo when configured.
  // Do not retry through SMTP after a Brevo timeout:
  // the provider may already have accepted the email.
  if (brevoConfigured()) {
    const result = await sendViaBrevo({
      to,
      subject,
      text,
      html,
      messageId,
      purpose
    });

    if (result.sent && dedupeKey) {
      recentSends.set(dedupeKey, Date.now());
    }

    return result;
  }

  // Existing SMTP fallback when Brevo is not configured.
  const accounts = smtpAccounts();
  const rounds = Math.max(
    1,
    Number(process.env.SMTP_SEND_ROUNDS || 2)
  );

  let lastError = '';
  let attempts = 0;

  for (let round = 0; round < rounds; round += 1) {
    if (round > 0) {
      await pause(Math.min(2000, 400 * 2 ** (round - 1)));
    }

    let candidates = await pickAccounts(accounts, Date.now());

    if (!candidates.length && round === 0) {
      candidates = accounts;
    }

    let sawTransient = false;

    for (const account of candidates) {
      attempts += 1;
      const t0 = Date.now();

      const fromAddress =
        accounts.length === 1
          ? process.env.SMTP_FROM_EMAIL || account.user
          : account.user;

      try {
        const info = await getTransporter(account).sendMail({
          from: `"${process.env.SMTP_FROM_NAME || 'Campus Care'}" <${fromAddress}>`,
          to,
          subject,
          text,
          html,
          ...(messageId
            ? {
                headers: {
                  'X-Campus-Care-Event': messageId
                }
              }
            : {})
        });

        noteSuccess(account, Date.now());
        await countSent(account, Date.now());

        if (dedupeKey) {
          recentSends.set(dedupeKey, Date.now());
        }

        logger.info('email delivered', {
          purpose,
          account: account.id,
          to: maskEmail(to),
          attempt: attempts,
          durationMs: Date.now() - t0,
          totalMs: Date.now() - started
        });

        return {
          sent: true,
          messageId: info.messageId,
          account: account.id
        };
      } catch (error) {
        lastError = String(
          error.message || error
        ).slice(0, 300);

        const kind = classifyError(error);

        noteFailure(account, kind, Date.now());

        logger.warn('email attempt failed', {
          purpose,
          account: account.id,
          to: maskEmail(to),
          kind,
          code: error.code || error.responseCode || '',
          attempt: attempts,
          durationMs: Date.now() - t0
        });

        if (kind === 'recipient') {
          return {
            sent: false,
            permanent: true,
            error: lastError
          };
        }

        if (kind === 'network' || kind === 'other') {
          sawTransient = true;
        }
      }
    }

    if (!sawTransient) break;
  }

  const health = emailHealth();

  if (health.status === 'down') {
    sendAlert(
      'email_all_down',
      `All ${health.total} sender mailboxes are unavailable; OTP and notification emails cannot be sent.`
    );
  }

  logger.error('email not delivered', {
    purpose,
    to: maskEmail(to),
    attempts
  });

  return {
    sent: false,
    permanent: false,
    error: `All sender mailboxes failed (${accounts.length}). Last error: ${lastError}`
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]
  );
}

export function renderEmail({
  heading,
  message,
  link,
  linkLabel = 'Open in Campus Care'
}) {
  const button = link
    ? `<p style="margin:20px 0 0"><a href="${escapeHtml(link)}" style="background:#0b5fff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(linkLabel)}</a></p>`
    : '';

  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:20px"><h2 style="color:#0b2a6f;margin:0 0 12px">Campus Care</h2><div style="border:1px solid #e3e8ef;border-radius:10px;padding:20px"><h3 style="margin:0 0 10px">${escapeHtml(heading)}</h3><p style="color:#444;line-height:1.5;white-space:pre-line">${escapeHtml(message)}</p>${button}</div></div>`;
}
