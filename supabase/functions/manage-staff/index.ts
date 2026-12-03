import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

type StaffRole = 'auxiliary' | 'physiotherapist'
type RequestBody =
  | { action: 'list'; clinicId: string }
  | { action: 'create'; clinicId: string; email: string; fullName: string; password: string; role: StaffRole }
  | { action: 'set-active'; clinicId: string; userId: string; active: boolean }

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function isStaffRole(value: unknown): value is StaffRole {
  return value === 'auxiliary' || value === 'physiotherapist'
}

function defaultKeyFromSet(name: string) {
  const configured = Deno.env.get(name)
  if (!configured) return undefined
  const keys = JSON.parse(configured) as Record<string, string>
  return keys.default
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond({ error: 'Método no permitido.' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  let apiKey: string | undefined
  let secretKey: string | undefined
  try {
    apiKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
      ?? defaultKeyFromSet('SUPABASE_PUBLISHABLE_KEYS')
      ?? Deno.env.get('SUPABASE_ANON_KEY')
    secretKey = Deno.env.get('SUPABASE_SECRET_KEY')
      ?? defaultKeyFromSet('SUPABASE_SECRET_KEYS')
      ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'invalid key set'
    return respond({ error: `La configuración de claves de Supabase no es válida: ${detail}` }, 500)
  }
  if (!supabaseUrl || !apiKey || !secretKey) {
    return respond({ error: 'La función de administración del equipo no está configurada.' }, 500)
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Debes iniciar sesión.' }, 401)

  try {
    const body = await request.json() as RequestBody
    if (!body || typeof body.clinicId !== 'string' || !body.clinicId) {
      return respond({ error: 'Se requiere un consultorio válido.' }, 400)
    }

    const callerClient = createClient(supabaseUrl, apiKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: authorization } },
    })
    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: userData, error: authError } = await callerClient.auth.getUser()
    if (authError || !userData.user) return respond({ error: 'No se pudo verificar tu sesión.' }, 401)

    const { data: adminMembership, error: membershipError } = await adminClient
      .from('clinic_memberships')
      .select('role, active')
      .eq('clinic_id', body.clinicId)
      .eq('user_id', userData.user.id)
      .maybeSingle()
    if (membershipError) throw membershipError
    if (!adminMembership?.active || adminMembership.role !== 'admin') {
      return respond({ error: 'Solo un administrador activo puede gestionar el equipo.' }, 403)
    }

    if (body.action === 'list') {
      const { data: memberships, error: listError } = await adminClient
        .from('clinic_memberships')
        .select('user_id, role, active, created_at')
        .eq('clinic_id', body.clinicId)
        .in('role', ['auxiliary', 'physiotherapist'])
        .order('created_at', { ascending: true })
      if (listError) throw listError

      const members = await Promise.all((memberships ?? []).map(async (membership) => {
        const [{ data: profile, error: profileError }, { data: account, error: accountError }] = await Promise.all([
          adminClient.from('profiles').select('full_name').eq('id', membership.user_id).maybeSingle(),
          adminClient.auth.admin.getUserById(membership.user_id),
        ])
        if (profileError) throw profileError
        if (accountError) throw accountError
        return {
          user_id: membership.user_id,
          role: membership.role,
          active: membership.active,
          created_at: membership.created_at,
          full_name: profile?.full_name ?? '',
          email: account.user.email ?? '',
        }
      }))
      return respond({ members })
    }

    if (body.action === 'create') {
      if (!body.email || body.email.length > 254 || !body.email.includes('@')) {
        return respond({ error: 'Escribe un correo electrónico válido.' }, 400)
      }
      if (!body.fullName || body.fullName.trim().length < 2 || body.fullName.trim().length > 160) {
        return respond({ error: 'Escribe un nombre entre 2 y 160 caracteres.' }, 400)
      }
      if (!isStaffRole(body.role)) return respond({ error: 'Selecciona el rol de auxiliar o fisioterapeuta.' }, 400)
      if (!body.password || body.password.length < 12 || body.password.length > 128) {
        return respond({ error: 'Usa una contraseña temporal de al menos 12 caracteres.' }, 400)
      }

      const { data: created, error: createError } = await adminClient.auth.admin.createUser({
        email: body.email.trim().toLowerCase(),
        password: body.password,
        email_confirm: true,
        user_metadata: { full_name: body.fullName.trim() },
      })
      if (createError) throw createError

      const { error: insertError } = await adminClient.from('clinic_memberships').insert({
        clinic_id: body.clinicId,
        user_id: created.user.id,
        role: body.role,
        active: true,
      })
      if (insertError) {
        const { error: cleanupError } = await adminClient.auth.admin.deleteUser(created.user.id)
        if (cleanupError) {
          return respond({ error: `No se pudo asignar el rol y tampoco eliminar la cuenta incompleta: ${insertError.message}; ${cleanupError.message}` }, 500)
        }
        throw insertError
      }

      const { error: auditError } = await adminClient.from('audit_events').insert({
        clinic_id: body.clinicId,
        actor_id: userData.user.id,
        action: 'created',
        entity: 'staff_access',
        entity_id: created.user.id,
        details: { role: body.role },
      })
      if (auditError) {
        return respond({ error: `La cuenta se creó, pero no se pudo guardar su auditoría. Actualiza el equipo antes de volver a intentarlo: ${auditError.message}` }, 500)
      }

      return respond({ user_id: created.user.id, email: created.user.email, role: body.role }, 201)
    }

    if (body.action === 'set-active') {
      if (!body.userId || typeof body.active !== 'boolean') {
        return respond({ error: 'Se requiere un usuario y su estado de acceso.' }, 400)
      }
      if (body.userId === userData.user.id) {
        return respond({ error: 'No puedes desactivar tu propia cuenta de administrador.' }, 400)
      }

      const { data: target, error: targetError } = await adminClient
        .from('clinic_memberships')
        .select('user_id')
        .eq('clinic_id', body.clinicId)
        .eq('user_id', body.userId)
        .in('role', ['auxiliary', 'physiotherapist'])
        .maybeSingle()
      if (targetError) throw targetError
      if (!target) return respond({ error: 'No encontramos a esa persona en el equipo del consultorio.' }, 404)

      const { data: updatedMember, error: updateError } = await adminClient
        .from('clinic_memberships')
        .update({ active: body.active })
        .eq('clinic_id', body.clinicId)
        .eq('user_id', body.userId)
        .in('role', ['auxiliary', 'physiotherapist'])
        .select('user_id')
        .maybeSingle()
      if (updateError) throw updateError
      if (!updatedMember) return respond({ error: 'El rol cambió; actualiza el equipo e inténtalo de nuevo.' }, 409)
      const { error: auditError } = await adminClient.from('audit_events').insert({
        clinic_id: body.clinicId,
        actor_id: userData.user.id,
        action: 'updated',
        entity: 'staff_access',
        entity_id: body.userId,
        details: { active: body.active },
      })
      if (auditError) {
        return respond({ error: `El acceso cambió, pero no se pudo guardar su auditoría. Actualiza el equipo antes de volver a intentarlo: ${auditError.message}` }, 500)
      }
      return respond({ user_id: body.userId, active: body.active })
    }

    return respond({ error: 'Acción no reconocida.' }, 400)
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : 'No se pudo completar la gestión del equipo.' }, 500)
  }
})
