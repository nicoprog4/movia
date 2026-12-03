import { createClient } from '@supabase/supabase-js'

const command = process.argv[2] ?? 'bootstrap'
const allowedStaffRoles = new Set(['auxiliary', 'physiotherapist'])
const url = process.env.SUPABASE_URL
const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
const password = process.env.INITIAL_USER_PASSWORD

if (!url || !secretKey) {
  throw new Error('Define SUPABASE_URL y SUPABASE_SECRET_KEY solo en un entorno local confiable.')
}
if (!password || password.length < 8) {
  throw new Error('Define INITIAL_USER_PASSWORD con al menos 8 caracteres. No se guarda ni se imprime.')
}

const client = createClient(url, secretKey, {
  auth: { autoRefreshToken: false, persistSession: false },
})

async function createAuthUser(email, fullName) {
  const { data, error } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })
  if (error) throw new Error(`No se pudo crear ${email}: ${error.message}`)
  if (!data.user) throw new Error('Supabase no devolvió el usuario creado.')
  return data.user
}

async function assignMembership(userId, clinicId, role, fullName) {
  const { error: profileError } = await client.from('profiles').upsert({
    id: userId,
    role,
    full_name: fullName,
    phone: null,
  }, { onConflict: 'id' })
  if (profileError) throw new Error(`No se pudo crear el perfil: ${profileError.message}`)

  const { error: membershipError } = await client.from('clinic_memberships').upsert({
    clinic_id: clinicId,
    user_id: userId,
    role,
    active: true,
  }, { onConflict: 'clinic_id,user_id' })
  if (membershipError) throw new Error(`No se pudo asignar el rol en la clínica: ${membershipError.message}`)
}

async function bootstrap() {
  const email = process.argv[3] ?? 'admin@admin.com'
  const fullName = process.argv[4] ?? 'Administrador Movia'
  const clinicName = process.argv[5] ?? 'Movimiento Vital'
  let clinicId
  let userId

  try {
    const { data: clinic, error: clinicError } = await client
      .from('clinics')
      .insert({ name: clinicName, timezone: 'America/Bogota' })
      .select('id')
      .single()
    if (clinicError) throw new Error(`No se pudo crear la clínica: ${clinicError.message}`)
    clinicId = clinic.id

    const user = await createAuthUser(email, fullName)
    userId = user.id
    await assignMembership(userId, clinicId, 'admin', fullName)
  } catch (error) {
    if (userId) {
      const { error: cleanupUserError } = await client.auth.admin.deleteUser(userId)
      if (cleanupUserError) console.error(`No se pudo limpiar el usuario parcial: ${cleanupUserError.message}`)
    }
    if (clinicId) {
      const { error: cleanupClinicError } = await client.from('clinics').delete().eq('id', clinicId)
      if (cleanupClinicError) console.error(`No se pudo limpiar la clínica parcial: ${cleanupClinicError.message}`)
    }
    throw error
  }

  console.log(`Clínica y cuenta admin creadas: ${email}`)
  console.log(`Agrega VITE_CLINIC_ID=${clinicId} a .env.local.`)
  console.log('La contraseña no se muestra. Cambia la contraseña temporal antes de publicar.')
}

async function addStaffMember() {
  const role = process.argv[3]
  const email = process.argv[4]
  const fullName = process.argv[5]
  const clinicId = process.argv[6] ?? process.env.CLINIC_ID

  if (!allowedStaffRoles.has(role)) {
    throw new Error('El alta de personal acepta auxiliary o physiotherapist. El rol admin solo se provisiona en bootstrap.')
  }
  if (!email || !fullName?.trim() || !clinicId) {
    throw new Error('Uso: node scripts/provision-user.mjs member <auxiliary|physiotherapist> <correo> <nombre> <clinic-id>')
  }

  const { data: clinic, error: clinicError } = await client.from('clinics').select('id').eq('id', clinicId).maybeSingle()
  if (clinicError) throw new Error(`No se pudo validar la clínica: ${clinicError.message}`)
  if (!clinic) throw new Error('La clínica indicada no existe.')

  const user = await createAuthUser(email, fullName.trim())
  try {
    await assignMembership(user.id, clinicId, role, fullName.trim())
  } catch (error) {
    const { error: cleanupError } = await client.auth.admin.deleteUser(user.id)
    if (cleanupError) console.error(`No se pudo limpiar el usuario parcial: ${cleanupError.message}`)
    throw error
  }

  console.log(`Usuario ${email} creado con rol ${role}. La contraseña no se muestra.`)
}

async function addAdminToExistingClinic() {
  const email = process.argv[3]
  const fullName = process.argv[4]
  const clinicId = process.argv[5] ?? process.env.CLINIC_ID

  if (!email || !fullName?.trim() || !clinicId) {
    throw new Error('Uso: node scripts/provision-user.mjs admin-existing <correo> <nombre> <clinic-id>')
  }

  const { data: clinic, error: clinicError } = await client
    .from('clinics')
    .select('id')
    .eq('id', clinicId)
    .maybeSingle()
  if (clinicError) throw new Error(`No se pudo validar la clínica: ${clinicError.message}`)
  if (!clinic) throw new Error('La clínica indicada no existe.')

  const { data: admins, error: adminError } = await client
    .from('clinic_memberships')
    .select('user_id')
    .eq('clinic_id', clinicId)
    .eq('role', 'admin')
    .eq('active', true)
    .limit(1)
  if (adminError) throw new Error(`No se pudo validar el administrador actual: ${adminError.message}`)
  if (admins?.length) {
    throw new Error('La clínica ya tiene un administrador activo. Usa reset:password para recuperar su acceso.')
  }

  const user = await createAuthUser(email, fullName.trim())
  try {
    await assignMembership(user.id, clinicId, 'admin', fullName.trim())
  } catch (error) {
    const { error: cleanupError } = await client.auth.admin.deleteUser(user.id)
    if (cleanupError) console.error(`No se pudo limpiar el usuario parcial: ${cleanupError.message}`)
    throw error
  }

  console.log(`Administrador ${email} creado para la clínica existente. La contraseña no se muestra.`)
}

async function resetUserPassword() {
  const email = process.argv[3]?.trim()
  if (!email) {
    throw new Error('Uso: node scripts/provision-user.mjs reset-password <correo>')
  }

  const perPage = 100
  let page = 1
  let user = null
  while (!user) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`No se pudo buscar la cuenta: ${error.message}`)
    user = data.users.find((candidate) => candidate.email?.toLowerCase() === email.toLowerCase()) ?? null
    if (user || data.users.length < perPage) break
    page += 1
  }
  if (!user) throw new Error(`No existe una cuenta Auth con el correo ${email}.`)

  const { error } = await client.auth.admin.updateUserById(user.id, { password })
  if (error) throw new Error(`No se pudo actualizar la contraseña: ${error.message}`)
  console.log(`Contraseña actualizada para ${email}. No se muestra ni se guarda.`)
}

if (command === 'bootstrap') {
  await bootstrap()
} else if (command === 'member') {
  await addStaffMember()
} else if (command === 'admin-existing') {
  await addAdminToExistingClinic()
} else if (command === 'reset-password') {
  await resetUserPassword()
} else {
  throw new Error('Comando no válido. Usa bootstrap, admin-existing, member o reset-password.')
}
