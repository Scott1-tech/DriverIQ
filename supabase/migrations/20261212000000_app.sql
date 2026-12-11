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
