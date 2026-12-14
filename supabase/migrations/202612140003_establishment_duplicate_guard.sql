-- Establishment identity protection without changing existing UUIDs or report foreign keys.
-- Existing potential duplicates are preserved for officer review; this migration does
-- not delete, merge, or rewrite establishment/report records.

create or replace function public.normalize_establishment_identity_part(p_value text)
returns text
language sql
immutable
parallel safe
as $$
  select nullif(
    lower(
      regexp_replace(
        regexp_replace(coalesce(p_value, ''), '[' || chr(8203) || chr(8204) || chr(8205) || chr(65279) || ']', '', 'g'),
        '[[:space:]]+',
        ' ',
        'g'
      )
    ),
    ''
  )
$$;

create or replace function public.establishment_identity_key(p_name text, p_address text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when public.normalize_establishment_identity_part(p_name) is null
      or public.normalize_establishment_identity_part(p_address) is null
    then null
    else public.normalize_establishment_identity_part(p_name)
      || '::'
      || public.normalize_establishment_identity_part(p_address)
  end
$$;

alter table public.establishments
  add column if not exists identity_key text;

update public.establishments
set identity_key = public.establishment_identity_key(name, address)
where identity_key is distinct from public.establishment_identity_key(name, address);

create index if not exists establishments_identity_key_idx
  on public.establishments(identity_key)
  where identity_key is not null;

comment on column public.establishments.identity_key is
  'Normalized name plus normalized address used to prevent new participating duplicate establishments; existing duplicate rows are preserved for review.';

create or replace function public.prevent_duplicate_establishment_identity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_identity_key text;
  v_identity_changed boolean;
begin
  v_identity_key := public.establishment_identity_key(new.name, new.address);
  new.identity_key := v_identity_key;
  if tg_op = 'INSERT' then
    v_identity_changed := true;
  else
    v_identity_changed := new.name is distinct from old.name
      or new.address is distinct from old.address
      or new.status is distinct from old.status;
  end if;

  if not v_identity_changed
    or v_identity_key is null
    or coalesce(new.status, 'active') in ('archived', 'deleted') then
    return new;
  end if;

  -- Serialize checks for the same identity key so concurrent onboarding requests
  -- cannot both pass an application-only pre-check.
  perform pg_advisory_xact_lock(hashtextextended(v_identity_key, 0));

  if exists (
    select 1
    from public.establishments existing
    where existing.identity_key = v_identity_key
      and existing.id is distinct from new.id
      and coalesce(existing.status, 'active') not in ('archived', 'deleted')
  ) then
    raise exception using
      errcode = '23505',
      message = 'A participating establishment with the same normalized name and address already exists',
      detail = 'Existing establishment IDs are preserved. Review the existing record instead of creating a second identity.';
  end if;

  return new;
end;
$$;

drop trigger if exists prevent_duplicate_establishment_identity on public.establishments;
create trigger prevent_duplicate_establishment_identity
before insert or update on public.establishments
for each row
execute function public.prevent_duplicate_establishment_identity();

revoke all on function public.normalize_establishment_identity_part(text) from public;
revoke all on function public.establishment_identity_key(text, text) from public;
revoke all on function public.prevent_duplicate_establishment_identity() from public;
