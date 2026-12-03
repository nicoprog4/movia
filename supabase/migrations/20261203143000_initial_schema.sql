-- Movia Fisioterapia — initial Supabase/PostgreSQL schema.
-- No demo rows or credentials are created by this migration.

create type public.app_role as enum (
  'admin',
  'auxiliary',
  'physiotherapist',
  'patient'
);

create type public.appointment_status as enum (
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show'
);

create type public.finance_entry_type as enum ('income', 'cost');

create table public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 160),
  timezone text not null default 'America/Bogota',
  -- Set only by a trusted operator when publishing a real policy revision.
  consent_policy_version text
    check (consent_policy_version is null or length(btrim(consent_policy_version)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (length(full_name) <= 160),
  -- Compatibility/display hint only. clinic_memberships.role is authoritative
  -- for authorization because a user may have different roles per clinic.
  role public.app_role not null default 'patient',
  phone text check (phone is null or length(phone) <= 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.clinic_memberships (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (clinic_id, user_id)
);

create index clinic_memberships_user_idx
  on public.clinic_memberships (user_id, active, clinic_id);

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  full_name text not null check (length(btrim(full_name)) between 1 and 160),
  birth_date date,
  phone text check (phone is null or length(phone) <= 40),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id),
  check (birth_date is null or birth_date <= current_date)
);

create index patients_clinic_name_idx on public.patients (clinic_id, full_name);
create index patients_user_clinic_idx on public.patients (user_id, clinic_id)
  where user_id is not null;
create unique index patients_one_account_per_clinic_idx
  on public.patients (clinic_id, user_id) where user_id is not null;

-- Append-only record of an authenticated patient's explicit acceptance.
-- The policy text is maintained outside the database; no legal wording is inferred here.
create table public.patient_consents (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  subject_user_id uuid not null references auth.users(id) on delete restrict,
  policy_version text not null check (length(btrim(policy_version)) between 1 and 80),
  accepted_at timestamptz not null default clock_timestamp(),
  captured_by uuid not null references auth.users(id),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict,
  unique (patient_id, policy_version)
);

create index patient_consents_subject_idx
  on public.patient_consents (clinic_id, subject_user_id, accepted_at desc);

create table public.patient_therapists (
  clinic_id uuid not null,
  patient_id uuid not null,
  therapist_id uuid not null,
  assigned_by uuid not null default auth.uid() references auth.users(id),
  assigned_at timestamptz not null default now(),
  primary key (clinic_id, patient_id, therapist_id),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete cascade,
  foreign key (clinic_id, therapist_id)
    references public.clinic_memberships(clinic_id, user_id) on delete restrict
);

create index patient_therapists_therapist_idx
  on public.patient_therapists (clinic_id, therapist_id, patient_id);

create table public.therapist_availability (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  therapist_id uuid not null,
  weekday smallint not null check (weekday between 1 and 7),
  starts_at time not null,
  ends_at time not null,
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  foreign key (clinic_id, therapist_id)
    references public.clinic_memberships(clinic_id, user_id) on delete cascade,
  check (starts_at < ends_at),
  check (effective_to is null or effective_to >= effective_from)
);

create index therapist_availability_lookup_idx
  on public.therapist_availability
    (clinic_id, therapist_id, weekday, effective_from, effective_to);

create table public.treatment_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  therapist_id uuid,
  title text not null check (length(btrim(title)) between 1 and 160),
  prescribed_sessions integer not null check (prescribed_sessions between 1 and 500),
  starts_on date not null default current_date,
  ends_on date,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict,
  foreign key (clinic_id, therapist_id)
    references public.clinic_memberships(clinic_id, user_id) on delete restrict,
  check (ends_on is null or ends_on >= starts_on)
);

create index treatment_plans_patient_idx
  on public.treatment_plans (clinic_id, patient_id, created_at desc);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  therapist_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (reason is null or length(reason) <= 500),
  status public.appointment_status not null default 'pending',
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict,
  foreign key (clinic_id, therapist_id)
    references public.clinic_memberships(clinic_id, user_id) on delete restrict,
  check (starts_at < ends_at),
  check (ends_at - starts_at <= interval '4 hours')
);

create index appointments_therapist_time_idx
  on public.appointments (clinic_id, therapist_id, starts_at, ends_at)
  where status in ('pending', 'confirmed', 'in_progress');
create index appointments_patient_time_idx
  on public.appointments (clinic_id, patient_id, starts_at, ends_at)
  where status in ('pending', 'confirmed', 'in_progress');

create table public.treatment_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  plan_id uuid not null,
  session_number integer not null check (session_number > 0),
  status text not null default 'planned'
    check (status in ('planned', 'booked', 'completed', 'missed', 'cancelled')),
  appointment_id uuid unique references public.appointments(id) on delete restrict,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (clinic_id, plan_id)
    references public.treatment_plans(clinic_id, id) on delete restrict,
  unique (plan_id, session_number),
  unique (clinic_id, id)
);

create index treatment_sessions_plan_idx
  on public.treatment_sessions (clinic_id, plan_id, session_number);

