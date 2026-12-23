# Campus Care: production readiness

## What has been verified (this revision)
| Check | Result |
|---|---|
| Backend integration tests (`cd backend && npm test`), real MongoDB 8.x + real Redis, mock email and SMS providers | 139 / 139 pass, 0 skipped |
| Frontend tests (Vitest + Testing Library) | 56 / 56 pass |
| ESLint (frontend and backend) | clean |
| Production build (`npx vite build`) | succeeds |
| Server boot against a fresh database (health 200, admin seeded, removed webhook route returns 404) | OK |

## What is NOT verified (needs your real services)
| Item | Status |
|---|---|
| Real Gmail SMTP delivery of OTP/notification emails | Not tested; needs your SMTP credentials (DEPLOYMENT.md section 4) |
| Real Twilio SMS delivery (tracking alerts) | Not tested; needs your Twilio account. For India, Twilio requires sender/DLT registration, so allow lead time (DEPLOYMENT.md section 5) |
| MongoDB Atlas | Tests ran on a local MongoDB 8.x, not Atlas. Run the suite once against an Atlas staging cluster (DEPLOYMENT.md 8c) |
| Hosted Redis, S3-compatible storage | Tested against a local Redis and a mock S3 path only |
| 1,000 simultaneous users | **Not demonstrated.** `backend/loadtest/` exists, but no valid load result exists for this revision. Measure on the real deployment before claiming capacity |
| Roll numbers vs college records | Only the 13-digit format and college code 0735 are checked. There is no roster, so current enrollment is not proven |
| Independent penetration test | Not done |

## Behaviour to be aware of
1. Registration needs SMTP in production (503 otherwise). Gmail caps sending volume; use a transactional provider if you expect more than a few hundred emails a day.
2. Student emails must look like `name.branch.number@recb.ac.in` (branch `it`, `ee`, `ce`). A student whose real address does not follow this pattern cannot self-register; an admin can create the account instead.
3. Mobile numbers are contact data. They are never verified and cannot be used to sign in. Older accounts that signed in by mobile must use email, roll number or username.
4. Multi-instance deployments need `REDIS_URL` (shared rate limits) and S3 storage (shared images). Production refuses to start otherwise.
5. SMS (Twilio) is optional and used only for complaint-tracking alerts. It is never used for login, registration or any OTP. With Twilio unconfigured, SMS is skipped and everything else works.
6. Mobile numbers are not verified, so an SMS alert can reach a number the student mistyped. Students can correct their number in Profile.
7. The startup migration removes the old `smsOtp` and `mobileVerified` fields; SMS delivery history is kept.
8. Overdue alerts and the admin digest run from the same hourly background job as housekeeping. Each overdue complaint alerts once (admins and the assigned staff member); the digest goes out once per day or week (`ADMIN_DIGEST`, `ADMIN_DIGEST_HOUR_UTC`) even with several instances. Neither has been run against real Gmail.
9. Anonymous complaints hide the student's name, email, roll number and user id from staff in every API response and notification. Admins can see the identity (each view is written to the audit log), and a student can submit only `ANONYMOUS_COMPLAINTS_PER_DAY` per day. A student who writes their own name in the text or a photo is not protected by the system.
10. Private notes are readable only by admins and the assigned staff member and never emailed or shown to the student.
11. Hindi/English covers navigation, status and priority names, the complaint form, conversation and merge screens and the report page. Other screens stay in English until translated (missing text falls back to English).
12. The PWA service worker caches only the app shell and static build files and never touches API calls. Serve `/sw.js` with `Cache-Control: no-cache` so updates reach phones. The home-screen icon is built from the low-resolution college logo; replace `public/icon-*.png` with a proper 512x512 logo.
13. Reports are available as CSV and through the browser's Print / Save as PDF (no server-side PDF library). Not checked on a real phone or on iOS Safari.
14. Multiple sender mailboxes (up to 4 Gmail accounts) are tested with a fake SMTP transport only; real Gmail limits and app-password logins were not tried. Mails from different accounts come from different From addresses.
15. A mobile number is now required when an admin creates a staff member (and cannot be removed later), so assignment SMS can reach them. Staff created before this change without a number get no SMS (the assign list marks them "no mobile"). SMS still needs Twilio configured.
16. SMS is rationed for the free Twilio allowance (about 100): by default only assignment, information-request, resolved, rejected and overdue events use SMS (SMS_EVENT_TYPES), SMS_LIMIT caps the total (admins are alerted at 80% and 100%), and the last SMS_RESERVE_FOR_CRITICAL messages are kept for assignments and information requests. Skipped SMS are visible in Notification delivery; email and in-app notifications are unaffected. Counts were tested with the mock provider; the real Twilio balance is not read, so keep SMS_LIMIT a little below your real balance.
17. The home page is a dark landing page: headline, Login/Register and the four report categories. No college name, logos or photos. The whole app now opens in dark mode by default; the sun/moon button switches to light and remembers the choice. Announcements appear on the home page only when at least one is published.
18. One accent colour (cyan) and the dark navy palette are used on every page: public pages, login popup, dashboards, forms and lists. The service-category icons keep their own colours. Light mode uses a darker cyan so text stays readable. Contrast was checked by eye on screenshots, not with an automated accessibility tool.

19. **Privacy Policy, Terms of Use and Contact pages** (footer links; consent line on the register form). The text describes what the app really stores and sends. Set `VITE_CONTACT_EMAIL/PHONE/ADDRESS/HOURS` before building; empty fields are hidden. **Have the college read and approve the wording** — it is not legal advice.

20. **Faculty self-registration.** Faculty register with a college-domain email (any address that is not student-style `name.branch.number`) plus a faculty ID, and activate by email OTP, exactly like students. Role is limited to student/faculty; staff and admin can never be self-registered. Limit: the app has no list of real faculty IDs/emails, so it proves control of a college mailbox, not employment. If the college wants a stricter check, keep a roster and have admins create faculty accounts instead.

## Hardening pass (Dec 2026)
Done: 4-mailbox OTP rotation with health/cooldown/dedupe, atomic OTP send claim, native bcrypt, session cache, per-user and per-action rate limits, 100 kb JSON limit, upload concurrency gate, gzip, uncaught-exception alerting, backup/restore scripts, Docker + CI, extra indexes, dependency upgrades (`npm audit --omit=dev`: 0 vulnerabilities in both packages; mongoose 9, nodemailer 11).
Still open: real 4-Gmail rotation test, Atlas/Redis-hosted/S3 verification, multi-instance and staging load test, server-side recording of Terms acceptance. See `PERFORMANCE_REPORT.md`.
