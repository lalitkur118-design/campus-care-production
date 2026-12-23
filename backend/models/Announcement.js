import mongoose from 'mongoose';

export const ANNOUNCEMENT_TYPES = ['news', 'notice', 'event'];

// Public college announcements shown on the home page (News / Notice / Events tabs).
const schema = new mongoose.Schema({
  type: { type: String, enum: ANNOUNCEMENT_TYPES, required: true },
  title: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
  body: { type: String, trim: true, maxlength: 2000, default: '' },
  link: { type: String, trim: true, maxlength: 500, default: '' },
  eventDate: { type: Date, default: null },
  isPublished: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
}, { timestamps: true });
schema.index({ isPublished: 1, type: 1, createdAt: -1 });

export default mongoose.model('Announcement', schema);
