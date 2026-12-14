-- Enforce accommodation minimum-stay invariants at the database boundary.
-- Existing historical rows are not rewritten; the trigger applies to future inserts
-- and updates made through the accommodation submission RPC or authorized paths.

create or replace function public.validate_accommodation_report_values()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  overnight_check_ins integer := greatest(
    0,
    coalesce(new.total_check_ins, 0) - coalesce(new.short_stay_check_ins, 0)
  );
begin
  if coalesce(new.short_stay_check_ins, 0) > coalesce(new.total_check_ins, 0) then
    raise exception 'Short-stay check-ins cannot exceed total check-ins';
  end if;

  if overnight_check_ins > 0
     and coalesce(new.total_guest_nights, 0) < overnight_check_ins then
    raise exception 'Guest nights must be at least the overnight check-in count unless all check-ins are short-stay';
  end if;

  if coalesce(new.total_occupied_rooms, 0) > coalesce(new.total_rooms, 0) then
    raise exception 'Occupied rooms cannot exceed total rooms for a daily report';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_accommodation_report_values on public.accommodation_reports;
create trigger validate_accommodation_report_values
before insert or update of total_rooms, total_occupied_rooms, total_check_ins,
  short_stay_check_ins, total_guest_nights
on public.accommodation_reports
for each row execute function public.validate_accommodation_report_values();

create or replace function public.validate_room_occupancy_detail_values()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  overnight_check_ins integer := greatest(
    0,
    coalesce(new.check_ins, 0) - coalesce(new.short_stay_check_ins, 0)
  );
begin
  if coalesce(new.short_stay_check_ins, 0) > coalesce(new.check_ins, 0) then
    raise exception 'Short-stay check-ins cannot exceed room check-ins';
  end if;

  if overnight_check_ins > 0
     and coalesce(new.guest_nights, 0) < overnight_check_ins then
    raise exception 'Guest nights must be at least the overnight check-in count unless all check-ins are short-stay';
  end if;

  if coalesce(new.occupied_rooms, 0) > coalesce(new.number_of_rooms, 0) then
    raise exception 'Occupied rooms cannot exceed configured room count';
  end if;

  return new;
end;
$$;

drop trigger if exists validate_room_occupancy_detail_values on public.room_occupancy_details;
create trigger validate_room_occupancy_detail_values
before insert or update of number_of_rooms, occupied_rooms, check_ins,
  short_stay_check_ins, guest_nights
on public.room_occupancy_details
for each row execute function public.validate_room_occupancy_detail_values();

revoke all on function public.validate_accommodation_report_values() from public, anon, authenticated;
revoke all on function public.validate_room_occupancy_detail_values() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.accommodation_reports') is not null then
    execute 'alter table public.accommodation_reports enable row level security';
  end if;
end $$;
