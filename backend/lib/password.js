import bcryptjs from 'bcryptjs';

/**
 * Password / code hashing.
 * Uses the native `bcrypt` addon when it loads: it runs on the libuv thread pool, so hashing never blocks the event loop.
 * The pure-JavaScript `bcryptjs` (same $2b$ hash format, fully compatible with existing stored hashes) is the fallback; it runs on the
 * main thread, so a burst of logins would stall every other request. `hashingEngine` is exported so /api/ready and the logs can say which is active.
 */
let native = null;
if (process.env.BCRYPT_FORCE_JS !== 'true') {
  try { native = (await import('bcrypt')).default; } catch { native = null; }
}
const impl = native || bcryptjs;
export const hashingEngine = native ? 'native' : 'javascript';
export const hash = (value, cost) => impl.hash(value, cost);
export const compare = (value, hashed) => impl.compare(value, hashed);
export const hashSync = (value, cost) => impl.hashSync(value, cost);
export default { hash, compare, hashSync };
