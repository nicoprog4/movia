import { supabase } from '../../lib/supabase'
import type { AppointmentStatus } from './appointment.types'

export type ClinicTherapist = { therapist_id: string; full_name: string }

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listClinicTherapists(clinicId: string): Promise<ClinicTherapist[]> {
  const { data, error } = await client().rpc('get_clinic_therapists', { p_clinic_id: clinicId })
  if (error) throw new Error(`No se pudo consultar el equipo: ${error.message}`)
  return data ?? []
}

export async function getAvailableSlots(clinicId: string, date: string, durationMinutes = 60) {
  const { data, error } = await client().rpc('get_available_slots', {
    p_clinic_id: clinicId,
    p_date: date,
    p_duration_minutes: durationMinutes,
  })
  if (error) throw new Error(`No se pudo consultar la disponibilidad: ${error.message}`)
  return data ?? []
}

export async function listAppointments(clinicId: string, startsAt?: string, endsAt?: string) {
  let query = client()
    .from('appointments')
    .select('id, clinic_id, patient_id, therapist_id, starts_at, ends_at, reason, status')
    .eq('clinic_id', clinicId)
    .order('starts_at', { ascending: true })

  if (startsAt) query = query.gte('starts_at', startsAt)
  if (endsAt) query = query.lt('starts_at', endsAt)

  const { data, error } = await query
  if (error) throw new Error(`No se pudo cargar la agenda: ${error.message}`)
  if (!data?.length) return []

  const rows = data
  const patientIds = [...new Set(rows.map((row) => row.patient_id))]
  const [patientResult, therapistResult] = await Promise.all([
    client().from('patients').select('id, full_name').in('id', patientIds),
    listClinicTherapists(clinicId),
  ])
  if (patientResult.error) throw new Error(`No se pudieron cargar los pacientes de la agenda: ${patientResult.error.message}`)

  const patientNames = new Map<string, string>((patientResult.data ?? []).map((patient) => [patient.id, patient.full_name] as const))
  const therapistNames = new Map<string, string>(therapistResult.map((therapist) => [therapist.therapist_id, therapist.full_name] as const))

  return rows.map((row) => ({
    ...row,
    patient_name: patientNames.get(row.patient_id) ?? 'Paciente',
    therapist_name: therapistNames.get(row.therapist_id) ?? 'Fisioterapeuta',
  }))
}

export async function bookPatientAppointment(input: {
  clinicId: string
  therapistId: string
  startsAt: string
  endsAt: string
  reason: string
  treatmentSessionId?: string
}) {
  const { data, error } = await client().rpc('book_appointment', {
    p_clinic_id: input.clinicId,
    p_therapist_id: input.therapistId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_reason: input.reason,
    p_treatment_session_id: input.treatmentSessionId ?? null,
  })
  if (error) throw new Error(error.message)
  return data
}

export async function bookStaffAppointment(input: {
  clinicId: string
  patientId: string
  therapistId: string
  startsAt: string
  endsAt: string
  reason: string
  treatmentSessionId?: string
}) {
  const { data, error } = await client().rpc('book_appointment_for_patient', {
    p_clinic_id: input.clinicId,
    p_patient_id: input.patientId,
    p_therapist_id: input.therapistId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_reason: input.reason,
    p_treatment_session_id: input.treatmentSessionId ?? null,
  })
  if (error) throw new Error(error.message)
  return data
}

export async function updateAppointmentStatus(appointmentId: string, status: AppointmentStatus) {
  const { error } = await client().rpc('set_appointment_status', {
    p_appointment_id: appointmentId,
    p_new_status: status,
  })
  if (error) throw new Error(error.message)
}
