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
