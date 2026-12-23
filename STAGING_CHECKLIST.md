# Staging checklist: real Gmail + Atlas + Redis, then load test

Do this on a **staging copy** (separate Atlas database, e.g. `campus-care-staging`), never on production data.
Tick each box. If a step fails, stop and fix before the next one.

## 0. Prepare
- [ ] Atlas: new database user for staging only, Network Access allows the staging server's IP (not 0.0.0.0/0 if avoidable), cluster tier is the one you will use in production (a free M0 will bottleneck the load test).
- [ ] Redis: hosted instance (Upstash/Redis Cloud/etc.), `REDIS_URL` with password/TLS (`rediss://`).
- [ ] 4 Gmail accounts: 2-Step Verification ON, one **App Password** each (not the normal password).
- [ ] Images: either S3 (`STORAGE_DRIVER=s3` + bucket vars) or one instance with `STORAGE_ALLOW_LOCAL=true`.
- [ ] Backend env (`backend/.env`): `NODE_ENV=production`, `MONGODB_URI`, `REDIS_URL`, `JWT_SECRET` (48+ random chars), `CLIENT_URL` (staging site URL), `SMTP_USER`/`SMTP_PASS` and `SMTP_USER_2..4`/`SMTP_PASS_2..4`, `METRICS_TOKEN`, `ALERT_WEBHOOK_URL`, `ADMIN_*`.
- [ ] Frontend build with `VITE_API_URL=https://<staging-api>/api` and the `VITE_CONTACT_*` values.
- [ ] `cd backend && npm ci && npm run seed:admin`, then remove `ADMIN_PASSWORD` from the environment.

## 1. Startup health
- [ ] `GET /api/ready` returns `db: up`, `redis: up`, `rateLimitStore: shared`, `passwordHashing: native`, `email.status: ok` and `email.usable: 4`.
- [ ] Admin login works; Deliveries page shows 4 "Email senders", all healthy.
- [ ] `GET /api/metrics` with `Authorization: Bearer <METRICS_TOKEN>` works; without the token it is refused.

## 2. Email rotation (real Gmail)
- [ ] Register 8 test accounts with different real inboxes (use 4 student + 4 faculty). Every OTP arrives within ~1 minute.
- [ ] Check the Deliveries page / `GET /api/admin/email-health`: the sends are spread over all 4 mailboxes (each shows a similar sent count).
- [ ] Spam folder check: if OTPs land in spam, fix `SMTP_FROM_NAME`, and mark one as "not spam".
- [ ] Failover: put a wrong App Password in `SMTP_PASS_2`, restart, register 4 more accounts. OTPs still arrive via the other 3, and mailbox 2 shows as down with a cooldown. Restore the right password afterwards.
- [ ] Duplicate guard: click "Register" twice quickly. Only one OTP mail is sent.
- [ ] OTP rules: wrong code 5 times locks the request; an expired code is refused; "Resend" before the cooldown is refused.
- [ ] Logs contain no OTP, no password and no full email address (`grep` the log for a test OTP and for a test password).

## 3. Full user flow (do it in a real phone browser too)
- [ ] Register (student) → OTP → account created → login.
- [ ] Register (faculty, college email + faculty ID) → OTP → login.
- [ ] Terms checkbox is above the button; without ticking it, registration is refused.
- [ ] Submit a complaint with an image; it shows in "My complaints"; the admin/staff sees it.
- [ ] Admin/staff changes status; the student gets the notification (bell badge, and SMS if Twilio is set).
- [ ] Logout, Back button, browser refresh, dark mode toggle, Hindi toggle.
- [ ] Forgot password → OTP → new password → login.
- [ ] Privacy, Terms, Contact pages open and show the real college details.

## 4. Backup and restore
- [ ] `cd backend && npm run backup` finishes; folder has a manifest.
- [ ] Restore into a **new empty** database: `npm run restore -- --dir <backup-folder> --target-uri <empty-db-uri>`; counts match.
- [ ] Schedule the backup (cron/Task Scheduler) and note where backups are stored off the server.

## 5. Load test (run from a separate machine, not the API server)
1. Seed a load database (never the staging data you care about): `MONGODB_URI=<load-db> LOAD_USERS=300 npm run loadtest:seed`
2. Start the API pointing at it with generous rate limits (see `PERFORMANCE_REPORT.md` for the env used) and note its process id.
3. Realistic: `LOAD_BASE=https://<api> LOAD_SECONDS=60 LOAD_LEVELS=1000 LOAD_RATE=200 LOAD_TOKENS=100 LOAD_ONLY="MIXED" npm run loadtest`
4. Peak: same with `LOAD_LEVELS=100,500,1000` and no `LOAD_RATE`.
5. Login wave: log in 300+ users within one minute and check login latency (this is the CPU-heavy part).
6. Complaint wave: 200 users each submit a complaint with a small image within 2 minutes.
- [ ] Pass criteria (set your own, suggested): 0 server errors (5xx), p99 under 2 s at the realistic level, API CPU under 70%, memory stable, Atlas CPU/connections not saturated, Redis fine, no email mailbox stuck in "down".
- [ ] If it fails: add CPU or a 2nd API instance (needs Redis + S3), re-run. Record the numbers in `PERFORMANCE_REPORT.md`.

## 6. Go-live gate
- [ ] Everything above is ticked, `npm audit --omit=dev` is clean in both folders, `ALERT_WEBHOOK_URL` fires on a test, Terms/Privacy reviewed by the college, HTTPS on, `.env` not in git.
