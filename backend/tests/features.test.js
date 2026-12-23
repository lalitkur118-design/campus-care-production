import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, makeUser, imageForm, flushDeliveries, outbox, resetOutbox } from './helpers.js';
import { runOverdueAlerts, runAdminDigest } from '../services/reminders.js';

let admin; let student; let other; let staff;
before(async () => { await start(); [admin, student, other, staff] = [await makeUser('admin'), await makeUser('student'), await makeUser('student'), await makeUser('staff')]; });
after(stop);
beforeEach(resetOutbox);

const base = { category: 'Electricity', title: 'Fan not working', description: 'The ceiling fan in room 12 has stopped.', location: 'Hostel A Room 12', priority: 'medium' };
const create = async (user, extra = {}) => (await api('POST', '/complaints', { token: user.token, body: { ...base, ...extra } })).data.complaint;
async function assignAndAccept(c) {
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } })).status, 200);
  assert.equal((await api('POST', `/complaints/${c._id}/respond`, { token: staff.token, body: { action: 'accept' } })).status, 200);
}

test('comments: staff asks for a photo, student replies with an image, both sides are notified', async () => {
  const c = await create(student); await assignAndAccept(c);
  const ask = await api('POST', `/complaints/${c._id}/comments`, { token: staff.token, body: { body: 'Please send a photo of the fan regulator', infoRequest: true } });
  assert.equal(ask.status, 201); assert.equal(ask.data.comment.kind, 'info_request');
  await flushDeliveries();
  const note = await models.Notification.findOne({ userId: student.user._id, type: 'info_request' });
  assert.ok(note, 'student gets an information-request notification');
  const reply = await api('POST', `/complaints/${c._id}/comments`, { token: student.token, form: imageForm({ body: 'Here is the photo' }, 1) });
  assert.equal(reply.status, 201); assert.equal(reply.data.comment.attachments.length, 1);
  assert.ok(await models.Notification.findOne({ userId: staff.user._id, type: 'comment' }), 'staff is told about the reply');
  const file = reply.data.comment.attachments[0].filename;
  assert.equal((await api('GET', `/complaints/${c._id}/files/${file}`, { token: staff.token })).status, 200, 'assigned staff can open the photo');
  assert.equal((await api('GET', `/complaints/${c._id}/files/${file}`, { token: other.token })).status, 403, 'another student cannot');
  const list = await api('GET', `/complaints/${c._id}/comments`, { token: student.token });
  assert.equal(list.data.comments.length, 2);
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: student.token, body: { body: 'x', infoRequest: true } })).status, 403, 'students cannot send information requests');
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: other.token, body: { body: 'hi' } })).status, 403);
  assert.equal((await api('GET', `/complaints/${c._id}/comments`, { token: other.token })).status, 403);
});

test('private notes are never visible to, or sent to, the student', async () => {
  const c = await create(student); await assignAndAccept(c);
  resetOutbox();
  const secret = 'Student seems to be repeatedly misusing this, handle carefully';
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: admin.token, form: imageForm({ body: secret, internal: 'true' }, 1) })).status, 201);
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: student.token, body: { body: 'sneaky', internal: true } })).status, 403, 'a student cannot write a private note');
  await flushDeliveries();
  const studentView = await api('GET', `/complaints/${c._id}/comments`, { token: student.token });
  assert.equal(studentView.data.comments.length, 0);
  assert.ok(!JSON.stringify((await api('GET', `/complaints/${c._id}`, { token: student.token })).data).includes(secret));
  assert.equal((await api('GET', `/complaints/${c._id}/comments`, { token: staff.token })).data.comments.length, 1, 'assigned staff can read it');
  assert.equal((await models.Notification.countDocuments({ userId: student.user._id, type: 'internal_note' })), 0);
  assert.ok(!outbox.emails.some(m => m.to === student.user.email && String(m.text || m.body || '').includes(secret)), 'no email with the note reaches the student');
  const noteFile = (await models.Comment.findOne({ complaintId: c._id, internal: true })).attachments[0].filename;
  assert.equal((await api('GET', `/complaints/${c._id}/files/${noteFile}`, { token: student.token })).status, 404, 'student cannot open an attachment of a private note');
  assert.equal((await api('GET', `/complaints/${c._id}/files/${noteFile}`, { token: staff.token })).status, 200);
});

