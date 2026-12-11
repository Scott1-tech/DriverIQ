# Architect · index
- [DISCOVERED] Layers: `src/domain` (pure: scoring, patterns, matching, CSA, monthly, backtest, access) → `src/data` (seed, dataset, model, stats, session) → `src/app` (pages, server actions, route handlers). `src/connectors` behind the `Connector` interface; `src/db/repo.ts` is the only service-role writer.
- [DISCOVERED] Two modes: demo (no Supabase env → sample data, state in a cookie) and live (Supabase → RLS-scoped reads, DB writes).
- [DISCOVERED] Model is recomputed per request from `events` (no read models yet).
Features: driveriq-core
