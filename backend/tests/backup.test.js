import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { start, stop, models, makeUser } from './helpers.js';
import { runBackup } from '../scripts/backup.js';
import { runRestore, verifyBackup } from '../scripts/restore.js';

const base = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/campus-care-test';
const restoreUri = base.replace(/\/[^/?]+(\?|$)/, '/campus-care-restore-test$1');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-backup-'));
before(start); after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });
const quiet = () => {};

test('backup → verify → restore into an empty database keeps documents, types and indexes; secrets never appear in the log', async () => {
  const a = await makeUser('student'); await models.Complaint.collection.insertOne({ complaintId: 'CC-BACKUP-1', userId: a.user._id, category: 'Water supply', title: 'Backup me', description: 'A complaint to prove the round trip works', location: 'Block A', priority: 'low', status: 'SUBMITTED', createdAt: new Date() });
  await mongoose.disconnect(); // the helper holds the connection; the scripts open their own
  const lines = []; const { dir: out, manifest } = await runBackup({ uri: base, baseDir: dir, keep: 14, log: m => lines.push(m) });
  assert.ok(manifest.collections.users.count >= 1 && manifest.collections.complaints.count >= 1);
  assert.ok(!manifest.collections.revokedtokens, 'short-lived collections are skipped');
  assert.ok(!lines.join('\n').includes('mongodb://'), 'the connection string is never printed');
  assert.deepEqual(verifyBackup(out).problems, []);
  await runRestore({ dir: out, uri: restoreUri, log: quiet });
  await mongoose.connect(restoreUri); const db = mongoose.connection.db;
  const user = await db.collection('users').findOne({ email: a.user.email });
  assert.equal(user._id.constructor.name, 'ObjectId'); assert.ok(user.createdAt instanceof Date, 'ObjectId and Date types survive the round trip');
  const idx = (await db.collection('users').indexes()).map(i => i.name); assert.ok(idx.includes('email_1'), `indexes restored: ${idx}`);
  await db.dropDatabase(); await mongoose.disconnect();
  await mongoose.connect(base); // let the shared teardown work
});

test('restore refuses a database that already has data, and a damaged backup', async () => {
  const { dir: out } = await runBackup({ uri: base, baseDir: dir, keep: 14, log: quiet });
  await assert.rejects(runRestore({ dir: out, uri: base, log: quiet }), /already contains data/);
  await assert.rejects(runRestore({ dir: out, uri: base, drop: true, log: quiet }), /already contains data/, '--drop alone is not enough; --yes is required too');
  const file = path.join(out, Object.values(JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'))).collections)[0].file);
  fs.appendFileSync(file, 'tampered');
  assert.ok(verifyBackup(out).problems.some(p => /checksum mismatch/.test(p)));
  await assert.rejects(runRestore({ dir: out, uri: restoreUri, log: quiet }), /not intact/);
});

test('retention keeps only the newest BACKUP_KEEP backups', async () => {
  const keepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-backup-keep-'));
  try {
    for (const d of ['campus-care-20200101-000000', 'campus-care-20200102-000000', 'campus-care-20200103-000000']) fs.mkdirSync(path.join(keepDir, d));
    await runBackup({ uri: base, baseDir: keepDir, keep: 2, log: quiet });
    const left = fs.readdirSync(keepDir).filter(d => d.startsWith('campus-care-')); assert.equal(left.length, 2); assert.ok(!left.includes('campus-care-20200101-000000'));
  } finally { fs.rmSync(keepDir, { recursive: true, force: true }); }
});
