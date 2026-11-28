-- PRIVATE DEMONSTRATION SEED
--
-- Seeds isolated simulated ratings plus isolated current/comparison evidence used only
-- by the officer Overall Performance ranking. It does not write visitor_reports,
-- accommodation_reports, public ratings, public reviews, or official report data.
--
-- Remove all rows from this demonstration with:
-- delete from public.analytics_demo_ratings
--   where reporting_year = 2026 and simulation_label = 'SIMULATED 2026 DEMONSTRATION';
-- delete from public.analytics_demo_visitor_reports
--   where simulation_label = 'SIMULATED 2026 DEMONSTRATION';
-- delete from public.analytics_demo_accommodation_reports
--   where simulation_label = 'SIMULATED 2026 DEMONSTRATION';

begin;

-- The user supplied six unique Day Tour names. Vadz Castillo Residence was listed twice.
with targets(name, service_category) as (
  values
    ('Vadz Castillo Residence', 'daytour'::text),
    ('Aurora Resort', 'daytour'::text),
    ('Viktoria Garden Resort', 'daytour'::text),
    ('Villa Beadoy Resorts and Pavilion', 'daytour'::text),
    ('Villa Scarlet Garden Resort', 'daytour'::text),
    ('My Place Resort', 'daytour'::text),
    ('My Place Resort', 'overnight'::text),
    ('Soggiorno Lorenzana', 'overnight'::text),
    ('Valentino''s Hotel', 'overnight'::text),
    ('Palayan Inn', 'overnight'::text),
    -- Fifth accommodation candidate required to reach the requested minimum of five.
    ('Alvez Lodge', 'overnight'::text)
), resolved as (
  select e.id as establishment_id, t.service_category, e.name,
         row_number() over (partition by t.service_category order by e.name, e.id) as cohort_position
  from public.establishments e
  join targets t on t.name = e.name
  where e.status = 'active'
    and ((t.service_category = 'daytour' and e.reporting_mode in ('visitor', 'both'))
      or (t.service_category = 'overnight' and e.reporting_mode in ('accommodation', 'both')))
), ratings as (
  select r.establishment_id, r.service_category, v.demo_slot,
         case
           when r.cohort_position % 3 = 1 then v.rating_a
           when r.cohort_position % 3 = 2 then v.rating_b
           else v.rating_c
         end as rating
  from resolved r
  cross join lateral (values
    (1::smallint, 5::smallint, 4::smallint, 3::smallint),
    (2::smallint, 4::smallint, 4::smallint, 2::smallint),
    (3::smallint, 5::smallint, 5::smallint, 4::smallint),
    (4::smallint, 4::smallint, 3::smallint, 3::smallint),
    (5::smallint, 3::smallint, 4::smallint, 2::smallint)
  ) v(demo_slot, rating_a, rating_b, rating_c)
)
insert into public.analytics_demo_ratings
  (establishment_id, service_category, rating, demo_slot, reporting_year, simulation_label, is_simulated)
select establishment_id, service_category, rating, demo_slot, 2026,
       'SIMULATED 2026 DEMONSTRATION', true
from ratings
on conflict (establishment_id, service_category, reporting_year, simulation_label, demo_slot)
do update set rating = excluded.rating, is_simulated = true;

-- Seed comparable monthly Day Tour evidence for January-November 2025 and 2026.
-- The private evidence is intentionally separate from public visitor_reports.
with targets(name) as (
  values
    ('Vadz Castillo Residence'),
    ('Aurora Resort'),
    ('Viktoria Garden Resort'),
    ('Villa Beadoy Resorts and Pavilion'),
    ('Villa Scarlet Garden Resort'),
    ('My Place Resort')
), resolved as (
  select e.id, row_number() over (order by e.name, e.id)::integer as cohort_position
  from public.establishments e
  join targets t on t.name = e.name
  where e.status = 'active' and e.reporting_mode in ('visitor', 'both')
), months as (
  select generate_series(1, 11)::integer as month_number
), report_rows as (
  select r.id as establishment_id, make_date(y.reporting_year, m.month_number, 15) as report_date,
         (case when y.reporting_year = 2025 then 80 else 120 end
           + (r.cohort_position * 9) + (m.month_number * 3))::integer as total_guests,
         y.reporting_year
  from resolved r
  cross join months m
  cross join (values (2025), (2026)) y(reporting_year)
)
insert into public.analytics_demo_visitor_reports
  (establishment_id, report_date, total_guests, residence_type, place_of_residence,
   reporting_year, simulation_label, is_simulated)
select establishment_id, report_date, total_guests, 'THIS_PROVINCE', 'Balayan',
       reporting_year, 'SIMULATED 2026 DEMONSTRATION', true
from report_rows
on conflict (establishment_id, report_date, simulation_label)
do update set total_guests = excluded.total_guests,
              reporting_year = excluded.reporting_year,
              is_simulated = true;

-- Seed comparable monthly Accommodation evidence for January-November 2025 and 2026.
-- Alvez Lodge is the fifth accommodation candidate needed for the requested minimum.
with targets(name) as (
  values
    ('My Place Resort'),
    ('Soggiorno Lorenzana'),
    ('Valentino''s Hotel'),
    ('Palayan Inn'),
    ('Alvez Lodge')
), resolved as (
  select e.id,
         greatest(coalesce(e.total_rooms, 1), 1)::integer as total_rooms,
         row_number() over (order by e.name, e.id)::integer as cohort_position
  from public.establishments e
  join targets t on t.name = e.name
  where e.status = 'active' and e.reporting_mode in ('accommodation', 'both')
), months as (
  select generate_series(1, 11)::integer as month_number
), report_rows as (
  select r.id as establishment_id,
         make_date(y.reporting_year, m.month_number, 15) as report_date,
         r.total_rooms,
         least(r.total_rooms, greatest(1, (r.total_rooms / 2) + m.month_number % 3))::integer as total_occupied_rooms,
         (case when y.reporting_year = 2025 then 12 else 18 end
           + (r.cohort_position * 2) + m.month_number)::integer as total_check_ins,
         (case when y.reporting_year = 2025 then 20 else 30 end
           + (r.cohort_position * 3) + (m.month_number * 2))::integer as total_guest_nights,
         y.reporting_year
  from resolved r
  cross join months m
  cross join (values (2025), (2026)) y(reporting_year)
)
insert into public.analytics_demo_accommodation_reports
  (establishment_id, report_date, total_rooms, total_occupied_rooms, total_check_ins,
   total_guest_nights, reporting_year, simulation_label, is_simulated)
select establishment_id, report_date, total_rooms, total_occupied_rooms, total_check_ins,
       greatest(total_guest_nights, total_check_ins), reporting_year,
       'SIMULATED 2026 DEMONSTRATION', true
from report_rows
on conflict (establishment_id, report_date, simulation_label)
do update set total_rooms = excluded.total_rooms,
              total_occupied_rooms = excluded.total_occupied_rooms,
              total_check_ins = excluded.total_check_ins,
              total_guest_nights = excluded.total_guest_nights,
              reporting_year = excluded.reporting_year,
              is_simulated = true;

commit;
