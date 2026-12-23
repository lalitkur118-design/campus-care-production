import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smtpAccounts, sendEmail, __setTransportFactoryForTests, setEmailProvider, isAccountProblem } from '../services/emailService.js';

const env = { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'a@x.com', SMTP_PASS: 'p1', SMTP_USER_2: 'b@x.com', SMTP_PASS_2: 'p2', SMTP_USER_3: 'c@x.com', SMTP_PASS_3: 'p3', SMTP_USER_4: 'd@x.com', SMTP_PASS_4: 'p4', SMTP_USER_5: 'e@x.com', SMTP_PASS_5: 'p5' };

async function withEnv(values, fn) {
  const saved = {}; for (const k of Object.keys(process.env)) if (k.startsWith('SMTP_')) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, values); setEmailProvider(null);
  try { await fn(); } finally { for (const k of Object.keys(process.env)) if (k.startsWith('SMTP_')) delete process.env[k]; Object.assign(process.env, saved); __setTransportFactoryForTests(null); }
}

test('reads up to four sender accounts and ignores incomplete ones', async () => {
  await withEnv(env, () => { assert.deepEqual(smtpAccounts().map(a => a.user), ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com']); });
  await withEnv({ SMTP_HOST: 'h', SMTP_USER: 'a@x.com', SMTP_PASS: 'p', SMTP_USER_2: 'b@x.com' }, () => { assert.equal(smtpAccounts().length, 1, 'an account without a password is ignored'); });
});

test('mails rotate over all accounts', async () => {
  await withEnv(env, async () => {
    const used = [];
    __setTransportFactoryForTests(o => ({ sendMail: async m => { used.push(o.auth.user); return { messageId: `id-${m.to}` }; } }));
    for (let i = 0; i < 8; i += 1) assert.equal((await sendEmail({ to: `s${i}@recb.ac.in`, subject: 's', text: 't' })).sent, true);
    assert.deepEqual([...new Set(used)].sort(), ['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com']);
    assert.equal(used.filter(u => u === 'a@x.com').length, 2);
  });
});

test('an account at its daily limit is skipped and the mail still goes out; a bad recipient is not retried on other accounts', async () => {
  await withEnv(env, async () => {
    const calls = [];
    const limit = Object.assign(new Error('550 5.4.5 Daily user sending limit exceeded'), { responseCode: 550 });
    __setTransportFactoryForTests(o => ({ sendMail: async m => { calls.push(o.auth.user); if (o.auth.user === 'a@x.com') throw limit; if (m.to === 'nobody@recb.ac.in') throw Object.assign(new Error('550 no such user'), { responseCode: 550 }); return { messageId: 'ok' }; } }));
    const first = await sendEmail({ to: 'x@recb.ac.in', subject: 's', text: 't' });
    assert.equal(first.sent, true); assert.notEqual(first.account, 1);
    for (let i = 0; i < 6; i += 1) await sendEmail({ to: `y${i}@recb.ac.in`, subject: 's', text: 't' });
    assert.equal(calls.filter(u => u === 'a@x.com').length, 1, 'the limited account is not tried again during the cooldown');
    const bad = await sendEmail({ to: 'nobody@recb.ac.in', subject: 's', text: 't' });
    assert.equal(bad.sent, false); assert.equal(bad.permanent, true);
  });
});

test('every account failing is a temporary failure so the retry worker keeps trying', async () => {
  await withEnv(env, async () => {
    __setTransportFactoryForTests(() => ({ sendMail: async () => { throw Object.assign(new Error('Invalid login'), { code: 'EAUTH', responseCode: 535 }); } }));
    const res = await sendEmail({ to: 'x@recb.ac.in', subject: 's', text: 't' });
    assert.equal(res.sent, false); assert.equal(res.permanent, false); assert.match(res.error, /All sender mailboxes failed \(4\)/);
  });
  assert.equal(isAccountProblem({ message: 'Daily user sending limit exceeded' }), true);
  assert.equal(isAccountProblem({ responseCode: 550, message: 'mailbox unavailable' }), false);
});
