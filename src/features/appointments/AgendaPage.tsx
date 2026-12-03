import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { PageHeading } from '../../components/common/PageHeading'
import { downloadCsv, toCsv } from '../../lib/csv'
import { formatDateTime, localDateBoundsIso, localDateInputValue } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import type { AppointmentItem, AppointmentStatus, AvailableSlot } from './appointment.types'
import { statusLabels } from './appointment.types'
import {
  bookPatientAppointment,
  bookStaffAppointment,
  getAvailableSlots,
  listAppointments,
  listClinicTherapists,
  updateAppointmentStatus,
} from './appointmentService'
import type { ClinicTherapist } from './appointmentService'
import { createAvailability, deleteAvailability, listAvailability } from './availabilityService'
import type { TherapistAvailability } from './availabilityService'
import { getOwnPatient, listPatients, listTreatmentPlans, listTreatmentSessions } from '../patients/patientService'
import type { PatientRecord, TreatmentPlanRecord, TreatmentSessionRecord } from '../patients/patientService'

const weekdays = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

function dayRange(date: string, timeZone: string) {
  return localDateBoundsIso(date, timeZone)
}

function timeRange(start: string, end: string, timeZone: string) {
  const formatTime = (value: string) => new Intl.DateTimeFormat('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(value))
  return `${formatTime(start)}–${formatTime(end)}`
}

export function AgendaPage() {
  const { profile } = useAuth()
  const [date, setDate] = useState(localDateInputValue())
  const [appointments, setAppointments] = useState<AppointmentItem[]>([])
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [therapists, setTherapists] = useState<ClinicTherapist[]>([])
  const [slots, setSlots] = useState<AvailableSlot[]>([])
  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([])
  const [sessions, setSessions] = useState<TreatmentSessionRecord[]>([])
  const [availability, setAvailability] = useState<TherapistAvailability[]>([])
  const [patientId, setPatientId] = useState('')
  const [therapistId, setTherapistId] = useState('')
  const [reason, setReason] = useState('')
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null)
  const [planId, setPlanId] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [weekday, setWeekday] = useState(1)
  const [availabilityTherapist, setAvailabilityTherapist] = useState('')
  const [availabilityStart, setAvailabilityStart] = useState('08:00')
  const [availabilityEnd, setAvailabilityEnd] = useState('17:00')
  const [effectiveFrom, setEffectiveFrom] = useState(localDateInputValue())
  const [effectiveTo, setEffectiveTo] = useState('')

  const isPatient = profile?.role === 'patient'
  const canManageAvailability = profile?.role === 'admin' || profile?.role === 'physiotherapist'
  const canManageAppointments = profile?.role === 'admin' || profile?.role === 'auxiliary' || profile?.role === 'physiotherapist'
  const availableTherapists = useMemo(
    () => profile?.role === 'physiotherapist' ? therapists.filter((item) => item.therapist_id === profile.id) : therapists,
    [profile?.id, profile?.role, therapists],
  )

  const loadAppointments = useCallback(async () => {
    if (!profile) return
    const range = dayRange(date, profile.timezone)
    const result = await listAppointments(profile.clinic_id, range.start, range.end)
    setAppointments(result)
  }, [date, profile])

  const loadSlots = useCallback(async () => {
    if (!profile) return
    setSelectedSlot(null)
    const result = await getAvailableSlots(profile.clinic_id, date, 60)
    setSlots(profile.role === 'physiotherapist'
      ? result.filter((slot) => slot.therapist_id === profile.id)
      : result)
  }, [date, profile])

  const loadLookups = useCallback(async () => {
    if (!profile) return
    const [therapistRows, patientRows, ownPatient, availabilityRows] = await Promise.all([
      listClinicTherapists(profile.clinic_id),
      canManageAppointments ? listPatients(profile.clinic_id) : Promise.resolve([]),
      isPatient ? getOwnPatient(profile.clinic_id) : Promise.resolve(null),
      canManageAvailability ? listAvailability(profile.clinic_id) : Promise.resolve([]),
    ])
    setTherapists(therapistRows)
    setPatients(patientRows)
    setAvailability(availabilityRows)
    if (profile.role === 'physiotherapist') {
      setTherapistId(profile.id)
      setAvailabilityTherapist(profile.id)
    } else if (therapistRows.length > 0) {
      setTherapistId((current) => current || therapistRows[0].therapist_id)
      setAvailabilityTherapist((current) => current || therapistRows[0].therapist_id)
    }
    if (ownPatient) setPatientId(ownPatient.id)
  }, [canManageAppointments, canManageAvailability, isPatient, profile])

  useEffect(() => {
    if (!profile) return
    let active = true
    setLoading(true)
    setMessage('')
    void Promise.all([loadAppointments(), loadLookups(), loadSlots()])
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar la agenda.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [loadAppointments, loadLookups, loadSlots, profile])

  useEffect(() => {
    if (!profile || !patientId) {
      setPlans([])
      setSessions([])
      setPlanId('')
      setSessionId('')
      return
    }
    let active = true
    void listTreatmentPlans(profile.clinic_id, patientId).then(async (result) => {
      if (!active) return
      setPlans(result)
      const sessionRows = await listTreatmentSessions(profile.clinic_id, result.map((plan) => plan.id))
      if (!active) return
      setSessions(sessionRows)
      const nextPlan = result.find((plan) => sessionRows.some((session) => session.plan_id === plan.id && session.status === 'planned'))
      setPlanId(nextPlan?.id ?? '')
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudieron cargar los planes.')
    })
    return () => { active = false }
  }, [patientId, profile])

  useEffect(() => {
    const nextSession = sessions.find((session) => session.plan_id === planId && session.status === 'planned')
    setSessionId(nextSession?.id ?? '')
  }, [planId, sessions])

  async function refresh() {
    await Promise.all([loadAppointments(), loadSlots()])
  }

  async function submitBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || !selectedSlot) {
      setMessage('Selecciona un horario disponible antes de reservar.')
      return
    }
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      const input = {
        clinicId: profile.clinic_id,
        therapistId: selectedSlot.therapist_id,
        startsAt: selectedSlot.starts_at,
        endsAt: selectedSlot.ends_at,
        reason,
        treatmentSessionId: sessionId || undefined,
      }
      if (isPatient) {
        await bookPatientAppointment(input)
      } else {
        await bookStaffAppointment({ ...input, patientId })
      }
      setSuccess('La cita se reservó correctamente. El consultorio validará su estado.')
      setReason('')
      setSelectedSlot(null)
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo reservar la cita.')
      await loadSlots()
    } finally {
      setBusy(false)
    }
  }

  async function changeStatus(appointmentId: string, status: AppointmentStatus) {
    setMessage('')
    try {
      await updateAppointmentStatus(appointmentId, status)
      await loadAppointments()
      setSuccess('Estado de la cita actualizado.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cambiar el estado de la cita.')
    }
  }

  async function addAvailability(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile) return
    setMessage('')
    setSuccess('')
    try {
      await createAvailability({
        clinicId: profile.clinic_id,
        therapistId: availabilityTherapist,
        weekday,
        startsAt: availabilityStart,
        endsAt: availabilityEnd,
        effectiveFrom,
        effectiveTo: effectiveTo || undefined,
      })
      setAvailability(await listAvailability(profile.clinic_id))
      setSuccess('Disponibilidad guardada.')
      await loadSlots()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la disponibilidad.')
    }
  }

  async function removeAvailability(id: string) {
    if (!profile) return
    setMessage('')
    try {
      await deleteAvailability(id)
      setAvailability(await listAvailability(profile.clinic_id))
      setSuccess('Horario eliminado.')
      await loadSlots()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo eliminar el horario.')
    }
  }

  function exportDay() {
    const csv = toCsv(
      ['Inicio', 'Fin', 'Paciente', 'Fisioterapeuta', 'Estado', 'Motivo'],
      appointments.map((appointment) => [
        appointment.starts_at,
        appointment.ends_at,
        appointment.patient_name,
        appointment.therapist_name,
        statusLabels[appointment.status],
        appointment.reason,
      ]),
    )
    downloadCsv(`movia-agenda-${date}.csv`, csv)
  }

  if (!profile) return null

  const eligibleSessions = sessions.filter((session) => session.plan_id === planId && session.status === 'planned')
  const selectedTherapistSlots = slots.filter((slot) => !therapistId || slot.therapist_id === therapistId)

  return <>
    <PageHeading
      eyebrow="ORGANIZACIÓN Y CUIDADO"
      title="Agenda"
      description={isPatient ? 'Consulta la disponibilidad y reserva tu próxima sesión.' : 'Gestiona la atención y disponibilidad del consultorio.'}
      action={<button className="button button-secondary" type="button" onClick={exportDay} disabled={appointments.length === 0}>↓ Exportar día</button>}
    />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}

    <div className="toolbar-row">
      <label className="field date-pill">Fecha <input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <button className="button button-secondary" type="button" onClick={() => void refresh()}>Actualizar agenda</button>
    </div>

    <section className="card card-pad">
      <div className="card-title-row"><div><p className="card-kicker">{isPatient ? 'RESERVA EN LÍNEA' : 'NUEVA CITA'}</p><h2>{isPatient ? 'Encuentra tu próximo espacio' : 'Agendar una atención'}</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void submitBooking(event)}>
        {!isPatient && <label className="field">Paciente
          <select value={patientId} onChange={(event) => setPatientId(event.target.value)} required>
            <option value="">Selecciona un paciente</option>
            {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.full_name}</option>)}
          </select>
        </label>}
        <label className="field">Fisioterapeuta
          <select value={therapistId} onChange={(event) => setTherapistId(event.target.value)} required>
            <option value="">Selecciona un profesional</option>
            {availableTherapists.map((therapist) => <option key={therapist.therapist_id} value={therapist.therapist_id}>{therapist.full_name}</option>)}
          </select>
        </label>
        <label className="field">Motivo de consulta
          <input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Ej. valoración inicial" />
        </label>
        {plans.length > 0 && <label className="field">Plan de sesiones (opcional)
          <select value={planId} onChange={(event) => setPlanId(event.target.value)}>
            <option value="">Sin asociar a un plan</option>
            {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.title} · {plan.prescribed_sessions} sesiones</option>)}
          </select>
        </label>}
        {planId && eligibleSessions.length > 0 && <label className="field">Sesión del plan
          <select value={sessionId} onChange={(event) => setSessionId(event.target.value)}>
            {eligibleSessions.map((session) => <option key={session.id} value={session.id}>Sesión {session.session_number}</option>)}
          </select>
        </label>}
        <div className="field slot-field"><span>Horarios disponibles</span>
          {loading ? <p className="slot-note">Buscando horarios…</p> : selectedTherapistSlots.length === 0
            ? <p className="slot-note">No hay horarios disponibles para esta fecha y profesional. Prueba otro día.</p>
            : <div className="time-slots">{selectedTherapistSlots.map((slot) => <button
              className={`slot-button${selectedSlot?.starts_at === slot.starts_at ? ' selected' : ''}`}
              key={`${slot.therapist_id}-${slot.starts_at}`}
              type="button"
              onClick={() => setSelectedSlot(slot)}
              aria-pressed={selectedSlot?.starts_at === slot.starts_at}
            >{timeRange(slot.starts_at, slot.ends_at, profile.timezone)}<small>{slot.therapist_name}</small></button>)}</div>}
          <small className="field-hint">Los horarios se confirman nuevamente al reservar para evitar cruces.</small>
        </div>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy || !selectedSlot || !patientId}>{busy ? 'Reservando…' : 'Confirmar reserva'}</button></div>
      </form>
    </section>

    <section className="card card-pad agenda-list-section">
      <div className="card-title-row"><div><p className="card-kicker">DÍA SELECCIONADO</p><h2>{loading ? 'Cargando citas…' : `${appointments.length} ${appointments.length === 1 ? 'cita' : 'citas'}`}</h2></div></div>
      {!loading && appointments.length === 0 && <div className="empty-state">No hay citas para esta fecha.</div>}
      <div className="agenda-list">{appointments.map((appointment) => <article className="appointment-card" key={appointment.id}>
        <div className="appointment-detail-grid">
          <div className="appointment-date">{formatDateTime(appointment.starts_at)}<small>Hasta {new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', timeZone: profile.timezone }).format(new Date(appointment.ends_at))}</small><small>{statusLabels[appointment.status]}</small></div>
          <div className="appointment-reason"><b>{isPatient ? appointment.therapist_name : appointment.patient_name}</b><small>{appointment.reason || 'Sesión de fisioterapia'}</small></div>
          <div className="appointment-provider"><b>{isPatient ? 'Fisioterapeuta' : appointment.therapist_name}</b><small>{isPatient ? 'Tu sesión' : 'Profesional asignado'}</small></div>
          <div className="appointment-actions">
            {isPatient && ['pending', 'confirmed'].includes(appointment.status) && <button className="button button-danger" type="button" onClick={() => void changeStatus(appointment.id, 'cancelled')}>Cancelar</button>}
            {canManageAppointments && <select className="status-select" aria-label={`Cambiar estado de cita de ${appointment.patient_name}`} value={appointment.status} onChange={(event) => void changeStatus(appointment.id, event.target.value as AppointmentStatus)}>
              <option value={appointment.status}>{statusLabels[appointment.status]}</option>
              {nextStatuses(appointment.status).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
            </select>}
          </div>
        </div>
      </article>)}</div>
    </section>

    {canManageAvailability && <section className="card card-pad availability-section">
      <div className="card-title-row"><div><p className="card-kicker">CONFIGURACIÓN</p><h2>Disponibilidad semanal</h2></div></div>
      <p className="section-description">Define bloques recurrentes; las citas ya reservadas no se eliminan al cambiar un horario.</p>
      <form className="availability-form" onSubmit={(event) => void addAvailability(event)}>
        {profile.role === 'admin' && <label className="field">Fisioterapeuta
          <select value={availabilityTherapist} onChange={(event) => setAvailabilityTherapist(event.target.value)} required>
            <option value="">Selecciona un profesional</option>
            {therapists.map((therapist) => <option key={therapist.therapist_id} value={therapist.therapist_id}>{therapist.full_name}</option>)}
          </select>
        </label>}
        <label className="field">Día <select value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>{weekdays.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select></label>
        <label className="field">Desde <input type="time" value={availabilityStart} onChange={(event) => setAvailabilityStart(event.target.value)} required /></label>
        <label className="field">Hasta <input type="time" value={availabilityEnd} onChange={(event) => setAvailabilityEnd(event.target.value)} required /></label>
        <label className="field">Vigente desde <input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} required /></label>
        <label className="field">Vigente hasta <input type="date" value={effectiveTo} onChange={(event) => setEffectiveTo(event.target.value)} /></label>
        <button className="button button-primary" type="submit" disabled={!availabilityTherapist}>Guardar horario</button>
      </form>
      {availability.length === 0 ? <div className="empty-state">Aún no se ha configurado disponibilidad.</div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>PROFESIONAL</th><th>DÍA</th><th>HORARIO</th><th>VIGENCIA</th><th /></tr></thead><tbody>
        {availability.filter((row) => profile.role !== 'physiotherapist' || row.therapist_id === profile.id).map((row) => <tr key={row.id}><td>{therapists.find((therapist) => therapist.therapist_id === row.therapist_id)?.full_name ?? 'Fisioterapeuta'}</td><td>{weekdays[row.weekday - 1]}</td><td>{row.starts_at.slice(0, 5)}–{row.ends_at.slice(0, 5)}</td><td>{row.effective_from} – {row.effective_to ?? 'Sin fecha final'}</td><td><button className="quiet-link" type="button" onClick={() => void removeAvailability(row.id)}>Eliminar</button></td></tr>)}
      </tbody></table></div>}
    </section>}
  </>
}

function nextStatuses(status: AppointmentStatus): AppointmentStatus[] {
  if (status === 'pending') return ['confirmed', 'cancelled']
  if (status === 'confirmed') return ['in_progress', 'cancelled', 'no_show']
  if (status === 'in_progress') return ['completed', 'no_show']
  return []
}
