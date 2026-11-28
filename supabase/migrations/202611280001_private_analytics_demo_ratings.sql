-- Private, removable demonstration ratings for officer analytics only.
-- This migration creates the isolated store; it intentionally does not seed rows.
-- Use scripts/seed-2026-demo-ratings.sql only in an approved non-production/demo context.

create table if not exists public.analytics_demo_ratings (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null references public.establishments(id) on delete cascade,
  service_category text not null check (service_category in ('daytour', 'overnight')),
  rating smallint not null check (rating between 1 and 5),
  demo_slot smallint not null check (demo_slot between 1 and 5),
  reporting_year integer not null,
  simulation_label text not null default 'SIMULATED 2026 DEMONSTRATION',
  is_simulated boolean not null default true,
  created_at timestamptz not null default now(),
  constraint analytics_demo_ratings_must_be_simulated check (is_simulated = true)
  ,constraint analytics_demo_ratings_unique_demo_slot unique (establishment_id, service_category, reporting_year, simulation_label, demo_slot)
);

comment on table public.analytics_demo_ratings is
  'Private officer-only simulated ratings for demonstrations. Never exposed through public rating views or official reports; removable by reporting_year and simulation_label.';

alter table public.analytics_demo_ratings enable row level security;

drop policy if exists "Municipal officers can read analytics demo ratings" on public.analytics_demo_ratings;
create policy "Municipal officers can read analytics demo ratings"
  on public.analytics_demo_ratings for select to authenticated
  using (public.is_municipal_officer());

drop policy if exists "Municipal officers can manage analytics demo ratings" on public.analytics_demo_ratings;
create policy "Municipal officers can manage analytics demo ratings"
  on public.analytics_demo_ratings for all to authenticated
  using (public.is_municipal_officer())
  with check (public.is_municipal_officer() and is_simulated = true);

revoke all on public.analytics_demo_ratings from anon;
revoke all on public.analytics_demo_ratings from public;
grant select, insert, update, delete on public.analytics_demo_ratings to authenticated;