create table public.clinical_notes (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  appointment_id uuid references public.appointments(id) on delete restrict,
  author_id uuid not null default auth.uid() references auth.users(id),
  reason text not null check (length(btrim(reason)) between 1 and 300),
  observations text not null check (length(btrim(observations)) between 1 and 12000),
  recommendations text check (recommendations is null or length(recommendations) <= 6000),
  created_at timestamptz not null default now(),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict
);

create index clinical_notes_patient_idx
  on public.clinical_notes (clinic_id, patient_id, created_at desc);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  patient_id uuid not null,
  appointment_id uuid not null references public.appointments(id) on delete restrict,
  author_id uuid not null default auth.uid() references auth.users(id),
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 2000),
  created_at timestamptz not null default now(),
  unique (appointment_id),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete restrict
);

create index reviews_clinic_date_idx on public.reviews (clinic_id, created_at desc);

create table public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  entry_type public.finance_entry_type not null,
  amount_cop bigint not null check (amount_cop > 0),
  category text not null check (length(btrim(category)) between 1 and 100),
  description text check (description is null or length(description) <= 500),
  occurred_on date not null default current_date,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now()
);

create index finance_entries_clinic_date_idx
  on public.finance_entries (clinic_id, occurred_on desc);

create table public.audit_events (
  id bigint generated always as identity primary key,
  clinic_id uuid not null references public.clinics(id) on delete restrict,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (length(action) between 1 and 100),
  entity text not null check (length(entity) between 1 and 100),
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_events_clinic_date_idx
  on public.audit_events (clinic_id, created_at desc);

-- RLS helper functions are SECURITY DEFINER to avoid policy recursion.
create function public.is_clinic_member(p_clinic_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.clinic_memberships m
    where m.clinic_id = p_clinic_id
      and m.user_id = (select auth.uid())
      and m.active
  );
$$;

create function public.has_clinic_role(
  p_clinic_id uuid,
  p_roles public.app_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.clinic_memberships m
    where m.clinic_id = p_clinic_id
      and m.user_id = (select auth.uid())
      and m.active
      and m.role = any (p_roles)
  );
$$;

create function public.is_patient_owner(p_clinic_id uuid, p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.patients p
    join public.clinic_memberships m
      on m.clinic_id = p.clinic_id and m.user_id = p.user_id
    where p.clinic_id = p_clinic_id
      and p.id = p_patient_id
      and p.user_id = (select auth.uid())
      and m.active
      and m.role = 'patient'
  );
$$;

create function public.is_assigned_therapist(p_clinic_id uuid, p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.patient_therapists pt
    join public.clinic_memberships m
      on m.clinic_id = pt.clinic_id and m.user_id = pt.therapist_id
    where pt.clinic_id = p_clinic_id
      and pt.patient_id = p_patient_id
      and pt.therapist_id = (select auth.uid())
      and m.active
      and m.role = 'physiotherapist'
  );
$$;

create function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 160)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger auth_user_profile_created
after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create function public.prevent_patient_account_relink()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Patient account linkage is immutable; contact a trusted administrator';
  end if;
  return new;
end;
$$;

create trigger patient_account_link_immutable
before update of user_id on public.patients
for each row execute function public.prevent_patient_account_relink();

