
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcryptjs from 'bcryptjs';
import password, { hashingEngine } from '../lib/password.js';
import { uploadGate, uploadsInFlight } from '../lib/upload.js';
import { clearSessions, sessionCacheSize } from '../lib/sessionCache.js';
import { start, stop, api, models, outbox, resetOutbox, lastCode, enroll, mobile, makeUser, imageForm } from './helpers.js';

before(start); after(stop);
const form = k => ({ fullName: `Student ${k}`, email: `stu.it.${k}@recb.ac.in`, rollNumber: enroll(k), mobile: mobile(k), branch: 'CSE', academicYear: '2nd', password: 'Secret123', confirmPassword: 'Secret123', acceptedTerms: true });

test('password hashing: native and JavaScript hashes verify each other, so existing accounts keep working', async () => {
  assert.ok(['native', 'javascript'].includes(hashingEngine));
  const old = bcryptjs.hashSync('Secret123', 8); const fresh = await password.hash('Secret123', 8);
  assert.equal(await password.compare('Secret123', old), true); assert.equal(bcryptjs.compareSync('Secret123', fresh), true);
  assert.equal(await password.compare('wrong', fresh), false);
});

test('simultaneous resend requests produce exactly one new code and one email', async () => {
  resetOutbox();
  const reg = await api('POST', '/auth/register', { body: form(501) }); assert.equal(reg.status, 201);
  await models.RegistrationRequest.updateOne({ _id: reg.data.requestId }, { 'emailOtp.lastSentAt': new Date(Date.now() - 61000) }); resetOutbox();
  const results = await Promise.all(Array.from({ length: 8 }, () => api('POST', '/auth/register/resend', { body: { requestId: reg.data.requestId } })));
  const codes = results.map(r => r.status).sort();
  assert.deepEqual(codes, [200, 429, 429, 429, 429, 429, 429, 429], JSON.stringify(codes));
  assert.equal(outbox.emails.filter(m => m.to === 'stu.it.501@recb.ac.in').length, 1, 'one email, one code');
});

test('simultaneous registrations for the same person send one code', async () => {
  resetOutbox();
  const results = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/auth/register', { body: form(502) })));
  assert.ok(results.every(r => [201, 409, 429].includes(r.status)), JSON.stringify(results.map(r => r.status)));
  assert.equal(results.filter(r => r.status === 201).length >= 1, true);
  assert.equal(outbox.emails.filter(m => m.to === 'stu.it.502@recb.ac.in').length, 1, 'only one OTP email despite six parallel requests');
});

test('simultaneous password-reset requests send one code', async () => {
  const { user } = await makeUser('student'); resetOutbox();
  const results = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/auth/forgot-password', { body: { identifier: user.email } })));
  assert.equal(results.filter(r => r.status === 200).length, 1, 'exactly one request sends the code'); assert.ok(results.every(r => [200, 429].includes(r.status)), 'the others are told to wait'); await new Promise(r => setTimeout(r, 100));
  assert.equal(outbox.emails.filter(m => m.to === user.email).length, 1);
});

test('OTP rules still hold: 6 digits, expiry, attempt cap, and the code is stored only as a hash', async () => {
  resetOutbox(); const reg = await api('POST', '/auth/register', { body: form(503) });
  const stored = await models.RegistrationRequest.findById(reg.data.requestId).select('+emailOtp.hash'); const code = lastCode(outbox.emails, 'stu.it.503@recb.ac.in');
  assert.match(code, /^\d{6}$/); assert.match(stored.emailOtp.hash, /^\$2[aby]\$/); assert.ok(!JSON.stringify(stored).includes(`"${code}"`));
  assert.equal(stored.emailOtp.expiresAt.getTime() - Date.now() <= 10 * 60 * 1000 + 2000, true);
  const wrong = code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) assert.equal((await api('POST', '/auth/register/verify', { body: { requestId: reg.data.requestId, otp: wrong } })).status, 400);
  const locked = await api('POST', '/auth/register/verify', { body: { requestId: reg.data.requestId, otp: code } }); assert.equal(locked.status, 400); assert.match(locked.data.message, /Too many/);
});

