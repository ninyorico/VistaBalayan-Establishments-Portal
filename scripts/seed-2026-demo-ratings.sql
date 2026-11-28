-- DEMO-ONLY seed for analytics_demo_ratings.
-- Review the dry-run SELECT first. Execute only in an isolated, approved demonstration
-- context. This does not create users, written reviews, or visitor/report records.
-- Remove later with:
-- delete from public.analytics_demo_ratings
-- where reporting_year = 2026 and simulation_label = 'SIMULATED 2026 DEMONSTRATION';

with eligible as (
  select
    e.id as establishment_id,
    'daytour'::text as service_category,
    row_number() over (partition by 'daytour' order by e.name, e.id) as cohort_position
  from public.establishments e
  where e.status = 'active'
    and e.reporting_mode in ('visitor', 'both')
    and exists (
      select 1 from public.visitor_reports vr
      where vr.establishment_id = e.id
        and vr.report_date >= '2026-01-01' and vr.report_date < '2027-01-01'
        and vr.status in ('pending', 'submitted', 'validated', 'approved')
    )
  union all
  select
    e.id as establishment_id,
    'overnight'::text as service_category,
    row_number() over (partition by 'overnight' order by e.name, e.id) as cohort_position
  from public.establishments e
  where e.status = 'active'
    and e.reporting_mode in ('accommodation', 'both')
    and exists (
      select 1 from public.accommodation_reports ar
      where ar.establishment_id = e.id
        and ar.report_date >= '2026-01-01' and ar.report_date < '2027-01-01'
        and ar.status in ('pending', 'submitted', 'validated', 'approved')
    )
), selected as (
  select * from eligible where cohort_position <= 3
), ratings as (
  select s.establishment_id, s.service_category, v.demo_slot, v.rating
  from selected s
  cross join lateral (values
    (1, case when s.cohort_position = 1 then 5 when s.cohort_position = 2 then 4 else 3 end),
    (2, case when s.cohort_position = 1 then 4 when s.cohort_position = 2 then 3 else 2 end),
    (3, case when s.cohort_position = 1 then 5 when s.cohort_position = 2 then 5 else 4 end),
    (4, case when s.cohort_position = 1 then 4 when s.cohort_position = 2 then 4 else 3 end),
    (5, case when s.cohort_position = 1 then 3 when s.cohort_position = 2 then 4 else 2 end)
  ) v(demo_slot, rating)
)
insert into public.analytics_demo_ratings
  (establishment_id, service_category, rating, demo_slot, reporting_year, simulation_label, is_simulated)
select establishment_id, service_category, rating, demo_slot, 2026,
       'SIMULATED 2026 DEMONSTRATION', true
from ratings
on conflict (establishment_id, service_category, reporting_year, simulation_label, demo_slot)
do update set rating = excluded.rating, is_simulated = true;
