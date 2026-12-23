# Performance & load-test report

All numbers below were **measured in a development sandbox**, not on production hardware:
2 CPU cores shared by the API, the load generator (autocannon), MongoDB 8 and Redis; no Atlas network latency;
300 seeded users (bcrypt cost 12), 6000 complaints; `NODE_ENV=production`, native bcrypt, single API instance.
Scenario "MIXED session" = `/auth/me` + my complaints + unread-notification badge (the traffic a signed-in student produces).
Reproduce: `node backend/loadtest/seed.js` then `node backend/loadtest/run.js` (see env vars in the file header).

## Results (all runs: 0 errors, 0 timeouts, 0 non-2xx)

| Run | Connections | Req/s | p50 ms | p97.5 ms | p99 ms | RSS MB |
|---|---|---|---|---|---|---|
| A. Session cache ON, 200 req/s offered, 30 s | 1000 | 207 | 184 | 749 | 794 | 130→324 |
| B. Session cache OFF (old behaviour), same load | 1000 | 206 | 259 | 1189 | 1344 | 130→321 |
| A. Cache ON, max throughput, 12 s | 100 | 609 | 153 | 353 | 406 | 134→330 |
| B. Cache OFF, max throughput, 12 s | 100 | 459 | 205 | 440 | 510 | 133→340 |
| A. Cache ON, max throughput, 12 s | 500 | 511 | 938 | 1775 | 1901 | 330→375 |
| A. Cache ON, max throughput, 12 s | 1000 | 533 | 601 | 5271 | 9178 | 375→377 |

Other measurements: login throughput 8.4/s (native bcrypt) vs 3.8/s (pure JS) on 2 cores; event-loop p99 14 ms vs 3.2 s during login bursts.
Auth cache hit ratio during run A: 22455 hits / 5054 misses. Event-loop p99 at end of run A: 78 ms.

## What this does and does not show
- **Shown:** 1000 open connections generating a realistic ~200 req/s mixed session load were served with zero errors and p99 under 0.8 s on a 2-core box. The session cache lowered p99 by ~40% and raised peak throughput ~30%.
- **Not shown:** a saturating burst of 1000 connections (max throughput) degrades latency badly (p99 9 s) on this hardware; a deployment must have more CPU (2+ API instances behind a load balancer, Redis shared) and must be re-tested on the real stack.
- **Not tested:** real Atlas latency, hosted Redis, S3 uploads, multiple instances, real Gmail/Twilio delivery, heavy simultaneous complaint creation with image uploads, simultaneous login of 1000 users (login is CPU bound: roughly 8 logins/s per 2 cores).
- Therefore: this project is **not certified for 1,000 concurrent users**. It is evidence that the single-instance code path handles 1000 connections at ~200 req/s without errors in a small sandbox. Repeat the run against staging before launch.
