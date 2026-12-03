export const appointmentStatuses = [
  'pending',
  'confirmed',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
] as const

export type AppointmentStatus = (typeof appointmentStatuses)[number]

export type AppointmentItem = {
  id: string
  clinic_id: string
  patient_id: string
  therapist_id: string
  starts_at: string
  ends_at: string
  reason: string | null
  status: AppointmentStatus
  patient_name: string
  therapist_name: string
}

export type AvailableSlot = {
  therapist_id: string
  therapist_name: string
  starts_at: string
  ends_at: string
}

export const statusLabels: Record<AppointmentStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  in_progress: 'En curso',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No asistió',
}