create function public.record_appointment_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_events
      (clinic_id, actor_id, action, entity, entity_id, details)
    values
      (new.clinic_id, (select auth.uid()), 'created', 'appointment', new.id,
       jsonb_build_object('status', new.status));
    return new;
  end if;

  if old.status is distinct from new.status then
    insert into public.audit_events
      (clinic_id, actor_id, action, entity, entity_id, details)
    values
      (new.clinic_id, (select auth.uid()), 'status_changed', 'appointment', new.id,
       jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return new;
end;
$$;

create trigger appointment_audit
after insert or update on public.appointments
for each row execute function public.record_appointment_audit();

create function public.record_clinical_note_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (new.clinic_id, (select auth.uid()), 'created', 'clinical_note', new.id, '{}'::jsonb);
  return new;
end;
$$;

create trigger clinical_note_audit
after insert on public.clinical_notes
for each row execute function public.record_clinical_note_audit();

create function public.record_finance_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (new.clinic_id, (select auth.uid()), 'created', 'finance_entry', new.id,
     jsonb_build_object('type', new.entry_type, 'amount_cop', new.amount_cop));
  return new;
end;
$$;

create trigger finance_entry_audit
after insert on public.finance_entries
for each row execute function public.record_finance_audit();

create function public.record_patient_consent_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (new.clinic_id, new.captured_by, 'consent_accepted', 'patient_consent', new.id,
     jsonb_build_object('policy_version', new.policy_version,
                        'accepted_at', new.accepted_at));
  return new;
end;
$$;

create trigger patient_consent_audit
after insert on public.patient_consents
for each row execute function public.record_patient_consent_audit();

-- Patient self-registration. Explicit true is required for consent; the
-- policy version and accepted_at are read/generated by the database.
create function public.register_patient(
  p_clinic_id uuid,
  p_accept_current_policy boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_policy_version text;
  v_full_name text;
  v_phone text;
  v_existing_role public.app_role;
  v_membership_active boolean;
  v_patient_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;
  if p_accept_current_policy is distinct from true then
    raise exception 'Explicit acceptance of the current policy is required';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_clinic_id::text || ':' || v_user_id::text, 0)
  );

  select c.consent_policy_version into v_policy_version
  from public.clinics c
  where c.id = p_clinic_id
  for share;
  if not found or v_policy_version is null then
    raise exception 'Clinic consent policy version must be configured before registration';
  end if;

  select nullif(btrim(pr.full_name), ''), pr.phone
    into v_full_name, v_phone
  from public.profiles pr
  where pr.id = v_user_id;
  if not found or v_full_name is null then
    raise exception 'A profile with a non-empty full_name is required';
  end if;

  select m.role, m.active
    into v_existing_role, v_membership_active
  from public.clinic_memberships m
  where m.clinic_id = p_clinic_id
    and m.user_id = v_user_id
  for update;
  if found then
    if not v_membership_active or v_existing_role <> 'patient' then
      raise exception 'Existing non-patient membership cannot self-register as patient';
    end if;
  else
    insert into public.clinic_memberships (clinic_id, user_id, role, active)
    values (p_clinic_id, v_user_id, 'patient', true);
  end if;

  select p.id into v_patient_id
  from public.patients p
  where p.clinic_id = p_clinic_id
    and p.user_id = v_user_id;
  if not found then
    insert into public.patients
      (clinic_id, user_id, full_name, phone, created_by)
    values
      (p_clinic_id, v_user_id, v_full_name, v_phone, v_user_id)
    returning id into v_patient_id;
  end if;

  insert into public.patient_consents
    (clinic_id, patient_id, subject_user_id, policy_version, captured_by)
  values
    (p_clinic_id, v_patient_id, v_user_id, v_policy_version, v_user_id)
  on conflict (patient_id, policy_version) do nothing;

  return v_patient_id;
end;
$$;

