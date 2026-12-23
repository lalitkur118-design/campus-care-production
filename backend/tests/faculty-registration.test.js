import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, models, outbox, resetOutbox, lastCode, mobile } from './helpers.js';

before(start); after(stop);

const fac = (k, over = {}) => ({ role: 'faculty', fullName: `Dr Faculty ${k}`, email: `asha.verma${k}@recb.ac.in`, facultyId: `FAC-${1000 + k}`, mobile: mobile(300 + k), branch: 'Physics', password: 'Secret123', confirmPassword: 'Secret123', acceptedTerms: true, ...over });

test('faculty can register with a college email and faculty ID, verify by email OTP and sign in', async () => {
  resetOutbox();
  const reg = await api('POST', '/auth/register', { body: fac(1) });
  assert.equal(reg.status, 201, JSON.stringify(reg.data));
  const otp = lastCode(outbox.emails, 'asha.verma1@recb.ac.in'); assert.match(otp, /^\d{6}$/);
  assert.equal(await models.User.countDocuments({ email: 'asha.verma1@recb.ac.in' }), 0, 'no account before verification');
  const v = await api('POST', '/auth/register/verify', { body: { requestId: reg.data.requestId, otp } });
  assert.equal(v.status, 200); assert.equal(v.data.status, 'ACTIVATED');
  const user = await models.User.findOne({ email: 'asha.verma1@recb.ac.in' });
  assert.equal(user.role, 'faculty'); assert.equal(user.collegeId, 'FAC-1001'); assert.equal(user.rollNumber, undefined); assert.equal(user.department, 'Physics');
  for (const identifier of ['asha.verma1@recb.ac.in', 'FAC-1001']) {
    const r = await api('POST', '/auth/login', { body: { identifier, password: 'Secret123' } });
    assert.equal(r.status, 200, identifier); assert.equal(r.data.user.role, 'faculty');
  }
});

test('faculty registration rejects student-style emails, wrong domains and bad IDs', async () => {
  const bad = [
    [{ email: 'stu.it.23034@recb.ac.in' }, /college email/i], [{ email: 'someone@gmail.com' }, /college email/i], [{ email: 'asha@recb.ac.in.evil.com' }, /college email/i],
    [{ facultyId: 'A' }, /faculty ID/i], [{ facultyId: 'bad id!' }, /faculty ID/i], [{ facultyId: undefined }, /faculty ID/i]
  ];
  for (const [patch, rx] of bad) { const r = await api('POST', '/auth/register', { body: { ...fac(2), ...patch } }); assert.equal(r.status, 400, JSON.stringify(patch)); assert.match(r.data.message, rx); }
});

test('a student address cannot be used to register as faculty, and role cannot be set to staff or admin', async () => {
  for (const role of ['admin', 'staff']) {
    const r = await api('POST', '/auth/register', { body: { ...fac(3), role } });
    assert.equal(r.status, 400, role);
  }
  assert.equal(await models.User.countDocuments({ role: { $in: ['admin', 'staff'] }, email: /asha.verma3/ }), 0);
});

test('a faculty ID or email already in use is refused', async () => {
  resetOutbox();
  const reg = await api('POST', '/auth/register', { body: fac(4) });
  await api('POST', '/auth/register/verify', { body: { requestId: reg.data.requestId, otp: lastCode(outbox.emails, 'asha.verma4@recb.ac.in') } });
  const again = await api('POST', '/auth/register', { body: fac(5, { facultyId: 'FAC-1004' }) });
  assert.equal(again.status, 409);
  const sameMail = await api('POST', '/auth/register', { body: fac(6, { email: 'asha.verma4@recb.ac.in' }) });
  assert.equal(sameMail.status, 409);
});

test('registration needs accepted terms and stores a consent record', async () => {
  const no = await api('POST', '/auth/register', { body: fac(60, { acceptedTerms: false }) });
  assert.equal(no.status, 400); assert.match(no.data.message, /Terms of Use/);
  const missing = await api('POST', '/auth/register', { body: { ...fac(61), acceptedTerms: undefined } });
  assert.equal(missing.status, 400);
  const ok = await api('POST', '/auth/register', { body: fac(62) });
  assert.equal(ok.status, 201);
  const row = await models.RegistrationRequest.findById(ok.data.requestId).lean();
  assert.ok(row.termsAcceptedAt); assert.ok(row.termsVersion);
});
