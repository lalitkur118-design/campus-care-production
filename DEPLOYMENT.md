# Campus Care: setup, deployment and operations

Stack: React 19 + Vite + Tailwind (frontend), Node.js 22.22.2+ / Express 5 (API), MongoDB (Atlas in production) via Mongoose, Gmail SMTP (registration and password-reset codes, email notifications). Optionally Twilio sends SMS for complaint tracking (never for login or OTP).

## 1. How registration works now (no admin approval)

`Register → student email (name.branch.number@recb.ac.in, branch it/ee/ce) + roll-number + mobile-format validation → email OTP (Gmail SMTP) → account activated automatically → login`.

* The server decides everything: the role is always `student`, whatever the client sends. There is no public admin or staff registration and no setup API.
* There is no roster database. The server checks the student email format and allowed domain, the 13-digit roll-number format with college code `0735`, and the mobile number format, then requires the email OTP. This is not proof of current enrollment. The mobile number is contact data only: it is never verified and never used to sign in.
* Admins can no longer approve or reject students. Admin → Registrations is a read-only statistics/audit view.
* Unverified registration attempts are deleted after 24 hours. Activated and rejected records are kept.
* An old MongoDB `rosters` collection, if present, is not read or dropped by the application. After a verified backup you may remove it with `db.rosters.drop()`.

## 2. Local development on Windows (VS Code)

1. Install **Node.js 22.22.2 or newer compatible Node.js 22/24 release** (nodejs.org) and **VS Code**. For the database use either a free MongoDB Atlas cluster (section 3, easiest) or MongoDB Community Server on `mongodb://127.0.0.1:27017`.
2. Open the project folder in VS Code → Terminal → New Terminal (PowerShell).
3. Backend:
   ```powershell
   cd backend
   copy .env.example .env      # then edit .env in VS Code
   npm install
   npm run dev
   ```
   Minimum `.env` for local work: `MONGODB_URI`, `JWT_SECRET` (32+ chars), `ADMIN_PASSWORD`. For OTPs without a real mailbox set `DEV_LOG_OTP=true` (and leave `NODE_ENV` unset): codes are printed in the server terminal. This is ignored in production, and registration still requires Gmail SMTP unless this dev switch is on.
4. Frontend (second terminal, project root):
   ```powershell
   copy .env.example .env      # VITE_API_URL=http://localhost:5000/api
   npm install
   npm run dev                 # http://localhost:5173
   ```
5. Sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`; you must choose a new password immediately.
6. If PowerShell blocks scripts: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## 3. MongoDB Atlas

1. Create a cluster (M0 is fine for testing; use **M10+ for production** because M0 has connection and throughput limits and no backups).
2. Database Access → add a user with a strong password and `readWrite` on the `campus-care` database only.
3. Network Access → allow only your backend host's egress IPs. Avoid `0.0.0.0/0` in production.
4. Connect → Drivers → copy the `mongodb+srv://…` string into `MONGODB_URI` (URL-encode special characters in the password).
5. Indexes are created automatically on start (additive only). Check Atlas → Performance Advisor after real traffic.
6. Backups: enable **Cloud Backup** (continuous or daily snapshots, M10+). Test a restore into a scratch cluster at least once before go-live.

## 4. Gmail SMTP

1. Use a dedicated Gmail account (or Google Workspace address). Turn on 2-Step Verification.
2. Google Account → Security → App passwords → create one for "Mail". Copy the 16 characters.
3. `.env`: `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=<gmail>`, `SMTP_PASS=<app password>`, `SMTP_FROM_NAME=Campus Care`.
4. Gmail caps sending (~500/day for personal accounts, ~2,000/day for Workspace). Registration plus notifications for ~1,000 users can exceed that; consider a transactional provider later (the email service is one file: `services/emailService.js`).

