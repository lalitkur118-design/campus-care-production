import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, stop, api, rawFetch, models, makeUser } from './helpers.js';

let admin; let student;
before(async () => { await start(); [admin, student] = [await makeUser('admin'), await makeUser('student')]; });
after(stop);

const post = (token, body) => api('POST', '/announcements', { token, body });

test('only an admin can create, change or delete announcements', async () => {
  const good = { type: 'notice', title: 'Admission Notice 2026-27', body: 'Details on the notice board.' };
  assert.equal((await post(undefined, good)).status, 401);
  assert.equal((await post(student.token, good)).status, 403);
  const made = await post(admin.token, good); assert.equal(made.status, 201, JSON.stringify(made.data));
  const id = made.data.announcement._id;
  assert.equal((await api('PUT', `/announcements/${id}`, { token: student.token, body: { title: 'Hacked title' } })).status, 403);
  assert.equal((await api('DELETE', `/announcements/${id}`, { token: student.token })).status, 403);
  assert.equal((await api('GET', '/announcements/admin', { token: student.token })).status, 403);
  const upd = await api('PUT', `/announcements/${id}`, { token: admin.token, body: { title: 'Admission Notice 2026-27 (updated)' } });
  assert.equal(upd.status, 200); assert.equal(upd.data.announcement.title, 'Admission Notice 2026-27 (updated)');
  assert.equal((await api('DELETE', `/announcements/${id}`, { token: admin.token })).status, 200);
  assert.equal((await api('DELETE', `/announcements/${id}`, { token: admin.token })).status, 404);
  for (const action of ['announcement_created', 'announcement_updated', 'announcement_deleted']) assert.ok(await models.AuditLog.exists({ action, entityId: id }), action);
});

test('the public list needs no login, shows published items only and never exposes author or drafts', async () => {
  await models.Announcement.deleteMany({});
  await post(admin.token, { type: 'news', title: 'Annual sports meet' });
  await post(admin.token, { type: 'event', title: 'Tech fest', eventDate: '2026-12-20' });
  await post(admin.token, { type: 'notice', title: 'Draft notice (not public)', isPublished: false });
  const all = await api('GET', '/announcements'); assert.equal(all.status, 200);
  assert.deepEqual(all.data.announcements.map(a => a.title).sort(), ['Annual sports meet', 'Tech fest']);
  assert.ok(all.data.announcements.every(a => a.createdBy === undefined && a.isPublished === undefined), 'no author or draft flags leak');
  assert.deepEqual((await api('GET', '/announcements?type=event')).data.announcements.map(a => a.title), ['Tech fest']);
  assert.equal((await api('GET', '/announcements?type=bogus')).status, 400);
  assert.equal((await rawFetch('/announcements')).headers.get('cache-control'), 'public, max-age=60');
  const adminView = await api('GET', '/announcements/admin', { token: admin.token });
  assert.equal(adminView.data.announcements.length, 3, 'the admin list includes the draft');
});

test('announcement input is validated: type, title length, http(s)-only links, dates', async () => {
  const bad = [[{ type: 'gossip', title: 'Valid title' }, /type/i], [{ type: 'news', title: 'ab' }, /title/i], [{ type: 'news', title: 'x'.repeat(201) }, /title/i],
    [{ type: 'news', title: 'Valid title', link: 'javascript:alert(1)' }, /link/i], [{ type: 'news', title: 'Valid title', link: 'data:text/html,<script>' }, /link/i],
    [{ type: 'news', title: 'Valid title', eventDate: 'not-a-date' }, /date/i], [{ type: 'news', title: 'Valid title', body: 'x'.repeat(2001) }, /details/i]];
  for (const [payload, message] of bad) { const r = await post(admin.token, payload); assert.equal(r.status, 400, JSON.stringify(payload)); assert.match(r.data.message, message); }
  const ok = await post(admin.token, { type: 'news', title: 'With a link', link: 'https://example.org/notice.pdf', eventDate: '' });
  assert.equal(ok.status, 201, JSON.stringify(ok.data)); assert.equal(ok.data.announcement.eventDate, null);
  assert.equal((await post(admin.token, { $where: '1', type: 'news', title: 'Injection attempt' })).status, 400, 'operator keys are refused');
  assert.equal((await api('PUT', '/announcements/not-an-id', { token: admin.token, body: { title: 'Valid title' } })).status, 400);
});
