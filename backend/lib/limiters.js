import rateLimit, { MemoryStore, ipKeyGenerator } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { redisConfigured, redisClient, redisReady } from './redis.js';
import { logger } from './logger.js';
import { metrics } from './metrics.js';

/**
 * Rate limiting policy
 *  - REDIS_URL set      → counters live in Redis and are shared by every API instance.
 *  - REDIS_URL not set  → per-process memory. Only valid for a single instance; production refuses to start in that state unless
 *                         RATE_LIMIT_ALLOW_MEMORY=true is set deliberately (see assertRateLimitConfig).
 *  - Redis unreachable  → RATE_LIMIT_FAIL_MODE=local (default): fall back to a per-process counter, so protection is never switched
 *                         off, only weakened to per-instance. RATE_LIMIT_FAIL_MODE=closed: authentication-critical limiters answer 503.
 */
const failMode = () => (process.env.RATE_LIMIT_FAIL_MODE === 'closed' ? 'closed' : 'local');

export function assertRateLimitConfig() {
  if (process.env.NODE_ENV === 'production' && !redisConfigured() && process.env.RATE_LIMIT_ALLOW_MEMORY !== 'true') {
    throw new Error('REDIS_URL is required in production so rate limits are shared between instances. For a single-instance deployment set RATE_LIMIT_ALLOW_MEMORY=true deliberately.');
  }
}

let lastWarn = 0;
const noteStoreFailure = (name, error) => {
  metrics.inc('campus_care_ratelimit_store_errors_total', { limiter: name });
  if (Date.now() - lastWarn > 30000) { lastWarn = Date.now(); logger.warn('rate-limit store unavailable; using per-instance fallback', { limiter: name, mode: failMode(), message: String(error?.message || error).slice(0, 160) }); }
};
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('redis timeout')), ms).unref?.())]);

/** Redis first; on any Redis error the request is counted locally instead (or refused when the limiter is critical and mode=closed). */
class ResilientStore {
  constructor({ name, critical, primary }) { this.name = name; this.critical = critical; this.primary = primary; this.local = new MemoryStore(); this.localPrefix = false; }
  init(options) {
    this.local.init(options); this.windowMs = options.windowMs;
    // A failed initial script load must not crash the process; RedisStore reloads its scripts on the next call.
    return Promise.resolve(this.primary?.init(options)).catch(error => noteStoreFailure(this.name, error));
  }
  async run(op, key) {
    if (!this.primary || !redisReady()) return this.fallback(op, key, new Error('redis not ready'));
    try { return await withTimeout(this.primary[op](key), Number(process.env.REDIS_COMMAND_TIMEOUT_MS || 300)); } catch (error) { return this.fallback(op, key, error); }
  }
  fallback(op, key, error) {
    noteStoreFailure(this.name, error);
    if (this.critical && failMode() === 'closed') throw Object.assign(new Error('Service temporarily unavailable. Please try again shortly.'), { status: 503, expose: true });
    return this.local[op](key);
  }
  increment(key) { return this.run('increment', key); }
  decrement(key) { return this.run('decrement', key); }
  resetKey(key) { return this.run('resetKey', key); }
  get(key) { return this.run('get', key); }
}

const stores = new Map(); // one store per limiter name, so routes that share a policy share its counters in memory exactly as they do in Redis
function makeStore(name, critical) {
  if (stores.has(name)) return stores.get(name);
  const store = buildStore(name, critical); stores.set(name, store); return store;
}
export function buildStore(name, critical) {
  const primary = redisConfigured()
    ? new RedisStore({ prefix: `${process.env.REDIS_KEY_PREFIX || 'cc:'}rl:${name}:`, sendCommand: (...args) => { const c = redisClient(); if (!c) return Promise.reject(new Error('redis client not created')); return c.sendCommand(args); } })
    : null;
  return new ResilientStore({ name, critical, primary });
}

const ipKey = req => ipKeyGenerator(req.ip || '');
const bodyKey = (...fields) => req => { const v = fields.map(f => String(req.body?.[f] ?? '').trim().toLowerCase().slice(0, 120)).find(Boolean); return v ? `t:${v}` : `ip:${ipKey(req)}`; };

