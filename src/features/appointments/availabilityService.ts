import { supabase } from '../../lib/supabase'

export type TherapistAvailability = {
  id: string
  clinic_id: string
  therapist_id: string
  weekday: number
  starts_at: string
  ends_at: string
  effective_from: string
  effective_to: string | null
}

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listAvailability(clinicId: string) {
  const { data, error } = await client()
    .from('therapist_availability')
    .select('id, clinic_id, therapist_id, weekday, starts_at, ends_at, effective_from, effective_to')
    .eq('clinic_id', clinicId)
    .order('weekday', { ascending: true })
    .order('starts_at', { ascending: true })
  if (error) throw new Error(`No se pudo cargar la disponibilidad: ${error.message}`)
  return data ?? []
}

export async function createAvailability(input: {
  clinicId: string
  therapistId: string
  weekday: number
  startsAt: string
  endsAt: string
  effectiveFrom: string
  effectiveTo?: string
}) {
  const { error } = await client().from('therapist_availability').insert({
    clinic_id: input.clinicId,
    therapist_id: input.therapistId,
    weekday: input.weekday,
    starts_at: input.startsAt,
    ends_at: input.endsAt,
    effective_from: input.effectiveFrom,
    effective_to: input.effectiveTo || null,
  })
  if (error) throw new Error(`No se pudo guardar el horario: ${error.message}`)
}

export async function deleteAvailability(id: string) {
  const { error } = await client().from('therapist_availability').delete().eq('id', id)
  if (error) throw new Error(`No se pudo eliminar el horario: ${error.message}`)
}
