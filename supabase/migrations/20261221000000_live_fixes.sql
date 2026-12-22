-- 1) Table permissions. Newer Supabase projects do not grant the API roles access to new tables, so the app could not
--    read its own data ("permission denied"). Older ones grant too much. Set exactly what is needed, explicitly:
--    signed-in users read (row-level security decides which rows); only the server (service_role) writes.
grant usage on schema public to authenticated, service_role;
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
revoke all on public.schema_migrations from anon, authenticated;

-- 2) LEAK: row-level security on a partitioned table does not protect its partitions when they are queried directly.
alter table public.events_default enable row level security;
alter table public.raw_records_default enable row level security;
revoke all on public.events_default, public.raw_records_default from anon, authenticated;

-- 3) A CDL number is never stored in full: a hash for matching + the last 4 digits for display.
alter table public.drivers add column if not exists cdl_last4 text;
-- Raw payloads may hold personal data; only the server reads them.
revoke select on public.raw_records from authenticated;

-- 4) Lookups the app does on every sync / page.
create index if not exists events_dedupe on public.events (dedupe_key);
create index if not exists raw_lookup on public.raw_records (source, external_id, content_hash);
create index if not exists assignments_unit on public.driver_unit_assignments (unit_id, starts_at);
-- All events produced by one source record share a record_key (exact match, independent of collation).
alter table public.events add column if not exists record_key text;
create index if not exists events_record on public.events (record_key);
-- Audit rows without a company (rule changes, library loads) were readable without signing in.
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select using (company_id = any (public.app_company_ids()) or (company_id is null and auth.uid() is not null));
