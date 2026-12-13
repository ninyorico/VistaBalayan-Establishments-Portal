-- Atomic visitor-report replacement, retry idempotency, strict validation, and correction history.
-- Existing rows are preserved in the correction log before replacement; no historical row is deleted from the log.

create table if not exists public.visitor_report_submissions (
  establishment_id uuid not null,
  submission_idempotency_key text not null,
  report_id uuid,
  created_at timestamptz not null default now(),
  primary key (establishment_id, submission_idempotency_key)
);

alter table public.visitor_report_submissions enable row level security;

create table if not exists public.visitor_report_correction_history (
  id uuid primary key default gen_random_uuid(),
  establishment_id uuid not null,
  report_date date not null,
  actor_id uuid not null default auth.uid(),
  reason text not null default 'staff correction',
  old_rows jsonb not null default '[]'::jsonb,
  new_rows jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.visitor_report_correction_history enable row level security;

drop policy if exists visitor_report_correction_history_staff_select on public.visitor_report_correction_history;
create policy visitor_report_correction_history_staff_select
on public.visitor_report_correction_history for select to authenticated
using (establishment_id = public.current_establishment_id() or public.current_profile_role() = 'officer');

create or replace function public.staff_submit_visitor_report(
  p_establishment_id uuid,
  p_report_date date,
  p_rows jsonb,
  p_idempotency_key text,
  p_correction_reason text default 'staff correction'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_id uuid;
  v_report_id uuid;
  v_old_rows jsonb := '[]'::jsonb;
  v_reason text := coalesce(nullif(trim(p_correction_reason), ''), 'staff correction');
begin
  if public.current_profile_role() <> 'establishment_staff'
     or public.current_establishment_id() is distinct from p_establishment_id then
    raise exception 'Only staff may submit reports for their own establishment';
  end if;
  if p_report_date is null
     or p_idempotency_key is null
     or length(trim(p_idempotency_key)) < 16
     or jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0 then
    raise exception 'Invalid visitor report submission';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_establishment_id::text || ':' || trim(p_idempotency_key), 0));
  select report_id into v_existing_id
  from public.visitor_report_submissions
  where establishment_id = p_establishment_id
    and submission_idempotency_key = trim(p_idempotency_key);
  if v_existing_id is not null then return v_existing_id; end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) row_data
    where coalesce(row_data->>'residence_category', '') not in ('THIS_PROVINCE', 'OTHER_PROVINCE', 'FOREIGN')
       or row_data->>'total_male' is null or (row_data->>'total_male') !~ '^[0-9]+$'
       or row_data->>'total_female' is null or (row_data->>'total_female') !~ '^[0-9]+$'
       or row_data->>'total_visitors' is null or (row_data->>'total_visitors') !~ '^[0-9]+$'
       or row_data->>'total_guests' is null or (row_data->>'total_guests') !~ '^[0-9]+$'
  ) then
    raise exception 'Visitor counts must be whole non-negative integers';
  end if;

  select coalesce(jsonb_agg(to_jsonb(vr) order by vr.id), '[]'::jsonb)
    into v_old_rows
  from public.visitor_reports vr
  where vr.establishment_id = p_establishment_id
    and vr.report_date = p_report_date
    and vr.status = 'submitted';

  insert into public.visitor_report_correction_history
    (establishment_id, report_date, actor_id, reason, old_rows, new_rows)
  values
    (p_establishment_id, p_report_date, auth.uid(), v_reason, v_old_rows, p_rows);

  delete from public.visitor_reports
  where establishment_id = p_establishment_id
    and report_date = p_report_date
    and status = 'submitted';

  insert into public.visitor_reports (
    establishment_id, submitted_by, report_date, guest_name, guest_group_name,
    total_male, total_female, total_guests, male_visitors, female_visitors,
    total_visitors, residence_type, residence_category, place_of_residence,
    municipality, province, country, status
  )
  select p_establishment_id, auth.uid(), p_report_date,
    row_data->>'guest_name', row_data->>'guest_group_name',
    (row_data->>'total_male')::integer, (row_data->>'total_female')::integer,
    (row_data->>'total_guests')::integer, (row_data->>'male_visitors')::integer,
    (row_data->>'female_visitors')::integer, (row_data->>'total_visitors')::integer,
    row_data->>'residence_type', row_data->>'residence_category',
    nullif(row_data->>'place_of_residence', ''), row_data->>'municipality',
    row_data->>'province', row_data->>'country', 'submitted'
  from jsonb_array_elements(p_rows) row_data;

  select vr.id
    into v_report_id
  from public.visitor_reports vr
  where vr.establishment_id = p_establishment_id
    and vr.report_date = p_report_date
    and vr.status = 'submitted'
  order by vr.id desc
  limit 1;

  insert into public.visitor_report_submissions(establishment_id, submission_idempotency_key, report_id)
  values (p_establishment_id, trim(p_idempotency_key), v_report_id);

  return v_report_id;
end;
$$;

revoke all on function public.staff_submit_visitor_report(uuid, date, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.staff_submit_visitor_report(uuid, date, jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';