**More sending capacity (up to 4 Gmail accounts):** a free Gmail account can send only about 500 mails per day, which a registration drive can exhaust. Create up to 3 extra Gmail accounts (each with 2-Step Verification and its own app password) and add `SMTP_USER_2`/`SMTP_PASS_2`, `SMTP_USER_3`/`SMTP_PASS_3`, `SMTP_USER_4`/`SMTP_PASS_4`. OTP and notification mails rotate over all accounts; an account that hits its limit or refuses login is skipped for `SMTP_ACCOUNT_COOLDOWN_MINUTES` and the next one is used. The mail then comes from that account's address, so tell students to check spam and trust all of them. SMS is not used for OTP.

**Free Twilio allowance (about 100 SMS):** set `SMS_LIMIT=90` (a little below your real balance), keep the default `SMS_EVENT_TYPES` (only urgent events use SMS) and leave `SMS_RESERVE_FOR_CRITICAL=10`. Admins get an in-app alert at 80% and 100%; usage is shown on the Notification delivery page. Twilio trial accounts can only text numbers you have verified in Twilio.

## 5. Twilio SMS (optional: complaint notifications only)

Twilio is **not** used for registration, email verification or password reset, and registration works with no Twilio variables set. It is only used to text complaint status updates to users who have a mobile number. Skip this section to run without SMS notifications. Note: new self-registered accounts keep an **unverified** mobile number, so SMS notifications can reach a number nobody has proven. Leave Twilio unconfigured if that is unacceptable for your deployment.

1. Create a Twilio account, buy an SMS-capable number (or create a Messaging Service). For Indian numbers read Twilio's India sender/DLT registration requirements: unregistered senders are commonly blocked, so allow lead time.
2. `.env`: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and either `TWILIO_FROM` (E.164) or `TWILIO_MESSAGING_SERVICE_SID`.
3. A trial account can only text verified numbers. Upgrade before opening registration to students.
4. **Delivery status.** Twilio accepting a message is recorded as `ACCEPTED`, not delivered. To get real carrier results, set `TWILIO_STATUS_CALLBACK_URL=https://<api host>/api/webhooks/twilio/status`; Twilio then posts status changes there, the signature (`X-Twilio-Signature`, computed with your auth token) is verified, and the delivery moves to `DELIVERED` or `PERMANENTLY_FAILED`. The URL must match exactly what Twilio calls. Without it, SMS stay `ACCEPTED`.
5. The server calls Twilio's REST API directly with `fetch` (no SDK). Delivery results are stored per message; a provider failure is recorded as FAILED, never as delivered, and retried with exponential back-off (max 5 attempts).

## 6. Admin initialization and recovery

* First start on an empty database with `ADMIN_PASSWORD` set creates the admin (`isFirstLogin=true`). If any admin exists nothing is created or changed. Remove `ADMIN_PASSWORD` from the environment afterwards. You can also run `npm run seed:admin`.
* An administrator (or staff) account created from Admin → Users has a temporary password: the API refuses everything except `/auth/me`, `/auth/change-password` and `/auth/logout` until it is changed.
* **Recovery** (lost admin password / locked-out admin). On the server:
  ```bash
  cd backend
  CONFIRM_ADMIN_RECOVERY=yes ADMIN_USERNAME=admin ADMIN_PASSWORD='<new temporary password>' npm run recover:admin
  ```
  It resets only an **existing admin**, unlocks and reactivates it, forces a password change and invalidates old sessions. It does nothing without `CONFIRM_ADMIN_RECOVERY=yes`. If no admin exists at all, use `npm run seed:admin`. Every recovery is written to the audit log.

## 7. Database migration (existing data)

`npm run migrate` (also runs automatically on every server start). It is idempotent, additive and **never deletes data**. It:
* translates legacy complaint statuses/categories, adds due dates and assignment states, links staff to user accounts, seeds departments only if none exist, creates indexes;
* converts registration requests from the old approval workflow:
  | Old status | What happens |
  |---|---|
  | `APPROVED` | relabelled `ACTIVATED` (account already exists) |
  | `PENDING_APPROVAL`, email OTP verified (an old SMS OTP is ignored) | eligibility re-checked (domain, roll-number format and mobile); then the account is activated, or the request is `REJECTED` with the reason |
  | `PENDING_APPROVAL`, email OTP not verified | back to `PENDING_VERIFICATION` (the student must verify again; it expires after 24 h) |
  | `REJECTED` | never activated |
  | existing active users | untouched |

