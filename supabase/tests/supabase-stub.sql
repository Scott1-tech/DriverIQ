-- Minimal stand-ins for what Supabase provides (auth, storage, roles, realtime), so migrations and RLS run on plain Postgres in tests/CI.
-- Roles belong to the whole server, and test files run at the same time: another one may create a role in between.
do $$ declare r text; begin
  foreach r in array array['anon nologin','authenticated nologin','service_role nologin bypassrls'] loop
    begin execute 'create role ' || r; exception when duplicate_object or unique_violation then null; end;
  end loop;
end $$;
create schema auth; create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
create schema storage; create table storage.buckets (id text primary key, name text, public boolean);
create publication supabase_realtime;