-- Role changes are administered within a clinic by an existing admin.
-- Admin cannot promote themselves or grant another admin role through the client.
create function public.set_clinic_member_role(
  p_clinic_id uuid,
  p_user_id uuid,
  p_role public.app_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Self-role changes are not allowed';
  end if;
  if p_role = 'admin' then
    raise exception 'Admin membership can only be provisioned by a trusted operator';
  end if;
  if not public.has_clinic_role(p_clinic_id, array['admin']::public.app_role[]) then
    raise exception 'Clinic admin role required';
  end if;

  insert into public.clinic_memberships (clinic_id, user_id, role, active)
  values (p_clinic_id, p_user_id, p_role, true)
  on conflict (clinic_id, user_id) do update
    set role = excluded.role, active = true
    where public.clinic_memberships.role <> 'admin';
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'Cannot change a trusted admin membership';
  end if;
end;
$$;

-- Booking API: serialize bookings per clinic, then check both therapist and
-- patient conflicts in the same transaction before inserting.
create function public.book_appointment_for_patient(
  p_clinic_id uuid,
  p_patient_id uuid,
  p_therapist_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text default null,
  p_treatment_session_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment_id uuid;
  v_timezone text;
  v_start_local timestamp;
  v_end_local timestamp;
  v_session record;
  v_is_staff boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if p_starts_at is null or p_ends_at is null or p_ends_at <= p_starts_at
     or p_ends_at - p_starts_at > interval '4 hours' then
    raise exception 'Invalid appointment time range';
  end if;

  -- One clinic-scoped advisory lock prevents concurrent conflicting inserts.
  perform pg_advisory_xact_lock(hashtextextended(p_clinic_id::text, 0));

  select c.timezone into v_timezone
  from public.clinics c
  where c.id = p_clinic_id;
  if not found then
    raise exception 'Clinic not found';
  end if;
  v_start_local := p_starts_at at time zone v_timezone;
  v_end_local := p_ends_at at time zone v_timezone;
  if v_start_local::date <> v_end_local::date then
    raise exception 'Appointments must start and end on the same local date';
  end if;

  v_is_staff :=
    public.has_clinic_role(p_clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      public.has_clinic_role(p_clinic_id, array['physiotherapist']::public.app_role[])
      and public.is_assigned_therapist(p_clinic_id, p_patient_id)
    );

  if not v_is_staff
     and not public.is_patient_owner(p_clinic_id, p_patient_id) then
    raise exception 'Not authorized for this patient';
  end if;

  if not exists (
    select 1
    from public.clinic_memberships m
    where m.clinic_id = p_clinic_id
      and m.user_id = p_therapist_id
      and m.active
      and m.role = 'physiotherapist'
  ) then
    raise exception 'Therapist is not an active clinic physiotherapist';
  end if;

  if not exists (
    select 1
    from public.therapist_availability a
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

  if exists (
    select 1
    from public.appointments a
    where a.clinic_id = p_clinic_id
      and a.status in ('pending', 'confirmed', 'in_progress')
      and a.starts_at < p_ends_at
      and a.ends_at > p_starts_at
      and (a.therapist_id = p_therapist_id or a.patient_id = p_patient_id)
  ) then
    raise exception 'Appointment conflicts with an existing booking';
  end if;

  if p_treatment_session_id is not null then
    select s.id, s.status, s.clinic_id, s.plan_id, p.patient_id, p.therapist_id
      into v_session
    from public.treatment_sessions s
    join public.treatment_plans p
      on p.id = s.plan_id and p.clinic_id = s.clinic_id
    where s.id = p_treatment_session_id
    for update of s;
    if not found then
      raise exception 'Treatment session is unavailable for this booking';
    end if;
    if v_session.clinic_id <> p_clinic_id
       or v_session.patient_id <> p_patient_id
       or v_session.status <> 'planned'
       or (v_session.therapist_id is not null and v_session.therapist_id <> p_therapist_id) then
      raise exception 'Treatment session is unavailable for this booking';
    end if;
  end if;

  insert into public.appointments
    (clinic_id, patient_id, therapist_id, starts_at, ends_at, reason, created_by)
  values
    (p_clinic_id, p_patient_id, p_therapist_id, p_starts_at, p_ends_at,
     nullif(btrim(p_reason), ''), (select auth.uid()))
  returning id into v_appointment_id;

  if p_treatment_session_id is not null then
    update public.treatment_sessions
    set appointment_id = v_appointment_id, status = 'booked'
    where id = p_treatment_session_id;
  end if;

  return v_appointment_id;
end;
$$;

-- Patient-facing booking: derive the patient row from auth.uid(); the caller
-- cannot supply another patient_id. The delegated function performs the
-- availability check, clinic-scoped lock, overlap check and inserts atomically.
create function public.book_appointment(
  p_clinic_id uuid,
  p_therapist_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text default null,
  p_treatment_session_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select p.id into v_patient_id
  from public.patients p
  join public.clinic_memberships m
    on m.clinic_id = p.clinic_id and m.user_id = p.user_id
  where p.clinic_id = p_clinic_id
    and p.user_id = (select auth.uid())
    and m.active
    and m.role = 'patient';

  if v_patient_id is null then
    raise exception 'No patient profile linked to this account in the clinic';
  end if;

  return public.book_appointment_for_patient(
    p_clinic_id,
    v_patient_id,
    p_therapist_id,
    p_starts_at,
    p_ends_at,
    p_reason,
    p_treatment_session_id
  );
end;
$$;

-- Returns only bookable therapist slots; it never exposes appointment rows
-- or patient identifiers. Slot times are generated in the clinic's local zone.
create function public.get_available_slots(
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
  v_patient_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_clinic_member(p_clinic_id) then
    raise exception 'Active clinic membership required';
  end if;
  if p_date is null then
    raise exception 'A date is required';
  end if;
  if p_duration_minutes is null or p_duration_minutes not between 15 and 240 then
    raise exception 'Duration must be between 15 and 240 minutes';
  end if;

  select c.timezone into v_timezone
  from public.clinics c
  where c.id = p_clinic_id;
  if not found then
    raise exception 'Clinic not found';
  end if;

  select p.id into v_patient_id
  from public.patients p
  where p.clinic_id = p_clinic_id
    and p.user_id = (select auth.uid());

  return query
  select distinct
    a.therapist_id,
    pr.full_name,
    (slot.local_start at time zone v_timezone),
    ((slot.local_start + make_interval(mins => p_duration_minutes)) at time zone v_timezone)
  from public.therapist_availability a
  join public.clinic_memberships m
    on m.clinic_id = a.clinic_id
   and m.user_id = a.therapist_id
   and m.active
   and m.role = 'physiotherapist'
  join public.profiles pr on pr.id = a.therapist_id
  cross join lateral generate_series(
    (p_date + a.starts_at),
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
        and booked.status in ('pending', 'confirmed', 'in_progress')
        and booked.starts_at <
          ((slot.local_start + make_interval(mins => p_duration_minutes)) at time zone v_timezone)
        and booked.ends_at > (slot.local_start at time zone v_timezone)
        and (
          booked.therapist_id = a.therapist_id
          or (v_patient_id is not null and booked.patient_id = v_patient_id)
        )
    )
  order by 3, 1;
end;
$$;

-- A deliberately narrow patient-facing directory: no phone/profile fields.
create function public.get_clinic_therapists(p_clinic_id uuid)
returns table (
  therapist_id uuid,
  full_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;
  if not public.is_clinic_member(p_clinic_id) then
    raise exception 'Active clinic membership required';
  end if;

  return query
  select m.user_id, pr.full_name
  from public.clinic_memberships m
  join public.profiles pr on pr.id = m.user_id
  where m.clinic_id = p_clinic_id
    and m.active
    and m.role = 'physiotherapist'
  order by pr.full_name, m.user_id;
end;
$$;

create function public.create_treatment_plan(
  p_clinic_id uuid,
  p_patient_id uuid,
  p_therapist_id uuid,
  p_title text,
  p_prescribed_sessions integer,
  p_starts_on date default current_date,
  p_ends_on date default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan_id uuid;
  v_is_manager boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  v_is_manager := public.has_clinic_role(
    p_clinic_id, array['admin', 'auxiliary']::public.app_role[]
  );
  if not v_is_manager and not (
    public.has_clinic_role(p_clinic_id, array['physiotherapist']::public.app_role[])
    and public.is_assigned_therapist(p_clinic_id, p_patient_id)
  ) then
    raise exception 'Staff assigned to this patient required';
  end if;

  if p_therapist_id is not null and not exists (
    select 1 from public.clinic_memberships m
    where m.clinic_id = p_clinic_id
      and m.user_id = p_therapist_id
      and m.active
      and m.role = 'physiotherapist'
  ) then
    raise exception 'Plan therapist is not an active clinic physiotherapist';
  end if;
  if not v_is_manager and p_therapist_id is not null
     and p_therapist_id <> (select auth.uid()) then
    raise exception 'A physiotherapist can only assign themselves to a plan';
  end if;

  insert into public.treatment_plans
    (clinic_id, patient_id, therapist_id, title, prescribed_sessions,
     starts_on, ends_on, created_by)
  values
    (p_clinic_id, p_patient_id, p_therapist_id, p_title, p_prescribed_sessions,
     coalesce(p_starts_on, current_date), p_ends_on, (select auth.uid()))
  returning id into v_plan_id;

  insert into public.treatment_sessions
    (clinic_id, plan_id, session_number)
  select p_clinic_id, v_plan_id, generated.session_no
  from generate_series(1, p_prescribed_sessions) as generated(session_no);

  return v_plan_id;
end;
$$;

create function public.set_appointment_status(
  p_appointment_id uuid,
  p_new_status public.appointment_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_appointment public.appointments%rowtype;
  v_is_staff boolean;
  v_allowed boolean := false;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select * into v_appointment
  from public.appointments a
  where a.id = p_appointment_id
  for update;
  if not found then
    raise exception 'Appointment not found';
  end if;

  v_is_staff :=
    public.has_clinic_role(v_appointment.clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      v_appointment.therapist_id = (select auth.uid())
      and public.has_clinic_role(
        v_appointment.clinic_id, array['physiotherapist']::public.app_role[]
      )
    );

  if not v_is_staff then
    if public.is_patient_owner(v_appointment.clinic_id, v_appointment.patient_id)
       and p_new_status = 'cancelled'
       and v_appointment.status in ('pending', 'confirmed') then
      v_allowed := true;
    end if;
  elsif
    (v_appointment.status = 'pending'
      and p_new_status in ('confirmed', 'cancelled'))
    or (v_appointment.status = 'confirmed'
      and p_new_status in ('in_progress', 'cancelled', 'no_show'))
    or (v_appointment.status = 'in_progress'
      and p_new_status in ('completed', 'no_show'))
  then
    v_allowed := true;
  end if;

  if not v_allowed then
    raise exception 'Status transition is not permitted';
  end if;

  update public.appointments
  set status = p_new_status, updated_at = now()
  where id = p_appointment_id;

  if p_new_status = 'completed' then
    update public.treatment_sessions
    set status = 'completed', completed_at = now()
    where appointment_id = p_appointment_id;
  elsif p_new_status = 'no_show' then
    update public.treatment_sessions
    set status = 'missed'
    where appointment_id = p_appointment_id;
  elsif p_new_status = 'cancelled' then
    update public.treatment_sessions
    set appointment_id = null, status = 'planned'
    where appointment_id = p_appointment_id;
  end if;
end;
$$;

create function public.record_clinical_note(
  p_clinic_id uuid,
  p_patient_id uuid,
  p_appointment_id uuid,
  p_reason text,
  p_observations text,
  p_recommendations text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_note_id uuid;
  v_is_auxiliary boolean;
  v_is_assigned_physiotherapist boolean;
  v_appointment_therapist_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  v_is_auxiliary := public.has_clinic_role(
    p_clinic_id, array['auxiliary']::public.app_role[]
  );
  v_is_assigned_physiotherapist :=
    public.has_clinic_role(p_clinic_id, array['physiotherapist']::public.app_role[])
    and public.is_assigned_therapist(p_clinic_id, p_patient_id);
  if not v_is_auxiliary and not v_is_assigned_physiotherapist then
    raise exception 'Auxiliary or assigned physiotherapist role required';
  end if;

  if p_appointment_id is not null then
    select a.therapist_id into v_appointment_therapist_id
    from public.appointments a
    where a.id = p_appointment_id
      and a.clinic_id = p_clinic_id
      and a.patient_id = p_patient_id;
    if not found then
      raise exception 'Appointment does not match the clinic and patient';
    end if;
    if v_is_assigned_physiotherapist and not v_is_auxiliary
       and v_appointment_therapist_id <> (select auth.uid()) then
      raise exception 'Physiotherapists can only note their own appointments';
    end if;
  end if;

  insert into public.clinical_notes
    (clinic_id, patient_id, appointment_id, author_id, reason, observations, recommendations)
  values
    (p_clinic_id, p_patient_id, p_appointment_id, (select auth.uid()),
     p_reason, p_observations, p_recommendations)
  returning id into v_note_id;
  return v_note_id;
end;
$$;

create function public.create_review(
  p_clinic_id uuid,
  p_patient_id uuid,
  p_appointment_id uuid,
  p_rating smallint,
  p_comment text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_review_id uuid;
begin
  if not public.is_patient_owner(p_clinic_id, p_patient_id) then
    raise exception 'Patient account required';
  end if;
  if not exists (
    select 1 from public.appointments a
    where a.id = p_appointment_id
      and a.clinic_id = p_clinic_id
      and a.patient_id = p_patient_id
      and a.status = 'completed'
  ) then
    raise exception 'A review requires a completed appointment';
  end if;

  insert into public.reviews
    (clinic_id, patient_id, appointment_id, author_id, rating, comment)
  values
    (p_clinic_id, p_patient_id, p_appointment_id, (select auth.uid()),
     p_rating, nullif(btrim(p_comment), ''))
  returning id into v_review_id;
  return v_review_id;
end;
$$;

-- The accepted policy version comes from trusted clinic configuration, not
-- user_metadata or an arbitrary client-supplied timestamp/version.
create function public.record_patient_consent(p_clinic_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patient_id uuid;
  v_policy_version text;
  v_consent_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select p.id, c.consent_policy_version
    into v_patient_id, v_policy_version
  from public.patients p
  join public.clinics c on c.id = p.clinic_id
  join public.clinic_memberships m
    on m.clinic_id = p.clinic_id and m.user_id = p.user_id
  where p.clinic_id = p_clinic_id
    and p.user_id = (select auth.uid())
    and m.active
    and m.role = 'patient';

  if v_patient_id is null then
    raise exception 'No patient profile linked to this account in the clinic';
  end if;
  if v_policy_version is null then
    raise exception 'No consent policy version has been configured for this clinic';
  end if;

  insert into public.patient_consents
    (clinic_id, patient_id, subject_user_id, policy_version, captured_by)
  values
    (p_clinic_id, v_patient_id, (select auth.uid()), v_policy_version, (select auth.uid()))
  on conflict (patient_id, policy_version) do nothing
  returning id into v_consent_id;

  if v_consent_id is null then
    select pc.id into v_consent_id
    from public.patient_consents pc
    where pc.patient_id = v_patient_id
      and pc.policy_version = v_policy_version;
  end if;
  return v_consent_id;
end;
$$;

alter table public.clinics enable row level security;
alter table public.profiles enable row level security;
alter table public.clinic_memberships enable row level security;
alter table public.patients enable row level security;
alter table public.patient_consents enable row level security;
alter table public.patient_therapists enable row level security;
alter table public.therapist_availability enable row level security;
alter table public.treatment_plans enable row level security;
alter table public.treatment_sessions enable row level security;
alter table public.appointments enable row level security;
alter table public.clinical_notes enable row level security;
alter table public.reviews enable row level security;
alter table public.finance_entries enable row level security;
alter table public.audit_events enable row level security;

create policy clinics_member_read on public.clinics
  for select to authenticated
  using (public.is_clinic_member(id));
create policy clinics_admin_update on public.clinics
  for update to authenticated
  using (public.has_clinic_role(id, array['admin']::public.app_role[]))
  with check (public.has_clinic_role(id, array['admin']::public.app_role[]));

create policy profiles_self_read on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_staff_read on public.profiles
  for select to authenticated
  using (exists (
    select 1
    from public.clinic_memberships target
    where target.user_id = profiles.id
      and target.active
      and public.has_clinic_role(
        target.clinic_id, array['admin', 'auxiliary', 'physiotherapist']::public.app_role[]
      )
  ));
create policy profiles_self_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy memberships_same_clinic_read on public.clinic_memberships
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.has_clinic_role(
      clinic_id, array['admin', 'auxiliary', 'physiotherapist']::public.app_role[]
    )
  );

create policy patients_staff_read on public.patients
  for select to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
      and public.is_assigned_therapist(clinic_id, id)
    )
  );
create policy patients_patient_read on public.patients
  for select to authenticated using (public.is_patient_owner(clinic_id, id));
create policy patients_staff_create on public.patients
  for insert to authenticated
  with check (
    user_id is null
    and created_by = (select auth.uid())
    and (
      public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
      or public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    )
  );
create policy patients_staff_update on public.patients
  for update to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
      and public.is_assigned_therapist(clinic_id, id)
    )
  )
  with check (
    public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
      and public.is_assigned_therapist(clinic_id, id)
    )
  );

create policy patient_consents_patient_read on public.patient_consents
  for select to authenticated
  using (public.is_patient_owner(clinic_id, patient_id));
create policy patient_consents_admin_read on public.patient_consents
  for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin']::public.app_role[]));

create policy patient_therapists_staff_read on public.patient_therapists
  for select to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      therapist_id = (select auth.uid())
      and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    )
    or public.is_patient_owner(clinic_id, patient_id)
  );
create policy patient_therapists_admin_insert on public.patient_therapists
  for insert to authenticated
  with check (
    public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
    and exists (
      select 1 from public.clinic_memberships target
      where target.clinic_id = patient_therapists.clinic_id
        and target.user_id = patient_therapists.therapist_id
        and target.active
        and target.role = 'physiotherapist'
    )
    and assigned_by = (select auth.uid())
  );
create policy patient_therapists_admin_delete on public.patient_therapists
  for delete to authenticated
  using (public.has_clinic_role(clinic_id, array['admin']::public.app_role[]));

create policy availability_member_read on public.therapist_availability
  for select to authenticated using (public.is_clinic_member(clinic_id));
create policy availability_staff_insert on public.therapist_availability
  for insert to authenticated
  with check (
    (
      public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
      or (
        therapist_id = (select auth.uid())
        and public.has_clinic_role(
          clinic_id, array['physiotherapist']::public.app_role[]
        )
      )
    )
    and exists (
      select 1 from public.clinic_memberships target
      where target.clinic_id = therapist_availability.clinic_id
        and target.user_id = therapist_availability.therapist_id
        and target.active
        and target.role = 'physiotherapist'
    )
  );
create policy availability_staff_update on public.therapist_availability
  for update to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
    or (
      therapist_id = (select auth.uid())
      and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    )
  )
  with check (
    (
      public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
      or (
        therapist_id = (select auth.uid())
        and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
      )
    )
    and exists (
      select 1 from public.clinic_memberships target
      where target.clinic_id = therapist_availability.clinic_id
        and target.user_id = therapist_availability.therapist_id
        and target.active
        and target.role = 'physiotherapist'
    )
  );
create policy availability_staff_delete on public.therapist_availability
  for delete to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
    or (
      therapist_id = (select auth.uid())
      and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    )
  );

create policy treatment_plans_read on public.treatment_plans
  for select to authenticated
  using (
    public.is_patient_owner(clinic_id, patient_id)
    or public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
      and public.is_assigned_therapist(clinic_id, patient_id)
    )
  );
