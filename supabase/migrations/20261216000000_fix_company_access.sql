-- FIX: app_company_ids() returned an empty array (not NULL) when the login token had no company_ids,
-- so coalesce() never fell back to memberships and every signed-in user saw no rows.
-- Verified on Postgres 16 with RLS as `authenticated`: before = 0 rows, after = own company only.
create or replace function app_company_ids() returns text[] language sql stable security definer set search_path = public as $$
  select case when auth.jwt() ? 'company_ids' then array(select jsonb_array_elements_text(auth.jwt() -> 'company_ids'))
              else array(select company_id from memberships where user_id = auth.uid()) end
$$;
