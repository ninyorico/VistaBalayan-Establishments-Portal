-- Report-specific correction history for day-tour and accommodation reports.
-- History is append-only from ordinary authenticated clients: only SECURITY DEFINER
-- server paths insert rows, while officers/staff may read only their authorized scope.

create table if not exists public.report_correction_history (
  id uuid primary key default gen_random_uuid(),
  logical_report_id text not null,
  report_id uuid,
  report_type text not null check (report_type in ('daytour', 'accommodation')),
  establishment_id uuid not null,
  report_date date not null,
  old_value jsonb not null,
  new_value jsonb not null,
  actor_id uuid not null default auth.uid(),
  correction_reason text not null default 'staff correction',
  corrected_at timestamptz not null default now()
);

alter table public.report_correction_history enable row level security;
grant select on public.report_correction_history to authenticated;

drop policy if exists report_correction_history_select on public.report_correction_history;
create policy report_correction_history_select
on public.report_correction_history for select to authenticated
using (
  public.current_profile_role() = 'municipal_officer'
  or establishment_id = public.current_establishment_id()
);

create or replace function public.mirror_visitor_correction_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.report_correction_history (
    logical_report_id, report_type, establishment_id, report_date,
    old_value, new_value, actor_id, correction_reason
  ) values (
    NEW.establishment_id::text || ':' || NEW.report_date::text,
    'daytour', NEW.establishment_id, NEW.report_date,
    NEW.old_rows, NEW.new_rows, NEW.actor_id, NEW.reason
  );
  return NEW;
end;
$$;

drop trigger if exists mirror_visitor_correction_history on public.visitor_report_correction_history;
create trigger mirror_visitor_correction_history
after insert on public.visitor_report_correction_history
for each row execute function public.mirror_visitor_correction_history();

-- Replace the previous accommodation RPC signature so every correction carries
-- an explicit reason while preserving the existing client-side report contract.
drop function if exists public.staff_submit_accommodation_report(
  uuid, date, integer, integer, integer, integer, integer, integer, integer, jsonb, text
);

drop function if exists public.staff_submit_accommodation_report(
  uuid, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, text
);