create policy treatment_plans_staff_insert on public.treatment_plans
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
      or (
        public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
        and public.is_assigned_therapist(clinic_id, patient_id)
      )
    )
  );

create policy treatment_sessions_read on public.treatment_sessions
  for select to authenticated
  using (exists (
    select 1 from public.treatment_plans p
    where p.id = treatment_sessions.plan_id
      and p.clinic_id = treatment_sessions.clinic_id
      and (
        public.is_patient_owner(p.clinic_id, p.patient_id)
        or public.has_clinic_role(p.clinic_id, array['admin', 'auxiliary']::public.app_role[])
        or (
          public.has_clinic_role(p.clinic_id, array['physiotherapist']::public.app_role[])
          and public.is_assigned_therapist(p.clinic_id, p.patient_id)
        )
      )
  ));

create policy appointments_staff_read on public.appointments
  for select to authenticated
  using (
    public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[])
    or (
      therapist_id = (select auth.uid())
      and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    )
  );
create policy appointments_patient_read on public.appointments
  for select to authenticated using (public.is_patient_owner(clinic_id, patient_id));

create policy clinical_notes_assigned_read on public.clinical_notes
  for select to authenticated
  using (public.is_assigned_therapist(clinic_id, patient_id));
create policy clinical_notes_patient_read on public.clinical_notes
  for select to authenticated using (public.is_patient_owner(clinic_id, patient_id));