### Roll-number change (old `enrollmentNumber` → `rollNumber`)

Roll numbers are **13 digits**: 2-digit year + fixed college code `0735` + 7 digits (e.g. `2307350130034`; regex `^[0-9]{2}0735[0-9]{7}$`). The old format was 15 digits, and a 15-digit number cannot be converted to a 13-digit one automatically, so the migration never guesses.

1. **Look first, change nothing:** `cd backend && npm run migrate -- --dry-run`. The report lists every user and registration request that would be moved, and every one that cannot be (`issues`: old 15-digit number, malformed value, duplicate).
2. `npm run migrate` then, per record: a valid 13-digit value moves to `rollNumber`; anything else is kept in `legacyEnrollmentNumber` (nothing is deleted, no user is removed, admin accounts are untouched); a duplicated number stays with one account and the others are parked in `legacyEnrollmentNumber` for you to resolve. Re-running is safe: the second report moves nothing.
3. Mobile numbers are kept as contact data (used for SMS tracking alerts) and are not a login identifier. The startup migration removes the old `mobileVerified` flag and `smsOtp` state. SMS delivery records are left as they are.
4. The obsolete `enrollmentNumber` indexes are dropped only once no document still has that field (otherwise records would collide on a missing value).
5. **What you must do by hand:** users listed with `legacyEnrollmentNumber` have no roll number and cannot sign in by roll number (email still works). Set each one by editing the user in Admin → Users and entering the correct 13-digit number as the **ID** (it is copied to the roll number and must be unique), after checking it against the college record.
6. **Rollback:** restore the snapshot taken below. The legacy values are preserved in `legacyEnrollmentNumber`, so the old data can be rebuilt even without one.

**Before the first run on production data: take an Atlas snapshot** (or `mongodump --uri "$MONGODB_URI" --out backup-YYYYMMDD`). **Rollback:** restore that snapshot/dump (`mongorestore --drop --uri … backup-YYYYMMDD`) and redeploy the previous code. The migration only adds fields and index entries, so older code keeps reading restored data.
If an index fails to build (for example two old users with the same mobile number), the migration logs `[migrate] index sync on …`: fix the duplicate data in Admin → Users, then run `npm run migrate` again.

## 8. Deploying

**Backend** (Render, Railway, Fly.io, a VPS with systemd/PM2, etc.): build command `npm ci`, start command `npm start` (in `backend/`). Set all variables from `backend/.env.example`; `NODE_ENV=production`, `TRUST_PROXY=1`, `FORCE_HTTPS=true`, `CLIENT_URL=https://<your frontend>`, `UPLOAD_DIR` on a **persistent disk** (back it up). Health check: `GET /api/health` → `200 {"status":"ok","db":"up"}` or `503` when the database is unreachable. The process shuts down gracefully on SIGTERM (stops workers, drains requests, flushes in-flight email/SMS, closes the DB). Logs are one JSON object per line on stdout.

**Frontend**: `.env` → `VITE_API_URL=https://<api host>/api`, then `npm ci && npm run build`, publish `dist/` on Netlify/Vercel/Cloudflare Pages/nginx. The app is a single-page app: configure a fallback so every path serves `index.html` (Netlify: `/* /index.html 200`; nginx: `try_files $uri /index.html;`). The signed-in screens are code-split.

**Token storage decision:** the JWT is kept in `localStorage` and logout revokes it on the server (token id deny-list). Cookies were deliberately not introduced because the API and SPA are on different origins here, which would need CSRF tokens, `SameSite=None` and credentialed CORS across the board. The trade-off is that an XSS bug could read the token. Mitigations in place: strict CSP via helmet, HTML escaping, 8-hour tokens, revocation on logout/password change. Revisit if you serve both from one domain.

**New scheduled behaviour:** an hourly job sends one alert per overdue complaint and one digest email per admin per day (`ADMIN_DIGEST=daily|weekly|off`). Gmail SMTP must be configured for the digest. **Installable app:** the site is a PWA; serve `/sw.js` and `/manifest.webmanifest` over HTTPS with `Cache-Control: no-cache`.

