import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import type { ReactNode } from 'react'
import { clinicId, isSupabaseConfigured, supabase } from '../../lib/supabase'
import { parseUserProfile } from './auth.types'
import type { UserProfile } from './auth.types'

type AuthContextValue = {
  user: User | null
  profile: UserProfile | null
  loading: boolean
  error: string | null
  configured: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

async function loadClinicProfile(userId: string): Promise<UserProfile> {
  if (!supabase) throw new Error('Configura Supabase para habilitar el ingreso.')

  const { data: memberships, error: membershipError } = await supabase
    .from('clinic_memberships')
    .select('clinic_id, role')
    .eq('user_id', userId)
    .eq('active', true)
  if (membershipError) throw new Error(`No se pudieron validar tus permisos: ${membershipError.message}`)

  const availableMemberships = memberships ?? []
  if (availableMemberships.length === 0) {
    throw new Error('Tu cuenta no tiene acceso de personal a un consultorio. Solicita al administrador que la habilite.')
  }

  const membership = clinicId
    ? availableMemberships.find((item) => item.clinic_id === clinicId)
    : availableMemberships.length === 1 ? availableMemberships[0] : null
  if (!membership) {
    throw new Error(clinicId
      ? 'Tu cuenta no tiene acceso activo al consultorio configurado.'
      : 'Tu cuenta pertenece a varios consultorios. Configura VITE_CLINIC_ID para seleccionar uno.')
  }
  const [{ data: person, error: profileError }, { data: clinic, error: clinicError }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, phone').eq('id', userId).maybeSingle(),
    supabase.from('clinics').select('id, name, timezone').eq('id', membership.clinic_id).maybeSingle(),
  ])
  if (profileError) throw new Error(`No se pudo cargar tu perfil: ${profileError.message}`)
  if (clinicError) throw new Error(`No se pudo cargar el consultorio: ${clinicError.message}`)
  if (!person || !clinic) throw new Error('No encontramos el perfil o consultorio asociado a tu cuenta.')

  const profile = parseUserProfile({
    ...person,
    role: membership.role,
    clinic_id: clinic.id,
    clinic_name: clinic.name,
    timezone: clinic.timezone,
  })
  if (!profile) throw new Error('El perfil tiene un rol o formato no reconocido. Contacta al administrador.')
  return profile
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [sessionLoading, setSessionLoading] = useState(isSupabaseConfigured)
  const [profileLoading, setProfileLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) {
      setSessionLoading(false)
      return
    }

    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setError(null)
      if (!nextSession) {
        setProfile(null)
      }
    })

    void supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return
      if (sessionError) setError(sessionError.message)
      setSession(data.session)
      setSessionLoading(false)
    }).catch((sessionError: unknown) => {
      if (!active) return
      setError(sessionError instanceof Error ? sessionError.message : 'No se pudo restaurar tu sesión.')
      setSessionLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user) {
      setProfile(null)
      setProfileLoading(false)
      return
    }

    let active = true
    setProfile(null)
    setProfileLoading(true)
    setError(null)
    void loadClinicProfile(session.user.id).then((result) => {
      if (!active) return
      setProfile(result)
      setProfileLoading(false)
    }).catch((profileError: unknown) => {
      if (!active) return
      setError(profileError instanceof Error ? profileError.message : 'No se pudieron validar tus permisos.')
      setProfile(null)
      setProfileLoading(false)
    })

    return () => {
      active = false
    }
  }, [session?.user])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Configura Supabase para habilitar el ingreso.')
    setError(null)
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
    if (signInError) throw signInError
  }, [])

  const signOut = useCallback(async () => {
    if (!supabase) return
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) throw signOutError
    setSession(null)
    setProfile(null)
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    user: session?.user ?? null,
    profile,
    loading: sessionLoading || profileLoading,
    error,
    configured: isSupabaseConfigured,
    signIn,
    signOut,
  }), [session, profile, sessionLoading, profileLoading, error, signIn, signOut])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider.')
  return context
}
