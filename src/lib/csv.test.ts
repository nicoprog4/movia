import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'

describe('toCsv', () => {
  it('escapes separators, quotes and line breaks and protects spreadsheet formulas', () => {
    expect(toCsv(['Nombre', 'Detalle', 'Fórmula'], [['Lina, Sol', 'Dijo "hola"\ncontinuará', '=1+1']]))
      .toBe('\uFEFF"Nombre","Detalle","Fórmula"\r\n"Lina, Sol","Dijo ""hola""\ncontinuará","\'=1+1"')
  })
})