## 8a. Redis (shared rate limits and login throttling): required for 2+ instances

1. Create a Redis service (Upstash, Redis Cloud, Render/Railway Redis, ElastiCache, or your own). Use **TLS** (`rediss://`) and a password; never expose Redis publicly without both.
2. Set `REDIS_URL` (and `REDIS_PASSWORD` if it is not inside the URL). Check `GET /api/ready`: `"redis":"up","rateLimitStore":"shared"`.
3. Policies: separate limiters for login, registration, OTP send, OTP verification, password reset and general API, each keyed by IP **and** by target (account, e-mail or registration request), so one IP cannot spray many accounts and many IPs cannot hammer one account.
4. **If Redis goes down** the API keeps running and protection is **never switched off**: counters fall back to per-instance memory (`RATE_LIMIT_FAIL_MODE=local`, default). Set `RATE_LIMIT_FAIL_MODE=closed` if you prefer authentication endpoints to answer `503` until Redis returns. Redis errors are logged (rate-limited) and counted in `campus_care_ratelimit_store_errors_total`.
5. **Without Redis** production refuses to start, unless you deliberately run **one** instance and set `RATE_LIMIT_ALLOW_MEMORY=true`. With several instances and no Redis, each would enforce its own limit, so the effective limit would be multiplied by the number of instances.
6. Login throttling: after `LOGIN_ATTEMPT_LIMIT` failures for an account from one IP, that IP gets escalating **temporary** delays (`LOGIN_LOCK_DELAYS_SEC`). Another IP, or the real owner on their usual network, is not blocked by an attacker's failures (an account-wide ceiling, `LOGIN_ACCOUNT_CEILING`, only slows guessing and expires). Nothing locks an account permanently; a successful password reset clears the throttle.

## 8b. Complaint image storage (S3-compatible): required for 2+ instances

1. Create a **private** bucket (AWS S3, Cloudflare R2, DigitalOcean Spaces, Backblaze B2, MinIO). Block all public access. Create an access key limited to that bucket (`PutObject`, `GetObject`, `DeleteObject`, `ListBucket`).
2. Set `STORAGE_DRIVER=s3`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (+ `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE=true` for non-AWS). The server refuses to start if any is missing.
3. Uploads are validated by file signature (JPEG/PNG/WebP only), size-limited, and stored under a random server-generated name. Downloads: the API checks the caller's right to the complaint first, then either streams the file or issues a signed URL valid `S3_SIGNED_URL_TTL_SECONDS` (default 300 s). Objects are never public.
4. Abandoned uploads (not referenced by any complaint after `UPLOAD_ORPHAN_GRACE_HOURS`) are removed by the background cleanup. A failed upload does not create a complaint record.
5. Existing local files: `cd backend && npm run migrate:uploads-to-s3` copies them to the bucket (idempotent; originals are kept until you delete them).
6. `STORAGE_DRIVER=local` is for development, or **one** production instance with a persistent disk and `STORAGE_ALLOW_LOCAL=true`.
7. Enable bucket versioning or provider backups for complaint evidence (section 10).

## 8c. Verifying against Atlas (separate from the automated suite)

The automated tests run on a real MongoDB 8.x server, not on Atlas itself. Atlas adds network, TLS, version and index-build differences, so verify it once before go-live:

1. Create a throw-away Atlas cluster (or a free M0 project) and a database user. Allow your IP.
2. `cd backend && TEST_MONGODB_URI="mongodb+srv://USER:PASS@CLUSTER/campus-care-verify?retryWrites=true&w=majority" npm test`. This database is **dropped** on every run; never point it at production.. All tests must pass.
3. Run the migration against a **copy** of production (restore a snapshot into a scratch cluster): `npm run migrate`. Run it twice; the second report must show nothing changed.
4. Confirm indexes: in Atlas → Collections → Indexes, check unique indexes on `users` (email, username, rollNumber, sparse mobile), `registrationrequests`, `notificationdeliveries.eventKey`, `counters`. Build errors are logged at startup ("index" in the log) when legacy data holds duplicates; fix the data, then rerun `npm run migrate`.
5. Start the API against the cluster, open `/api/ready` (must say `"db":"up"`), then run section 9's checklist and a real registration.
6. Repeat `npm run loadtest` against the cluster from a separate machine; record Atlas metrics (connections, opcounters, CPU) during the run. Only then quote capacity figures.
7. Set pool size from the results: `MONGODB_MAX_POOL` (default 30 per instance) times the number of instances must stay under your Atlas tier's connection limit.
8. Failure drill: in Atlas, trigger a **test failover** (cluster → ⋯ → Test Resilience). The API should log reconnection, `/api/ready` should return 503 and then recover without a restart.