test('closed complaints stop public conversation but admins can still add notes', async () => {
  const c = await create(student); await models.Complaint.updateOne({ _id: c._id }, { status: 'CLOSED' });
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: student.token, body: { body: 'hello' } })).status, 409);
  assert.equal((await api('POST', `/complaints/${c._id}/comments`, { token: admin.token, body: { body: 'for the record', internal: true } })).status, 201);
});

test('overdue alerts: sent once per complaint, admin and assigned staff told, finished complaints ignored', async () => {
  const c = await create(student, { title: 'Overdue tap leak' }); await assignAndAccept(c);
  await models.Complaint.updateOne({ _id: c._id }, { dueAt: new Date(Date.now() - 3600000) });
  resetOutbox();
  assert.equal(await runOverdueAlerts(), 1);
  assert.equal(await runOverdueAlerts(), 0, 'a second run does not alert again');
  await flushDeliveries();
  assert.ok(await models.Notification.findOne({ userId: admin.user._id, type: 'overdue', complaintId: c._id }));
  assert.ok(await models.Notification.findOne({ userId: staff.user._id, type: 'overdue', complaintId: c._id }));
  assert.equal(await models.Notification.countDocuments({ userId: student.user._id, type: 'overdue' }), 0, 'the student is not sent staff-side alerts');
  const resolved = await create(student, { title: 'Done already' }); await models.Complaint.updateOne({ _id: resolved._id }, { dueAt: new Date(Date.now() - 3600000), status: 'RESOLVED' });
  assert.equal(await runOverdueAlerts(), 0, 'finished complaints never alert');
});

test('admin digest: one email per admin per day, never twice, can be switched off', async () => {
  process.env.ADMIN_DIGEST = 'daily'; process.env.ADMIN_DIGEST_HOUR_UTC = '0';
  await models.JobRun.deleteMany({}); resetOutbox();
  const day = new Date('2031-03-05T10:00:00Z');
  const first = await runAdminDigest(day); await flushDeliveries();
  assert.ok(first.sent >= 1); assert.match(outbox.emails.at(-1).subject, /digest/i);
  assert.match(outbox.emails.at(-1).text || outbox.emails.at(-1).body || '', /Open complaints/);
  const second = await runAdminDigest(new Date('2031-03-05T20:00:00Z')); assert.equal(second.skipped, 'already sent');
  assert.equal((await runAdminDigest(new Date('2031-03-06T10:00:00Z'))).sent >= 1, true, 'next day sends again');
  process.env.ADMIN_DIGEST = 'off'; assert.equal((await runAdminDigest(new Date('2031-03-07T10:00:00Z'))).skipped, 'off');
  process.env.ADMIN_DIGEST = 'daily';
  assert.equal((await runAdminDigest(new Date('2031-03-08T00:00:00Z'))).sent >= 0, true);
  delete process.env.ADMIN_DIGEST_HOUR_UTC;
});

test('reports: department-wise and category-wise totals with average resolution time, CSV export, admin only', async () => {
  await models.Complaint.deleteMany({});
  const a = await create(student, { department: 'Electrical' }); const b = await create(student, { department: 'Electrical', category: 'Mess' }); await create(student, { department: 'Mess', category: 'Mess' });
  await models.Complaint.updateOne({ _id: a._id }, { status: 'RESOLVED', resolvedAt: new Date(new Date(a.createdAt).getTime() + 4 * 3600000) });
  await models.Complaint.updateOne({ _id: b._id }, { status: 'RESOLVED', resolvedAt: new Date(new Date(b.createdAt).getTime() + 8 * 3600000) });
  const res = await api('GET', '/admin/reports/summary', { token: admin.token });
  assert.equal(res.status, 200); assert.equal(res.data.overall.total, 3);
  const elec = res.data.byDepartment.find(r => r.label === 'Electrical');
  assert.deepEqual([elec.total, elec.resolved, elec.open, elec.averageResolutionHours], [2, 2, 0, 6]);
  assert.equal(res.data.byCategory.find(r => r.label === 'Mess').total, 2);
  assert.equal(res.data.byDepartment.find(r => r.label === 'Mess').averageResolutionHours, null);
  const csv = await api('GET', '/admin/reports/summary.csv?groupBy=category', { token: admin.token });
  assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/); assert.match(csv.data, /"Category","Total"/); assert.match(csv.data, /"Mess","2"/);
  assert.equal((await api('GET', '/admin/reports/summary', { token: student.token })).status, 403);
  assert.equal((await api('GET', '/admin/reports/summary.csv')).status, 401);
  const future = await api('GET', '/admin/reports/summary?from=2999-01-01', { token: admin.token }); assert.equal(future.data.overall.total, 0);
});

