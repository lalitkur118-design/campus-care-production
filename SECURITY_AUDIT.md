# Campus Care: security audit report

Scope: the whole repository (API, models, middleware, frontend). Method: source review plus automated tests that exercise each control through real HTTP calls against an isolated database. "Verified" below means an automated test in `backend/tests/` or `src/__tests__/` covers it and passed. Nothing here was tested against real email/SMS providers or MongoDB Atlas (see limits at the end).

## Findings and status

| # | Area | Finding (original state) | Status | Evidence |
|---|---|---|---|---|
| 1 | Registration | Admin approval step; pending-approval screen/notifications | **Removed**; automatic activation after student email/roll-number format checks + the email OTP (the only OTP channel) | `auth.test.js` (full flow, "approval workflow is gone"), `lifecycle.test.js` (migration) |
| 2 | Privilege escalation | Role could be influenced by request body | Role fixed to `student` server-side; client `role/isActive/status/userId` ignored | `auth.test.js` "self-registration can only ever create a student", "student cannot change their own role" |
| 3 | OTP storage | HMAC/plain hash | **bcrypt** (cost 10, configurable), scope-bound (`purpose:otp`) | `auth.test.js` (hash starts `$2`) |
| 4 | OTP brute force | Attempts counted after compare (race) | Attempt **spent atomically before comparing**; cap 5 holds under 25 parallel guesses | `auth.test.js` brute-force test (exactly 5 spent) |
| 5 | OTP replay / race | n/a | Code consumed with a conditional update; concurrent verifications activate exactly once; replay after activation → 409 | `auth.test.js` race test, replay assertion |
| 6 | Password reset | Same race class | Atomic attempt spend + single-use consume; concurrent reset: exactly one wins; sessions invalidated by `passwordChangedAt`; no account enumeration | `auth.test.js` |
| 7 | Sessions | No logout/revocation | JWT has `jti`; logout writes a deny-list entry (TTL index); expired/forged/`alg:none` tokens rejected | `auth.test.js` logout test |
| 8 | Default admin password | Printed to the console on seed | No password logging; admin only from env, never overwritten, forced change | code review, `seed` path |
| 9 | First login | Enforced only in the browser | **Now enforced by the API** (`PASSWORD_CHANGE_REQUIRED`) | `lifecycle.test.js` |
| 10 | NoSQL injection | Operators accepted in query/body | Blocking middleware + validators | `security.test.js` |
| 11 | IDOR | Staff could touch any complaint | Ownership/assignment checks in every complaint controller; files served only to owner/assigned staff/admin | `complaints.test.js`, `security.test.js` |
| 12 | File upload | Extension trust | Magic-byte sniffing, size/count limits, random stored names, authenticated download only | `complaints.test.js` upload test |
| 13 | Rate limiting | Login only | Auth, registration, OTP, resend and API-wide limits. `RATE_LIMIT_DISABLED` is now **ignored in production** | `security.test.js`; limiter code |
| 14 | TRUST_PROXY | Fixed `1`/unvalidated | Parsed strictly: hop count / named values / IP list; `true` refused | `lifecycle.test.js` |
| 15 | HTTPS | None | Optional `FORCE_HTTPS=true` → 426 for plain HTTP (health exempt); HSTS via helmet | code review (not integration-tested behind a real proxy) |
| 16 | CORS | n/a | Explicit allow-list from `CLIENT_URL`; unknown origins refused | `security.test.js` |
| 17 | Secrets in responses | n/a | No password, hashes, OTP, token internals in any response; audit log stores no secrets | `security.test.js` "secrets never leak" |
| 18 | Dev OTP logging | n/a | Only with `DEV_LOG_OTP=true` and `NODE_ENV≠production`; never in API responses | `lifecycle.test.js` |
| 19 | Data loss | Hard deletes | Soft deletes; migrations additive and idempotent; stale-registration cleanup touches only unverified requests >24 h | `security.test.js`, `lifecycle.test.js` |
| 20 | Duplicate mobile | n/a | Sparse unique index + application check (register, profile) | `auth.test.js` |

## Remaining risks (honest list)

