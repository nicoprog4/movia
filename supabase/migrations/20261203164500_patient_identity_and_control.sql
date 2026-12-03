alter table public.patients
  add column document_number text,
  add column archived_at timestamptz,
  add constraint patients_document_number_format
    check (document_number is null or document_number ~ '^[0-9]{5,15}$');

create unique index patients_clinic_document_number_uidx
  on public.patients (clinic_id, document_number)
  where document_number is not null;

alter table public.patient_therapists
  alter column assigned_by drop not null;

grant insert (clinic_id, full_name, document_number, birth_date, phone)
  on public.patients to authenticated;
grant update (full_name, document_number, birth_date, phone, archived_at)
  on public.patients to authenticated;

drop policy patients_staff_update on public.patients;
create policy patients_staff_update on public.patients
  for update to authenticated
  using (public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[]))
  with check (public.has_clinic_role(clinic_id, array['admin', 'auxiliary']::public.app_role[]));

create policy clinical_notes_admin_read on public.clinical_notes
  for select to authenticated
  using (public.has_clinic_role(clinic_id, array['admin']::public.app_role[]));

create or replace function public.prevent_patient_account_relink()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.user_id is not null and new.user_id is distinct from old.user_id then
    raise exception 'Patient account linkage is immutable; contact a trusted administrator';
  end if;
  return new;
end;
$$;

create function public.audit_patient_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif old.archived_at is null and new.archived_at is not null then
    v_action := 'archived';
  elsif old.archived_at is not null and new.archived_at is null then
    v_action := 'restored';
  else
    v_action := 'updated';
  end if;

  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (new.clinic_id, (select auth.uid()), v_action, 'patient', new.id, '{}'::jsonb);
  return new;
end;
$$;

create trigger patient_change_audit
after insert or update on public.patients
for each row execute function public.audit_patient_changes();

create function public.audit_availability_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.therapist_availability%rowtype;
  v_action text := lower(tg_op);
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (v_row.clinic_id, (select auth.uid()), v_action, 'availability', v_row.id, '{}'::jsonb);
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger availability_change_audit
after insert or update or delete on public.therapist_availability
for each row execute function public.audit_availability_changes();

create function public.audit_treatment_plan_creation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (new.clinic_id, (select auth.uid()), 'created', 'treatment_plan', new.id, '{}'::jsonb);
  return new;
end;
$$;

create trigger treatment_plan_creation_audit
after insert on public.treatment_plans
for each row execute function public.audit_treatment_plan_creation();

create function public.audit_patient_therapist_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.patient_therapists%rowtype;
  v_action text := lower(tg_op);
begin
  if tg_op = 'DELETE' then
    v_row := old;
  else
    v_row := new;
  end if;

  insert into public.audit_events
    (clinic_id, actor_id, action, entity, entity_id, details)
  values
    (v_row.clinic_id, (select auth.uid()), v_action, 'patient_therapist', v_row.patient_id,
     jsonb_build_object('therapist_id', v_row.therapist_id));
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger patient_therapist_change_audit
after insert or delete on public.patient_therapists
for each row execute function public.audit_patient_therapist_changes();

create function public.reject_archived_patient_records()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.patients p
    where p.clinic_id = new.clinic_id
      and p.id = new.patient_id
      and p.archived_at is not null
  ) then
    raise exception 'Archived patients cannot receive new appointments or treatment plans';
  end if;
  return new;
end;
$$;

create trigger appointments_reject_archived_patient
before insert or update of clinic_id, patient_id on public.appointments
for each row execute function public.reject_archived_patient_records();

create trigger plans_reject_archived_patient
before insert or update of clinic_id, patient_id on public.treatment_plans
for each row execute function public.reject_archived_patient_records();

