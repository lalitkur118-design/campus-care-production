import mongoose from 'mongoose';

/** One row per scheduled run (e.g. `digest:daily:2026-12-18`). The unique key lets several server instances share a schedule: only the one that inserts the row does the work. */
const jobRunSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  ranAt: { type: Date, default: Date.now },
  result: { type: mongoose.Schema.Types.Mixed, default: null }
});
jobRunSchema.index({ ranAt: 1 }, { expireAfterSeconds: 90 * 86400 });

export default mongoose.model('JobRun', jobRunSchema);
