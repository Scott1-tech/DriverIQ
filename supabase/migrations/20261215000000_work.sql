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
