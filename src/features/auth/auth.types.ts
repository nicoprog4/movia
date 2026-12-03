export const appRoles = ['admin', 'auxiliary', 'physiotherapist', 'patient'] as const

export type AppRole = (typeof appRoles)[number]

export type UserProfile = {
  id: string
  full_name: string
  role: AppRole
  phone: string | null
  clinic_id: string
  clinic_name: string
  timezone: string
}

export function parseUserProfile(value: unknown): UserProfile | null {
  if (!value || typeof value !== 'object') return null
  const profile = value as Record<string, unknown>
  const role = appRoles.find((candidate) => candidate === profile.role)
  if (
    typeof profile.id !== 'string'
    || typeof profile.full_name !== 'string'
    || !role
    || (profile.phone !== null && typeof profile.phone !== 'string')
    || typeof profile.clinic_id !== 'string'
    || typeof profile.clinic_name !== 'string'
    || typeof profile.timezone !== 'string'
  ) return null

  return {
    id: profile.id,
    full_name: profile.full_name,
    role,
    phone: profile.phone,
    clinic_id: profile.clinic_id,
    clinic_name: profile.clinic_name,
    timezone: profile.timezone,
  }
}

export const roleLabels: Record<AppRole, string> = {
  admin: 'Administrador',
  auxiliary: 'Auxiliar',
  physiotherapist: 'Fisioterapeuta',
  patient: 'Paciente',
}
