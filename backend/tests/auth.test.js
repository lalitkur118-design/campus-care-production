
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, lastCode, enroll, mobile, makeUser, flushDeliveries } from './helpers.js';

let admin;
before(async () => { await start(); admin = await makeUser('admin'); });
after(stop);

const form = k => ({ fullName: `Student ${k}`, email: `stu.it.${k}@recb.ac.in`, rollNumber: enroll(k), mobile: mobile(k), branch: 'CSE', academicYear: '2nd', password: 'Secret123', confirmPassword: 'Secret123', acceptedTerms: true });

test('registration validation rejects bad input', async () => {
  const bad = [
    [{ email: 'stu@recb.ac.in' }, /name\.branch\.number/i], [{ email: 'a.me.12@recb.ac.in' }, /name\.branch\.number/i], [{ email: 'a.it.x1@recb.ac.in' }, /name\.branch\.number/i], [{ email: '1a.it.12@recb.ac.in' }, /name\.branch\.number/i], [{ email: 'a@gmail.com' }, /name\.branch\.number/i], [{ email: 'a@recb.ac.in.evil.com' }, /name\.branch\.number/i],
    [{ rollNumber: '230735240001' }, /13 digits/], [{ rollNumber: '23073524000101' }, /13 digits/],
    [{ rollNumber: '2317352400010' }, /0735/], [{ rollNumber: '230735240001a' }, /13 digits/],
    [{ rollNumber: '2373501300340' }, /13 digits/], [{ rollNumber: '0735230130034' }, /13 digits/], [{ rollNumber: '230735013003 4' }, /13 digits/], [{ rollNumber: 2307350130034 }, /roll ?number/i],
    [{ confirmPassword: 'Different123' }, /do not match/], [{ confirmPassword: undefined }, /do not match/],
    [{ mobile: '12345' }, /mobile/i], [{ mobile: '5876543210' }, /mobile/i], [{ password: 'short', confirmPassword: 'short' }, /Password/]
  ];
  for (const [patch, rx] of bad) { const r = await api('POST', '/auth/register', { body: { ...form(1), ...patch } }); assert.equal(r.status, 400, JSON.stringify(patch)); assert.match(r.data.message, rx); }
  assert.equal(await models.RegistrationRequest.countDocuments(), 0);
  const ok = await api('POST', '/auth/register', { body: { ...form(77), rollNumber: '2307350130034', branch: undefined, academicYear: undefined } });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
});

async function startRegistration(k, over = {}) {
  resetOutbox();
  const reg = await api('POST', '/auth/register', { body: { ...form(k), ...over } });
  const email = (over.email || `stu.it.${k}@recb.ac.in`);
  return { reg, id: reg.data.requestId, emailOtp: lastCode(outbox.emails, email), email };
}
const verify = (id, otp) => api('POST', '/auth/register/verify', { body: { requestId: id, otp } });