## 8d. Monitoring

* `GET /api/health` (liveness + DB), `GET /api/ready` (DB, Redis, rate-limit store, storage driver).
* `GET /api/metrics`: Prometheus text, enabled only when `METRICS_TOKEN` is set (send `Authorization: Bearer <token>`): HTTP duration/count, DB/Redis up, event-loop delay, memory, delivery queue by status, rate-limit blocks and store errors.
* Every response carries `X-Request-Id`; the same id is in the JSON log lines and in the body of a 500 error, so support can find the exact log entry. Passwords, tokens, OTPs and provider secrets are redacted from logs.

## 9. Production verification checklist

1. `GET /api/health` is 200 and `db` is `up`.
2. Browser at the frontend origin can log in (no CORS error); another origin is refused.
3. Register a test student with a real institutional mailbox: the email OTP arrives, entering it activates the account, login works, a welcome email and in-app notification appear.
4. Roll numbers are checked for the institutional 13-digit format and college code `0735`; there is no roster lookup.
5. Submit a complaint as the student, assign it as admin, accept it as staff, resolve it, close it: each step creates in-app, email and SMS notifications (SMS only if Twilio is configured).
6. Admin → Email & SMS delivery shows `ACCEPTED` (or `DELIVERED` for SMS when the status callback is set), not `FAILED`.
7. `http://` requests are answered with 426 (or redirected by your host) when `FORCE_HTTPS=true`.
8. Restore test: restore the latest Atlas snapshot into a scratch cluster and start the API against it.

## 10. Backup and disaster recovery

**What must be protected:** the MongoDB database (accounts, complaints, history, notifications and audit log), the complaint images (S3 bucket or `UPLOAD_DIR`), and your secrets.

| Item | Policy | Notes |
|---|---|---|
| MongoDB Atlas | Cloud Backup on (M10+ or higher). Daily snapshots, keep at least 7 daily + 4 weekly. Enable **Continuous Cloud Backup (point-in-time restore)** if the tier allows. | Free/shared tiers have no managed backups: schedule `mongodump --uri "$MONGODB_URI" --gzip --archive=campus-care-$(date +%F).gz` from a secure machine and keep copies off-site. |
| Images | S3 bucket versioning plus lifecycle to keep deleted versions 30 days, or provider backups. For local storage: daily rsync/snapshot of `UPLOAD_DIR`. | Restore images alongside the database from the same day. |
| Secrets | Host secret manager; an offline copy of `.env` in a password manager. | Never in Git or the ZIP. |
| Redis | Not a source of truth (rate-limit counters only); no backup needed. | After loss, counters simply restart from zero. |

**Targets (suggested, adjust to your needs):** RPO ≤ 24 h with daily snapshots (minutes with point-in-time restore); RTO ≈ 1–2 h for a database restore plus redeploy. These are targets, not measured figures: **rehearse a restore and write down the real time.**

**Restore procedure**
1. Announce downtime; stop (or scale to 0) the API so nothing writes during the restore.
2. Atlas → Cluster → Backup → pick the snapshot or point in time → *Restore* into a **new** cluster (safer) or over the existing one.
3. Restore the matching image backup if images were lost.
4. Point `MONGODB_URI` at the restored cluster, start **one** instance, run `npm run migrate` (safe to repeat), check `/api/ready`.
5. Log in as admin, open a recent complaint with an image, send a test notification, then scale back up.
6. Notifications queued at the time of failure resume automatically: the delivery worker reclaims expired leases and retries with back-off (max `DELIVERY_MAX_ATTEMPTS`).
7. If admin access was lost, use section 6 (admin recovery).

