import { supabase } from '../../lib/supabase'

export type PatientRecord = {
  id: string
  clinic_id: string
  user_id: string | null
  full_name: string
  document_number: string | null
  birth_date: string | null
  phone: string | null
  archived_at: string | null
  created_at: string
}

export type TreatmentPlanRecord = {
  id: string
  clinic_id: string
  patient_id: string
  therapist_id: string | null
  title: string
  prescribed_sessions: number
  starts_on: string
  ends_on: string | null
  created_at: string
}

export type TreatmentSessionRecord = {
  id: string
  plan_id: string
  session_number: number
  status: 'planned' | 'booked' | 'completed' | 'missed' | 'cancelled'
  appointment_id: string | null
  completed_at: string | null
}

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listPatients(clinicId: string, search = '') {
  let query = client()
    .from('patients')
    .select('id, clinic_id, user_id, full_name, document_number, birth_date, phone, archived_at, created_at')
    .eq('clinic_id', clinicId)
    .is('archived_at', null)
    .order('full_name', { ascending: true })

  const searchTerm = search.trim().replace(/[^a-zA-Z0-9 áéíóúÁÉÍÓÚñÑ-]/g, '')
  if (searchTerm) {
    query = query.or(`full_name.ilike.%${searchTerm}%,document_number.ilike.%${searchTerm}%`)
  }

  const { data, error } = await query
  if (error) throw new Error(`No se pudo cargar el directorio de pacientes: ${error.message}`)
  return data ?? []
}

export async function getPatient(clinicId: string, patientId: string) {
  const { data, error } = await client()
    .from('patients')
    .select('id, clinic_id, user_id, full_name, document_number, birth_date, phone, archived_at, created_at')
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
    .maybeSingle()
  if (error) throw new Error(`No se pudo cargar el paciente: ${error.message}`)
  return data
}

export async function createPatient(input: {
  clinicId: string
  fullName: string
  documentNumber: string
  phone: string
  birthDate?: string
}) {
  const { data, error } = await client()
    .from('patients')
    .insert({
      clinic_id: input.clinicId,
      full_name: input.fullName.trim(),
      document_number: normalizeDocumentNumber(input.documentNumber),
      phone: input.phone.trim() || null,
      birth_date: input.birthDate || null,
    })
    .select('id')
    .single()
  if (error) throw new Error(`No se pudo registrar el paciente: ${error.message}`)
  return data.id
}

export async function updatePatient(input: {
  clinicId: string
  patientId: string
  fullName: string
  documentNumber: string
  phone: string
  birthDate?: string
}) {
  const { error } = await client()
    .from('patients')
    .update({
      full_name: input.fullName.trim(),
      document_number: normalizeDocumentNumber(input.documentNumber),
      phone: input.phone.trim() || null,
      birth_date: input.birthDate || null,
    })
    .eq('clinic_id', input.clinicId)
    .eq('id', input.patientId)
  if (error) throw new Error(`No se pudo actualizar el paciente: ${error.message}`)
}

export async function setPatientArchived(clinicId: string, patientId: string, archived: boolean) {
  const { error } = await client()
    .from('patients')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('clinic_id', clinicId)
    .eq('id', patientId)
  if (error) throw new Error(`No se pudo ${archived ? 'archivar' : 'restaurar'} el paciente: ${error.message}`)
}

function normalizeDocumentNumber(value: string) {
  return value.replace(/\D/g, '')
}

export async function listPatientTherapistIds(clinicId: string, patientId: string) {
  const { data, error } = await client()
    .from('patient_therapists')
    .select('therapist_id')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
  if (error) throw new Error(`No se pudo consultar el equipo asignado: ${error.message}`)
  return (data ?? []).map((assignment) => assignment.therapist_id)
}

export async function assignPatientTherapist(clinicId: string, patientId: string, therapistId: string) {
  const { error } = await client().from('patient_therapists').insert({
    clinic_id: clinicId,
    patient_id: patientId,
    therapist_id: therapistId,
  })
  if (error) throw new Error(`No se pudo asignar el fisioterapeuta: ${error.message}`)
}

export async function removePatientTherapist(clinicId: string, patientId: string, therapistId: string) {
  const { error } = await client()
    .from('patient_therapists')
    .delete()
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
    .eq('therapist_id', therapistId)
  if (error) throw new Error(`No se pudo retirar la asignación: ${error.message}`)
}

export async function getOwnPatient(clinicId: string) {
  const { data: userData, error: userError } = await client().auth.getUser()
  if (userError) throw new Error(`No se pudo validar tu sesión: ${userError.message}`)
  if (!userData.user) throw new Error('Inicia sesión para consultar tu expediente.')

  const { data, error } = await client()
    .from('patients')
    .select('id, clinic_id, user_id, full_name, document_number, birth_date, phone, archived_at, created_at')
    .eq('clinic_id', clinicId)
    .eq('user_id', userData.user.id)
    .maybeSingle()
  if (error) throw new Error(`No se pudo cargar tu registro de paciente: ${error.message}`)
  return data
}

export async function listTreatmentPlans(clinicId: string, patientId?: string) {
  let query = client()
    .from('treatment_plans')
    .select('id, clinic_id, patient_id, therapist_id, title, prescribed_sessions, starts_on, ends_on, created_at')
    .eq('clinic_id', clinicId)
    .order('created_at', { ascending: false })
  if (patientId) query = query.eq('patient_id', patientId)
  const { data, error } = await query
  if (error) throw new Error(`No se pudieron cargar los planes: ${error.message}`)
  return data ?? []
}

export async function listTreatmentSessions(clinicId: string, planIds: string[]) {
  if (planIds.length === 0) return []
  const { data, error } = await client()
    .from('treatment_sessions')
    .select('id, plan_id, session_number, status, appointment_id, completed_at')
    .eq('clinic_id', clinicId)
    .in('plan_id', planIds)
    .order('session_number', { ascending: true })
  if (error) throw new Error(`No se pudieron cargar las sesiones del plan: ${error.message}`)
  return data ?? []
}

export async function createTreatmentPlan(input: {
  clinicId: string
  patientId: string
  therapistId: string | null
  title: string
  sessions: number
  startsOn: string
  endsOn?: string
}) {
  const { data, error } = await client().rpc('create_treatment_plan', {
    p_clinic_id: input.clinicId,
    p_patient_id: input.patientId,
    p_therapist_id: input.therapistId,
    p_title: input.title.trim(),
    p_prescribed_sessions: input.sessions,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn || null,
  })
  if (error) throw new Error(`No se pudo crear el plan: ${error.message}`)
  return data
}