1. **Token in `localStorage`**: an XSS flaw could steal a session. Mitigations: strict CSP, escaping, 8 h lifetime, server-side revocation. Moving to HttpOnly cookies was evaluated and not done (cross-origin SPA/API would require CSRF tokens + `SameSite=None`); revisit if both are served from one domain.
2. **Enrollment verification limitation.** There is no roster. A valid student email address, roll-number format and email OTP prove control of the mailbox and the format of the details, not current student enrollment.
3. **Unverified externally**: real Gmail delivery, real Twilio delivery (including Indian DLT rules), MongoDB Atlas behaviour (transactions are not used; atomic single-document updates are), TLS/proxy behaviour. All delivery code paths were tested with mock email and SMS providers only.
4. **SMS (Twilio)** is optional and used only for complaint-tracking notifications, never for login, registration or any OTP (tested). It is called through the REST API with `fetch` (no SDK). "Accepted" is not "delivered": real delivery is recorded only when `TWILIO_STATUS_CALLBACK_URL` is set; the callback `POST /api/webhooks/twilio/status` verifies Twilio's signature (tested with generated signatures, **not** with real Twilio traffic). Mobile numbers are not verified, so an SMS can reach a number nobody has proven.
5. **Rate limiting needs Redis for 2+ instances.** Limits are shared through Redis when `REDIS_URL` is set (tested against a real Redis server, including outage and recovery). If Redis is down, counting falls back to per-instance memory (never off), or answers 503 with `RATE_LIMIT_FAIL_MODE=closed`. During an outage, a multi-instance deployment therefore enforces N× the limit. Production refuses to start without Redis unless `RATE_LIMIT_ALLOW_MEMORY=true`.
6. **Delivery claims** use a per-claim lease token and conditional updates; the cross-process claim test runs on real MongoDB. Re-run the suite on your Atlas cluster (DEPLOYMENT.md 8c).
7. **Dependency audit**: `npm audit` was not part of the pass criteria; run it before release (the load-test tool `autocannon` is a dev dependency and is not needed in production: `npm ci --omit=dev`).
8. **No penetration test** by an independent party was performed.
9. Email addresses and phone numbers are stored in clear text (needed for delivery). Database-level encryption/Atlas encryption at rest is a deployment setting.

## Update: complaint conversation, anonymity, merge

- Comments: only the submitter, the assigned staff member and admins can read or write; private notes (`internal`) and their attachments are refused to the student at the API (tested, including file download and notification emails).
- Anonymous complaints: the submitter is replaced by "Anonymous student" for staff in complaint detail, lists, timeline, comments and notifications. Admins keep access for accountability and every such view is audit-logged (`anonymous_identity_viewed`). Duplicate suggestions never include anonymous complaints. Per-day limit by `ANONYMOUS_COMPLAINTS_PER_DAY`. Image content and free text are not scanned for identifying details.
- Merge: admin only; target must be open and not itself a duplicate; the merged reporter becomes a follower of the main complaint, which gives them status notifications only, not access.

## Test method limits

All integration tests run against a real MongoDB 8.x server and a real Redis server, with mock email and SMS providers. They were not run against Atlas, a hosted Redis, S3 or Gmail: run the backend suite once on your Atlas staging cluster (`TEST_MONGODB_URI`) before go-live.

## Update: hardening round 2

| Area | Before | Now | Evidence |
|---|---|---|---|
| Shared rate limiting | In-memory only | Redis store, separate policies for login, registration, OTP send, OTP verify, reset, API; per-IP and per-target keys; fail-safe on Redis outage | `rate-limit-redis.test.js` (real Redis) |
| Account lockout DoS | Attacker could lock a victim's account | Escalating temporary delays keyed by account+IP; account-wide ceiling only slows, always expires; no permanent lock from unauthenticated requests; generic errors; audit of suspicious activity | `login-throttle.test.js` |
| Delivery reliability | Single-process retry | Atomic claim with lease token, lease expiry, crash recovery, jittered exponential backoff, max attempts, states QUEUED/PROCESSING/ACCEPTED/DELIVERED/FAILED/PERMANENTLY_FAILED/SKIPPED | `delivery-reliability.test.js` |
| SMS delivery status | n/a | Signed Twilio status webhook moves ACCEPTED → DELIVERED / PERMANENTLY_FAILED; forged callbacks rejected | `delivery-reliability.test.js` |
| Image storage | Local disk | `STORAGE_DRIVER=s3` (private bucket, signature-checked uploads, random names, signed URLs only after authorization, orphan cleanup); local only for development or one instance | `storage.test.js` |
| Registration eligibility | Roster-based checking removed | Student email format + roll-number format + email OTP required | `auth.test.js` |
| Activation / reset claims | Conditional update only | Unique claim token re-read after the claim, so two racing workers cannot both proceed | `auth.test.js` |
| Observability | Basic | Request IDs, redaction of secrets/OTPs, `/api/ready`, token-protected `/api/metrics` | `observability.test.js` |

**Session invalidation fix:** the previous check compared whole seconds, so a token issued in the same second as a password change or reset stayed valid. Tokens now carry `tv` (a per-user token version bumped on password change, reset, admin reset and admin recovery) and are rejected on mismatch. Covered by `roll-login.test.js`.
