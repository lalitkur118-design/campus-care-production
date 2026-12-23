import nodemailer from 'nodemailer';
import { logger } from '../lib/logger.js';
import { metrics } from '../lib/metrics.js';
import { sendAlert } from '../lib/alerts.js';
import { redisClient, redisReady } from '../lib/redis.js';

let override = null;
// Tests inject a fake provider: async ({ to, subject, text, html }) => ({ messageId })
export function setEmailProvider(fn) { override = fn; }

/**
 * Sender accounts. SMTP_USER/SMTP_PASS is account 1; SMTP_USER_2/SMTP_PASS_2 … SMTP_USER_4/SMTP_PASS_4 add more mailboxes.
 * Credentials come only from environment variables and are never logged or returned by any endpoint.
 *
 * Delivery policy (per process; the daily counter is shared through Redis when it is available):
 *  - Mails are spread over the mailboxes in turn (round robin); a mailbox at its SMTP_DAILY_LIMIT (when set) is skipped.
 *  - "This mailbox cannot send" (login refused, provider sending limit) puts it on cooldown for SMTP_ACCOUNT_COOLDOWN_MINUTES (default 60).
 *  - Transient failures (timeouts, resets, 4xx) move on to the next mailbox at once; SMTP_FAILURE_THRESHOLD (3) failures in a row open a short
 *    circuit breaker for SMTP_FAILURE_COOLDOWN_MINUTES (5) so a broken mailbox stops slowing every send down.
 *  - If every mailbox failed transiently the whole round is retried after a short back-off (SMTP_SEND_ROUNDS, default 2).
 *  - A permanent recipient error (5xx such as "no such mailbox") is returned immediately and does not count against the mailbox.
 */
export const MAX_ACCOUNTS = 4;
export function smtpAccounts(env = process.env) {
  const accounts = [];
  for (let n = 1; n <= MAX_ACCOUNTS; n += 1) {
    const suffix = n === 1 ? '' : `_${n}`;
    const user = (env[`SMTP_USER${suffix}`] || '').trim(); const pass = env[`SMTP_PASS${suffix}`] || '';
    if (user && pass) accounts.push({ id: n, user, pass, host: env[`SMTP_HOST${suffix}`] || env.SMTP_HOST });
  }
  return accounts.filter(a => a.host);
}

export function emailConfigured() { return Boolean(override || smtpAccounts().length); }

const transporters = new Map();
const stats = new Map(); // account id -> health record
let cursor = 0;
let transportFactory = options => nodemailer.createTransport(options);
export function __setTransportFactoryForTests(factory) { transportFactory = factory || (options => nodemailer.createTransport(options)); transporters.clear(); stats.clear(); recentSends.clear(); cursor = 0; }

const record = id => { if (!stats.has(id)) stats.set(id, { sent: 0, failed: 0, consecutiveFailures: 0, lastSuccessAt: null, lastFailureAt: null, lastErrorKind: null, cooldownUntil: 0, cooldownReason: null, dayKey: '', dayCount: 0 }); return stats.get(id); };
const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const maskEmail = value => { const [name = '', domain = ''] = String(value).split('@'); return `${name.slice(0, 1)}***@${domain}`; };

function getTransporter(account) {
  if (!transporters.has(account.id)) {
    transporters.set(account.id, transportFactory({
      host: account.host, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === 'true',
      auth: { user: account.user, pass: account.pass },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 // a hung SMTP server must not outlive the delivery lease
    }));
  }
  return transporters.get(account.id);
}

/** Errors that say "this mailbox cannot send right now" (limit reached, login refused), as opposed to "this recipient is bad". */
export function isAccountProblem(error) {
  const code = Number(error?.responseCode); const text = String(error?.message || '');
  if (error?.code === 'EAUTH' || code === 535 || code === 534 || code === 454 || code === 421 || code === 450 || code === 451 || code === 452) return true;
  return /daily user sending limit|sending limit|quota|too many (messages|recipients|connections)|rate limit|exceeded/i.test(text);
}

/** auth | limit | network | recipient | other. Used for health reporting and for the retry decision. */
export function classifyError(error) {
  const code = Number(error?.responseCode); const text = String(error?.message || '');
  if (error?.code === 'EAUTH' || code === 535 || code === 534) return 'auth';
  if (isAccountProblem(error)) return 'limit';
  if (typeof code === 'number' && code >= 500 && code < 600) return 'recipient';
  if (/^(ETIMEDOUT|ECONNECTION|ECONNRESET|ESOCKET|ECONNREFUSED|EDNS|ENOTFOUND|EAI_AGAIN)$/.test(String(error?.code || '')) || /timeout|timed out|socket|connection/i.test(text)) return 'network';
  return 'other';
}