create or replace function public.staff_submit_accommodation_report(
  p_establishment_id uuid,
  p_report_date date,
  p_total_rooms integer,
  p_total_occupied_rooms integer,
  p_total_check_ins integer,
  p_short_stay_check_ins integer,
  p_room_usage_count integer,
  p_total_guest_nights integer,
  p_rooms_occupied integer,
  p_guest_check_ins integer,
  p_guest_nights integer,
  p_room_details jsonb,
  p_idempotency_key text,
  p_correction_reason text default 'staff correction'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_report_id uuid;
  v_existing_id uuid;
  v_existing_state jsonb;
  v_new_state jsonb;
  v_submission_key text := nullif(trim(p_idempotency_key), '');
  v_reason text := coalesce(nullif(trim(p_correction_reason), ''), 'staff correction');
begin
  if public.current_profile_role() <> 'establishment_staff'
     or public.current_establishment_id() is distinct from p_establishment_id then
    raise exception 'Only staff may submit reports for their own establishment';
  end if;

  if p_report_date is null
     or v_submission_key is null
     or length(v_submission_key) < 16
     or p_total_rooms is null or p_total_rooms <= 0
     or p_total_occupied_rooms is null or p_total_occupied_rooms < 0
     or p_total_check_ins is null or p_total_check_ins < 0
     or p_short_stay_check_ins is null or p_short_stay_check_ins < 0
     or p_room_usage_count is null or p_room_usage_count < 0
     or p_room_usage_count <> p_total_check_ins
     or p_short_stay_check_ins > p_room_usage_count
     or p_total_guest_nights is null or p_total_guest_nights < 0
     or p_rooms_occupied is null or p_rooms_occupied < 0
     or p_guest_check_ins is null or p_guest_check_ins < 0
     or p_guest_nights is null or p_guest_nights < 0
     or jsonb_typeof(p_room_details) <> 'array'
     or jsonb_array_length(p_room_details) = 0 then
    raise exception 'Invalid accommodation report submission';
  end if;

  if p_total_occupied_rooms > p_total_rooms or p_rooms_occupied > p_total_rooms then
    raise exception 'Occupied rooms cannot exceed total rooms';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_establishment_id::text || ':' || v_submission_key, 0));

  select id into v_existing_id
  from public.accommodation_reports
  where establishment_id = p_establishment_id
    and submission_idempotency_key = v_submission_key
  limit 1;
  if v_existing_id is not null then return v_existing_id; end if;

  select id into v_existing_id
  from public.accommodation_reports
  where establishment_id = p_establishment_id
    and report_date = p_report_date
    and status = 'submitted'
  order by created_at desc
  limit 1
  for update;

  if v_existing_id is null then
    insert into public.accommodation_reports (
      establishment_id, submitted_by, report_date,
      total_rooms, total_occupied_rooms, total_check_ins,
      short_stay_check_ins, room_usage_count, total_guest_nights,
      rooms_occupied, guest_check_ins, guest_nights,
      submission_idempotency_key, status
    ) values (
      p_establishment_id, auth.uid(), p_report_date,
      p_total_rooms, p_total_occupied_rooms, p_total_check_ins,
      p_short_stay_check_ins, p_room_usage_count, p_total_guest_nights,
      p_rooms_occupied, p_guest_check_ins, p_guest_nights,
      v_submission_key, 'submitted'
    ) returning id into v_report_id;
  else
    v_report_id := v_existing_id;
    select jsonb_build_object(
      'report', to_jsonb(ar),
      'room_details', coalesce((select jsonb_agg(to_jsonb(rd) order by rd.id) from public.room_occupancy_details rd where rd.accommodation_report_id = ar.id), '[]'::jsonb)
    ) into v_existing_state
    from public.accommodation_reports ar
    where ar.id = v_existing_id;

    update public.accommodation_reports
    set submitted_by = auth.uid(),
        total_rooms = p_total_rooms,
        total_occupied_rooms = p_total_occupied_rooms,
        total_check_ins = p_total_check_ins,
        short_stay_check_ins = p_short_stay_check_ins,
        room_usage_count = p_room_usage_count,
        total_guest_nights = p_total_guest_nights,
        rooms_occupied = p_rooms_occupied,
        guest_check_ins = p_guest_check_ins,
        guest_nights = p_guest_nights,
        submission_idempotency_key = v_submission_key
    where id = v_report_id;

    delete from public.room_occupancy_details
    where accommodation_report_id = v_report_id;
  end if;

  insert into public.room_occupancy_details (
    accommodation_report_id, room_type, room_code, number_of_rooms,
    occupied_rooms, check_ins, short_stay_check_ins, room_usage_count,
    guest_nights, is_rent_mode
  )
  select
    v_report_id, details.room_type, details.room_code, details.number_of_rooms,
    details.occupied_rooms, details.check_ins, details.short_stay_check_ins,
    details.room_usage_count, details.guest_nights,
    coalesce(details.is_rent_mode, false)
  from jsonb_to_recordset(p_room_details) as details(
    room_type text,
    room_code text,
    number_of_rooms integer,
    occupied_rooms integer,
    check_ins integer,
    short_stay_check_ins integer,
    room_usage_count integer,
    guest_nights integer,
    is_rent_mode boolean
  );

  if not found then raise exception 'At least one room detail is required'; end if;

  if v_existing_id is not null then
    v_new_state := jsonb_build_object(
      'report_id', v_report_id,
      'report_date', p_report_date,
      'total_rooms', p_total_rooms,
      'total_occupied_rooms', p_total_occupied_rooms,
      'total_check_ins', p_total_check_ins,
      'total_guest_nights', p_total_guest_nights,
      'room_details', p_room_details
    );
    insert into public.report_correction_history (
      logical_report_id, report_id, report_type, establishment_id, report_date,
      old_value, new_value, actor_id, correction_reason
    ) values (
      v_report_id::text, v_report_id, 'accommodation', p_establishment_id, p_report_date,
      coalesce(v_existing_state, '{}'::jsonb), v_new_state, auth.uid(), v_reason
    );
  end if;

  return v_report_id;
exception
  when unique_violation then
    select id into v_existing_id
    from public.accommodation_reports
    where establishment_id = p_establishment_id
      and submission_idempotency_key = v_submission_key
    limit 1;
    if v_existing_id is not null then return v_existing_id; end if;
    raise;
end;
$$;

revoke all on function public.staff_submit_accommodation_report(
  uuid, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, text, text
) from public, anon, authenticated;
grant execute on function public.staff_submit_accommodation_report(
  uuid, date, integer, integer, integer, integer, integer, integer, integer, integer, integer, jsonb, text, text
) to authenticated;

notify pgrst, 'reload schema';
