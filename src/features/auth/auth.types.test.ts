import { describe, expect, it } from 'vitest'
import { parseUserProfile } from './auth.types'

describe('parseUserProfile', () => {
  it('accepts a known role and profile shape', () => {
    expect(parseUserProfile({
      id: 'user-1',
      full_name: 'Sofía Ramírez',
      role: 'admin',
      phone: null,
      clinic_id: 'clinic-1',
      clinic_name: 'Movia',
      timezone: 'America/Bogota',
    })).toEqual({
      id: 'user-1',
      full_name: 'Sofía Ramírez',
      role: 'admin',
      phone: null,
      clinic_id: 'clinic-1',
      clinic_name: 'Movia',
      timezone: 'America/Bogota',
    })
  })

  it('rejects unknown roles instead of granting a staff view', () => {
    expect(parseUserProfile({
      id: 'user-1',
      full_name: 'Paciente',
      role: 'superadmin',
      phone: null,
      clinic_id: 'clinic-1',
      clinic_name: 'Movia',
      timezone: 'America/Bogota',
    })).toBeNull()
  })

  it('rejects malformed profile data', () => {
    expect(parseUserProfile({ id: 8, role: 'patient' })).toBeNull()
  })
})