async function sentToday(account, now) {
  const key = dayKey(now); const r = record(account.id);
  if (redisReady()) { try { return Number(await redisClient().get(`${process.env.REDIS_KEY_PREFIX || 'cc:'}email:sent:${key}:${account.id}`)) || 0; } catch { /* fall through to the local count */ } }
  return r.dayKey === key ? r.dayCount : 0;
}
async function countSent(account, now) {
  const key = dayKey(now); const r = record(account.id);
  if (r.dayKey !== key) { r.dayKey = key; r.dayCount = 0; }
  r.dayCount += 1;
  if (redisReady()) { try { const k = `${process.env.REDIS_KEY_PREFIX || 'cc:'}email:sent:${key}:${account.id}`; await redisClient().incr(k); await redisClient().expire(k, 172800); } catch { /* local count still applies */ } }
}
const dailyLimit = () => Number(process.env.SMTP_DAILY_LIMIT || 0);

async function pickAccounts(accounts, now) {
  const start = cursor % accounts.length; cursor += 1;
  const ordered = accounts.map((_, i) => accounts[(start + i) % accounts.length]);
  const ready = [];
  for (const a of ordered) {
    if (record(a.id).cooldownUntil > now) continue;
    if (dailyLimit() && await sentToday(a, now) >= dailyLimit()) continue;
    ready.push(a);
  }
  return ready;
}

function noteSuccess(account, now) {
  const r = record(account.id); r.sent += 1; r.consecutiveFailures = 0; r.lastSuccessAt = new Date(now).toISOString(); r.cooldownReason = r.cooldownUntil > now ? r.cooldownReason : null;
  metrics.inc('campus_care_email_sent_total', { account: String(account.id) });
}
function noteFailure(account, kind, now) {
  const r = record(account.id); r.failed += 1; r.lastFailureAt = new Date(now).toISOString(); r.lastErrorKind = kind;
  metrics.inc('campus_care_email_failed_total', { account: String(account.id), kind });
  if (kind === 'recipient') return; // a bad recipient says nothing about the mailbox
  r.consecutiveFailures += 1;
  const long = Number(process.env.SMTP_ACCOUNT_COOLDOWN_MINUTES || 60) * 60000; const short = Number(process.env.SMTP_FAILURE_COOLDOWN_MINUTES || 5) * 60000;
  if (kind === 'auth' || kind === 'limit') { r.cooldownUntil = now + long; r.cooldownReason = kind === 'auth' ? 'login refused' : 'sending limit reached'; transporters.delete(account.id); }
  else if (r.consecutiveFailures >= Number(process.env.SMTP_FAILURE_THRESHOLD || 3)) { r.cooldownUntil = now + short; r.cooldownReason = 'repeated failures'; transporters.delete(account.id); }
}

/** Safe summary for the admin screen and /api/ready: never contains passwords; the mailbox address is masked. */
export function emailHealth(now = Date.now()) {
  const accounts = smtpAccounts();
  if (override && !accounts.length) return { configured: true, status: 'ok', mode: 'custom provider', accounts: [] };
  if (!accounts.length) return { configured: false, status: 'not_configured', accounts: [] };
  const list = accounts.map(a => {
    const r = record(a.id); const cooling = r.cooldownUntil > now;
    return { id: a.id, mailbox: maskEmail(a.user), status: cooling ? 'cooling_down' : r.consecutiveFailures > 0 ? 'degraded' : 'healthy', cooldownSeconds: cooling ? Math.ceil((r.cooldownUntil - now) / 1000) : 0, cooldownReason: cooling ? r.cooldownReason : null,
      sent: r.sent, failed: r.failed, sentToday: r.dayKey === dayKey(now) ? r.dayCount : 0, dailyLimit: dailyLimit() || null, consecutiveFailures: r.consecutiveFailures, lastSuccessAt: r.lastSuccessAt, lastFailureAt: r.lastFailureAt, lastErrorKind: r.lastErrorKind };
  });
  const usable = list.filter(a => a.status !== 'cooling_down').length;
  return { configured: true, status: usable === list.length ? 'ok' : usable > 0 ? 'degraded' : 'down', usable, total: list.length, accounts: list };
}
export function refreshEmailMetrics() {
  for (const a of emailHealth().accounts) { metrics.set('campus_care_email_account_up', a.status === 'cooling_down' ? 0 : 1, { account: String(a.id) }); metrics.set('campus_care_email_sent_today', a.sentToday, { account: String(a.id) }); }
}

