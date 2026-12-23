import NotificationDelivery from '../models/NotificationDelivery.js';
import JobRun from '../models/JobRun.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { isDuplicateKey } from '../lib/duplicate.js';

/**
 * SMS is the scarce channel (a free Twilio trial gives about 100 messages), so it is rationed:
 *  - SMS_EVENT_TYPES: which notification types may use SMS. Default = the few that need quick action. "all" = every type.
 *    Everything else still reaches the person by email and in the app.
 *  - SMS_LIMIT: hard cap (0 / empty = unlimited). SMS_LIMIT_PERIOD: "total" (default, a trial balance) or "month".
 *  - SMS_RESERVE_FOR_CRITICAL: the last N messages are kept for staff assignments and information requests only.
 * When the cap is reached the SMS is recorded as SKIPPED (visible in Notification delivery) and nothing else is affected.
 */
const DEFAULT_TYPES = ['assigned', 'reassigned', 'info_request', 'resolved', 'rejected', 'overdue'];
const CRITICAL = ['assigned', 'reassigned', 'info_request'];

export function smsAllowedTypes() {
  const raw = (process.env.SMS_EVENT_TYPES || '').trim().toLowerCase();
  if (raw === 'all') return 'all';
  return raw ? raw.split(',').map(s => s.trim()).filter(Boolean) : DEFAULT_TYPES;
}
export const smsTypeAllowed = type => { const types = smsAllowedTypes(); return types === 'all' || types.includes(type); };

const limit = () => Math.max(0, Number(process.env.SMS_LIMIT || 0));
const periodStart = (now = new Date()) => (process.env.SMS_LIMIT_PERIOD === 'month' ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) : new Date(0));
const periodKey = (now = new Date()) => (process.env.SMS_LIMIT_PERIOD === 'month' ? now.toISOString().slice(0, 7) : 'total');

export async function smsUsage(now = new Date()) {
  const cap = limit();
  // every SMS queued for or handed to the provider counts (one query, so a row changing state cannot be missed); SKIPPED ones do not
  const used = await NotificationDelivery.countDocuments({ channel: 'sms', createdAt: { $gte: periodStart(now) }, status: { $nin: ['SKIPPED'] } });
  return { limit: cap || null, used, remaining: cap ? Math.max(0, cap - used) : null, period: process.env.SMS_LIMIT_PERIOD === 'month' ? 'month' : 'total', eventTypes: smsAllowedTypes() };
}

/** Decides whether this SMS may be sent. Returns '' when it may, otherwise the reason it is skipped. */
export async function smsSkipReason(type) {
  if (!smsTypeAllowed(type)) return `SMS not used for "${type}" events (SMS_EVENT_TYPES); email and in-app only`;
  const cap = limit(); if (!cap) return '';
  const { used } = await smsUsage();
  const reserve = Math.max(0, Number(process.env.SMS_RESERVE_FOR_CRITICAL ?? 10));
  if (used >= cap) return 'SMS limit reached (SMS_LIMIT)';
  if (used >= cap - reserve && !CRITICAL.includes(type)) return 'Remaining SMS are reserved for assignments and information requests';
  return '';
}

/** Tells every admin once per period when 80% and 100% of the SMS cap are used. Safe with several instances (unique JobRun key). */
export async function checkSmsBudgetAlerts() {
  const cap = limit(); if (!cap) return 0;
  const { used } = await smsUsage(); let sent = 0;
  for (const [pct, text] of [[80, 'has reached 80%'], [100, 'is used up']]) {
    if (used < Math.ceil(cap * pct / 100)) continue;
    try { await JobRun.create({ key: `sms-budget-${pct}:${periodKey()}` }); } catch (error) { if (isDuplicateKey(error)) continue; throw error; }
    const admins = await User.find({ role: 'admin', isActive: true }).select('_id');
    const message = `The SMS allowance ${text} (${used} of ${cap} used). ${pct === 100 ? 'Further SMS are skipped; email and in-app notifications continue.' : 'Only assignments and information requests will get the last few SMS.'}`;
    await Notification.insertMany(admins.map(a => ({ userId: a._id, type: 'sms_budget', title: `SMS allowance ${pct}% used`, message, eventId: `sms-budget:${pct}:${periodKey()}:${a._id}` })), { ordered: false }).catch(() => {});
    sent += 1;
  }
  return sent;
}
