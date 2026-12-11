# driveriq-core · Architect
- [DISCOVERED] Pipeline: connector.pull → saveRaw (hashed, idempotent) → normalize (throw = quarantine) → events(unmatched) → /api/jobs/match (resolveEvent) → verified → scoring/patterns at read time.
- [DISCOVERED] Jobs: Vercel crons → /api/sync/{source}, /api/jobs/match, /api/alerts/dispatch, /api/jobs/freeze-monthly (CRON_SECRET bearer). Samsara webhook → /api/webhooks/samsara (Connector.verifyWebhook).
- [DISCOVERED] Failure modes known: per-request recompute cost past ~50k events; module-level `activeLibrary` cache shared across requests; no migration runner.
- No ADRs exist yet for these decisions (gap).