test('registration activates the account automatically after the email OTP, with no admin approval', async () => {
  const { reg, id, emailOtp } = await startRegistration(10);
  assert.equal(reg.status, 201); assert.equal(reg.data.status, 'PENDING_VERIFICATION');
  assert.match(emailOtp, /^\d{6}$/);
  assert.match(reg.data.message, /6-digit verification code has been sent to your registered email address/);
  assert.equal(reg.data.smsVerified, undefined, 'no SMS verification status is exposed'); assert.equal(reg.data.delivery.sms, undefined);
  assert.equal(outbox.sms.length, 0, 'registration sends no SMS');
  assert.equal(reg.data.otpExpiresInSeconds, 600); assert.equal(reg.data.resendCooldownSeconds, 60); assert.equal(reg.data.maxAttempts, 5);
  const stored = await models.RegistrationRequest.findById(id).select('+emailOtp.hash +passwordHash');
  assert.match(stored.emailOtp.hash, /^\$2[aby]\$/, 'OTP stored as a bcrypt hash'); assert.ok(!JSON.stringify(stored).includes(emailOtp) || stored.emailOtp.hash !== emailOtp);
  assert.notEqual(stored.passwordHash, 'Secret123');
  assert.equal(await models.User.countDocuments({ email: 'stu.it.10@recb.ac.in' }), 0, 'no account before verification');

  let r = await api('POST', '/auth/login', { body: { identifier: 'stu.it.10@recb.ac.in', password: 'Secret123' } });
  assert.equal(r.status, 403); assert.equal(r.data.code, 'REGISTRATION_UNVERIFIED');
  r = await verify(id, emailOtp);
  assert.equal(r.status, 200); assert.equal(r.data.emailVerified, true); assert.equal(r.data.status, 'ACTIVATED', 'the email OTP alone activates the account'); assert.match(r.data.message, /active/i);

  const user = await models.User.findOne({ email: 'stu.it.10@recb.ac.in' });
  assert.equal(user.role, 'student'); assert.equal(user.isActive, true); assert.equal(user.isFirstLogin, false); assert.equal(user.rollNumber, enroll(10));
  assert.equal(user.mobile, `+91${mobile(10)}`, 'the mobile number is kept as contact information');
  for (const identifier of ['stu.it.10@recb.ac.in', enroll(10), 'STU.IT.10@RECB.AC.IN']) {
    r = await api('POST', '/auth/login', { body: { identifier, password: 'Secret123' } });
    assert.equal(r.status, 200, identifier); assert.equal(r.data.user.role, 'student'); assert.equal(r.data.user.password, undefined);
  }
  assert.equal((await api('POST', '/auth/login', { body: { username: enroll(10), password: 'Secret123' } })).status, 200, 'legacy username field');
  assert.equal((await api('POST', '/auth/login', { body: { identifier: enroll(10), password: 'wrong' } })).status, 401);
  await flushDeliveries();
  assert.ok(outbox.emails.some(m => /welcome/i.test(m.subject)), 'welcome email sent'); assert.equal(outbox.sms.length, 0, 'no SMS is sent anywhere in the registration lifecycle');
  r = await api('POST', '/auth/login', { body: { identifier: `+91${mobile(10)}`, password: 'Secret123' } });
  assert.equal(r.status, 401, 'a mobile number is contact data and never a login identifier');
  assert.ok(await models.Notification.exists({ userId: user._id, type: 'account_activated' }), 'in-app welcome notification');
  assert.ok(await models.AuditLog.exists({ action: 'registration_activated', entityId: String(id) }));
  assert.equal((await api('POST', '/auth/register', { body: form(10) })).status, 409, 'cannot re-register an active account');
  assert.equal((await verify(id, emailOtp)).status, 409, 'replaying a verification after activation is refused (OTP reuse)');
});

test('an OTP only works for the registration it was issued for', async () => {
  const a = await startRegistration(41); const b = await startRegistration(42);
  if (a.emailOtp !== b.emailOtp) {
    const r = await verify(b.id, a.emailOtp);
    assert.equal(r.status, 400); assert.equal(await models.User.countDocuments({ email: 'stu.it.42@recb.ac.in' }), 0, 'another registration\'s code activates nothing');
  }
  assert.equal(await models.User.countDocuments({ email: 'stu.it.41@recb.ac.in' }), 0, 'nothing is activated without its own verification');
});

test('a resent code replaces the old one, which can no longer be used', async () => {
  const { id, emailOtp: first } = await startRegistration(43);
  await models.RegistrationRequest.updateOne({ _id: id }, { 'emailOtp.lastSentAt': new Date(Date.now() - 61000) });
  assert.equal((await api('POST', '/auth/register/resend', { body: { requestId: id } })).status, 200);
  const second = lastCode(outbox.emails, 'stu.it.43@recb.ac.in');
  if (first !== second) assert.equal((await verify(id, first)).status, 400, 'the superseded code is rejected');
  assert.equal((await verify(id, second)).data.status, 'ACTIVATED');
  assert.equal((await verify(id, second)).status, 409, 'a used code cannot be reused');
});

test('duplicate registration: active accounts are refused and an in-flight registration obeys the resend cooldown', async () => {
  const { reg } = await startRegistration(44); assert.equal(reg.status, 201);
  const again = await api('POST', '/auth/register', { body: form(44) });
  assert.equal(again.status, 429); assert.ok(again.data.retryAfterSeconds > 0);
  assert.equal(await models.RegistrationRequest.countDocuments({ email: 'stu.it.44@recb.ac.in', status: 'PENDING_VERIFICATION' }), 1, 'still one in-flight request');
  const other = await api('POST', '/auth/register', { body: { ...form(45), rollNumber: enroll(44) } });
  assert.ok([409, 429].includes(other.status), 'same roll number with another email is not a second registration');
});