test('JSON bodies are capped (100 KB by default); the cap answers 413, not a crash', async () => {
  const big = await api('POST', '/auth/login', { body: { identifier: 'x', password: 'y'.repeat(200 * 1024) } });
  assert.equal(big.status, 413);
  assert.equal((await api('POST', '/auth/login', { body: { identifier: 'nobody', password: 'y'.repeat(100) } })).status, 401, 'normal requests are unaffected');
});

test('session cache: repeated requests skip the database, yet logout, deactivation and password change take effect at once', async () => {
  process.env.AUTH_CACHE_TTL_SECONDS = '30'; clearSessions();
  try {
    const a = await makeUser('student'); let lookups = 0; const original = models.User.findById;
    models.User.findById = function patched(...args) { lookups += 1; return original.apply(this, args); };
    try {
      for (let i = 0; i < 6; i += 1) assert.equal((await api('GET', '/auth/me', { token: a.token })).status, 200);
      assert.equal(lookups <= 1, true, `user loaded ${lookups} times for 6 requests`); assert.ok(sessionCacheSize() >= 1);
    } finally { models.User.findById = original; }
    await models.User.updateOne({ _id: a.user._id }, { isActive: false });
    assert.equal((await api('GET', '/auth/me', { token: a.token })).status, 401, 'deactivated account is refused immediately');
    const b = await makeUser('student'); assert.equal((await api('GET', '/auth/me', { token: b.token })).status, 200);
    assert.equal((await api('POST', '/auth/logout', { token: b.token })).status, 200);
    assert.equal((await api('GET', '/auth/me', { token: b.token })).status, 401, 'a logged-out token is refused immediately');
    const c = await makeUser('student'); assert.equal((await api('GET', '/auth/me', { token: c.token })).status, 200);
    const doc = await models.User.findById(c.user._id); doc.tokenVersion = (doc.tokenVersion || 0) + 1; await doc.save();
    assert.equal((await api('GET', '/auth/me', { token: c.token })).status, 401, 'old sessions die when the token version changes');
    const d = await makeUser('student'); assert.equal((await api('GET', '/admin/stats', { token: d.token })).status, 403);
    await models.User.updateOne({ _id: d.user._id }, { role: 'admin' }); assert.equal((await api('GET', '/admin/stats', { token: d.token })).status, 200);
  } finally { process.env.AUTH_CACHE_TTL_SECONDS = '0'; clearSessions(); }
});

test('with the cache switched off every request is checked against the database', async () => {
  const a = await makeUser('student'); await api('GET', '/auth/me', { token: a.token }); assert.equal(sessionCacheSize(), 0);
  await models.User.collection.updateOne({ _id: a.user._id }, { $set: { isActive: false } });
  assert.equal((await api('GET', '/auth/me', { token: a.token })).status, 401);
});

test('per-account limits: one student cannot flood complaints, and a neighbour on the same IP is not punished', async () => {
  process.env.RATE_LIMIT_DISABLED = 'false';
  try {
    const a = await makeUser('student'); const b = await makeUser('student'); const statuses = [];
    for (let i = 0; i < 12; i += 1) statuses.push((await api('POST', '/complaints', { token: a.token, ip: '203.0.113.9', body: { category: 'Water supply', title: `Tap leaking ${i}`, description: 'The tap near block A has been leaking all day', location: `Block ${i}`, priority: 'low' } })).status);
    assert.deepEqual(statuses.filter(s => s === 201).length, 10, JSON.stringify(statuses)); assert.equal(statuses.filter(s => s === 429).length, 2);
    const other = await api('POST', '/complaints', { token: b.token, ip: '203.0.113.9', body: { category: 'Mess', title: 'Food was cold today', description: 'Dinner was served cold at the mess', location: 'Mess', priority: 'low' } });
    assert.equal(other.status, 201, 'another account on the same IP still works');
    const blocked = await api('POST', '/complaints', { token: a.token, ip: '203.0.113.9', body: { category: 'Mess', title: 'Another one now', description: 'Trying again right away please', location: 'Mess', priority: 'low' } });
    assert.match(blocked.data.message, /several complaints in the last hour/);
  } finally { process.env.RATE_LIMIT_DISABLED = 'true'; }
});

