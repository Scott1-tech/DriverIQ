# Security review · 2026-12-12 · driveriq-core

## Scope
Auth & roles, row-level security, server actions, API routes (cron, webhook, admin), secrets, browser headers.

## Findings and status
| # | Finding | Severity | Status |
|---|---|---|---|
| S-1 | `/setup` reachable by anyone until the first admin exists → an attacker could create the admin account first | High | **Fixed**: requires the setup code (= `CRON_SECRET`), constant-time compare; refuses when unset |
| S-2 | Cron secret compared with `===` (timing leak), duplicated in 3 places | Low | **Fixed**: `lib/secrets.ts` `isAuthorizedCron` (timingSafeEqual), used everywhere |
| S-3 | No browser security headers | Medium | **Fixed**: HSTS, nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, CSP frame-ancestors/object-src/base-uri/form-action; `X-Powered-By` off |
| S-4 | `app_company_ids()` returned no companies (empty array vs NULL) | High (availability) | Fixed earlier (20261216 migration); now covered by `src/db/rls.test.ts` in CI |
| S-5 | Secrets pasted in chat: DataTruck token, Supabase service-role key, 2 Vercel AI Gateway keys | High | **User action**: rotate all four. Verified none are in the repo or git history |
| S-6 | Script CSP not set (Next.js inline runtime) | Low | Accepted; revisit with nonces if needed |

## Verified (no change needed)
- Every API route is guarded: cron (bearer secret), Samsara webhook (HMAC + 5-minute replay window), resume (admin).
- Every server action: Zod input → `can.*` permission → write; viewer/dispatcher limits tested in browser.
- RLS: users see only their companies; viewers can't write decisions; no cross-company writes; audit log append-only — tested on Postgres 16 (CI runs Postgres 17).
- Service-role key used only in `src/db/*` (server-only).
