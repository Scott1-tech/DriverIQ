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
