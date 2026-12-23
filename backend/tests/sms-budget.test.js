import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, makeUser, flushDeliveries, outbox, resetOutbox } from './helpers.js';
import { smsUsage } from '../services/smsBudget.js';

let admin; let student; let staff;
before(async () => { await start(); [admin, student, staff] = [await makeUser('admin'), await makeUser('student'), await makeUser('staff')]; });
after(() => { process.env.SMS_EVENT_TYPES = 'all'; delete process.env.SMS_LIMIT; return stop(); });
beforeEach(async () => { resetOutbox(); process.env.SMS_EVENT_TYPES = ''; delete process.env.SMS_LIMIT; delete process.env.SMS_RESERVE_FOR_CRITICAL; await models.NotificationDelivery.deleteMany({}); await models.JobRun.deleteMany({}); });

const base = { category: 'Mess', title: 'Food quality', description: 'The food has been bad all week.', location: 'Mess', priority: 'medium' };
const create = async () => (await api('POST', '/complaints', { token: student.token, body: base })).data.complaint;
const smsRows = () => models.NotificationDelivery.find({ channel: 'sms' }).sort({ createdAt: 1 });

test('by default only urgent event types use SMS; the rest go by email and in-app and the skip is recorded', async () => {
  const c = await create(); await flushDeliveries();
  assert.equal(outbox.sms.length, 0, 'a new complaint does not spend an SMS');
  assert.ok(outbox.emails.some(m => m.to === student.user.email), 'but the student still gets the email');
  assert.ok((await smsRows()).every(r => r.status === 'SKIPPED' && /SMS_EVENT_TYPES/.test(r.lastError)));
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } })).status, 200); await flushDeliveries();
  assert.ok(outbox.sms.some(m => m.to === staff.user.mobile), 'assignment SMS to staff is sent');
  assert.ok(await models.Notification.findOne({ userId: student.user._id, type: 'submitted' }), 'in-app notification exists regardless');
});

test('SMS_EVENT_TYPES can allow any list of types', async () => {
  process.env.SMS_EVENT_TYPES = 'submitted';
  await create(); await flushDeliveries();
  assert.ok(outbox.sms.some(m => m.to === student.user.mobile));
});

test('hard cap: once the limit is used up SMS are skipped, email still works, admins are alerted at 80% and 100%', async () => {
  process.env.SMS_EVENT_TYPES = 'all'; process.env.SMS_LIMIT = '3'; process.env.SMS_RESERVE_FOR_CRITICAL = '0';
  for (let i = 0; i < 4; i += 1) { await create(); await flushDeliveries(); }
  assert.equal(outbox.sms.length, 3, 'exactly the allowance was sent');
  const rows = await smsRows();
  assert.equal(rows.filter(r => r.status === 'SKIPPED' && /limit reached/.test(r.lastError)).length >= 1, true);
  const usage = await smsUsage(); assert.deepEqual([usage.limit, usage.used, usage.remaining], [3, 3, 0]);
  assert.ok(outbox.emails.length >= 4, 'email notifications are unaffected');
  assert.equal(await models.Notification.countDocuments({ userId: admin.user._id, type: 'sms_budget' }), 2, 'one alert at 80% and one at 100%, never repeated');
  const res = await api('GET', '/admin/notification-deliveries', { token: admin.token });
  assert.equal(res.data.smsUsage.remaining, 0);
});

test('the last messages are reserved for assignments and information requests', async () => {
  process.env.SMS_EVENT_TYPES = 'all'; process.env.SMS_LIMIT = '4'; process.env.SMS_RESERVE_FOR_CRITICAL = '2';
  const c = await create(); await flushDeliveries();                // student + admin SMS: 2 used, the reserve (last 2) starts
  await create(); await flushDeliveries();                          // non-critical now skipped
  assert.equal(outbox.sms.length, 2);
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } })).status, 200); await flushDeliveries();
  assert.ok(outbox.sms.some(m => m.to === staff.user.mobile), 'the assignment SMS to staff still goes out from the reserve');
  assert.ok((await smsUsage()).used <= 4, 'the cap is never exceeded');
});
