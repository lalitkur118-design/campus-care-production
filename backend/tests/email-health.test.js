import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { sendEmail, emailHealth, __setTransportFactoryForTests, setEmailProvider } from '../services/emailService.js';
import { sendEmailOtp } from '../services/otpDelivery.js';
import { sendAlert, __resetAlertsForTests } from '../lib/alerts.js';

const env = { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'alpha@x.com', SMTP_PASS: 'SECRET-ONE', SMTP_USER_2: 'bravo@x.com', SMTP_PASS_2: 'SECRET-TWO', SMTP_USER_3: 'charlie@x.com', SMTP_PASS_3: 'SECRET-THREE', SMTP_USER_4: 'delta@x.com', SMTP_PASS_4: 'SECRET-FOUR', SMTP_SEND_ROUNDS: '2' };
const MANAGED = /^(SMTP_|EMAIL_DEDUPE|ALERT_)/;
async function withEnv(values, fn) {
  const saved = {}; for (const k of Object.keys(process.env)) if (MANAGED.test(k)) { saved[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, values); setEmailProvider(null); __setTransportFactoryForTests(null);
  try { await fn(); } finally { for (const k of Object.keys(process.env)) if (MANAGED.test(k)) delete process.env[k]; Object.assign(process.env, saved); __setTransportFactoryForTests(null); }
}
const err = (message, props) => Object.assign(new Error(message), props);
const send = (to = 'student@recb.ac.in', extra = {}) => sendEmail({ to, subject: 's', text: 't', ...extra });

test('repeated transient failures open a circuit breaker; mail keeps flowing through the other mailboxes', async () => {
  await withEnv(env, async () => {
    const used = [];
    __setTransportFactoryForTests(o => ({ sendMail: async () => { used.push(o.auth.user); if (o.auth.user === 'alpha@x.com') throw err('connect ETIMEDOUT', { code: 'ETIMEDOUT' }); return { messageId: 'ok' }; } }));
    for (let i = 0; i < 12; i += 1) assert.equal((await send(`s${i}@recb.ac.in`)).sent, true, 'every mail still goes out');
    assert.equal(used.filter(u => u === 'alpha@x.com').length, 3, 'tried 3 times, then skipped while the breaker is open');
    const health = emailHealth(); const a = health.accounts.find(x => x.id === 1);
    assert.equal(a.status, 'cooling_down'); assert.equal(a.cooldownReason, 'repeated failures'); assert.equal(a.lastErrorKind, 'network');
    assert.equal(health.status, 'degraded'); assert.equal(health.usable, 3);
  });
});

test('a refused login or provider limit pauses the mailbox for the long cooldown and mail moves on', async () => {
  await withEnv(env, async () => {
    __setTransportFactoryForTests(o => ({ sendMail: async () => { if (o.auth.user === 'bravo@x.com') throw err('Invalid login', { code: 'EAUTH', responseCode: 535 }); return { messageId: 'ok' }; } }));
    for (let i = 0; i < 6; i += 1) assert.equal((await send(`a${i}@recb.ac.in`)).sent, true);
    const b = emailHealth().accounts.find(x => x.id === 2);
    assert.equal(b.status, 'cooling_down'); assert.equal(b.cooldownReason, 'login refused'); assert.ok(b.cooldownSeconds > 3000, 'about an hour');
  });
});

test('when every attempt fails temporarily the whole round is retried, then reported as not delivered (not permanent)', async () => {
  await withEnv({ ...env, SMTP_FAILURE_THRESHOLD: '99' }, async () => {
    let calls = 0;
    __setTransportFactoryForTests(() => ({ sendMail: async () => { calls += 1; throw err('read ECONNRESET', { code: 'ECONNRESET' }); } }));
    const r = await send();
    assert.equal(r.sent, false); assert.equal(r.permanent, false); assert.equal(calls, 8, '4 mailboxes x 2 rounds');
  });
});

test('a bad recipient is permanent, is not retried elsewhere and does not hurt the mailbox', async () => {
  await withEnv(env, async () => {
    let calls = 0;
    __setTransportFactoryForTests(() => ({ sendMail: async () => { calls += 1; throw err('550 5.1.1 no such user', { responseCode: 550 }); } }));
    const r = await send('nobody@recb.ac.in');
    assert.deepEqual([r.sent, r.permanent, calls], [false, true, 1]);
    assert.equal(emailHealth().accounts.every(a => a.status === 'healthy'), true, 'a recipient error is not the mailbox\'s fault');
  });
});

test('SMTP_DAILY_LIMIT keeps each mailbox under its daily cap by spreading the load', async () => {
  await withEnv({ ...env, SMTP_DAILY_LIMIT: '2' }, async () => {
    const per = {};
    __setTransportFactoryForTests(o => ({ sendMail: async () => { per[o.auth.user] = (per[o.auth.user] || 0) + 1; return { messageId: 'ok' }; } }));
    for (let i = 0; i < 8; i += 1) assert.equal((await send(`d${i}@recb.ac.in`)).sent, true);
    assert.deepEqual(Object.values(per).sort(), [2, 2, 2, 2]);
    assert.ok(emailHealth().accounts.every(a => a.sentToday === 2 && a.dailyLimit === 2));
  });
});

test('the same mail requested twice within seconds is sent once (double-click / retry-storm guard)', async () => {
  await withEnv({ ...env, EMAIL_DEDUPE_SECONDS: '20' }, async () => {
    let calls = 0; __setTransportFactoryForTests(() => ({ sendMail: async () => { calls += 1; return { messageId: 'ok' }; } }));
    const first = await send('x@recb.ac.in', { dedupeKey: 'otp:registration:x@recb.ac.in' });
    const second = await send('x@recb.ac.in', { dedupeKey: 'otp:registration:x@recb.ac.in' });
    assert.equal(first.sent, true); assert.equal(second.deduplicated, true); assert.equal(calls, 1);
    await send('x@recb.ac.in', { dedupeKey: 'otp:password reset:x@recb.ac.in' }); assert.equal(calls, 2, 'a different purpose is a different mail');
  });
});

test('a failed send is not remembered, so the retry is really sent', async () => {
  await withEnv({ ...env, EMAIL_DEDUPE_SECONDS: '20', SMTP_SEND_ROUNDS: '1' }, async () => {
    let fail = true;
    __setTransportFactoryForTests(() => ({ sendMail: async () => { if (fail) throw err('read ECONNRESET', { code: 'ECONNRESET' }); return { messageId: 'ok' }; } }));
    assert.equal((await send('y@recb.ac.in', { dedupeKey: 'k1' })).sent, false);
    fail = false; assert.equal((await send('y@recb.ac.in', { dedupeKey: 'k1' })).sent, true);
  });
});

test('health output never contains passwords or full mailbox addresses, and logs never contain the OTP or the full recipient', async () => {
  await withEnv(env, async () => {
    __setTransportFactoryForTests(o => ({ sendMail: async () => { if (o.auth.user === 'alpha@x.com') throw err('Invalid login', { code: 'EAUTH', responseCode: 535 }); return { messageId: 'ok' }; } }));
    const lines = []; const log = console.log; const errLog = console.error; console.log = (...a) => lines.push(a.join(' ')); console.error = (...a) => lines.push(a.join(' '));
    process.env.NODE_ENV_BACKUP = process.env.NODE_ENV; process.env.NODE_ENV = 'development'; // the logger is silent for info lines in tests
    try { for (let i = 0; i < 2; i += 1) await sendEmailOtp('riya.it.23034@recb.ac.in', '482915', 'registration'); } finally { console.log = log; console.error = errLog; process.env.NODE_ENV = process.env.NODE_ENV_BACKUP; delete process.env.NODE_ENV_BACKUP; }
    const out = lines.join('\n'); const health = JSON.stringify(emailHealth());
    assert.ok(out.includes('email delivered') || out.includes('email attempt failed'), 'delivery status is logged');
    assert.ok(!out.includes('482915'), 'the code is never logged'); assert.ok(!out.includes('riya.it.23034@recb.ac.in'), 'the recipient is masked in logs');
    for (const secret of ['SECRET-ONE', 'SECRET-TWO', 'SECRET-THREE', 'SECRET-FOUR', 'alpha@x.com', 'bravo@x.com']) { assert.ok(!health.includes(secret), `health leaks ${secret}`); assert.ok(!out.includes(secret), `logs leak ${secret}`); }
    assert.match(health, /a\*\*\*@x\.com/);
  });
});

test('all mailboxes down: health says so and an alert webhook is called once (deduplicated) without secrets', async () => {
  const received = [];
  const hook = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { received.push(b); res.end('ok'); }); });
  await new Promise(r => hook.listen(0, r));
  await withEnv({ ...env, ALERT_WEBHOOK_URL: `http://127.0.0.1:${hook.address().port}/hook`, SMTP_SEND_ROUNDS: '1' }, async () => {
    __resetAlertsForTests();
    __setTransportFactoryForTests(() => ({ sendMail: async () => { throw err('Invalid login', { code: 'EAUTH', responseCode: 535 }); } }));
    assert.equal((await send()).sent, false);
    assert.equal(emailHealth().status, 'down');
    await send(); await new Promise(r => setTimeout(r, 150));
    assert.equal(received.length, 1, 'one alert per cooldown window');
    assert.match(JSON.parse(received[0]).text, /All 4 sender mailboxes are unavailable/); assert.ok(!/SECRET|@x\.com/.test(received[0]));
    assert.equal(await sendAlert('manual', 'x', { now: Date.now() + 31 * 60000 }), true, 'a later alert goes out again');
  });
  hook.close();
});

test('not configured is reported plainly', async () => {
  await withEnv({}, async () => { assert.deepEqual(emailHealth(), { configured: false, status: 'not_configured', accounts: [] }); });
});
