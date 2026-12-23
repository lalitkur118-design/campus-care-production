import mongoose from 'mongoose';

const fileSchema = new mongoose.Schema({
  filename: { type: String, required: true }, originalName: { type: String, default: '' }, mimeType: { type: String, required: true },
  size: { type: Number, default: 0 }, storage: { type: String, enum: ['local', 's3'], default: 'local' }, uploadedAt: { type: Date, default: Date.now }
}, { _id: false });

/** A message inside a complaint. `internal` comments are private notes: only admins and the assigned staff member can ever read them. */
const commentSchema = new mongoose.Schema({
  complaintId: { type: mongoose.Schema.Types.ObjectId, ref: 'Complaint', required: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  authorName: { type: String, required: true },
  authorRole: { type: String, required: true },
  kind: { type: String, enum: ['comment', 'info_request'], default: 'comment' },
  internal: { type: Boolean, default: false },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  attachments: { type: [fileSchema], default: [] }
}, { timestamps: true });

commentSchema.index({ complaintId: 1, createdAt: 1 });
commentSchema.index({ 'attachments.filename': 1 }, { sparse: true });

export default mongoose.model('Comment', commentSchema);
