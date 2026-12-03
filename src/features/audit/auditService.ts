import { supabase } from '../../lib/supabase'

export type AuditEventRecord = {
  id: number
  clinic_id: string
  actor_id: string | null
  action: string
  entity: string
  entity_id: string | null
  details: Record<string, unknown>
  created_at: string
  actor_name: string | null
}

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listAuditEvents(clinicId: string): Promise<AuditEventRecord[]> {
  const { data, error } = await client()
    .from('audit_events')
    .select('id, clinic_id, actor_id, action, entity, entity_id, details, created_at')
    .eq('clinic_id', clinicId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) throw new Error(`No se pudo cargar la actividad: ${error.message}`)
  if (!data?.length) return []

  const actorIds = [...new Set(data.flatMap((event) => event.actor_id ? [event.actor_id] : []))]
  const { data: profiles, error: profileError } = actorIds.length
    ? await client().from('profiles').select('id, full_name').in('id', actorIds)
    : { data: [], error: null }
  if (profileError) throw new Error(`No se pudieron cargar los autores de la actividad: ${profileError.message}`)

  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name] as const))
  return data.map((event) => ({
    ...event,
    details: event.details && typeof event.details === 'object' && !Array.isArray(event.details)
      ? event.details as Record<string, unknown>
      : {},
    actor_name: event.actor_id ? names.get(event.actor_id) ?? 'Usuario del equipo' : 'Reserva pública',
  }))
}
