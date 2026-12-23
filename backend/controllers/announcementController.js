import Announcement from '../models/Announcement.js';
import { audit } from '../lib/audit.js';
import { pageParams, pageMeta } from '../lib/http.js';

const FIELDS = ['type', 'title', 'body', 'link', 'eventDate', 'isPublished'];
const pick = body => Object.fromEntries(FIELDS.filter(k => body[k] !== undefined).map(k => [k, k === 'eventDate' && !body[k] ? null : body[k]]));
const publicView = a => ({ _id: a._id, type: a.type, title: a.title, body: a.body, link: a.link, eventDate: a.eventDate, createdAt: a.createdAt });

/** Public: published items only, newest first. Anonymous visitors can read this, so it exposes no author or draft data. */
export async function listPublic(req, res) {
  const filter = { isPublished: true };
  if (req.query.type) filter.type = req.query.type;
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const items = await Announcement.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
  res.set('Cache-Control', 'public, max-age=60');
  res.json({ announcements: items.map(publicView) });
}

export async function listAll(req, res) {
  const paging = pageParams(req, 25);
  const filter = req.query.type ? { type: req.query.type } : {};
  const [items, total] = await Promise.all([Announcement.find(filter).sort({ createdAt: -1 }).skip(paging.skip).limit(paging.limit).lean(), Announcement.countDocuments(filter)]);
  res.json({ announcements: items, ...pageMeta(total, paging) });
}

export async function create(req, res) {
  const announcement = await Announcement.create({ ...pick(req.body), createdBy: req.user._id });
  await audit(req, 'announcement_created', 'Announcement', announcement._id, { type: announcement.type, title: announcement.title });
  res.status(201).json({ announcement });
}

export async function update(req, res) {
  const announcement = await Announcement.findByIdAndUpdate(req.params.id, { $set: pick(req.body) }, { new: true, runValidators: true });
  if (!announcement) return res.status(404).json({ message: 'Announcement not found' });
  await audit(req, 'announcement_updated', 'Announcement', announcement._id, { title: announcement.title, isPublished: announcement.isPublished });
  res.json({ announcement });
}

export async function remove(req, res) {
  const announcement = await Announcement.findByIdAndDelete(req.params.id);
  if (!announcement) return res.status(404).json({ message: 'Announcement not found' });
  await audit(req, 'announcement_deleted', 'Announcement', announcement._id, { title: announcement.title });
  res.json({ message: 'Announcement deleted' });
}
