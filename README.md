# Campus Care

Campus complaint management: students file complaints, admins assign them to staff, staff resolve them, students give feedback.

**Stack:** React 19 + Vite + Tailwind 4 (frontend), Node 22 + Express 5 + Mongoose (API), MongoDB (Atlas in production), Gmail SMTP for email.

* Registration: student email `name.branch.number@recb.ac.in` + 13-digit roll number + mobile, verified by an **email OTP**; the account activates automatically (no admin approval). Login by email, roll number or username.
* Notifications: in-app, email and optional SMS (Twilio) for complaint tracking, with tracked and retried deliveries. SMS is never used for login or OTP.
* Public home page in the college's style: header with logos, campus photo, officials panel, and News / Notice / Events tabs. Admins manage the announcements in the app (Admin → Announcements).
* Security: JWT with revocation, throttled login, Redis-backed rate limits, private image storage, audit log.

## Commands
```bash
npm ci && npm --prefix backend ci
npm run check:all        # frontend lint+tests+build, backend lint+tests (needs MongoDB at TEST_MONGODB_URI)
npm run dev              # frontend;  cd backend && npm run dev  for the API
```

## Features added in this revision

Student–staff conversation inside a complaint (information/photo requests), private admin/staff notes, automatic overdue alerts, admin daily/weekly digest email, department/category reports (CSV and print-to-PDF), duplicate warning and admin merge, anonymous complaints, Hindi/English, installable PWA. Staff workload (active complaints per staff member) is shown in the assignment dropdown. See `PRODUCTION_READINESS.md` for limits.

## Customising the public pages

## Documents
* `LOCAL_DEVELOPMENT.md`: run it on your machine
* `DEPLOYMENT.md`: configuration, migration, deploying, backups, troubleshooting
* `SECURITY_AUDIT.md`: controls and remaining risks
* `PRODUCTION_READINESS.md`: what is verified and what still needs your real services
