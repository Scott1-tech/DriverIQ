# Security · index
- [DISCOVERED] Auth: Supabase Auth (password / magic link), proxy.ts redirect; roles via memberships; RLS per company; service role only in db/repo.ts (server-only).
- [DISCOVERED] Incidents: user pasted DataTruck token, Supabase service-role key and two Vercel AI Gateway keys in chat → all must be rotated (user informed). /setup is open until the first admin exists.
- No formal threat model or security review yet.
Features: driveriq-core

## 2026-12-12
See .10x/reviews/2026-12-12-security-review.md. /setup gated by setup code; constant-time cron auth; security headers.
