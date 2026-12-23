import { metrics } from './metrics.js';

/**
 * Tiny in-process cache for admin dashboards (overview counts, analytics, report summaries). They are the heaviest read queries,
 * only a few admins open them, and a number that is up to RESPONSE_CACHE_SECONDS (default 30) old is fine for a dashboard.
 * Keyed by the full URL, so different filters never share an entry; only successful JSON responses are stored.
 */
const store = new Map(); const MAX = 200;
export function cacheResponse(seconds = Number(process.env.RESPONSE_CACHE_SECONDS ?? 30)) {
  return (req, res, next) => {
    const ttl = seconds * 1000; if (ttl <= 0 || req.method !== 'GET') return next();
    const key = `${req.user?.role || ''}:${req.originalUrl}`; const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttl) { metrics.inc('campus_care_response_cache_total', { result: 'hit' }); res.set('X-Cache', 'HIT'); return res.json(hit.body); }
    metrics.inc('campus_care_response_cache_total', { result: 'miss' });
    const send = res.json.bind(res);
    res.json = body => { if (res.statusCode === 200) { if (store.size >= MAX) store.delete(store.keys().next().value); store.set(key, { at: Date.now(), body }); } return send(body); };
    return next();
  };
}
export const clearResponseCache = () => store.clear();
