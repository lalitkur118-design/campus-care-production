// Logical backup of the whole database to gzip-compressed JSON-lines files, with a checksummed manifest.
//   npm run backup                 (MONGODB_URI from .env)
// Output: $BACKUP_DIR/campus-care-YYYYMMDD-HHMMSS/{<collection>.ndjson.gz, manifest.json}   (BACKUP_DIR defaults to ./backups)
// Old backups beyond BACKUP_KEEP (default 14) are removed. Collections listed in BACKUP_EXCLUDE (default: revokedtokens,jobruns — short-lived data) are skipped.
// This is a safety net next to Atlas Cloud Backup, not a replacement for it: it is not point-in-time and it does not copy uploaded images.
// Keep the output OFF the web server's public folders and copy it off the machine (it contains personal data and password hashes).
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import mongoose from 'mongoose';

const { EJSON } = mongoose.mongo.BSON;
const stamp = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

export async function runBackup({ uri = process.env.MONGODB_URI, baseDir = process.env.BACKUP_DIR || './backups', keep = Number(process.env.BACKUP_KEEP || 14), exclude = (process.env.BACKUP_EXCLUDE || 'revokedtokens,jobruns').split(',').map(s => s.trim()).filter(Boolean), log = console.log } = {}) {
  if (!uri) throw new Error('MONGODB_URI is required');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db; let t = Date.now(); while (fs.existsSync(path.join(baseDir, `campus-care-${stamp(t)}`))) t += 1000; // two backups in the same second must not collide
  const name = `campus-care-${stamp(t)}`; const tmp = path.join(baseDir, `.${name}.partial`); const final = path.join(baseDir, name);
  fs.mkdirSync(tmp, { recursive: true, mode: 0o700 });
  try {
    const manifest = { format: 1, createdAt: new Date().toISOString(), database: db.databaseName, collections: {} };
    for (const info of await db.listCollections({}, { nameOnly: true }).toArray()) {
      if (info.name.startsWith('system.') || exclude.includes(info.name)) continue;
      const col = db.collection(info.name); const file = `${info.name}.ndjson.gz`; let count = 0;
      const lines = async function* () { for await (const doc of col.find({}, { batchSize: 1000 })) { count += 1; yield `${EJSON.stringify(doc, { relaxed: false })}\n`; } };
      const out = fs.createWriteStream(path.join(tmp, file), { mode: 0o600 });
      await pipeline(Readable.from(lines()), zlib.createGzip({ level: 6 }), out);
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(path.join(tmp, file))).digest('hex');
      manifest.collections[info.name] = { count, file, sha256, bytes: fs.statSync(path.join(tmp, file)).size, indexes: (await col.indexes()).filter(i => i.name !== '_id_') };
      log(`backed up ${info.name}: ${count} documents`);
    }
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, final); // a backup either exists completely or not at all
    const old = fs.readdirSync(baseDir).filter(d => /^campus-care-\d{8}-\d{6}$/.test(d)).sort().reverse().slice(Math.max(1, keep));
    for (const d of old) { fs.rmSync(path.join(baseDir, d), { recursive: true, force: true }); log(`removed old backup ${d}`); }
    log(`backup complete: ${final}`);
    return { dir: final, manifest };
  } catch (error) { fs.rmSync(tmp, { recursive: true, force: true }); throw error; }
  finally { await mongoose.disconnect(); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBackup().then(() => process.exit(0)).catch(error => { console.error('backup failed:', error.message); process.exit(1); });
}