test('when the email cannot be sent the registration stays pending and resend recovers it', async () => {
  resetOutbox(); outbox.failEmail = true;
  const reg = await api('POST', '/auth/register', { body: form(46) });
  assert.equal(reg.status, 201); assert.equal(reg.data.delivery.email, false); assert.match(reg.data.message, /could not send/i);
  assert.equal(await models.User.countDocuments({ email: 'stu.it.46@recb.ac.in' }), 0, 'no account without a verified email');
  outbox.failEmail = false;
  await models.RegistrationRequest.updateOne({ _id: reg.data.requestId }, { 'emailOtp.lastSentAt': new Date(Date.now() - 61000) });
  assert.equal((await api('POST', '/auth/register/resend', { body: { requestId: reg.data.requestId } })).status, 200);
  assert.equal((await verify(reg.data.requestId, lastCode(outbox.emails, 'stu.it.46@recb.ac.in'))).data.status, 'ACTIVATED');
});

test('the approval and roster administration workflows are gone', async () => {
  const some = '64b000000000000000000001';
  assert.equal((await api('GET', '/admin/roster', { token: admin.token })).status, 404);
  assert.equal((await api('POST', '/admin/roster/import', { token: admin.token, body: { csv: 'rollNumber\n2307350130001' } })).status, 404);
  for (const path of ['approve', 'reject']) assert.equal((await api('POST', `/admin/registrations/${some}/${path}`, { token: admin.token })).status, 404);
  const stats = await api('GET', '/admin/registrations/stats', { token: admin.token });
  assert.equal(stats.status, 200); assert.ok(stats.data.activated >= 1); assert.equal(stats.data.pendingApproval, undefined);
  const list = await api('GET', '/admin/registrations', { token: admin.token });
  assert.ok(list.data.requests.every(r => !['PENDING_APPROVAL', 'APPROVED'].includes(r.status)) && list.data.requests.every(r => r.passwordHash === undefined));
  assert.equal((await api('GET', '/admin/stats', { token: admin.token })).data.pendingRegistrations, undefined);
});

test('self-registration can only ever create a student or faculty, never staff or admin', async () => {
  assert.equal((await startRegistration(14, { role: 'admin' })).reg.status, 400, 'an admin role is refused outright');
  const { id, emailOtp } = await startRegistration(12, { role: 'student', isActive: false, isFirstLogin: true, status: 'ACTIVATED', userId: 'x', roles: ['admin'] });
  await verify(id, emailOtp);
  const user = await models.User.findOne({ email: 'stu.it.12@recb.ac.in' });
  assert.equal(user.role, 'student'); assert.equal(user.isActive, true);
  assert.equal(await models.User.countDocuments({ role: 'admin' }), 1, 'still exactly the one test admin');
});

test('simultaneous verification activates exactly one account (race protection)', async () => {
  const { id, emailOtp } = await startRegistration(13);
  const results = await Promise.all([verify(id, emailOtp), verify(id, emailOtp), verify(id, emailOtp), verify(id, emailOtp)]);
  assert.ok(results.every(r => [200, 409].includes(r.status)), JSON.stringify(results.map(r => r.status)));
  const counts = async () => ({ users: await models.User.countDocuments({ email: 'stu.it.13@recb.ac.in' }), audits: await models.AuditLog.countDocuments({ action: 'registration_activated', entityId: String(id) }) });
  let c = await counts();
  // MongoDB updates one document atomically, so the burst itself must finish the registration exactly once.
  assert.deepEqual(c, { users: 1, audits: 1 }); assert.equal((await models.RegistrationRequest.findById(id)).status, 'ACTIVATED');
});

test('OTP brute force: parallel guesses cannot exceed five attempts', async () => {
  const { id, emailOtp } = await startRegistration(14);
  const wrong = emailOtp === '000000' ? '111111' : '000000';
  await Promise.all(Array.from({ length: 25 }, () => verify(id, wrong)));
  const doc = await models.RegistrationRequest.findById(id);
  assert.equal(doc.emailOtp.attempts, 5, 'exactly five attempts were spent');
  const late = await verify(id, emailOtp);
  assert.equal(late.status, 400); assert.match(late.data.message, /Too many/);
  assert.equal(await models.User.countDocuments({ email: 'stu.it.14@recb.ac.in' }), 0);
});

