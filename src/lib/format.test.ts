import { describe, expect, it } from 'vitest'
import { formatCop, formatDate, getInitials, localDateBoundsIso, localDateInputValue } from './format'

describe('format helpers', () => {
  it('formats Colombian peso amounts without decimals', () => {
    expect(formatCop(1234567)).toContain('1.234.567')
  })

  it('normalizes initials when names contain extra whitespace', () => {
    expect(getInitials('  Ana   María López ')).toBe('AM')
  })

  it('uses the clinic timezone when preparing a date input', () => {
    expect(localDateInputValue(new Date('2026-01-01T04:30:00.000Z'))).toBe('2025-12-31')
  })

  it('does not shift PostgreSQL date values to the previous day', () => {
    expect(formatDate('2026-01-15')).toContain('15')
  })

  it('creates local calendar bounds in the clinic timezone', () => {
    expect(localDateBoundsIso('2025-01-15', 'America/Bogota')).toEqual({
      start: '2025-01-15T05:00:00.000Z',
      end: '2025-01-16T05:00:00.000Z',
    })
  })

  it('rejects invalid calendar dates', () => {
    expect(() => localDateBoundsIso('2025-02-31', 'America/Bogota')).toThrow('La fecha indicada no es válida.')
  })
})