test('duplicates: similar open complaints are shown without author data; admin merge closes the duplicate and keeps the reporter informed', async () => {
  await models.Complaint.deleteMany({});
  const main = await create(student, { location: 'Library 1st floor', category: 'Electricity', title: 'Lights off' });
  await create(student, { location: 'Library 1st floor', category: 'Electricity', title: 'Hidden anonymous', anonymous: true });
  const similar = await api('GET', '/complaints/similar?category=Electricity&location=library%201st%20FLOOR', { token: other.token });
  assert.equal(similar.status, 200); assert.equal(similar.data.similar.length, 1, 'anonymous complaints are never suggested');
  assert.deepEqual(Object.keys(similar.data.similar[0]).sort(), ['complaintId', 'createdAt', 'id', 'status', 'title']);
  assert.deepEqual((await api('GET', '/complaints/similar?category=Electricity&location=Elsewhere', { token: other.token })).data.similar, []);
  assert.equal((await api('GET', '/complaints/similar?category=Electricity&location=x', { token: admin.token })).status, 403);

  const dup = await create(other, { location: 'Library 1st floor', category: 'Electricity', title: 'No light in library' });
  assert.equal((await api('POST', `/complaints/${dup._id}/merge`, { token: student.token, body: { targetId: main._id } })).status, 403);
  assert.equal((await api('POST', `/complaints/${dup._id}/merge`, { token: admin.token, body: { targetId: dup._id } })).status, 400);
  resetOutbox();
  const merged = await api('POST', `/complaints/${dup._id}/merge`, { token: admin.token, body: { targetId: main._id, remarks: 'same fault' } });
  assert.equal(merged.status, 200); assert.equal(merged.data.complaint.status, 'CLOSED');
  const target = await api('GET', `/complaints/${main._id}`, { token: admin.token });
  assert.equal(target.data.duplicates.length, 1);
  assert.equal((await api('POST', `/complaints/${dup._id}/merge`, { token: admin.token, body: { targetId: main._id } })).status, 409, 'cannot merge twice');
  assert.equal((await api('GET', `/complaints/${main._id}`, { token: other.token })).status, 403, 'the reporter does not get access to the main complaint');
  await flushDeliveries();
  assert.ok(await models.Notification.findOne({ userId: other.user._id, type: 'merged' }));
  // the duplicate's reporter follows the main complaint
  await api('PUT', `/complaints/${main._id}/status`, { token: admin.token, body: { status: 'UNDER_REVIEW' } });
  await models.Complaint.updateOne({ _id: main._id }, { status: 'IN_PROGRESS' });
  await api('PUT', `/complaints/${main._id}/status`, { token: admin.token, body: { status: 'RESOLVED', resolutionDetails: 'Replaced the tube light' } });
  await flushDeliveries();
  assert.ok(await models.Notification.findOne({ userId: other.user._id, type: 'resolved', complaintId: main._id }), 'merged reporter hears when the main complaint is resolved');
  const merge2 = await create(student, { location: 'Library 1st floor', category: 'Electricity', title: 'x again' });
  assert.equal((await api('POST', `/complaints/${merge2._id}/merge`, { token: admin.token, body: { targetId: main._id } })).status, 409, 'cannot merge into a finished complaint');
});