// A second identical mail (same dedupeKey) within a few seconds is a double click / retry storm, not a new request: it is not sent again.
const recentSends = new Map();
const dedupeMs = () => Number(process.env.EMAIL_DEDUPE_SECONDS ?? 20) * 1000;

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function sendEmail({ to, subject, text, html, messageId, dedupeKey, purpose = 'notification' }) {
  if (!emailConfigured()) return { sent: false, error: 'Email provider is not configured' };
  if (dedupeKey && dedupeMs() > 0) { const seen = recentSends.get(dedupeKey); if (seen && Date.now() - seen < dedupeMs()) { metrics.inc('campus_care_email_deduplicated_total'); return { sent: true, deduplicated: true }; } }
  const started = Date.now();
  if (override) {
    try { const info = await override({ to, subject, text, html }); if (dedupeKey) recentSends.set(dedupeKey, Date.now()); return { sent: true, messageId: info?.messageId || '' }; }
    catch (error) { return { sent: false, permanent: false, error: String(error.message || error).slice(0, 300) }; }
  }
  const accounts = smtpAccounts(); const rounds = Math.max(1, Number(process.env.SMTP_SEND_ROUNDS || 2));
  let lastError = ''; let attempts = 0;
  for (let round = 0; round < rounds; round += 1) {
    if (round > 0) await pause(Math.min(2000, 400 * 2 ** (round - 1)));
    let candidates = await pickAccounts(accounts, Date.now());
    if (!candidates.length && round === 0) candidates = accounts; // everyone cooling down or capped: still try once, a limit may have reset
    let sawTransient = false;
    for (const account of candidates) {
      attempts += 1; const t0 = Date.now(); const fromAddress = accounts.length === 1 ? (process.env.SMTP_FROM_EMAIL || account.user) : account.user;
      try {
        const info = await getTransporter(account).sendMail({ from: `"${process.env.SMTP_FROM_NAME || 'Campus Care'}" <${fromAddress}>`, to, subject, text, html, ...(messageId ? { headers: { 'X-Campus-Care-Event': messageId } } : {}) });
        noteSuccess(account, Date.now()); await countSent(account, Date.now());
        if (dedupeKey) recentSends.set(dedupeKey, Date.now());
        logger.info('email delivered', { purpose, account: account.id, to: maskEmail(to), attempt: attempts, durationMs: Date.now() - t0, totalMs: Date.now() - started });
        return { sent: true, messageId: info.messageId, account: account.id };
      } catch (error) {
        lastError = String(error.message || error).slice(0, 300); const kind = classifyError(error);
        noteFailure(account, kind, Date.now());
        logger.warn('email attempt failed', { purpose, account: account.id, to: maskEmail(to), kind, code: error.code || error.responseCode || '', attempt: attempts, durationMs: Date.now() - t0 });
        if (kind === 'recipient') return { sent: false, permanent: true, error: lastError }; // will never succeed on retry
        if (kind === 'network' || kind === 'other') sawTransient = true;
      }
    }
    if (!sawTransient) break; // only mailbox-level problems (now on cooldown) are left, so another round cannot help
  }
  const health = emailHealth();
  if (health.status === 'down') sendAlert('email_all_down', `All ${health.total} sender mailboxes are unavailable; OTP and notification emails cannot be sent.`);
  logger.error('email not delivered', { purpose, to: maskEmail(to), attempts });
  return { sent: false, permanent: false, error: `All sender mailboxes failed (${accounts.length}). Last error: ${lastError}` };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function renderEmail({ heading, message, link, linkLabel = 'Open in Campus Care' }) {
  const button = link ? `<p style="margin:20px 0 0"><a href="${escapeHtml(link)}" style="background:#0b5fff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(linkLabel)}</a></p>` : '';
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:20px"><h2 style="color:#0b2a6f;margin:0 0 12px">Campus Care</h2><div style="border:1px solid #e3e8ef;border-radius:10px;padding:20px"><h3 style="margin:0 0 10px">${escapeHtml(heading)}</h3><p style="color:#444;line-height:1.5;white-space:pre-line">${escapeHtml(message)}</p>${button}</div></div>`;
}
