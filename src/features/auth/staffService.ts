import { supabase } from '../../lib/supabase'

export type StaffRole = 'auxiliary' | 'physiotherapist'
export type StaffMember = {
  user_id: string
  role: StaffRole
  active: boolean
  created_at: string
  full_name: string
  email: string
}

type StaffRequest =
  | { action: 'list'; clinicId: string }
  | { action: 'create'; clinicId: string; fullName: string; email: string; password: string; role: StaffRole }
  | { action: 'set-active'; clinicId: string; userId: string; active: boolean }

type StaffResponse = {
  members?: StaffMember[]
  user_id?: string
  email?: string
  role?: StaffRole
  active?: boolean
  error?: string
}

export async function manageStaff(input: StaffRequest): Promise<StaffResponse> {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  const { data, error } = await supabase.functions.invoke<StaffResponse>('manage-staff', { body: input })
  if (error) {
    let detail = error.message
    try {
      const context = error.context
      if (context instanceof Response) {
        const body = await context.json() as { error?: string }
        detail = body.error || detail
      }
    } catch (parseError) {
      detail = `${detail}; no se pudo interpretar la respuesta del servidor: ${parseError instanceof Error ? parseError.message : 'respuesta inválida'}`
    }
    throw new Error(`No se pudo administrar el equipo: ${detail}`)
  }
  if (!data) throw new Error('La función de administración no devolvió una respuesta.')
  if (data.error) throw new Error(data.error)
  return data
}
