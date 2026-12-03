import { clinicId, publicSupabase } from '../../lib/supabase'

export type PublicBookingInfo = {
  clinic_name: string
  timezone: string
  privacy_policy_url: string | null
  booking_ready: boolean
}

export type PublicSlot = {
  therapist_id: string
  therapist_name: string
  starts_at: string
  ends_at: string
}

function bookingRpcError(message: string, code: string | undefined) {
  if (code === 'PGRST202' || message.includes('Could not find the function')) {
    return new Error('Falta aplicar la migración supabase/migrations/20261203152300_guest_booking.sql en este proyecto Supabase. Después recarga el esquema de la API.')
  }
  return new Error(`No se pudo consultar la configuración de reservas: ${message}`)
}

function client() {
  if (!publicSupabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  if (!clinicId) throw new Error('Falta configurar VITE_CLINIC_ID para el consultorio.')
  return publicSupabase
}

export async function getPublicBookingInfo(): Promise<PublicBookingInfo | null> {
  const { data, error } = await client().rpc('get_public_booking_info', { p_clinic_id: clinicId })
  if (error) throw bookingRpcError(error.message, error.code)
  return data?.[0] ?? null
}

export async function getPublicAvailableSlots(date: string): Promise<PublicSlot[]> {
  const { data, error } = await client().rpc('get_public_available_slots', {
    p_clinic_id: clinicId,
    p_date: date,
    p_duration_minutes: 60,
  })
  if (error) throw new Error(`No se pudieron consultar los horarios: ${error.message}`)
  return data ?? []
}

export async function bookGuestAppointment(input: {
  fullName: string
  documentNumber: string
  phone: string
  slot: PublicSlot
}) {
  const { error } = await client().rpc('book_guest_appointment', {
    p_clinic_id: clinicId,
    p_full_name: input.fullName,
    p_document_number: input.documentNumber.replace(/\D/g, ''),
    p_phone: input.phone,
    p_therapist_id: input.slot.therapist_id,
    p_starts_at: input.slot.starts_at,
    p_ends_at: input.slot.ends_at,
    p_accept_privacy: true,
    p_reason: null,
  })
  if (error) throw new Error(`No se pudo solicitar la cita: ${error.message}`)
}
