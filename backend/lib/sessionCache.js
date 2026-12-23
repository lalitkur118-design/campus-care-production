import { metrics } from './metrics.js';

/**
 * Short-lived cache of "this token is not revoked and this user is active" so an authenticated request does not need two
 * database round trips (revocation check + user load) every time. Entries are keyed by token id and expire after
 * AUTH_CACHE_TTL_SECONDS (default 10; 0 disables the cache).
 *
 * Safety:
 *  - Anything that changes a user or revokes a token on THIS instance (model hooks in models/User.js and models/RevokedToken.js)
 *    drops the affected entries at once.
 *  - With several API instances, another instance may keep honouring a just-revoked token or just-deactivated account for at most
 *    the TTL. That bounded window is the price of the saved queries; set AUTH_CACHE_TTL_SECONDS=0 to require every check to hit the database.
 *  - Only the stored lean user (never the password hash) is cached, and every request gets its own fresh document from it.
 */
const ttlMs = () => Math.max(0, Number(process.env.AUTH_CACHE_TTL_SECONDS ?? 10)) * 1000;
const MAX_ENTRIES = Number(process.env.AUTH_CACHE_MAX_ENTRIES || 20000);
const byToken = new Map(); // jti -> { user, at }
const byUser = new Map();  // userId -> Set<jti>

export const sessionCacheEnabled = () => ttlMs() > 0;

export function getSession(jti, now = Date.now()) {
  if (!sessionCacheEnabled()) return null;
  const hit = byToken.get(jti);
  if (hit && now - hit.at < ttlMs()) { metrics.inc('campus_care_auth_cache_total', { result: 'hit' }); return hit.user; }
  if (hit) dropToken(jti);
  metrics.inc('campus_care_auth_cache_total', { result: 'miss' });
  return null;
}

export function putSession(jti, user, now = Date.now()) {
  if (!sessionCacheEnabled()) return;
  if (byToken.size >= MAX_ENTRIES) { const oldest = byToken.keys().next().value; dropToken(oldest); } // Map keeps insertion order: evict the oldest
  byToken.set(jti, { user, at: now });
  const id = String(user._id); if (!byUser.has(id)) byUser.set(id, new Set()); byUser.get(id).add(jti);
}

function dropToken(jti) {
  const hit = byToken.get(jti); if (!hit) return;
  byToken.delete(jti);
  const set = byUser.get(String(hit.user._id)); if (set) { set.delete(jti); if (!set.size) byUser.delete(String(hit.user._id)); }
}
export function invalidateToken(jti) { if (jti) dropToken(jti); }
export function invalidateUser(userId) {
  if (userId == null) return clearSessions(); // a bulk update without a known id: forget everything
  const set = byUser.get(String(userId)); if (!set) return;
  for (const jti of [...set]) dropToken(jti);
}
export function clearSessions() { byToken.clear(); byUser.clear(); }
export const sessionCacheSize = () => byToken.size;