create policy clinical_notes_assigned_insert on public.clinical_notes
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.has_clinic_role(clinic_id, array['physiotherapist']::public.app_role[])
    and public.is_assigned_therapist(clinic_id, patient_id)
    and (
      appointment_id is null
      or exists (
        select 1 from public.appointments a
        where a.id = clinical_notes.appointment_id
          and a.clinic_id = clinical_notes.clinic_id
          and a.patient_id = clinical_notes.patient_id
          and a.therapist_id = (select auth.uid())
      )
    )
  );
create policy clinical_notes_auxiliary_insert on public.clinical_notes
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.has_clinic_role(clinic_id, array['auxiliary']::public.app_role[])
    and (
      appointment_id is null
      or exists (
        select 1 from public.appointments a
        where a.id = clinical_notes.appointment_id
          and a.clinic_id = clinical_notes.clinic_id
          and a.patient_id = clinical_notes.patient_id
      )
    )
  );

create policy reviews_patient_read on public.reviews
  for select to authenticated
  using (
    public.is_patient_owner(clinic_id, patient_id)
    or public.has_clinic_role(
      clinic_id, array['admin', 'auxiliary', 'physiotherapist']::public.app_role[]
    )
  );
create policy reviews_patient_insert on public.reviews
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and public.is_patient_owner(clinic_id, patient_id)
    and exists (
      select 1 from public.appointments a
      where a.id = reviews.appointment_id
        and a.clinic_id = reviews.clinic_id
        and a.patient_id = reviews.patient_id
        and a.status = 'completed'
    )
  );

