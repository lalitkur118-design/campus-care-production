import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import User from '../models/User.js';
import RevokedToken from '../models/RevokedToken.js';
import { getSession, putSession } from '../lib/sessionCache.js';
import { userLimiter } from '../lib/limiters.js';

const perUser = userLimiter();

const FIRST_LOGIN_ALLOWED = ['/api/auth/me', '/api/auth/change-password', '/api/auth/logout'];

export async function protect(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ message: 'Authentication required' });
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!payload.jti) return res.status(401).json({ message: 'Session has ended. Please sign in again.' });
    // Revocation + user load: served from a short-lived cache when possible (see lib/sessionCache.js), otherwise two indexed lookups.
    let lean = getSession(payload.jti);
    if (!lean) {
      if (await RevokedToken.exists({ jti: payload.jti })) return res.status(401).json({ message: 'Session has ended. Please sign in again.' });
      lean = await User.findById(payload.sub).select('-password').lean();
      if (lean) putSession(payload.jti, lean);
    }
    if (!lean || String(lean._id) !== String(payload.sub) || !lean.isActive || lean.deletedAt) return res.status(401).json({ message: 'Session is no longer valid' });
    if ((payload.tv ?? 0) !== (lean.tokenVersion || 0) || (lean.passwordChangedAt && Math.floor(new Date(lean.passwordChangedAt).getTime() / 1000) > payload.iat)) return res.status(401).json({ message: 'Password changed. Please sign in again.' });
    const user = User.hydrate(lean); // a fresh document for this request, so one request can never see another's unsaved changes
    // A temporary (admin-issued) password only unlocks the endpoints needed to replace it.
    if (user.isFirstLogin && !FIRST_LOGIN_ALLOWED.some(path => req.originalUrl.split('?')[0] === path)) return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Change your temporary password before continuing.' });
    req.user = user; req.tokenId = payload.jti; req.tokenExp = payload.exp;
    return perUser(req, res, next); // per-account request budget (campus users share one public IP, so the IP budget alone cannot protect fairly)
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role, tv: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '8h', algorithm: 'HS256', jwtid: crypto.randomUUID() });
}

export const requireRole = (...roles) => (req, res, next) => (roles.includes(req.user?.role) ? next() : res.status(403).json({ message: 'You do not have access to this resource' }));
