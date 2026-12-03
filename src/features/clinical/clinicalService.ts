import { supabase } from '../../lib/supabase'

export type ClinicalNoteRecord = {
  id: string
  clinic_id: string
  patient_id: string
  appointment_id: string | null
  author_id: string
  reason: string
  observations: string
  recommendations: string | null
  created_at: string
}

export type PatientReview = {
  id: string
  appointment_id: string
  rating: number
  comment: string | null
  created_at: string
}

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listClinicalNotes(clinicId: string) {
  const { data, error } = await client()
    .from('clinical_notes')
    .select('id, clinic_id, patient_id, appointment_id, author_id, reason, observations, recommendations, created_at')
    .eq('clinic_id', clinicId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw new Error(`No se pudieron cargar las notas clínicas: ${error.message}`)
  return data ?? []
}

export async function createClinicalNote(input: {
  clinicId: string
  patientId: string
  appointmentId?: string
  reason: string
  observations: string
  recommendations?: string
}) {
  const { data, error } = await client().rpc('record_clinical_note', {
    p_clinic_id: input.clinicId,
    p_patient_id: input.patientId,
    p_appointment_id: input.appointmentId || null,
    p_reason: input.reason.trim(),
    p_observations: input.observations.trim(),
    p_recommendations: input.recommendations?.trim() || null,
  })
  if (error) throw new Error(`No se pudo guardar la nota clínica: ${error.message}`)
  return data
}

export async function createReview(input: {
  clinicId: string
  patientId: string
  appointmentId: string
  rating: number
  comment?: string
}) {
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new Error('La calificación debe estar entre 1 y 5.')
  }
  const { data, error } = await client().rpc('create_review', {
    p_clinic_id: input.clinicId,
    p_patient_id: input.patientId,
    p_appointment_id: input.appointmentId,
    p_rating: input.rating,
    p_comment: input.comment?.trim() || null,
  })
  if (error) throw new Error(`No se pudo guardar la calificación: ${error.message}`)
  return data
}

export async function listPatientReviews(clinicId: string, patientId: string) {
  const { data, error } = await client()
    .from('reviews')
    .select('id, appointment_id, rating, comment, created_at')
    .eq('clinic_id', clinicId)
    .eq('patient_id', patientId)
  if (error) throw new Error(`No se pudieron cargar las calificaciones: ${error.message}`)
  return data ?? []
}
