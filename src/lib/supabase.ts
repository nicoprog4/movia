import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()
const supabaseApiKey = supabasePublishableKey || supabaseAnonKey

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseApiKey)
export const clinicId = import.meta.env.VITE_CLINIC_ID?.trim() ?? ''
export const supabase = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl!, supabaseApiKey!, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
      },
    })
  : null
export const publicSupabase = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl!, supabaseApiKey!, {
      auth: {
        autoRefreshToken: false,
        detectSessionInUrl: false,
        persistSession: false,
        storageKey: 'movia-public-booking',
      },
    })
  : null
