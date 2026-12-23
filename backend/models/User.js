import mongoose from 'mongoose';
import { invalidateUser } from '../lib/sessionCache.js';

const otpState = { hash: { type: String, default: null }, expiresAt: { type: Date, default: null }, attempts: { type: Number, default: 0 }, lastSentAt: { type: Date, default: null } };

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  collegeId: { type: String, required: true, trim: true, unique: true, maxlength: 80 },
  rollNumber: { type: String, trim: true, maxlength: 13, unique: true, sparse: true },
  legacyEnrollmentNumber: { type: String, trim: true, maxlength: 40 }, // pre-migration value that is not a valid 13-digit roll number; kept for the admin to resolve
  department: { type: String, trim: true, maxlength: 120 },
  year: { type: String, trim: true, maxlength: 40 },
  hostel: { type: String, trim: true, maxlength: 120 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  mobile: { type: String, trim: true, maxlength: 30, unique: true, sparse: true, set: v => v || undefined },
  username: { type: String, required: true, trim: true, lowercase: true, unique: true, minlength: 3, maxlength: 40 },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'faculty', 'staff', 'admin'], default: 'student' },
  termsAcceptedAt: { type: Date, default: null },
  termsVersion: { type: String, default: '' },
  isFirstLogin: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  deletedAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  tokenVersion: { type: Number, default: 0 }, // bumped on every password change/reset: tokens carry it, so older sessions die exactly, not 'to the second'
  passwordReset: { type: otpState, select: false, default: () => ({}) },
  resetClaim: { type: String, default: null, select: false } // one-shot claim token for a password reset in progress
}, { timestamps: true });

userSchema.index({ role: 1, isActive: 1 });

// Any change to a user (role, active flag, password, token version, removal) immediately drops that user's cached sessions on this instance.
userSchema.post('save', doc => invalidateUser(doc._id));
const filterId = query => { const id = query.getFilter?.()._id; return id && (typeof id === 'string' || id._bsontype === 'ObjectId' || typeof id.toHexString === 'function') ? id : null; };
userSchema.post(['updateOne', 'findOneAndUpdate', 'findOneAndDelete', 'deleteOne'], function afterUserWrite() { invalidateUser(filterId(this)); });
userSchema.post(['updateMany', 'deleteMany'], () => invalidateUser(null));

export default mongoose.model('User', userSchema);