create policy finance_admin_read on public.finance_entries
  for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin']::public.app_role[]));
create policy finance_admin_insert on public.finance_entries
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.has_clinic_role(clinic_id, array['admin']::public.app_role[])
  );

create policy audit_admin_read on public.audit_events
  for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin']::public.app_role[]));

-- Remove ambient table privileges, then grant only the required client surface.
revoke all on public.clinics, public.profiles, public.clinic_memberships,
  public.patients, public.patient_consents, public.patient_therapists, public.therapist_availability,
  public.treatment_plans, public.treatment_sessions, public.appointments,
  public.clinical_notes, public.reviews, public.finance_entries, public.audit_events
  from anon, authenticated;

grant select on public.clinics, public.profiles, public.clinic_memberships,
  public.patients, public.patient_consents, public.patient_therapists, public.therapist_availability,
  public.treatment_plans, public.treatment_sessions, public.appointments,
  public.clinical_notes, public.reviews, public.finance_entries, public.audit_events
  to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant update (name, timezone) on public.clinics to authenticated;
grant insert (clinic_id, full_name, birth_date, phone) on public.patients to authenticated;
grant update (full_name, birth_date, phone) on public.patients to authenticated;
grant insert, update, delete on public.therapist_availability to authenticated;
grant insert (clinic_id, patient_id, therapist_id, assigned_by)
  on public.patient_therapists to authenticated;