create function public.book_guest_appointment(
  p_clinic_id uuid,
  p_full_name text,
  p_document_number text,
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
  v_document_number text;
  v_phone text;
  v_phone_digits text;
  v_existing_phone_digits text;
  v_duration_seconds integer;
  v_duration_minutes integer;
  v_start_local timestamp;
  v_end_local timestamp;
  v_patient_id uuid;
  v_existing_archived_at timestamptz;
  v_appointment_id uuid;
  v_treatment_session_id uuid;
  v_recent_guest_bookings integer;
begin
  if p_accept_privacy is distinct from true then
    raise exception 'Explicit acceptance of the privacy policy is required';
  end if;

  v_name := nullif(btrim(p_full_name), '');
  v_document_number := regexp_replace(coalesce(p_document_number, ''), '[^0-9]', '', 'g');
  v_phone := nullif(btrim(p_phone), '');
  if v_name is null or length(v_name) not between 2 and 160 then
    raise exception 'Enter a valid full name';
  end if;
  if length(v_document_number) not between 5 and 15 then
    raise exception 'Enter a valid identification number';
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
    and (
      regexp_replace(p.phone, '[^0-9]', '', 'g') = v_phone_digits
      or p.document_number = v_document_number
    )
    and gc.accepted_at > now() - interval '24 hours'
    and a.status in ('pending', 'confirmed', 'in_progress');
  if v_recent_guest_bookings >= 3 then
    raise exception 'Booking limit reached; contact the clinic';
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

  select p.id,
         regexp_replace(coalesce(p.phone, ''), '[^0-9]', '', 'g'),
         p.archived_at
  into v_patient_id, v_existing_phone_digits, v_existing_archived_at
  from public.patients p
  where p.clinic_id = p_clinic_id
    and p.document_number = v_document_number
  for update;

  if found then
    if v_existing_archived_at is not null
       or v_existing_phone_digits <> v_phone_digits then
      raise exception 'We could not verify these details; contact the clinic';
    end if;
  else
    insert into public.patients
      (clinic_id, user_id, full_name, document_number, phone, created_by)
    values
      (p_clinic_id, null, v_name, v_document_number, v_phone, null)
    returning id into v_patient_id;
  end if;

  insert into public.appointments (
    clinic_id, patient_id, therapist_id, starts_at, ends_at, reason, status, created_by
  )
  values (
    p_clinic_id, v_patient_id, p_therapist_id, p_starts_at, p_ends_at,
    nullif(btrim(p_reason), ''), 'pending', null
  )
  returning id into v_appointment_id;

  select s.id into v_treatment_session_id
  from public.treatment_sessions s
  join public.treatment_plans tp
    on tp.clinic_id = s.clinic_id and tp.id = s.plan_id
  where s.clinic_id = p_clinic_id
    and tp.patient_id = v_patient_id
    and s.status = 'planned'
    and tp.starts_on <= v_start_local::date
    and (tp.ends_on is null or tp.ends_on >= v_start_local::date)
    and (tp.therapist_id is null or tp.therapist_id = p_therapist_id)
  order by tp.created_at, s.session_number
  limit 1
  for update of s skip locked;

  if found then
    update public.treatment_sessions
    set status = 'booked', appointment_id = v_appointment_id
    where id = v_treatment_session_id;
  end if;

  insert into public.patient_therapists
    (clinic_id, patient_id, therapist_id, assigned_by)
  values
    (p_clinic_id, v_patient_id, p_therapist_id, null)
  on conflict (clinic_id, patient_id, therapist_id) do nothing;

  insert into public.guest_booking_consents (
    clinic_id, patient_id, appointment_id, policy_version
  )
  values (p_clinic_id, v_patient_id, v_appointment_id, v_policy_version);
end;
$$;

revoke all on function public.book_guest_appointment(
  uuid, text, text, uuid, timestamptz, timestamptz, boolean, text
) from public, anon, authenticated;
revoke all on function public.book_guest_appointment(
  uuid, text, text, text, uuid, timestamptz, timestamptz, boolean, text
) from public, anon, authenticated;
grant execute on function public.book_guest_appointment(
  uuid, text, text, text, uuid, timestamptz, timestamptz, boolean, text
) to anon;

create function public.claim_patient_account(
  p_clinic_id uuid,
  p_document_number text,
  p_accept_current_policy boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_phone text;
  v_phone_digits text;
  v_phone_confirmed_at timestamptz;
  v_document_number text;
  v_policy_version text;
  v_patient_id uuid;
  v_patient_phone text;
  v_linked_user_id uuid;
  v_membership_role public.app_role;
  v_membership_active boolean;
begin
  if v_user_id is null then
    raise exception 'Phone verification is required';
  end if;
  if p_accept_current_policy is distinct from true then
    raise exception 'Accept the current privacy policy to continue';
  end if;

  select u.phone, u.phone_confirmed_at
    into v_phone, v_phone_confirmed_at
  from auth.users u
  where u.id = v_user_id;
  if not found or v_phone is null or v_phone_confirmed_at is null then
    raise exception 'Verify your phone number before linking the patient record';
  end if;

  v_phone_digits := regexp_replace(v_phone, '[^0-9]', '', 'g');
  v_document_number := regexp_replace(coalesce(p_document_number, ''), '[^0-9]', '', 'g');
  if length(v_document_number) not between 5 and 15 then
    raise exception 'Enter a valid identification number';
  end if;

  select c.consent_policy_version
    into v_policy_version
  from public.clinics c
  where c.id = p_clinic_id;
  if not found or nullif(btrim(v_policy_version), '') is null then
    raise exception 'Clinic privacy policy is not configured';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_clinic_id::text || ':' || v_document_number, 0)
  );

  select p.id, p.phone, p.user_id
    into v_patient_id, v_patient_phone, v_linked_user_id
  from public.patients p
  where p.clinic_id = p_clinic_id
    and p.document_number = v_document_number
    and p.archived_at is null
  for update;
  if not found then
    raise exception 'No active patient record matches these details';
  end if;

  if right(regexp_replace(coalesce(v_patient_phone, ''), '[^0-9]', '', 'g'), 10)
     <> right(v_phone_digits, 10) then
    raise exception 'The verified phone does not match the patient record';
  end if;
  if v_linked_user_id is not null and v_linked_user_id <> v_user_id then
    raise exception 'This patient record is already linked to another account';
  end if;

  select m.role, m.active
    into v_membership_role, v_membership_active
  from public.clinic_memberships m
  where m.clinic_id = p_clinic_id
    and m.user_id = v_user_id
  for update;
  if found and (v_membership_role <> 'patient' or not v_membership_active) then
    raise exception 'This account already has a different clinic role';
  end if;
  if not found then
    insert into public.clinic_memberships (clinic_id, user_id, role, active)
    values (p_clinic_id, v_user_id, 'patient', true);
  end if;

  update public.patients
  set user_id = v_user_id
  where clinic_id = p_clinic_id
    and id = v_patient_id;

  update public.profiles
  set full_name = (select p.full_name from public.patients p where p.id = v_patient_id),
      phone = v_phone,
      role = 'patient',
      updated_at = now()
  where id = v_user_id;

  insert into public.patient_consents
    (clinic_id, patient_id, subject_user_id, policy_version, captured_by)
  values
    (p_clinic_id, v_patient_id, v_user_id, v_policy_version, v_user_id)
  on conflict (patient_id, policy_version) do nothing;

  return v_patient_id;
end;
$$;

revoke all on function public.claim_patient_account(uuid, text, boolean)
  from public, anon, authenticated;
grant execute on function public.claim_patient_account(uuid, text, boolean)
  to authenticated;
revoke all on function public.register_patient(uuid, boolean)
  from public, anon, authenticated;
