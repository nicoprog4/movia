import { supabase } from '../../lib/supabase'

export type FinanceEntry = {
  id: string
  clinic_id: string
  entry_type: 'income' | 'cost'
  amount_cop: number
  category: string
  description: string | null
  occurred_on: string
  created_at: string
}

function client() {
  if (!supabase) throw new Error('No hay conexión con Supabase. Revisa la configuración del proyecto.')
  return supabase
}

export async function listFinanceEntries(clinicId: string, from?: string, to?: string) {
  let query = client()
    .from('finance_entries')
    .select('id, clinic_id, entry_type, amount_cop, category, description, occurred_on, created_at')
    .eq('clinic_id', clinicId)
    .order('occurred_on', { ascending: false })
  if (from) query = query.gte('occurred_on', from)
  if (to) query = query.lte('occurred_on', to)
  const { data, error } = await query
  if (error) throw new Error(`No se pudieron cargar los movimientos: ${error.message}`)
  return data ?? []
}

export async function createFinanceEntry(input: {
  clinicId: string
  type: 'income' | 'cost'
  amountCop: number
  category: string
  description?: string
  occurredOn: string
}) {
  if (!Number.isSafeInteger(input.amountCop) || input.amountCop <= 0) {
    throw new Error('El valor debe ser un monto positivo en pesos colombianos.')
  }
  const { error } = await client().from('finance_entries').insert({
    clinic_id: input.clinicId,
    entry_type: input.type,
    amount_cop: input.amountCop,
    category: input.category.trim(),
    description: input.description?.trim() || null,
    occurred_on: input.occurredOn,
  })
  if (error) throw new Error(`No se pudo guardar el movimiento: ${error.message}`)
}
