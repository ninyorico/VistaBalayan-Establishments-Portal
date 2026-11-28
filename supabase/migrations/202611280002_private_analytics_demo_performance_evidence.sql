-- Private, removable demonstration evidence for officer performance rankings only.
-- These rows must never be included in official reports, public analytics, or exports.

create table if not exists public.analytics_demo_visitor_reports (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  report_date date not null,
  total_guests integer not null check (total_guests >= 0),
  residence_type text not null default 'THIS_PROVINCE',
  place_of_residence text not null default 'Balayan',
  reporting_year integer not null,
  simulation_label text not null default 'SIMULATED 2026 DEMONSTRATION',
  is_simulated boolean not null default true,
  created_at timestamptz not null default now(),
  constraint analytics_demo_visitor_reports_must_be_simulated check (is_simulated = true),
  constraint analytics_demo_visitor_reports_unique_slot unique (establishment_id, report_date, simulation_label)
);

comment on table public.analytics_demo_visitor_reports is
  'Private officer-only simulated visitor evidence for performance-ranking demonstrations. Never exposed through official or public analytics.';

alter table public.analytics_demo_visitor_reports enable row level security;

drop policy if exists "Municipal officers can read analytics demo visitor reports" on public.analytics_demo_visitor_reports;
create policy "Municipal officers can read analytics demo visitor reports"
  on public.analytics_demo_visitor_reports for select to authenticated
  using (public.is_municipal_officer());

drop policy if exists "Municipal officers can manage analytics demo visitor reports" on public.analytics_demo_visitor_reports;
create policy "Municipal officers can manage analytics demo visitor reports"
  on public.analytics_demo_visitor_reports for all to authenticated
  using (public.is_municipal_officer())
  with check (public.is_municipal_officer() and is_simulated = true);

revoke all on public.analytics_demo_visitor_reports from anon, public;
grant select, insert, update, delete on public.analytics_demo_visitor_reports to authenticated;

create table if not exists public.analytics_demo_accommodation_reports (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  report_date date not null,
  total_rooms integer not null check (total_rooms >= 0),
  total_occupied_rooms integer not null check (total_occupied_rooms between 0 and total_rooms),
  total_check_ins integer not null check (total_check_ins >= 0),
  total_guest_nights integer not null check (total_guest_nights >= total_check_ins),
  reporting_year integer not null,
  simulation_label text not null default 'SIMULATED 2026 DEMONSTRATION',
  is_simulated boolean not null default true,
  created_at timestamptz not null default now(),
  constraint analytics_demo_accommodation_reports_must_be_simulated check (is_simulated = true),
  constraint analytics_demo_accommodation_reports_unique_slot unique (establishment_id, report_date, simulation_label)
);

comment on table public.analytics_demo_accommodation_reports is
  'Private officer-only simulated accommodation evidence for performance-ranking demonstrations. Never exposed through official or public analytics.';

alter table public.analytics_demo_accommodation_reports enable row level security;

drop policy if exists "Municipal officers can read analytics demo accommodation reports" on public.analytics_demo_accommodation_reports;
create policy "Municipal officers can read analytics demo accommodation reports"
  on public.analytics_demo_accommodation_reports for select to authenticated
  using (public.is_municipal_officer());

drop policy if exists "Municipal officers can manage analytics demo accommodation reports" on public.analytics_demo_accommodation_reports;
create policy "Municipal officers can manage analytics demo accommodation reports"
  on public.analytics_demo_accommodation_reports for all to authenticated
  using (public.is_municipal_officer())
  with check (public.is_municipal_officer() and is_simulated = true);

revoke all on public.analytics_demo_accommodation_reports from anon, public;
grant select, insert, update, delete on public.analytics_demo_accommodation_reports to authenticated;
