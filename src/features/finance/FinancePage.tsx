import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { MetricCard } from '../../components/common/MetricCard'
import { PageHeading } from '../../components/common/PageHeading'
import { downloadCsv, toCsv } from '../../lib/csv'
import { formatCop, formatDate, localDateInputValue } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { createFinanceEntry, listFinanceEntries } from './financeService'
import type { FinanceEntry } from './financeService'

type MonthMetric = { month: string; label: string; income: number; cost: number }

function monthInput(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function monthBounds(month: string) {
  const [year, value] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, value - 1, 1))
  const next = new Date(Date.UTC(year, value, 1))
  const start = first.toISOString().slice(0, 10)
  const end = new Date(next.getTime() - 86400000).toISOString().slice(0, 10)
  return { start, end }
}

export function FinancePage() {
  const { profile } = useAuth()
  const currentMonth = localDateInputValue().slice(0, 7)
  const [selectedMonth, setSelectedMonth] = useState(currentMonth)
  const [entries, setEntries] = useState<FinanceEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [type, setType] = useState<'income' | 'cost'>('income')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  const [occurredOn, setOccurredOn] = useState(localDateInputValue())

  const firstMonth = useMemo(() => {
    const date = new Date(`${currentMonth}-01T00:00:00.000Z`)
    date.setUTCMonth(date.getUTCMonth() - 5)
    return monthInput(date)
  }, [currentMonth])
  const queryRange = useMemo(() => ({
    from: monthBounds(firstMonth).start,
    to: monthBounds(currentMonth).end,
  }), [currentMonth, firstMonth])

  const load = useCallback(async () => {
    if (!profile) return
    setEntries(await listFinanceEntries(profile.clinic_id, queryRange.from, queryRange.to))
  }, [profile, queryRange.from, queryRange.to])

  useEffect(() => {
    let active = true
    setLoading(true)
    void load().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudieron cargar las finanzas.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [load])

  const selectedEntries = entries.filter((entry) => entry.occurred_on.startsWith(selectedMonth))
  const income = selectedEntries.reduce((total, entry) => total + (entry.entry_type === 'income' ? entry.amount_cop : 0), 0)
  const cost = selectedEntries.reduce((total, entry) => total + (entry.entry_type === 'cost' ? entry.amount_cop : 0), 0)
  const net = income - cost

  const monthlyMetrics = useMemo<MonthMetric[]>(() => {
    const start = new Date(`${firstMonth}-01T00:00:00.000Z`)
    return Array.from({ length: 6 }, (_, index) => {
      const monthDate = new Date(start)
      monthDate.setUTCMonth(monthDate.getUTCMonth() + index)
      const month = monthInput(monthDate)
      const monthEntries = entries.filter((entry) => entry.occurred_on.startsWith(month))
      return {
        month,
        label: new Intl.DateTimeFormat('es-CO', { month: 'short', timeZone: 'UTC' }).format(monthDate).replace('.', ''),
        income: monthEntries.filter((entry) => entry.entry_type === 'income').reduce((total, entry) => total + entry.amount_cop, 0),
        cost: monthEntries.filter((entry) => entry.entry_type === 'cost').reduce((total, entry) => total + entry.amount_cop, 0),
      }
    })
  }, [entries, firstMonth])
  const chartMax = Math.max(1, ...monthlyMetrics.flatMap((item) => [item.income, item.cost]))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await createFinanceEntry({
        clinicId: profile.clinic_id,
        type,
        amountCop: Number(amount),
        category,
        description,
        occurredOn,
      })
      setAmount('')
      setCategory('')
      setDescription('')
      setSuccess('Movimiento registrado. Los movimientos guardados no se pueden editar desde la aplicación.')
      await load()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar el movimiento.')
    } finally {
      setBusy(false)
    }
  }

  function exportEntries() {
    const csv = toCsv(
      ['Fecha', 'Tipo', 'Categoría', 'Descripción', 'Valor COP'],
      selectedEntries.map((entry) => [
        entry.occurred_on,
        entry.entry_type === 'income' ? 'Ingreso' : 'Costo',
        entry.category,
        entry.description,
        entry.amount_cop,
      ]),
    )
    downloadCsv(`movia-finanzas-${selectedMonth}.csv`, csv)
  }

  return <>
    <PageHeading eyebrow="CONTROL DEL CONSULTORIO" title="Finanzas" description="Registra ingresos y costos, y exporta los movimientos a Excel o Google Sheets."
      action={<button className="button button-secondary" type="button" onClick={exportEntries} disabled={selectedEntries.length === 0}>↓ Exportar CSV</button>} />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}
    <div className="toolbar-row"><label className="field date-pill">Mes de análisis<input type="month" value={selectedMonth} min={firstMonth} max={currentMonth} onChange={(event) => setSelectedMonth(event.target.value)} /></label><span className="field-hint">Datos disponibles desde {firstMonth}</span></div>
    <div className="finance-grid">
      <MetricCard label="Ingresos" value={formatCop(income)} detail={`En ${selectedMonth}`} icon="↗" />
      <MetricCard label="Costos" value={formatCop(cost)} detail={`En ${selectedMonth}`} icon="↘" tone="gold" />
      <MetricCard label="Balance" value={formatCop(net)} detail="Ingresos menos costos" icon="＝" tone={net >= 0 ? 'blue' : 'lilac'} />
      <MetricCard label="Movimientos" value={String(selectedEntries.length)} detail="Registros del período" icon="▤" tone="lilac" />
    </div>

    <div className="dashboard-layout finance-layout">
      <section className="card card-pad">
        <div className="card-title-row"><div><p className="card-kicker">TENDENCIA</p><h2>Últimos seis meses</h2></div></div>
        <div className="finance-chart" aria-label="Ingresos y costos por mes">{monthlyMetrics.map((item) => <div className="finance-month" key={item.month}>
          <div className="finance-bars"><span className="finance-bar" title={`Ingresos ${formatCop(item.income)}`} style={{ height: `${Math.max(3, item.income / chartMax * 100)}%` }} /><span className="finance-bar cost" title={`Costos ${formatCop(item.cost)}`} style={{ height: `${Math.max(3, item.cost / chartMax * 100)}%` }} /></div><small>{item.label}</small>
        </div>)}</div>
        <div className="finance-legend"><span><i />Ingresos</span><span><i className="cost" />Costos</span></div>
      </section>

      <section className="card card-pad">
        <div className="card-title-row"><div><p className="card-kicker">NUEVO REGISTRO</p><h2>Agregar movimiento</h2></div></div>
        <form className="finance-entry-form" onSubmit={(event) => void submit(event)}>
          <label className="field">Tipo<select value={type} onChange={(event) => setType(event.target.value as 'income' | 'cost')}><option value="income">Ingreso</option><option value="cost">Costo</option></select></label>
          <label className="field">Valor en pesos colombianos<input type="number" min="1" step="1" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
          <label className="field">Categoría<input value={category} onChange={(event) => setCategory(event.target.value)} maxLength={100} placeholder="Ej. Sesión individual" required /></label>
          <label className="field">Fecha<input type="date" value={occurredOn} onChange={(event) => setOccurredOn(event.target.value)} required /></label>
          <label className="field">Descripción (opcional)<textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={500} /></label>
          <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Registrar movimiento'}</button>
        </form>
      </section>
    </div>

    <section className="card finance-table-section">
      <div className="card-title-row card-pad card-title-inset"><div><p className="card-kicker">DETALLE</p><h2>Movimientos de {selectedMonth}</h2></div><span className="field-hint">Los movimientos son inmutables para conservar la trazabilidad.</span></div>
      {loading ? <div className="empty-state">Cargando movimientos…</div> : selectedEntries.length === 0 ? <div className="empty-state">No hay movimientos en este mes.</div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>FECHA</th><th>TIPO</th><th>CATEGORÍA</th><th>DESCRIPCIÓN</th><th>VALOR</th></tr></thead><tbody>
        {selectedEntries.map((entry) => <tr key={entry.id}><td>{formatDate(entry.occurred_on)}</td><td><span className={`finance-type ${entry.entry_type}`}>{entry.entry_type === 'income' ? 'Ingreso' : 'Costo'}</span></td><td>{entry.category}</td><td>{entry.description || '—'}</td><td className="money-cell">{formatCop(entry.amount_cop)}</td></tr>)}
      </tbody></table></div>}
    </section>
  </>
}
