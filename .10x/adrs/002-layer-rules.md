# ADR-002: Layer rules inside the app

**Status:** Accepted · **Date:** 2026-12-12 · **Feature:** driveriq-core

## Context
Clean-architecture review found a `data ⇄ lib` cycle, module-level mutable state in the domain, storage depending on connectors, and urgency rules living in page files.

## Decision
- `domain/` is pure: no imports outside itself, no module-level `let`, no I/O. Shared pipeline contract types live here (`domain/pipeline-types.ts`).
- `lib/` (Supabase client, env) imports nothing from the app.
- `db/` depends only on `domain` and `lib`. `connectors/` depend only on `domain`.
- Server-wide caches (code library) live in `data/library.ts`, never in `domain/`.
- Rules that decide urgency or scores are pure, tested functions in `domain/` (e.g. `companyIssues`); pages only lay them out.

## Alternatives Considered
| Alternative | Why not |
|---|---|
| Split into packages + dependency-cruiser (prompt §11) | Worth it when a second app (worker) exists; folder rules + review are enough now |

## Consequences
Positive: core rules are testable and can't be broken by UI or infra changes. Negative: some pass-through wrappers (`data/stats.libEntry`). Follow-up: add dependency-cruiser in CI when CI exists.
