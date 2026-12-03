import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MetricCard } from '../../components/common/MetricCard'
import { PageHeading } from '../../components/common/PageHeading'
import { formatCop, formatDateTime, localDateBoundsIso, localDateInputValue } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { listAppointments } from '../appointments/appointmentService'
import type { AppointmentItem } from '../appointments/appointment.types'
import { statusLabels } from '../appointments/appointment.types'
import { listFinanceEntries } from '../finance/financeService'
import { listPatients } from '../patients/patientService'
import type { PatientRecord } from '../patients/patientService'

type DayMetric = { key: string; label: string; count: number }

export function DashboardPage() {
  const { profile } = useAuth()
  const [appointments, setAppointments] = useState<AppointmentItem[]>([])
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [financeNet, setFinanceNet] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  const today = localDateInputValue()
  const range = useMemo(() => {
    const endDay = new Date(`${today}T00:00:00.000Z`)
    const startDay = new Date(endDay)
    startDay.setUTCDate(startDay.getUTCDate() - 6)
    const nextDay = new Date(endDay)
    nextDay.setUTCDate(nextDay.getUTCDate() + 8)
    const toDate = (date: Date) => date.toISOString().slice(0, 10)
    return {
      start: localDateBoundsIso(toDate(startDay), profile?.timezone ?? 'America/Bogota').start,
      end: localDateBoundsIso(toDate(nextDay), profile?.timezone ?? 'America/Bogota').start,
    }
  }, [profile?.timezone, today])

  const load = useCallback(async () => {
    if (!profile) return
    const isPatient = profile.role === 'patient'
    const [appointmentRows, patientRows, financeRows] = await Promise.all([
      listAppointments(profile.clinic_id, range.start, range.end),
      isPatient ? Promise.resolve([]) : listPatients(profile.clinic_id),
      profile.role === 'admin'
        ? listFinanceEntries(profile.clinic_id, today.slice(0, 8) + '01', today)
        : Promise.resolve([]),
    ])
    setAppointments(appointmentRows)
    setPatients(patientRows)
    if (profile.role === 'admin') {
      setFinanceNet(financeRows.reduce((total, entry) => total + (entry.entry_type === 'income' ? entry.amount_cop : -entry.amount_cop), 0))
    } else {
      setFinanceNet(null)
    }
  }, [profile, range.end, range.start, today])

  useEffect(() => {
    let active = true
    setLoading(true)
    void load().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar el resumen del consultorio.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [load])

  const todayAppointments = appointments.filter((appointment) => {
    const bounds = localDateBoundsIso(today, profile?.timezone ?? 'America/Bogota')
    return appointment.starts_at >= bounds.start && appointment.starts_at < bounds.end
  })
  const upcoming = appointments.filter((appointment) =>
    appointment.starts_at >= new Date().toISOString() && ['pending', 'confirmed'].includes(appointment.status))
  const pendingCount = appointments.filter((appointment) => appointment.status === 'pending').length
  const completedThisWeek = appointments.filter((appointment) => appointment.status === 'completed').length
  const isPatient = profile?.role === 'patient'

  const weekMetrics = useMemo<DayMetric[]>(() => {
    if (!profile) return []
    const todayDate = new Date(`${today}T00:00:00.000Z`)
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(todayDate)
      day.setUTCDate(day.getUTCDate() - (6 - index))
      const key = day.toISOString().slice(0, 10)
      const bounds = localDateBoundsIso(key, profile.timezone)
      return {
        key,
        label: new Intl.DateTimeFormat('es-CO', { weekday: 'short', timeZone: 'UTC' }).format(day).replace('.', ''),
        count: appointments.filter((appointment) => appointment.starts_at >= bounds.start && appointment.starts_at < bounds.end).length,
      }
    })
  }, [appointments, profile, today])
  const maxWeekCount = Math.max(1, ...weekMetrics.map((day) => day.count))

  if (!profile) return null

  return <>
    <PageHeading eyebrow="TU CONSULTORIO, EN EQUILIBRIO" title="Resumen" description={`Hola, ${profile.full_name.split(/\s+/)[0]}. Este es el panorama de hoy.`} />
    {message && <div className="page-alert" role="alert">{message}</div>}
    <section className="welcome-panel"><p className="page-overline">{profile.clinic_name.toLocaleUpperCase('es-CO')}</p><h2>{isPatient ? 'Tu proceso de recuperación, más cerca.' : 'Una atención organizada empieza aquí.'}</h2><p>{isPatient ? 'Consulta el avance de tus sesiones y encuentra un horario para continuar.' : 'Agenda y seguimiento conectados para que cada persona reciba una atención continua.'}</p></section>

    {isPatient ? <div className="metric-grid">
      <MetricCard label="Citas próximas" value={String(upcoming.length)} detail="Pendientes o confirmadas" icon="◷" />
      <MetricCard label="Citas de hoy" value={String(todayAppointments.length)} detail="En tu agenda" icon="▦" tone="blue" />
      <MetricCard label="Sesiones completadas" value={String(completedThisWeek)} detail="En los últimos siete días" icon="✓" tone="gold" />
      <MetricCard label="Próximo paso" value={upcoming.length ? formatDateTime(upcoming[0].starts_at).split(' · ')[0] : 'Agenda'} detail={upcoming.length ? upcoming[0].therapist_name : 'Reserva una sesión'} icon="✳" tone="lilac" />
    </div> : <div className="metric-grid">
      <MetricCard label="Citas de hoy" value={String(todayAppointments.length)} detail="En tu ámbito de atención" icon="▦" />
      <MetricCard label="Pacientes" value={String(patients.length)} detail="Registros accesibles a tu rol" icon="♧" tone="blue" />
      <MetricCard label="Por confirmar" value={String(pendingCount)} detail="En la agenda reciente" icon="◷" tone="gold" />
      {profile.role === 'admin'
        ? <MetricCard label="Balance del mes" value={formatCop(financeNet ?? 0)} detail="Ingresos menos costos registrados" icon="↗" tone="lilac" />
        : <MetricCard label="Sesiones completadas" value={String(completedThisWeek)} detail="En los últimos siete días" icon="✓" tone="lilac" />}
    </div>}

    <div className="dashboard-layout">
      <section className="card card-pad">
        <div className="card-title-row"><div><p className="card-kicker">{isPatient ? 'TU DÍA' : 'ATENCIÓN DE HOY'}</p><h2>{todayAppointments.length ? `${todayAppointments.length} ${todayAppointments.length === 1 ? 'cita programada' : 'citas programadas'}` : 'Tu agenda está despejada'}</h2></div><Link className="quiet-link" to="/equipo/agenda">Ir a Agenda →</Link></div>
        {loading ? <div className="empty-state">Cargando agenda…</div> : todayAppointments.length === 0 ? <div className="empty-state">{isPatient ? 'Aún no tienes sesiones para hoy.' : 'No hay citas para hoy en tu ámbito de atención.'}</div> : <div className="appointment-list">{todayAppointments.map((appointment, index) => <article className="appointment-item" key={appointment.id}>
          <div className="appointment-clock">{new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', timeZone: profile.timezone }).format(new Date(appointment.starts_at))}<small>{statusLabels[appointment.status]}</small></div>
          <span className={`mini-avatar ${['', 'purple', 'orange', 'blue'][index % 4]}`}>{(isPatient ? appointment.therapist_name : appointment.patient_name).slice(0, 1).toUpperCase()}</span>
          <div className="appointment-person"><b>{isPatient ? appointment.therapist_name : appointment.patient_name}</b><small>{appointment.reason || 'Sesión de fisioterapia'}</small></div>
          <span className={`status-badge ${appointment.status}`}>{statusLabels[appointment.status]}</span>
        </article>)}</div>}
      </section>

      <aside className="dashboard-side">
        <section className="card card-pad">
          <div className="card-title-row"><div><p className="card-kicker">RITMO DE LA SEMANA</p><h2>Citas por día</h2></div></div>
          <div className="week-chart" aria-label="Citas en los últimos siete días">{weekMetrics.map((day, index) => <div className="week-column" key={day.key} title={`${day.count} citas`}>
            <span className="week-bar" style={{ height: `${Math.max(8, day.count / maxWeekCount * 100)}%`, animationDelay: `${index * 45}ms` }} />
            <small>{day.label}</small>
          </div>)}</div>
          <div className="chart-legend"><i /> Sesiones registradas</div>
        </section>
        <section className="card card-pad dashboard-shortcuts">
          <div className="card-title-row"><div><p className="card-kicker">ACCESOS RÁPIDOS</p><h2>¿Qué necesitas hacer?</h2></div></div>
          <Link className="shortcut-link" to="/equipo/agenda"><span>◷</span><span><b>Ver agenda</b><small>Confirma y actualiza citas</small></span><i>→</i></Link>
          {isPatient
            ? <Link className="shortcut-link" to="/reservar"><span>✳</span><span><b>Reservas públicas</b><small>Comparte el enlace de agenda</small></span><i>→</i></Link>
            : <Link className="shortcut-link" to="/equipo/pacientes"><span>♧</span><span><b>Pacientes</b><small>Abre expedientes y procesos</small></span><i>→</i></Link>}
        </section>
      </aside>
    </div>
  </>
}
