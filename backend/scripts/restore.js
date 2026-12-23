// Restores a backup made by scripts/backup.js.
//   node scripts/restore.js --dir backups/campus-care-20261222-030000 --verify-only        check the files only (checksums), touch nothing
//   node scripts/restore.js --dir <backup> --target-uri "mongodb+srv://…/campus-care-restore"  restore into an EMPTY database
//   node scripts/restore.js --dir <backup> --drop --yes                                     replace the contents of the MONGODB_URI database
// Safety: it refuses to write into a database that already has data unless --drop and --yes are both given, it verifies every file's
// checksum BEFORE writing anything, and it compares document counts with the manifest afterwards (non-zero exit code on any mismatch).
// Stop the API while restoring over a live database. Rehearse a restore into a scratch database before you need it for real.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import readline from 'node:readline';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;

export function verifyBackup(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); const problems = [];
  for (const [name, c] of Object.entries(manifest.collections)) {
    const file = path.join(dir, c.file);
    if (!fs.existsSync(file)) { problems.push(`${name}: file missing`); continue; }
    if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== c.sha256) problems.push(`${name}: checksum mismatch (file damaged)`);
  }
  return { manifest, problems };
}

export async function runRestore({ dir, uri = process.env.MONGODB_URI, drop = false, yes = false, verifyOnly = false, log = console.log }) {
  if (!dir) throw new Error('--dir is required');
  const { manifest, problems } = verifyBackup(dir);
  if (problems.length) throw new Error(`backup is not intact: ${problems.join('; ')}`);
  log(`backup verified: ${Object.keys(manifest.collections).length} collections, created ${manifest.createdAt}`);
  if (verifyOnly) return { verified: true, manifest };
  if (!uri) throw new Error('a target database is required (--target-uri or MONGODB_URI)');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const db = mongoose.connection.db;
    const existing = (await db.listCollections({}, { nameOnly: true }).toArray()).filter(c => !c.name.startsWith('system.'));
    let hasData = false; for (const c of existing) if (await db.collection(c.name).estimatedDocumentCount() > 0) hasData = true;
    if (hasData && !(drop && yes)) throw new Error(`database "${db.databaseName}" already contains data. Use an empty database, or pass --drop --yes to replace it.`);
    if (hasData) { log(`dropping existing data in "${db.databaseName}"`); await db.dropDatabase(); }
    for (const [name, c] of Object.entries(manifest.collections)) {
      const col = db.collection(name); let batch = []; let n = 0;
      const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, c.file)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
      for await (const line of rl) {
        if (!line) continue; batch.push(EJSON.parse(line, { relaxed: false }));
        if (batch.length >= 1000) { await col.insertMany(batch, { ordered: false }); n += batch.length; batch = []; }
      }
      if (batch.length) { await col.insertMany(batch, { ordered: false }); n += batch.length; }
      for (const idx of c.indexes) { const { key, name: indexName, v, ns, ...options } = idx; void v; void ns; await col.createIndex(key, { ...options, name: indexName }); }
      log(`restored ${name}: ${n} documents, ${c.indexes.length} indexes`);
    }
    const mismatches = [];
    for (const [name, c] of Object.entries(manifest.collections)) { const have = await db.collection(name).countDocuments(); if (have !== c.count) mismatches.push(`${name}: expected ${c.count}, found ${have}`); }
    if (mismatches.length) throw new Error(`restore finished but counts differ: ${mismatches.join('; ')}`);
    log('restore complete and verified against the manifest');
    return { verified: true, manifest };
  } finally { await mongoose.disconnect(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2); const get = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  runRestore({ dir: get('--dir'), uri: get('--target-uri') || process.env.MONGODB_URI, drop: args.includes('--drop'), yes: args.includes('--yes'), verifyOnly: args.includes('--verify-only') })
    .then(() => process.exit(0)).catch(error => { console.error('restore failed:', error.message); process.exit(1); });
}