test('upload gate: caps simultaneous uploads, answers 503 + Retry-After, frees the slot when the request ends, ignores normal requests', async () => {
  const gate = uploadGate(); process.env.UPLOAD_MAX_CONCURRENT = '2';
  try {
    const listeners = []; const mk = type => ({ req: { headers: { 'content-type': type } }, res: { headers: {}, set(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, on(e, fn) { listeners.push([e, fn]); } } });
    const a = mk('multipart/form-data; boundary=x'), b = mk('multipart/form-data; boundary=y'), c = mk('multipart/form-data; boundary=z'), json = mk('application/json');
    let passed = 0; const next = () => { passed += 1; };
    gate(a.req, a.res, next); gate(b.req, b.res, next); assert.equal(uploadsInFlight(), 2);
    gate(c.req, c.res, next); assert.equal(c.res.code, 503); assert.equal(c.res.headers['Retry-After'], '5'); assert.equal(passed, 2);
    gate(json.req, json.res, next); assert.equal(passed, 3, 'JSON requests are never gated');
    listeners.filter(([e]) => e === 'finish').slice(0, 1).forEach(([, fn]) => fn()); assert.equal(uploadsInFlight(), 1);
    listeners.filter(([e]) => e === 'close').slice(0, 1).forEach(([, fn]) => fn()); assert.equal(uploadsInFlight(), 1, 'finish + close of one request frees one slot only');
    const d = mk('multipart/form-data; boundary=w'); gate(d.req, d.res, next); assert.equal(uploadsInFlight(), 2, 'freed slot is reusable');
    listeners.filter(([e]) => e === 'finish').forEach(([, fn]) => fn()); assert.equal(uploadsInFlight(), 0, 'everything is released at the end');
  } finally { delete process.env.UPLOAD_MAX_CONCURRENT; }
});

test('real image upload still works through the gate', async () => {
  const a = await makeUser('student');
  const res = await api('POST', '/complaints', { token: a.token, form: imageForm({ category: 'Water supply', title: 'Leak with a photo', description: 'Photo attached of the leaking tap', location: 'Block B', priority: 'low' }, 2) });
  assert.equal(res.status, 201, JSON.stringify(res.data)); assert.equal(uploadsInFlight(), 0, 'slots are released after the response');
});

test('readiness reports the hashing engine and mailbox summary; admin can read email health, others cannot', async () => {
  const ready = await api('GET', '/ready'); assert.ok(['native', 'javascript'].includes(ready.data.passwordHashing)); assert.ok('status' in ready.data.email);
  const admin = await makeUser('admin'); const student = await makeUser('student');
  assert.equal((await api('GET', '/admin/email-health', { token: student.token })).status, 403);
  const ok = await api('GET', '/admin/email-health', { token: admin.token }); assert.equal(ok.status, 200); assert.ok(['ok', 'not_configured', 'degraded', 'down'].includes(ok.data.status));
  const deliveries = await api('GET', '/admin/notification-deliveries', { token: admin.token }); assert.ok(deliveries.data.email);
});

test('forgot password: a failed send is reported and does not lock the person out', async () => {
  const { user } = await makeUser('student'); resetOutbox();
  outbox.failEmail = true;
  try {
    const r = await api('POST', '/auth/forgot-password', { body: { identifier: user.email } });
    assert.equal(r.status, 502); assert.equal(r.data.code, 'EMAIL_SEND_FAILED');
  } finally { outbox.failEmail = false; }
  const again = await api('POST', '/auth/forgot-password', { body: { identifier: user.email } });
  assert.equal(again.status, 200, 'retry is allowed immediately after a failed send');
});