test('anonymous complaints: hidden from staff everywhere, visible to admin (audited) and owner, limited per day', async () => {
  await models.Complaint.deleteMany({}); await models.AuditLog.deleteMany({});
  const anon = await create(student, { anonymous: true, title: 'Harassment by a senior', category: 'Security' });
  assert.equal(anon.anonymous, true);
  await assignAndAccept(anon);
  await api('POST', `/complaints/${anon._id}/comments`, { token: student.token, body: { body: 'It happens near the gate' } });
  await api('POST', `/complaints/${anon._id}/comments`, { token: staff.token, body: { body: 'Can you tell us what time?', infoRequest: true } });
  await flushDeliveries();

  const asStaff = await api('GET', `/complaints/${anon._id}`, { token: staff.token });
  const blob = JSON.stringify([asStaff.data, (await api('GET', '/complaints/assigned', { token: staff.token })).data, (await api('GET', `/complaints/${anon._id}/history`, { token: staff.token })).data, (await api('GET', `/complaints/${anon._id}/comments`, { token: staff.token })).data]);
  for (const secret of [student.user.name, student.user.email, student.user.username, String(student.user._id)]) assert.ok(!blob.includes(secret), `staff response leaks ${secret}`);
  assert.match(blob, /Anonymous student/);
  const staffNotes = (await models.Notification.find({ userId: staff.user._id })).map(n => `${n.title} ${n.message}`).join(' ');
  assert.ok(!staffNotes.includes(student.user.name), 'notifications to staff do not carry the name');
  assert.ok(!outbox.emails.filter(m => m.to === staff.user.email).some(m => JSON.stringify(m).includes(student.user.name)), 'emails to staff do not carry the name');

  const asAdmin = await api('GET', `/complaints/${anon._id}`, { token: admin.token });
  assert.equal(asAdmin.data.complaint.userId.name, student.user.name, 'admin can see who it is (accountability)');
  assert.ok(await models.AuditLog.findOne({ action: 'anonymous_identity_viewed' }), 'admin access to an anonymous identity is audit-logged');
  assert.equal((await api('GET', `/complaints/${anon._id}`, { token: student.token })).data.complaint.userId.name, student.user.name, 'the owner sees their own complaint normally');
  const mine = await api('GET', '/complaints/my', { token: student.token }); assert.equal(mine.data.complaints[0].anonymous, true);

  assert.equal((await create(student, { anonymous: true })).anonymous, true);
  const third = await api('POST', '/complaints', { token: student.token, body: { ...base, anonymous: true } });
  assert.equal(third.status, 429, 'anonymous submissions are limited per day');
  assert.equal((await api('POST', '/complaints', { token: student.token, body: { ...base } })).status, 201, 'named complaints are unaffected');
  const csv = await api('GET', '/admin/reports/complaints.csv', { token: admin.token });
  assert.match(csv.data, /anonymous to staff/);
});

test('assigning a complaint sends the staff member an app notification, an email and an SMS; staff cannot be created without a mobile', async () => {
  const c = await create(student, { title: 'SMS to staff check' });
  resetOutbox();
  assert.equal((await api('POST', `/complaints/${c._id}/assign`, { token: admin.token, body: { staffId: String(staff.staff._id) } })).status, 200);
  await flushDeliveries();
  assert.ok(await models.Notification.findOne({ userId: staff.user._id, type: 'assigned', complaintId: c._id }));
  assert.ok(outbox.emails.some(m => m.to === staff.user.email && /assignment/i.test(m.subject)), 'email to staff');
  assert.ok(outbox.sms.some(m => m.to === staff.user.mobile && /assigned to you/.test(m.body || m.text || '')), 'SMS to staff');
  const noPhone = await api('POST', '/admin/staff', { token: admin.token, body: { name: 'No Phone', email: 'nophone@recb.ac.in' } });
  assert.equal(noPhone.status, 400);
  const ok = await api('POST', '/admin/staff', { token: admin.token, body: { name: 'With Phone', email: 'withphone@recb.ac.in', phone: '9876543210' } });
  assert.equal(ok.status, 201);
  assert.equal((await api('PUT', `/admin/staff/${ok.data.staff.id}`, { token: admin.token, body: { phone: '' } })).status, 400, 'the number cannot be blanked later');
});
