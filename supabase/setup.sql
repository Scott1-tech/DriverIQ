-- DriverIQ one-step setup (generated from supabase/migrations). Replace YOUR@EMAIL.com at the bottom.
-- ===== supabase/migrations/20261211000000_init.sql =====
-- DriverIQ initial schema. Every business row carries company_id; RLS limits users to their companies.
create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

-- ── Fleet ────────────────────────────────────────────────
create table companies (
  id text primary key,                         -- PTG, OSY, CFT, RMR, G1
  legal_name text not null, mc text not null, dot text not null unique
);
insert into companies values
  ('PTG','PREMIER TRUCKING GROUP INC','1285564','3688109'),
  ('OSY','OSY GROUP INC','1413928','3866068'),
  ('CFT','CARGO FREIGHT TRUCKING INC','1106162','3421532'),
  ('RMR','RMR TRANSPORTATION LLC','1215872','3590337'),
  ('G1','GRAND ONE LLC','132153','3186961');

create table drivers (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references companies,
  full_name text not null,
  cdl_encrypted bytea,                          -- pgp_sym_encrypt(cdl, key) ; never stored plain
  cdl_state char(2),
  cdl_hash text,                                -- sha256(cdl||state) for exact matching
  hire_date date, cdl_expires date, med_expires date,
  source_ids jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index drivers_name_trgm on drivers using gin (full_name gin_trgm_ops);
create unique index drivers_cdl on drivers (cdl_hash) where cdl_hash is not null;

create table employments (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references drivers, company_id text not null references companies,
  started date not null, ended date
);
create table units (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references companies,
  number text not null, vin text, plate text, unique (company_id, number)
);
create table driver_unit_assignments (
  id uuid primary key default gen_random_uuid(), company_id text not null references companies,
  driver_id uuid not null references drivers, unit_id uuid not null references units,
  starts_at timestamptz not null, ends_at timestamptz, hos_logged_in boolean not null default false
);

-- ── Access ───────────────────────────────────────────────
create table memberships (
  user_id uuid not null references auth.users on delete cascade,
  company_id text not null references companies,
  role text not null check (role in ('admin','safety_manager','dispatcher','viewer')),
  primary key (user_id, company_id)
);
-- Companies the current user may see. Uses the access-token hook claim when present, else memberships.
create or replace function app_company_ids() returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(
    (select array(select jsonb_array_elements_text(auth.jwt() -> 'company_ids'))),
    array(select company_id from memberships where user_id = auth.uid())
  )
$$;
create or replace function app_role(c text) returns text language sql stable security definer set search_path = public as $$
  select role from memberships where user_id = auth.uid() and company_id = c
$$;

-- ── Integrations ─────────────────────────────────────────
create table connections (
  source text not null, company_id text not null references companies,
  cursor text, last_success_at timestamptz, last_error text,
  primary key (source, company_id)
);
create table sync_runs (
  id bigserial primary key, source text not null, company_id text not null references companies,
  started_at timestamptz not null default now(), finished_at timestamptz,
  raw_count int default 0, event_count int default 0, quarantined int default 0, error text
);
create table raw_records (
  source text not null, external_id text not null, content_hash text not null,
  company_id text not null references companies,
  payload jsonb not null, fetched_at timestamptz not null default now(),
  quarantined boolean not null default false, quarantine_reason text,
  primary key (source, external_id, content_hash, fetched_at)
) partition by range (fetched_at);
create table raw_records_default partition of raw_records default;

-- ── Events ───────────────────────────────────────────────
create table events (
  id uuid not null default gen_random_uuid(),
  company_id text not null references companies,
  type text not null, code text, source text not null, external_ref text not null,
  dedupe_key text not null,                    -- source + external id + content hash
  proof_url text, occurred_at timestamptz not null, state char(2),
  driver_id uuid, unit_id uuid, match_method text, match_confidence numeric(3,2),
  status text not null check (status in ('unmatched','needs_review','verified','voided')),
  counts_against text check (counts_against in ('driver','unit','none')),
  attributes jsonb not null default '{}',
  primary key (id, occurred_at),
  unique (dedupe_key, occurred_at)
) partition by range (occurred_at);
create table events_default partition of events default;
create index on events (company_id, type, occurred_at);
create index on events (type, code, state, occurred_at);
create index on events (unit_id, code, occurred_at);
create index on events (driver_id, occurred_at);

create table match_candidates (
  id bigserial primary key, company_id text not null references companies,
  event_id uuid not null, driver_id uuid not null references drivers,
  method text not null, confidence numeric(3,2) not null, decided_by uuid, decided_at timestamptz
);

-- ── Decisions ────────────────────────────────────────────
create table fault_decisions (id bigserial primary key, company_id text not null references companies, event_id uuid not null, fault text not null check (fault in ('preventable','non_preventable','pending')), decided_by uuid not null, decided_at timestamptz not null default now(), note text);
create table late_causes (id bigserial primary key, company_id text not null references companies, event_id uuid not null, cause text not null check (cause in ('driver','shipper_receiver','breakdown','weather','dispatch')), decided_by uuid not null, decided_at timestamptz not null default now());
create table disputes (id bigserial primary key, company_id text not null references companies, event_id uuid not null, kind text not null check (kind in ('dataqs','internal')), case_number text, status text not null check (status in ('open','won','lost')), opened_at timestamptz not null default now(), closed_at timestamptz);

-- ── Scoring ──────────────────────────────────────────────
create table rule_versions (version int primary key, ruleset jsonb not null, created_by uuid, created_at timestamptz not null default now());
create table score_ledger (id bigserial primary key, company_id text not null references companies, driver_id uuid not null, event_id uuid, rule_id text not null, rule_version int not null references rule_versions, category text not null, points int not null, counted boolean not null, reason text not null, occurred_at timestamptz not null);
create table driver_scores_daily (company_id text not null references companies, driver_id uuid not null, day date not null, rule_version int not null, total int, categories jsonb not null, primary key (driver_id, day));

-- ── Patterns & alerts ────────────────────────────────────
create table pattern_findings (fingerprint text primary key, company_id text not null references companies, kind text not null, keys jsonb not null, rule_version int not null, state text not null, count int not null, peak int not null, last_alert_count int not null, opened_at timestamptz not null, closed_at timestamptz, not_useful boolean default false);
create table finding_events (fingerprint text not null references pattern_findings on delete cascade, event_id uuid not null, external_ref text not null, primary key (fingerprint, event_id));
create table alerts (id text primary key, company_id text not null references companies, kind text not null, urgency text not null, title text not null, payload jsonb not null, created_at timestamptz not null default now(), done_by uuid, done_at timestamptz);

-- ── Work ─────────────────────────────────────────────────
create table coaching_notes (id bigserial primary key, company_id text not null references companies, driver_id uuid not null references drivers, topic text not null, signed boolean not null default false, attachment_path text, created_by uuid not null, created_at timestamptz not null default now());

-- ── Audit (append-only) ──────────────────────────────────
create table audit_log (id bigserial primary key, at timestamptz not null default now(), actor uuid, company_id text, table_name text not null, op text not null, row_data jsonb);
create or replace function audit_trigger() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (actor, company_id, table_name, op, row_data)
  values (auth.uid(), coalesce((to_jsonb(new)->>'company_id'), (to_jsonb(old)->>'company_id')), tg_table_name, tg_op, to_jsonb(coalesce(new, old)));
  return coalesce(new, old);
end $$;
create or replace function audit_no_change() returns trigger language plpgsql as $$ begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_immutable before update or delete on audit_log for each row execute function audit_no_change();
do $$ declare t text; begin
  foreach t in array array['fault_decisions','late_causes','disputes','rule_versions','memberships','coaching_notes','alerts'] loop
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit_trigger()', t, t);
  end loop;
end $$;

-- ── Row-level security ───────────────────────────────────
do $$ declare t text; begin
  foreach t in array array['drivers','employments','units','driver_unit_assignments','connections','sync_runs','raw_records','events','match_candidates',
    'fault_decisions','late_causes','disputes','score_ledger','driver_scores_daily','pattern_findings','alerts','coaching_notes'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I_read on %I for select using (company_id = any (app_company_ids()))', t, t);
  end loop;
end $$;
-- Writes by people (connectors use the service role, which bypasses RLS)
create policy fault_write on fault_decisions for insert with check (app_role(company_id) in ('admin','safety_manager'));
create policy late_write on late_causes for insert with check (app_role(company_id) in ('admin','safety_manager','dispatcher'));
create policy dispute_write on disputes for all using (app_role(company_id) in ('admin','safety_manager')) with check (app_role(company_id) in ('admin','safety_manager'));
create policy coaching_write on coaching_notes for insert with check (app_role(company_id) in ('admin','safety_manager'));
create policy alerts_done on alerts for update using (app_role(company_id) in ('admin','safety_manager','dispatcher'));
alter table companies enable row level security;
create policy companies_read on companies for select using (id = any (app_company_ids()));
alter table memberships enable row level security;
create policy memberships_self on memberships for select using (user_id = auth.uid());
alter table rule_versions enable row level security;
create policy rules_read on rule_versions for select using (auth.uid() is not null);
create policy rules_admin on rule_versions for insert with check (exists (select 1 from memberships where user_id = auth.uid() and role = 'admin'));
alter table audit_log enable row level security;
create policy audit_read on audit_log for select using (company_id is null or company_id = any (app_company_ids()));
alter table finding_events enable row level security;
create policy finding_events_read on finding_events for select using (exists (select 1 from pattern_findings f where f.fingerprint = finding_events.fingerprint and f.company_id = any (app_company_ids())));

-- ===== supabase/migrations/20261212000000_app.sql =====
-- Fields the screens need, work orders, notifications.
alter table drivers add column if not exists current_unit_id uuid references units,
  add column if not exists loads_12m int not null default 0, add column if not exists miles_12m int not null default 0,
  add column if not exists home_days int not null default 0, add column if not exists phone text, add column if not exists next_review date;

create table work_orders (id text primary key, company_id text not null references companies, unit_id uuid not null references units,
  title text not null, opened_at date not null, closed_at date);
alter table work_orders enable row level security;
create policy work_orders_read on work_orders for select using (company_id = any (app_company_ids()));

create table notification_prefs (
  user_id uuid not null references auth.users on delete cascade, company_id text not null references companies,
  urgency text not null check (urgency in ('act_now','this_week','digest')),
  in_app boolean not null default true, email boolean not null default false, sms boolean not null default false, push boolean not null default true,
  email_to text, phone_to text, timezone text not null default 'America/Chicago', is_manager boolean not null default false,
  primary key (user_id, company_id, urgency));
alter table notification_prefs enable row level security;
create policy prefs_self on notification_prefs for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table alert_deliveries (id bigserial primary key, alert_id text not null references alerts on delete cascade, company_id text not null references companies,
  channel text not null, recipient text not null, kind text not null default 'first', status text not null, provider_id text, error text, sent_at timestamptz not null default now(),
  unique (alert_id, channel, recipient, kind));
alter table alert_deliveries enable row level security;
create policy deliveries_read on alert_deliveries for select using (company_id = any (app_company_ids()));

-- ===== supabase/migrations/20261213000000_inapp.sql =====
-- Notifications are in-app only.
alter table alerts add column if not exists escalated_at timestamptz;
alter table notification_prefs drop column if exists email, drop column if exists sms, drop column if exists push,
  drop column if exists email_to, drop column if exists phone_to;
-- Live in-app updates
alter publication supabase_realtime add table alerts;
-- Documents (files in Storage bucket "documents")
create table documents (
  id uuid primary key default gen_random_uuid(), company_id text not null references companies,
  driver_id uuid references drivers, unit_id uuid references units,
  kind text not null check (kind in ('cdl','medical_card','mvr','inspection_report','coaching_form','other')),
  storage_path text not null, file_name text not null, expires_on date,
  report_number text, report_date date, cdl text, violation_codes text[],
  uploaded_by uuid not null, uploaded_at timestamptz not null default now()
);
alter table documents enable row level security;
create policy documents_read on documents for select using (company_id = any (app_company_ids()));
create policy documents_write on documents for insert with check (app_role(company_id) in ('admin','safety_manager'));
create trigger documents_audit after insert or update or delete on documents for each row execute function audit_trigger();
-- Monthly FMCSA Portal SMS results (percentiles hidden from public tools)
create table csa_snapshots (company_id text not null references companies, basic text not null, run_date date not null,
  percentile numeric, threshold numeric, measure numeric, uploaded_by uuid, primary key (company_id, basic, run_date));
alter table csa_snapshots enable row level security;
create policy csa_read on csa_snapshots for select using (company_id = any (app_company_ids()));
insert into storage.buckets (id, name, public) values ('documents', 'documents', false) on conflict do nothing;

-- ===== supabase/migrations/20261214000000_fmcsa_ref.sql =====
-- Company verification (Settings → Companies), FMCSA reference tables (section 9b).
alter table companies add column if not exists verified_name text, add column if not exists address text,
  add column if not exists allowed_to_operate boolean, add column if not exists mc_matches boolean, add column if not exists verified_at timestamptz;
create policy companies_admin_update on companies for update using (app_role(id) = 'admin');

create table code_library (version int not null, code text not null, description text not null, basic text not null, severity int not null,
  oos boolean not null, counts_on text not null check (counts_on in ('driver','truck')), meaning text, tips text[], loaded_at timestamptz not null default now(), primary key (version, code));
create table crash_type_list (version int not null, idx int not null, label text not null, primary key (version, idx));
create table inspections (company_id text not null references companies, report_number text not null, inspection_id text, insp_date date not null,
  level int, state char(2), county text, unit_vin text, unit_plate text, raw jsonb, primary key (company_id, report_number));
create table inspection_units (company_id text not null references companies, report_number text not null, unit_type text, vin text, plate text, plate_state text, make text, decal boolean);
create table citations (company_id text not null references companies, report_number text not null, code text not null, result text check (result in ('dismissed','reduced','pending','guilty','warning')), reduced_code text, decided_on date);
create table coaching_sheets (id bigserial primary key, company_id text not null references companies, driver_id uuid references drivers, code text not null,
  created_by uuid not null, created_at timestamptz not null default now(), signed_driver boolean default false, signed_manager boolean default false);
create table accident_reviews (id bigserial primary key, company_id text not null references companies, event_id uuid not null, crash_type text,
  evidence jsonb not null default '{}', decision text not null check (decision in ('preventable','non_preventable','pending')), reason text not null, decided_by uuid not null, decided_at timestamptz not null default now());
do $$ declare t text; begin
  foreach t in array array['inspections','inspection_units','citations','coaching_sheets','accident_reviews'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I_read on %I for select using (company_id = any (app_company_ids()))', t, t);
  end loop;
end $$;
create policy coaching_sheets_write on coaching_sheets for insert with check (app_role(company_id) in ('admin','safety_manager'));
create policy accident_reviews_write on accident_reviews for insert with check (app_role(company_id) in ('admin','safety_manager'));
alter table code_library enable row level security; create policy code_library_read on code_library for select using (auth.uid() is not null);
alter table crash_type_list enable row level security; create policy crash_types_read on crash_type_list for select using (auth.uid() is not null);
create trigger accident_reviews_audit after insert on accident_reviews for each row execute function audit_trigger();
create trigger coaching_sheets_audit after insert on coaching_sheets for each row execute function audit_trigger();

-- ===== supabase/migrations/20261215000000_work.sql =====
-- Tasks (from pattern actions), finding states + feedback, frozen monthly scores, editable driver-type rules.
create table if not exists tasks (id bigserial primary key, company_id text not null references companies, kind text not null, title text not null,
  finding text, driver_id uuid, unit_id uuid, status text not null default 'open' check (status in ('open','done')), created_by uuid, created_at timestamptz not null default now());
alter table tasks enable row level security;
create policy tasks_read on tasks for select using (company_id = any (app_company_ids()));
create policy tasks_write on tasks for insert with check (app_role(company_id) in ('admin','safety_manager'));
create table if not exists finding_actions (fingerprint text not null, company_id text not null references companies, state text not null check (state in ('open','acknowledged','snoozed','resolved','dismissed')),
  not_useful boolean not null default false, by_user uuid, at timestamptz not null default now(), primary key (fingerprint, at));
alter table finding_actions enable row level security;
create policy finding_actions_read on finding_actions for select using (company_id = any (app_company_ids()));
create table if not exists driver_scores_monthly (company_id text not null references companies, driver_id uuid not null, month date not null, rule_version int not null,
  total int, categories jsonb not null, frozen_at timestamptz not null default now(), primary key (driver_id, month));
alter table driver_scores_monthly enable row level security;
create policy dsm_read on driver_scores_monthly for select using (company_id = any (app_company_ids()));
create trigger tasks_audit after insert or update on tasks for each row execute function audit_trigger();

-- ===== supabase/migrations/20261216000000_fix_company_access.sql =====
-- FIX: app_company_ids() returned an empty array (not NULL) when the login token had no company_ids,
-- so coalesce() never fell back to memberships and every signed-in user saw no rows.
-- Verified on Postgres 16 with RLS as `authenticated`: before = 0 rows, after = own company only.
create or replace function app_company_ids() returns text[] language sql stable security definer set search_path = public as $$
  select case when auth.jwt() ? 'company_ids' then array(select jsonb_array_elements_text(auth.jwt() -> 'company_ids'))
              else array(select company_id from memberships where user_id = auth.uid()) end
$$;

-- ===== Owner admin =====
insert into memberships (user_id, company_id, role)
select u.id, c.id, 'admin' from auth.users u cross join companies c
where u.email = 'YOUR@EMAIL.com'
on conflict do nothing;