**Restore drill:** at least once before launch and then each term, restore the latest snapshot into a scratch cluster, start the API against it, and sign in. Record the date and the time it took.

**Corrupt or mistaken data:** soft-deleted users, staff and complaints can be re-activated by an admin; the audit log shows who changed what. Never run `mongorestore --drop` on production without a fresh snapshot first.

## 11. Testing

```bash
npm run lint && npm test            # frontend lint + Vitest
cd backend && npm run lint && npm test   # backend; needs MongoDB at TEST_MONGODB_URI (that DB is DROPPED, use a throw-away one)
```
Email and SMS are replaced by in-memory mock providers in automated tests; no real message is ever sent by the tests.
Load testing: `backend/loadtest/` (see `PRODUCTION_READINESS.md` for what has and has not been measured).

## 12. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Server exits: "JWT_SECRET must be set…" | set `JWT_SECRET` (32+ chars) |
| Server exits: TRUST_PROXY=true | use a hop count such as `1` |
| `/api/auth/register` → 503 | Gmail SMTP is not configured (by design). Twilio is never required |
| Registration OTP never arrives | check the server log for the SMTP error; Gmail needs an app password (SMTP_USER / SMTP_PASS); check spam; use "Resend Email OTP" after the 60-second cooldown |
| Student rejected after OTP | Check the student email format (name.branch.number@recb.ac.in), roll-number format, mobile validity and OTP expiry/attempt limits. |
| Everyone gets 429 | rate limit hit behind a proxy: set `TRUST_PROXY` to the real proxy count so each client has its own IP |
| `/api/health` 503 | MongoDB unreachable: check Atlas IP allow-list, credentials, `MONGODB_URI` encoding |
| CORS error in browser | `CLIENT_URL` must exactly equal the frontend origin (scheme + host + port, no trailing slash) |
| Images 401/403 | files are only available through authenticated API calls; they open for the owner, assigned staff and admins |
| Index build error in `npm run migrate` | duplicate legacy data (e.g. same mobile on two accounts); fix the data and re-run |
| `npm test` fails to connect | start MongoDB or set `TEST_MONGODB_URI` |

## 13. Operations added in the hardening pass
- **Email OTP rotation:** configure up to 4 mailboxes (`SMTP_USER_1..4`/`SMTP_PASS_1..4`, see `backend/.env.example`). Delivery is round robin with per-mailbox cooldown, circuit breaker, optional `SMTP_DAILY_LIMIT`, retry rounds and a short duplicate guard. Health: admin `GET /api/admin/email-health`, `/api/ready` (`email.status`) and Prometheus gauges at `/api/metrics`. OTPs and passwords are never logged; recipients are masked.
- **Alerts:** set `ALERT_WEBHOOK_URL` (Slack/Discord-compatible JSON) to be told when all mailboxes are down or the process crashes.
- **Backups:** `cd backend && npm run backup` (gzip NDJSON + sha256 manifest, keeps `BACKUP_KEEP`=14). Restore: `npm run restore -- --dir <backup> --target-uri <uri>` (`--verify-only` checks checksums; refuses a non-empty DB unless `--drop --yes`). Schedule the backup with cron/Task Scheduler; Atlas snapshots are still recommended.
- **Session cache:** `AUTH_CACHE_TTL_SECONDS` (default 10) caches the signed-in user; changes on one instance reach other instances within that TTL. Set 0 to disable.
- **Rate limits** are env-tunable (`API_IP_LIMIT`, `LOGIN_IP_LIMIT`, `API_USER_LIMIT`, `COMPLAINTS_PER_HOUR`, …) and sized for campus NAT. Upload concurrency: `UPLOAD_MAX_CONCURRENT`. For a single instance with local disk set `STORAGE_ALLOW_LOCAL=true`, otherwise use S3.
- **Docker/CI:** `docker-compose.yml` (mongo, redis, api, web), `.github/workflows/ci.yml`; security headers for static hosting in `vercel.json` / `public/_headers` / `nginx.conf`.
- **Load test:** see `PERFORMANCE_REPORT.md`.