grant delete on public.patient_therapists to authenticated;
grant insert (
  clinic_id, patient_id, appointment_id, author_id, reason, observations, recommendations
) on public.clinical_notes to authenticated;
grant insert (
  clinic_id, patient_id, appointment_id, author_id, rating, comment
) on public.reviews to authenticated;
grant insert (
  clinic_id, entry_type, amount_cop, category, description, occurred_on, created_by
) on public.finance_entries to authenticated;

revoke all on function public.is_clinic_member(uuid) from public, anon;
revoke all on function public.has_clinic_role(uuid, public.app_role[]) from public, anon;
revoke all on function public.is_patient_owner(uuid, uuid) from public, anon;
revoke all on function public.is_assigned_therapist(uuid, uuid) from public, anon;
revoke all on function public.create_profile_for_new_user() from public, anon, authenticated;
revoke all on function public.prevent_patient_account_relink() from public, anon, authenticated;
revoke all on function public.record_appointment_audit() from public, anon, authenticated;
revoke all on function public.record_clinical_note_audit() from public, anon, authenticated;
revoke all on function public.record_finance_audit() from public, anon, authenticated;
revoke all on function public.record_patient_consent_audit() from public, anon, authenticated;
revoke all on function public.set_clinic_member_role(uuid, uuid, public.app_role)
  from public, anon;
revoke all on function public.register_patient(uuid, boolean) from public, anon;
revoke all on function public.book_appointment_for_patient(
  uuid, uuid, uuid, timestamptz, timestamptz, text, uuid
) from public, anon;
revoke all on function public.book_appointment(
  uuid, uuid, timestamptz, timestamptz, text, uuid
) from public, anon;
revoke all on function public.get_available_slots(uuid, date, integer)
  from public, anon;
revoke all on function public.get_clinic_therapists(uuid) from public, anon;
revoke all on function public.create_treatment_plan(
  uuid, uuid, uuid, text, integer, date, date
) from public, anon;
revoke all on function public.set_appointment_status(uuid, public.appointment_status)
  from public, anon;
revoke all on function public.record_clinical_note(
  uuid, uuid, uuid, text, text, text
) from public, anon;
revoke all on function public.create_review(uuid, uuid, uuid, smallint, text)
  from public, anon;
revoke all on function public.record_patient_consent(uuid) from public, anon;

grant execute on function public.is_clinic_member(uuid) to authenticated;
grant execute on function public.has_clinic_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.is_patient_owner(uuid, uuid) to authenticated;
grant execute on function public.is_assigned_therapist(uuid, uuid) to authenticated;
grant execute on function public.set_clinic_member_role(uuid, uuid, public.app_role)
  to authenticated;
grant execute on function public.register_patient(uuid, boolean) to authenticated;
grant execute on function public.book_appointment_for_patient(
  uuid, uuid, uuid, timestamptz, timestamptz, text, uuid
) to authenticated;
grant execute on function public.book_appointment(
  uuid, uuid, timestamptz, timestamptz, text, uuid
) to authenticated;
grant execute on function public.get_available_slots(uuid, date, integer)
  to authenticated;
grant execute on function public.get_clinic_therapists(uuid) to authenticated;
grant execute on function public.create_treatment_plan(
  uuid, uuid, uuid, text, integer, date, date
) to authenticated;
grant execute on function public.set_appointment_status(uuid, public.appointment_status)
  to authenticated;
grant execute on function public.record_clinical_note(
  uuid, uuid, uuid, text, text, text
) to authenticated;
grant execute on function public.create_review(uuid, uuid, uuid, smallint, text)
  to authenticated;
grant execute on function public.record_patient_consent(uuid) to authenticated;

-- Sequences are not exposed to application roles; identity values are generated internally.
revoke all on sequence public.audit_events_id_seq from public, anon, authenticated;
