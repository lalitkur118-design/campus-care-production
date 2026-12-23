import { Router } from 'express';
import { protect } from '../middleware/authMiddleware.js';
import { requireAdmin } from '../middleware/adminMiddleware.js';
import { body, query, validate, idParam } from '../lib/http.js';
import { ANNOUNCEMENT_TYPES } from '../models/Announcement.js';
import { listPublic, listAll, create, update, remove } from '../controllers/announcementController.js';

// Only http(s) links: blocks javascript: and data: URLs that would run when someone clicks the link.
const httpUrl = v => v === '' || /^https?:\/\/[^\s]+$/i.test(v);
const fields = optional => {
  const f = (name, c) => (optional ? c.optional() : c);
  return [
    f('type', body('type').isIn(ANNOUNCEMENT_TYPES).withMessage('Type must be news, notice or event')),
    f('title', body('title').isString().trim().isLength({ min: 3, max: 200 }).withMessage('Title must be 3 to 200 characters')),
    body('body').optional().isString().isLength({ max: 2000 }).withMessage('Details must be at most 2000 characters'),
    body('link').optional().isString().trim().custom(httpUrl).withMessage('Link must start with http:// or https://'),
    body('eventDate').optional({ values: 'falsy' }).isISO8601().withMessage('Invalid event date'),
    body('isPublished').optional().isBoolean()
  ];
};

const router = Router();
router.get('/', validate(query('type').optional().isIn(ANNOUNCEMENT_TYPES)), listPublic);
router.get('/admin', protect, requireAdmin, listAll);
router.post('/', protect, requireAdmin, validate(...fields(false)), create);
router.put('/:id', protect, requireAdmin, validate(idParam(), ...fields(true)), update);
router.delete('/:id', protect, requireAdmin, validate(idParam()), remove);
export default router;
