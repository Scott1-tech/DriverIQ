# DBA · index
- [DISCOVERED] Supabase Postgres (17). 6 migrations in supabase/migrations; supabase/setup.sql concatenates them (fails if re-run on an existing DB).
- [DISCOVERED] RLS on company_id via app_company_ids(); critical bug fixed in 20261216 (empty array vs NULL → users saw nothing). Verified on local PG16 with RLS as `authenticated`.
- [DISCOVERED] events partitioned by occurred_at (default partition only). 250k-row RLS read: ~17 ms via (company_id,type,occurred_at) index.
- Gap: no migration runner; /setup only bootstraps an empty DB.
Features: driveriq-core
