# Status
Phase: **Implementation (iterative)** · 2026-12-12
Feature: driveriq-core
Open, in priority order (proposed):
1. Migration runner (DB upgrades fail today) — DBA/DevOps
2. Design critique fixes (phone alert overflow is critical) — PM/SDE
3. ADRs for already-made decisions — Architect
4. CI (tests on every push) + security review of /setup and secrets — DevOps/Security
Blockers (external): FMCSA key, DataTruck answers/token, Samsara token, SambaSafety creds, Supabase setup by user.

## Done 2026-12-12
- Design critique fixes (phone overflow on 5 pages + alert cards, Today strip, one alert count, grouped alerts, Lucide icons, contrast) — 8d7d38f
- Clean-architecture fixes CA-001 (cycle), CA-003 (companyIssues tested), CA-004 (no shared state in domain), CA-005 (pipeline types in domain); ADR-001, ADR-002
- Migration runner (db/migrate.ts) + Settings button + daily job; tested on PG16 (fresh, baseline, broken)
- Security review (S-1..S-6) + fixes; RLS tests on real Postgres; CI workflow
Next: user rotates leaked keys; CA-006/007 optional; e2e suite.
