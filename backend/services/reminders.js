import Complaint from '../models/Complaint.js';
import JobRun from '../models/JobRun.js';
import Staff from '../models/Staff.js';
import User from '../models/User.js';
import { FINISHED_STATUSES } from '../lib/constants.js';
import { notifyAdmins, notifyUser, emailUser, clientBase, safeNotify } from './notificationService.js';
import { isDuplicateKey } from '../lib/duplicate.js';
import { logger } from '../lib/logger.js';

/**
 * Overdue alerts: each complaint that passes its due date is claimed with one atomic update (overdueAlertedAt), so it is
 * announced exactly once even when several server instances run this at the same moment.
 * Reopening a complaint clears the mark, so a reopened complaint can alert again after its new due date.
 */
export async function runOverdueAlerts(now = new Date(), limit = 200) {
  let sent = 0;
  for (let i = 0; i < limit; i += 1) {
    const complaint = await Complaint.findOneAndUpdate(
      { dueAt: { $lt: now }, overdueAlertedAt: null, status: { $nin: FINISHED_STATUSES }, duplicateOf: null },
      { overdueAlertedAt: now }, { new: true, sort: { dueAt: 1 } }
    );
    if (!complaint) break;
    const code = complaint.complaintId;
    const message = `${code} "${complaint.title}" passed its due date (${complaint.priority} priority) and is still ${complaint.status.replace(/_/g, ' ').toLowerCase()}.`;
    await safeNotify(notifyAdmins, complaint, { type: 'overdue', title: `Overdue: ${code}`, message, suffix: 'overdue' });
    if (complaint.assignedTo) {
      const staff = await Staff.findById(complaint.assignedTo).select('userId');
      if (staff?.userId) await safeNotify(notifyUser, staff.userId, { complaint, type: 'overdue', title: `Overdue: ${code}`, message: `${code} "${complaint.title}" has passed its due date. Please update it.`, suffix: 'overdue' });
    }
    sent += 1;
  }
  return sent;
}

/* ── Admin digest ─────────────────────────────────────────────────── */

export const digestMode = () => (['daily', 'weekly', 'off'].includes(process.env.ADMIN_DIGEST) ? process.env.ADMIN_DIGEST : 'daily');
const digestHourUtc = () => Number(process.env.ADMIN_DIGEST_HOUR_UTC ?? 3); // 03:00 UTC = 08:30 IST

export async function buildDigest(now = new Date()) {
  const open = { status: { $nin: FINISHED_STATUSES }, duplicateOf: null };
  const [pending, unassigned, overdue, overdueList, byStatus] = await Promise.all([
    Complaint.countDocuments(open), Complaint.countDocuments({ ...open, status: { $in: ['SUBMITTED', 'UNDER_REVIEW', 'REOPENED'] } }),
    Complaint.countDocuments({ ...open, dueAt: { $lt: now } }),
    Complaint.find({ ...open, dueAt: { $lt: now } }).sort({ dueAt: 1 }).limit(15).select('complaintId title priority dueAt assignedStaffName'),
    Complaint.aggregate([{ $match: open }, { $group: { _id: '$status', n: { $sum: 1 } } }])
  ]);
  const lines = [`Open complaints: ${pending}`, `Waiting for assignment: ${unassigned}`, `Overdue: ${overdue}`, '', ...byStatus.sort((a, b) => b.n - a.n).map(r => `  ${r._id.replace(/_/g, ' ').toLowerCase()}: ${r.n}`)];
  if (overdueList.length) {
    lines.push('', 'Most overdue:');
    for (const c of overdueList) lines.push(`  ${c.complaintId}  ${c.title} (${c.priority}, due ${c.dueAt.toISOString().slice(0, 10)}, ${c.assignedStaffName || 'unassigned'})`);
    if (overdue > overdueList.length) lines.push(`  …and ${overdue - overdueList.length} more`);
  }
  lines.push('', `Open Campus Care: ${clientBase()}`);
  return { pending, unassigned, overdue, text: lines.join('\n') };
}

/** Sends the digest at most once per day/week across all instances (unique JobRun key), and only after the configured hour. */
export async function runAdminDigest(now = new Date()) {
  const mode = digestMode();
  if (mode === 'off') return { sent: 0, skipped: 'off' };
  if (now.getUTCHours() < digestHourUtc()) return { sent: 0, skipped: 'too early' };
  if (mode === 'weekly' && now.getUTCDay() !== 1) return { sent: 0, skipped: 'not Monday' };
  const key = `digest:${mode}:${now.toISOString().slice(0, 10)}`;
  try { await JobRun.create({ key }); } catch (error) { if (isDuplicateKey(error)) return { sent: 0, skipped: 'already sent' }; throw error; }
  const digest = await buildDigest(now);
  const admins = await User.find({ role: 'admin', isActive: true }).select('email');
  let sent = 0;
  for (const admin of admins) { if (await emailUser(admin, { eventId: `${key}:${admin._id}`, subject: `Campus Care ${mode} digest: ${digest.pending} open, ${digest.overdue} overdue`, body: digest.text })) sent += 1; }
  await JobRun.updateOne({ key }, { result: { sent, pending: digest.pending, overdue: digest.overdue } });
  return { sent, ...digest };
}

export async function runReminders(now = new Date()) {
  const report = { overdueAlerts: 0, digest: null };
  try { report.overdueAlerts = await runOverdueAlerts(now); } catch (error) { logger.error('overdue alerts failed', { message: error.message }); }
  try { report.digest = await runAdminDigest(now); } catch (error) { logger.error('admin digest failed', { message: error.message }); }
  return report;
}