test('duplicate mobile number across different students is refused', async () => {
  const taken = await makeUser('student');
  const r = await api('POST', '/auth/register', { body: { ...form(15), mobile: taken.user.mobile.replace('+91', '') } });
  assert.equal(r.status, 409);
  await assert.rejects(models.User.create({ name: 'dup', collegeId: 'D-1', email: 'dup1@recb.ac.in', mobile: taken.user.mobile, username: 'dupe1', password: 'x', role: 'student' }), /E11000|duplicate/i, 'unique index backs the check');
});

test('legacy @recbijnor.ac.in alias is accepted only because it is configured', async () => {
  const r = await api('POST', '/auth/register', { body: { ...form(11), email: 'old.it.11@recbijnor.ac.in' } });
  assert.equal(r.status, 201);
});

test('OTP: wrong attempts lock after 5, resend cooldown, expiry', async () => {
  resetOutbox();
  const reg = await api('POST', '/auth/register', { body: form(20) }); const id = reg.data.requestId;
  const good = lastCode(outbox.emails, 'stu.it.20@recb.ac.in');
  const wrong = good === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) assert.equal((await api('POST', '/auth/register/verify', { body: { requestId: id, channel: 'email', otp: wrong } })).status, 400);
  let r = await api('POST', '/auth/register/verify', { body: { requestId: id, channel: 'email', otp: good } });
  assert.equal(r.status, 400); assert.match(r.data.message, /Too many/);
  r = await api('POST', '/auth/register/resend', { body: { requestId: id, channel: 'email' } });
  assert.equal(r.status, 429, 'resend blocked within 60s'); assert.ok(r.data.retryAfterSeconds > 0);
  // age the cooldown, resend, then expire the new code
  await models.RegistrationRequest.updateOne({ _id: id }, { 'emailOtp.lastSentAt': new Date(Date.now() - 61000) });
  r = await api('POST', '/auth/register/resend', { body: { requestId: id, channel: 'email' } }); assert.equal(r.status, 200);
  const fresh = lastCode(outbox.emails, 'stu.it.20@recb.ac.in');
  await models.RegistrationRequest.updateOne({ _id: id }, { 'emailOtp.expiresAt': new Date(Date.now() - 1000) });
  r = await api('POST', '/auth/register/verify', { body: { requestId: id, channel: 'email', otp: fresh } });
  assert.equal(r.status, 400); assert.match(r.data.message, /expired/);
});

test('valid roll number format is accepted after the email OTP without roster lookup', async () => {
  const { id, emailOtp } = await startRegistration(30);
  const result = await verify(id, emailOtp);
  assert.equal(result.status, 200); assert.equal(result.data.status, 'ACTIVATED');
  assert.ok(await models.User.exists({ email: 'stu.it.30@recb.ac.in', rollNumber: enroll(30), role: 'student' }));
});

test('forgot / reset password with OTP; old tokens die; unknown accounts are told so', async () => {
  resetOutbox();
  const u = await makeUser('faculty');
  const unknown = await api('POST', '/auth/forgot-password', { body: { identifier: 'nobody@recb.ac.in' } });
  const known = await api('POST', '/auth/forgot-password', { body: { identifier: u.user.email } });
  assert.equal(unknown.status, 404); assert.equal(unknown.data.code, 'ACCOUNT_NOT_FOUND');
  assert.equal(known.status, 200); assert.match(known.data.message, /has been sent to/); assert.ok(!known.data.message.includes(u.user.email), 'email is masked');
  const code = lastCode(outbox.emails, u.user.email); assert.ok(code);
  assert.equal(outbox.sms.length, 0, 'password-reset codes are sent by email only, never by SMS');
  let r = await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: '000000' === code ? '111111' : '000000', newPassword: 'NewPass123' } });
  assert.equal(r.status, 400);
  r = await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: code, newPassword: 'weak' } });
  assert.equal(r.status, 400);
  await new Promise(res => setTimeout(res, 1100));
  r = await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: code, newPassword: 'NewPass123' } });
  assert.equal(r.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: u.token })).status, 401, 'old JWT invalidated');
  assert.equal((await api('POST', '/auth/login', { body: { identifier: u.user.email, password: 'NewPass123' } })).status, 200);
  assert.equal((await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: code, newPassword: 'Another123' } })).status, 400, 'OTP is single use');
});

