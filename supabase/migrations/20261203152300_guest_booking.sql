alter table public.clinics
  add column if not exists public_booking_enabled boolean not null default true;
alter table public.clinics
  add column if not exists privacy_policy_url text
    check (
      privacy_policy_url is null
      or (
        length(privacy_policy_url) <= 2048
        and privacy_policy_url ~ '^https://[^/?#[:space:]]+[^[:space:]]*$'
      )
    );

alter table public.patients alter column created_by drop not null;
alter table public.appointments alter column created_by drop not null;

create table public.guest_booking_consents (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  appointment_id uuid not null unique references public.appointments(id) on delete restrict,
  policy_version text not null check (length(btrim(policy_version)) between 1 and 80),
  accepted_at timestamptz not null default clock_timestamp(),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict
);

create index guest_booking_consents_phone_limit_idx
  on public.guest_booking_consents (clinic_id, accepted_at desc);

alter table public.guest_booking_consents enable row level security;
revoke all on public.guest_booking_consents from anon, authenticated;

create function public.get_public_booking_info(p_clinic_id uuid)
returns table (
  clinic_name text,
  timezone text,
  privacy_policy_url text,
  booking_ready boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    c.name,
    c.timezone,
    c.privacy_policy_url,
    (
      c.public_booking_enabled
      and nullif(btrim(c.consent_policy_version), '') is not null
      and length(btrim(c.consent_policy_version)) <= 80
      and nullif(btrim(c.privacy_policy_url), '') is not null
    )
  from public.clinics c
  where c.id = p_clinic_id;
$$;

create function public.get_public_available_slots(
  p_clinic_id uuid,
  p_date date,
  p_duration_minutes integer default 60
)
returns table (
  therapist_id uuid,
  therapist_name text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_booking_ready boolean;
begin
  select
    c.timezone,
    c.public_booking_enabled
      and nullif(btrim(c.consent_policy_version), '') is not null
      and length(btrim(c.consent_policy_version)) <= 80
      and nullif(btrim(c.privacy_policy_url), '') is not null
  into v_timezone, v_booking_ready
  from public.clinics c
  where c.id = p_clinic_id;
  if not found or not v_booking_ready then
    raise exception 'Online booking is not configured for this clinic';
  end if;
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 15 and 240 then
    raise exception 'Duration must be between 15 and 240 minutes';
  end if;

  return query
  select distinct
    a.therapist_id,
    pr.full_name,
    slot.local_start at time zone v_timezone,
    (slot.local_start + make_interval(mins => p_duration_minutes)) at time zone v_timezone
  from public.therapist_availability a
  join public.clinic_memberships m
    on m.clinic_id = a.clinic_id
   and m.user_id = a.therapist_id
   and m.active
   and m.role = 'physiotherapist'
  join public.profiles pr on pr.id = a.therapist_id
  cross join lateral generate_series(
    p_date + a.starts_at,
    (p_date + a.ends_at) - make_interval(mins => p_duration_minutes),
    make_interval(mins => p_duration_minutes)
  ) as slot(local_start)
  where a.clinic_id = p_clinic_id
    and a.weekday = extract(isodow from p_date)::smallint
    and p_date >= a.effective_from
    and (a.effective_to is null or p_date <= a.effective_to)
    and (slot.local_start at time zone v_timezone) > now()
    and not exists (
      select 1
      from public.appointments booked
      where booked.clinic_id = p_clinic_id
        and booked.therapist_id = a.therapist_id
        and booked.status in ('pending', 'confirmed', 'in_progress')
        and booked.starts_at < ((slot.local_start + make_interval(mins => p_duration_minutes)) at time zone v_timezone)
        and booked.ends_at > (slot.local_start at time zone v_timezone)
    )
  order by 3, 1;
end;
$$;

create function public.book_guest_appointment(
  p_clinic_id uuid,
  p_full_name text,
  p_phone text,
  p_therapist_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_accept_privacy boolean,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_timezone text;
  v_policy_version text;
  v_booking_ready boolean;
  v_name text;
  v_phone text;
  v_phone_digits text;
  v_duration_seconds integer;
  v_duration_minutes integer;
  v_start_local timestamp;
  v_end_local timestamp;
  v_patient_id uuid;
  v_appointment_id uuid;
  v_recent_guest_bookings integer;
begin
  if p_accept_privacy is distinct from true then
    raise exception 'Explicit acceptance of the privacy policy is required';
  end if;
  v_name := nullif(btrim(p_full_name), '');
  v_phone := nullif(btrim(p_phone), '');
  if v_name is null or length(v_name) not between 2 and 160 then
    raise exception 'Enter a valid full name';
  end if;
  if v_phone is null or length(v_phone) > 40
     or v_phone !~ '^\+?[0-9][0-9 ()-]{6,19}$' then
    raise exception 'Enter a valid phone number';
  end if;
  v_phone_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  if length(v_phone_digits) not between 7 and 15 then
    raise exception 'Enter a valid phone number';
  end if;
  if p_reason is not null and length(p_reason) > 500 then
    raise exception 'Reason is too long';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at then
    raise exception 'Invalid appointment time range';
  end if;

  v_duration_seconds := extract(epoch from (p_ends_at - p_starts_at))::integer;
  if v_duration_seconds % 60 <> 0 then
    raise exception 'Appointment duration must use whole minutes';
  end if;
  v_duration_minutes := v_duration_seconds / 60;
  if v_duration_minutes not between 15 and 240 then
    raise exception 'Duration must be between 15 and 240 minutes';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_clinic_id::text, 0));

  select
    c.timezone,
    c.consent_policy_version,
    c.public_booking_enabled
      and nullif(btrim(c.consent_policy_version), '') is not null
      and length(btrim(c.consent_policy_version)) <= 80
      and nullif(btrim(c.privacy_policy_url), '') is not null
  into v_timezone, v_policy_version, v_booking_ready
  from public.clinics c
  where c.id = p_clinic_id;
  if not found or not v_booking_ready then
    raise exception 'Online booking is not configured for this clinic';
  end if;

  v_start_local := p_starts_at at time zone v_timezone;
  v_end_local := p_ends_at at time zone v_timezone;
  if v_start_local::date <> v_end_local::date or p_starts_at <= now() then
    raise exception 'Appointment must be in the future on one local date';
  end if;

  select count(*) into v_recent_guest_bookings
  from public.guest_booking_consents gc
  join public.patients p
    on p.clinic_id = gc.clinic_id and p.id = gc.patient_id
  join public.appointments a
    on a.id = gc.appointment_id
  where gc.clinic_id = p_clinic_id
    and regexp_replace(p.phone, '[^0-9]', '', 'g') = v_phone_digits
    and gc.accepted_at > now() - interval '24 hours'
    and a.status in ('pending', 'confirmed', 'in_progress');
  if v_recent_guest_bookings >= 3 then
    raise exception 'Booking limit reached for this phone number; contact the clinic';
  end if;

  if not exists (
    select 1
    from public.therapist_availability a
    join public.clinic_memberships m
      on m.clinic_id = a.clinic_id
     and m.user_id = a.therapist_id
     and m.active
     and m.role = 'physiotherapist'
    where a.clinic_id = p_clinic_id
      and a.therapist_id = p_therapist_id
      and a.weekday = extract(isodow from v_start_local)::smallint
      and v_start_local::date >= a.effective_from
      and (a.effective_to is null or v_start_local::date <= a.effective_to)
      and v_start_local::time >= a.starts_at
      and v_end_local::time <= a.ends_at
  ) then
    raise exception 'Requested time is outside therapist availability';
  end if;

  if not exists (
    select 1
    from public.get_public_available_slots(p_clinic_id, v_start_local::date, v_duration_minutes) slot
    where slot.therapist_id = p_therapist_id
      and slot.starts_at = p_starts_at
      and slot.ends_at = p_ends_at
  ) then
    raise exception 'Requested slot is no longer available';
  end if;

  insert into public.patients (clinic_id, user_id, full_name, phone, created_by)
  values (p_clinic_id, null, v_name, v_phone, null)
  returning id into v_patient_id;

  insert into public.appointments (
    clinic_id, patient_id, therapist_id, starts_at, ends_at, reason, status, created_by
  )
  values (
    p_clinic_id, v_patient_id, p_therapist_id, p_starts_at, p_ends_at,
    nullif(btrim(p_reason), ''), 'pending', null
  )
  returning id into v_appointment_id;

  insert into public.guest_booking_consents (
    clinic_id, patient_id, appointment_id, policy_version
  )
  values (p_clinic_id, v_patient_id, v_appointment_id, v_policy_version);
end;
$$;

revoke all on function public.get_public_booking_info(uuid) from public, anon, authenticated;
revoke all on function public.get_public_available_slots(uuid, date, integer) from public, anon, authenticated;
revoke all on function public.book_guest_appointment(
  uuid, text, text, uuid, timestamptz, timestamptz, boolean, text
) from public, anon, authenticated;

grant execute on function public.get_public_booking_info(uuid) to anon;
grant execute on function public.get_public_available_slots(uuid, date, integer) to anon;
grant execute on function public.book_guest_appointment(
  uuid, text, text, uuid, timestamptz, timestamptz, boolean, text
) to anon;
