import Complaint from '../models/Complaint.js';
import Comment from '../models/Comment.js';
import Staff from '../models/Staff.js';
import User from '../models/User.js';
import { notifyUser, notifyAdmins, safeNotify } from '../services/notificationService.js';
import { saveImages } from '../lib/upload.js';
import { removeAll } from '../lib/storage.js';
import { audit } from '../lib/audit.js';
import { ANONYMOUS_NAME } from '../lib/anonymity.js';
import { accessFor } from './access.js';

const snippet = text => (text.length > 140 ? `${text.slice(0, 137)}…` : text);

async function loadAllowed(req, res) {
  const complaint = await Complaint.findById(req.params.id);
  if (!complaint) { res.status(404).json({ message: 'Complaint not found' }); return {}; }
  const access = await accessFor(req.user, complaint);
  if (!access.isAdmin && !access.isOwner && !access.isAssignedStaff) { res.status(403).json({ message: 'You do not have access to this complaint' }); return {}; }
  return { complaint, access };
}

export async function listComments(req, res) {
  const { complaint, access } = await loadAllowed(req, res); if (!complaint) return;
  const staffSide = access.isAdmin || access.isAssignedStaff;
  const comments = await Comment.find({ complaintId: complaint._id, ...(staffSide ? {} : { internal: false }) }).sort({ createdAt: 1 }).lean();
  const hide = complaint.anonymous && !access.isAdmin && !access.isOwner;
  res.json({ comments: comments.map(c => ({ ...c, authorId: hide && String(c.authorId) === String(complaint.userId) ? null : c.authorId, authorName: hide && String(c.authorId) === String(complaint.userId) ? ANONYMOUS_NAME : c.authorName })) });
}

export async function addComment(req, res) {
  const { complaint, access } = await loadAllowed(req, res); if (!complaint) return;
  const staffSide = access.isAdmin || access.isAssignedStaff;
  const flag = v => v === true || v === 'true';
  const internal = flag(req.body.internal); const infoRequest = flag(req.body.infoRequest);
  if ((internal || infoRequest) && !staffSide) return res.status(403).json({ message: 'Only staff and admins can add private notes or request information' });
  if (internal && infoRequest) return res.status(400).json({ message: 'A private note cannot be an information request' });
  if (!internal && complaint.status === 'CLOSED') return res.status(409).json({ message: 'This complaint is closed. Reopen it to continue the conversation' });

  const attachments = await saveImages(req.files);
  let comment;
  try {
    comment = await Comment.create({ complaintId: complaint._id, authorId: req.user._id, authorName: req.user.name, authorRole: req.user.role, kind: infoRequest ? 'info_request' : 'comment', internal, body: req.body.body, attachments });
  } catch (error) { await removeAll(attachments); throw error; }
  await audit(req, internal ? 'internal_note_added' : 'comment_added', 'Complaint', complaint._id, { kind: comment.kind });

  const suffix = String(comment._id);
  const text = snippet(comment.body);
  const staff = complaint.assignedTo ? await Staff.findById(complaint.assignedTo).select('userId') : null;
  const staffUser = staff?.userId ? await User.findById(staff.userId).select('email mobile isActive name') : null;
  const code = complaint.complaintId;
  if (internal) {
    // Private note: never reaches the student. Tell the other staff-side party only.
    if (req.user.role === 'admin') { if (staffUser) await safeNotify(notifyUser, staffUser, { complaint, type: 'internal_note', title: `Private note on ${code}`, message: `Admin added a private note: ${text}`, suffix, metadata: { internal: true } }); }
    else await safeNotify(notifyAdmins, complaint, { type: 'internal_note', title: `Private note on ${code}`, message: `${req.user.name} added a private note: ${text}`, suffix, metadata: { internal: true } });
  } else if (access.isOwner) {
    const message = `The student replied: ${text}`;
    if (staffUser) await safeNotify(notifyUser, staffUser, { complaint, type: 'comment', title: `New reply on ${code}`, message, suffix });
    else await safeNotify(notifyAdmins, complaint, { type: 'comment', title: `New reply on ${code}`, message, suffix });
  } else {
    const who = req.user.role === 'admin' ? 'Admin' : req.user.name;
    await safeNotify(notifyUser, complaint.userId, { complaint, type: infoRequest ? 'info_request' : 'comment', title: infoRequest ? `More information needed on ${code}` : `New message on ${code}`, message: infoRequest ? `${who} needs more information: ${text}` : `${who}: ${text}`, suffix });
    if (req.user.role === 'admin' && staffUser) await safeNotify(notifyUser, staffUser, { complaint, type: 'comment', title: `New message on ${code}`, message: `Admin: ${text}`, suffix });
    if (req.user.role === 'staff') await safeNotify(notifyAdmins, complaint, { type: 'comment', title: `New message on ${code}`, message: `${req.user.name}: ${text}`, suffix });
  }
  res.status(201).json({ comment });
}