test('account locks after repeated failed logins', async () => {
  const u = await makeUser('student');
  for (let i = 0; i < 5; i += 1) await api('POST', '/auth/login', { body: { identifier: u.user.username, password: 'bad-password' } });
  const r = await api('POST', '/auth/login', { body: { identifier: u.user.username, password: u.password } });
  assert.equal(r.status, 429);
});

test('change password requires current password after first login', async () => {
  const u = await makeUser('student');
  assert.equal((await api('POST', '/auth/change-password', { token: u.token, body: { newPassword: 'Brand9New' } })).status, 400);
  assert.equal((await api('POST', '/auth/change-password', { token: u.token, body: { currentPassword: 'nope', newPassword: 'Brand9New' } })).status, 400);
  const ok = await api('POST', '/auth/change-password', { token: u.token, body: { currentPassword: u.password, newPassword: 'Brand9New' } });
  assert.equal(ok.status, 200); assert.ok(ok.data.token);
});

test('password reset: parallel guesses are capped and a valid code works only once, even concurrently', async () => {
  resetOutbox();
  const u = await makeUser('faculty');
  await api('POST', '/auth/forgot-password', { body: { identifier: u.user.email } });
  const code = lastCode(outbox.emails, u.user.email); const wrong = code === '000000' ? '111111' : '000000';
  await Promise.all(Array.from({ length: 20 }, () => api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: wrong, newPassword: 'NewPass123' } })));
  const locked = await api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: code, newPassword: 'NewPass123' } });
  assert.equal(locked.status, 400); assert.match(locked.data.message, /Too many/);
  assert.equal((await models.User.findById(u.user._id).select('+passwordReset')).passwordReset.attempts, 5);

  resetOutbox();
  await models.User.updateOne({ _id: u.user._id }, { 'passwordReset.lastSentAt': new Date(Date.now() - 61000) });
  await api('POST', '/auth/forgot-password', { body: { identifier: u.user.email } });
  const fresh = lastCode(outbox.emails, u.user.email);
  const both = await Promise.all([api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: fresh, newPassword: 'FirstPass123' } }), api('POST', '/auth/reset-password', { body: { identifier: u.user.email, otp: fresh, newPassword: 'SecondPass123' } })]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 400], 'exactly one concurrent reset wins');
});

test('logout revokes the token; expired and tampered tokens are rejected', async () => {
  const u = await makeUser('student');
  assert.equal((await api('GET', '/auth/me', { token: u.token })).status, 200);
  assert.equal((await api('POST', '/auth/logout', { token: u.token })).status, 200);
  const after = await api('GET', '/auth/me', { token: u.token });
  assert.equal(after.status, 401); assert.match(after.data.message, /ended|sign in/i);
  const jwt = (await import('jsonwebtoken')).default;
  const expired = jwt.sign({ sub: String(u.user._id) }, process.env.JWT_SECRET, { expiresIn: -10 });
  assert.equal((await api('GET', '/auth/me', { token: expired })).status, 401);
  const forged = jwt.sign({ sub: String(u.user._id) }, 'some-other-secret-some-other-secret-1234');
  assert.equal((await api('GET', '/auth/me', { token: forged })).status, 401);
  const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: String(u.user._id) })).toString('base64url')}.`;
  assert.equal((await api('GET', '/auth/me', { token: none })).status, 401, 'alg:none is refused');
  const fresh = await api('POST', '/auth/login', { body: { identifier: u.user.username, password: u.password } });
  assert.equal((await api('GET', '/auth/me', { token: fresh.data.token })).status, 200, 'a new login still works');
});

test('a student cannot change their own role through the profile endpoint', async () => {
  const u = await makeUser('student');
  const r = await api('PUT', '/auth/profile', { token: u.token, body: { name: 'New Name', role: 'admin', isActive: true, email: 'x@evil.com' } });
  assert.equal(r.status, 200); assert.equal(r.data.user.role, 'student'); assert.equal(r.data.user.email, u.user.email);
  assert.equal((await api('GET', '/admin/stats', { token: u.token })).status, 403);
});