export function makeLimiter({ name = 'api', windowMs, limit, message, critical = true, keyGenerator = ipKey, store }) {
  return rateLimit({
    windowMs, limit, standardHeaders: true, legacyHeaders: false, keyGenerator, store: store || makeStore(name, critical),
    skip: () => process.env.RATE_LIMIT_DISABLED === 'true' && process.env.NODE_ENV !== 'production', // never honoured in production
    handler: (req, res, next, options) => {
      metrics.inc('campus_care_ratelimit_blocked_total', { limiter: name });
      logger.warn('rate limit exceeded', { limiter: name, path: req.path, ip: req.ip });
      res.status(options.statusCode).json({ message: message || 'Too many requests. Please try again later.' });
    },
    // keys use ipKeyGenerator explicitly; stores are intentionally shared per policy name (routes using the same policy share counters)
    validate: { keyGeneratorIpFallback: false, unsharedStore: false, singleCount: false }
  });
}

const H = 60 * 60 * 1000; const M15 = 15 * 60 * 1000;
// Limits are tunable per deployment. Campus users share one public IP (NAT), so the per-IP numbers are deliberately generous flood guards;
// fairness for signed-in people comes from the per-account limiter (userLimiter) and from the per-target limits below (one email, one roll number, one account).
const envInt = (name, fallback) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback; };
// Each factory returns an array: one limiter per IP and one per target (account / email / request), so neither a single IP
// nor a distributed attack on one target can run unchecked. Express flattens arrays in route definitions.
export const loginLimiter = () => [makeLimiter({ name: 'login_ip', windowMs: M15, limit: envInt('LOGIN_IP_LIMIT', 600), message: 'Too many login attempts from this network. Try again later.' })];
export const registerLimiter = () => [
  makeLimiter({ name: 'register_ip', windowMs: H, limit: envInt('REGISTER_IP_LIMIT', 300), message: 'Too many registration attempts. Try again later.' }),
  makeLimiter({ name: 'register_target', windowMs: H, limit: 6, keyGenerator: bodyKey('email', 'rollNumber', 'facultyId'), message: 'Too many registration attempts for this account. Try again later.' })
];
export const otpVerifyLimiter = () => [
  makeLimiter({ name: 'otp_verify_ip', windowMs: M15, limit: envInt('OTP_VERIFY_IP_LIMIT', 600), message: 'Too many verification attempts. Try again later.' }),
  makeLimiter({ name: 'otp_verify_target', windowMs: M15, limit: 20, keyGenerator: bodyKey('requestId'), message: 'Too many verification attempts for this registration. Request a new code later.' })
];
export const otpSendLimiter = () => [
  makeLimiter({ name: 'otp_send_ip', windowMs: H, limit: envInt('OTP_SEND_IP_LIMIT', 300), message: 'Too many code requests. Try again later.' }),
  makeLimiter({ name: 'otp_send_target', windowMs: H, limit: 8, keyGenerator: bodyKey('requestId'), message: 'Too many code requests for this registration. Try again later.' })
];
export const resetLimiter = () => [
  makeLimiter({ name: 'reset_ip', windowMs: H, limit: envInt('RESET_IP_LIMIT', 200), message: 'Too many password reset requests. Try again later.' }),
  makeLimiter({ name: 'reset_target', windowMs: H, limit: 8, keyGenerator: bodyKey('identifier'), message: 'Too many password reset requests for this account. Try again later.' })
];
// Whole-API flood guard per IP (applies before sign-in, so it must be high enough for a campus behind one address).
export const apiLimiter = () => makeLimiter({ name: 'api', windowMs: M15, limit: envInt('API_IP_LIMIT', 60000), critical: false });
// Per signed-in account, applied by the auth middleware: each person gets their own budget regardless of the shared IP.
const userKey = req => `u:${req.user?._id || ipKey(req)}`;
export const userLimiter = () => makeLimiter({ name: 'api_user', windowMs: M15, limit: envInt('API_USER_LIMIT', 900), critical: false, keyGenerator: userKey, message: 'You are sending requests too quickly. Please slow down and try again shortly.' });
// Creating content costs more than reading: per account.
export const complaintCreateLimiter = () => makeLimiter({ name: 'complaint_create', windowMs: H, limit: envInt('COMPLAINTS_PER_HOUR', 10), critical: false, keyGenerator: userKey, message: 'You have submitted several complaints in the last hour. Please wait before filing another, or add details to an existing one.' });
export const commentCreateLimiter = () => makeLimiter({ name: 'comment_create', windowMs: H, limit: envInt('COMMENTS_PER_HOUR', 60), critical: false, keyGenerator: userKey, message: 'You are posting messages too quickly. Please try again later.' });
