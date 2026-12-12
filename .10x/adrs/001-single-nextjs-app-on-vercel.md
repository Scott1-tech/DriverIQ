# ADR-001: One Next.js app on Vercel + Supabase (instead of monorepo on Render)

**Status:** Accepted · **Date:** 2026-12-12 · **Feature:** driveriq-core · **Author:** 10x-Team (Architect + Staff Engineer)

## Context
Build prompt §11 specifies a pnpm/Turborepo monorepo (web + worker) on Render with pg-boss. The user asked for the app to run on Vercel and to build it in their GitHub repo. Scale: 5 companies, ~150 drivers, ~3k events/year.

## Decision
A single Next.js App Router app deployed on Vercel. Supabase for auth, Postgres (RLS) and storage. Background work = Vercel cron → route handlers (`/api/sync/*`, `/api/jobs/*`, `/api/alerts/dispatch`), protected by `CRON_SECRET`. Layer rules are enforced by folder (see ADR-002) instead of packages.

## Alternatives Considered
| Alternative | Pros | Cons | Why not |
|---|---|---|---|
| Monorepo on Render + pg-boss worker (prompt §11) | Durable job queue, long-running worker | Two deploy targets, more setup | User chose Vercel; scale doesn't need a worker |
| Vercel + Vercel Queues/Workflows | Durable retries | New beta products, more moving parts | Cron + idempotent upserts + dead-letter after 5 failures is enough at this volume |

## Consequences
- Positive: one deploy, preview URLs, nothing to operate.
- Negative: crons are daily on Hobby (Pro needed for 10–15 min); per-request recompute of scores (fine < ~50k events).
- Risks: function time limits on large backfills → syncs are cursor-based and resumable.
