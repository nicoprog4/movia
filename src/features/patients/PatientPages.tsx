import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { MetricCard } from '../../components/common/MetricCard'
import { PageHeading } from '../../components/common/PageHeading'
import { ProgressBar } from '../../components/common/ProgressBar'
import { formatDate, formatDateTime, getInitials, localDateInputValue } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { createReview, listPatientReviews } from '../clinical/clinicalService'
import type { PatientReview } from '../clinical/clinicalService'
import { listAppointments, listClinicTherapists } from '../appointments/appointmentService'
import type { ClinicTherapist } from '../appointments/appointmentService'
import type { AppointmentItem } from '../appointments/appointment.types'
import type { PatientRecord, TreatmentPlanRecord, TreatmentSessionRecord } from './patientService'
import {
  createPatient,
  createTreatmentPlan,
  getOwnPatient,
  getPatient,
  setPatientArchived,
  assignPatientTherapist,
  listPatientTherapistIds,
  listPatients,
  listTreatmentPlans,
  listTreatmentSessions,
  removePatientTherapist,
  updatePatient,
} from './patientService'

export function PatientDirectoryPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [fullName, setFullName] = useState('')
  const [documentNumber, setDocumentNumber] = useState('')
  const [phone, setPhone] = useState('')
  const [birthDate, setBirthDate] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    if (!profile) return
    setPatients(await listPatients(profile.clinic_id, search))
  }, [profile, search])

  useEffect(() => {
    let active = true
    setLoading(true)
    void reload().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar el directorio.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reload])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      const id = await createPatient({ clinicId: profile.clinic_id, fullName, documentNumber, phone, birthDate: birthDate || undefined })
      setSuccess('Paciente registrado correctamente.')
      setShowForm(false)
      setFullName('')
      setDocumentNumber('')
      setPhone('')
      setBirthDate('')
      await reload()
      navigate(`/equipo/pacientes/${id}`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo registrar el paciente.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeading eyebrow="ATENCIÓN CON CONTINUIDAD" title="Pacientes" description="Consulta expedientes y organiza los planes de tratamiento."
      action={<button className="button button-primary" type="button" onClick={() => setShowForm((open) => !open)}>{showForm ? 'Cerrar formulario' : '+ Nuevo paciente'}</button>} />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}
    {showForm && <section className="card card-pad patient-create-form">
      <div className="card-title-row"><div><p className="card-kicker">REGISTRO BÁSICO</p><h2>Nuevo paciente</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void submit(event)}>
        <label className="field">Nombre completo<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required maxLength={160} /></label>
        <label className="field">Cédula<input inputMode="numeric" pattern="[0-9 .-]{5,20}" value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} required maxLength={20} /></label>
        <label className="field">Celular<input type="tel" autoComplete="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} /></label>
        <label className="field">Fecha de nacimiento<input type="date" value={birthDate} onChange={(event) => setBirthDate(event.target.value)} max={localDateInputValue()} /></label>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar paciente'}</button></div>
      </form>
      <p className="slot-note">Este registro no crea una cuenta de acceso. La cédula identifica el expediente dentro del consultorio.</p>
    </section>}
    <section className="card">
      <div className="search-toolbar"><label className="search-input"><span aria-hidden="true">⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nombre o cédula" aria-label="Buscar paciente por nombre o cédula" /></label><span className="field-hint">{patients.length} registros activos</span></div>
      {message && !patients.length ? null : loading ? <div className="empty-state">Cargando pacientes…</div> : patients.length === 0 ? <div className="empty-state">No encontramos pacientes con esa búsqueda.</div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>PACIENTE</th><th>CÉDULA</th><th>CELULAR</th><th>FECHA DE REGISTRO</th><th>SEGUIMIENTO</th></tr></thead><tbody>
        {patients.map((patient) => <tr key={patient.id}>
          <td><Link className="patient-table-cell patient-row-link" to={`/equipo/pacientes/${patient.id}`}><span className="mini-avatar">{getInitials(patient.full_name)}</span><span><b>{patient.full_name}</b><small>{patient.user_id ? 'Cuenta activa' : 'Registro del consultorio'}</small></span></Link></td>
          <td>{patient.document_number || '—'}</td><td>{patient.phone || '—'}</td><td>{formatDate(patient.created_at)}</td><td><Link className="quiet-link" to={`/equipo/pacientes/${patient.id}`}>Ver proceso →</Link></td>
        </tr>)}
      </tbody></table></div>}
    </section>
  </>
}

export function PatientProcessPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const { id: routePatientId } = useParams()
  const patientId = profile?.role === 'patient' ? undefined : routePatientId
  const [patient, setPatient] = useState<PatientRecord | null>(null)
  const [plans, setPlans] = useState<TreatmentPlanRecord[]>([])
  const [sessions, setSessions] = useState<TreatmentSessionRecord[]>([])
  const [therapists, setTherapists] = useState<ClinicTherapist[]>([])
  const [assignedTherapistIds, setAssignedTherapistIds] = useState<string[]>([])
  const [assignedTherapistId, setAssignedTherapistId] = useState('')
  const [appointments, setAppointments] = useState<AppointmentItem[]>([])
  const [reviews, setReviews] = useState<PatientReview[]>([])
  const [loading, setLoading] = useState(true)
  const [showPlanForm, setShowPlanForm] = useState(false)
  const [editingPatient, setEditingPatient] = useState(false)
  const [editFullName, setEditFullName] = useState('')
  const [editDocumentNumber, setEditDocumentNumber] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editBirthDate, setEditBirthDate] = useState('')
  const [planTitle, setPlanTitle] = useState('')
  const [sessionCount, setSessionCount] = useState(10)
  const [therapistId, setTherapistId] = useState('')
  const [startsOn, setStartsOn] = useState(localDateInputValue())
  const [endsOn, setEndsOn] = useState('')
  const [selectedAppointment, setSelectedAppointment] = useState('')
  const [rating, setRating] = useState(5)
  const [reviewComment, setReviewComment] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  const isPatient = profile?.role === 'patient'
  const canCreatePlan = profile?.role === 'admin' || profile?.role === 'auxiliary' || profile?.role === 'physiotherapist'
  const canManageAssignments = profile?.role === 'admin'
  const canManagePatientRecord = profile?.role === 'admin' || profile?.role === 'auxiliary'
  const completedSessions = useMemo(() => sessions.filter((session) => session.status === 'completed').length, [sessions])
  const unreviewedAppointments = appointments.filter((appointment) =>
    appointment.status === 'completed' && !reviews.some((review) => review.appointment_id === appointment.id))

  const loadProcess = useCallback(async () => {
    if (!profile) return
    const patientRecord = isPatient
      ? await getOwnPatient(profile.clinic_id)
      : patientId ? await getPatient(profile.clinic_id, patientId) : null
    if (!patientRecord) {
      setPatient(null)
      setPlans([])
      setSessions([])
      setAppointments([])
      setReviews([])
      return
    }
    setPatient(patientRecord)
    setEditFullName(patientRecord.full_name)
    setEditDocumentNumber(patientRecord.document_number ?? '')
    setEditPhone(patientRecord.phone ?? '')
    setEditBirthDate(patientRecord.birth_date ?? '')
    const [planRows, appointmentRows, reviewRows, therapistRows, assignmentIds] = await Promise.all([
      listTreatmentPlans(profile.clinic_id, patientRecord.id),
      isPatient ? listAppointments(profile.clinic_id) : Promise.resolve([]),
      isPatient ? listPatientReviews(profile.clinic_id, patientRecord.id) : Promise.resolve([]),
      isPatient ? Promise.resolve([]) : listClinicTherapists(profile.clinic_id),
      isPatient ? Promise.resolve([]) : listPatientTherapistIds(profile.clinic_id, patientRecord.id),
    ])
    const sessionRows = await listTreatmentSessions(profile.clinic_id, planRows.map((plan) => plan.id))
    setPlans(planRows)
    setSessions(sessionRows)
    setAppointments(appointmentRows.filter((appointment) => appointment.patient_id === patientRecord.id))
    setReviews(reviewRows)
    const options = therapistRows
    const availableOptions = profile.role === 'physiotherapist'
      ? options.filter((item) => item.therapist_id === profile.id)
      : options
    setTherapists(availableOptions)
    setAssignedTherapistIds(assignmentIds)
    if (availableOptions.length > 0) setTherapistId((current) => current || availableOptions[0].therapist_id)
    const availableAssignmentOptions = therapistRows.filter((item) => !assignmentIds.includes(item.therapist_id))
    setAssignedTherapistId((current) => availableAssignmentOptions.some((item) => item.therapist_id === current)
      ? current
      : availableAssignmentOptions[0]?.therapist_id ?? '')
  }, [isPatient, patientId, profile])

  useEffect(() => {
    let active = true
    setLoading(true)
    void loadProcess().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar el proceso del paciente.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [loadProcess])

  async function submitPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || !patient) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await createTreatmentPlan({
        clinicId: profile.clinic_id,
        patientId: patient.id,
        therapistId: therapistId || null,
        title: planTitle,
        sessions: sessionCount,
        startsOn,
        endsOn: endsOn || undefined,
      })
      setPlanTitle('')
      setShowPlanForm(false)
      setSuccess('Plan creado con sus sesiones de seguimiento.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo crear el plan.')
    } finally {
      setBusy(false)
    }
  }

  async function submitPatientUpdate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || !patient) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await updatePatient({
        clinicId: profile.clinic_id,
        patientId: patient.id,
        fullName: editFullName,
        documentNumber: editDocumentNumber,
        phone: editPhone,
        birthDate: editBirthDate || undefined,
      })
      setEditingPatient(false)
      setSuccess('Datos del paciente actualizados.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo actualizar el paciente.')
    } finally {
      setBusy(false)
    }
  }

  async function togglePatientArchive() {
    if (!profile || !patient || !canManagePatientRecord) return
    const shouldArchive = !patient.archived_at
    const confirmed = window.confirm(shouldArchive
      ? '¿Archivar este paciente? El historial clínico y las citas se conservarán.'
      : '¿Restaurar este paciente para permitir nuevas gestiones?')
    if (!confirmed) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await setPatientArchived(profile.clinic_id, patient.id, shouldArchive)
      if (shouldArchive) {
        navigate('/equipo/pacientes')
        return
      }
      setSuccess('Paciente restaurado.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cambiar el estado del paciente.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || !patient || !selectedAppointment) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await createReview({
        clinicId: profile.clinic_id,
        patientId: patient.id,
        appointmentId: selectedAppointment,
        rating,
        comment: reviewComment,
      })
      setReviewComment('')
      setSelectedAppointment('')
      setSuccess('Gracias por compartir tu experiencia.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la calificación.')
    } finally {
      setBusy(false)
    }
  }

  async function addAssignment() {
    if (!profile || !patient || !assignedTherapistId) return
    setMessage('')
    setSuccess('')
    try {
      await assignPatientTherapist(profile.clinic_id, patient.id, assignedTherapistId)
      setAssignedTherapistId('')
      setSuccess('Fisioterapeuta asignado al expediente.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo asignar el fisioterapeuta.')
    }
  }

  async function removeAssignment(therapistIdToRemove: string) {
    if (!profile || !patient) return
    setMessage('')
    setSuccess('')
    try {
      await removePatientTherapist(profile.clinic_id, patient.id, therapistIdToRemove)
      setSuccess('Asignación retirada.')
      await loadProcess()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo retirar la asignación.')
    }
  }

  if (!profile) return null
  if (loading) return <div className="empty-state">Cargando proceso del paciente…</div>
  if (!patient) return <><PageHeading eyebrow="SEGUIMIENTO" title="Proceso del paciente" description="No encontramos un registro accesible para esta cuenta." />{message && <div className="page-alert" role="alert">{message}</div>}{!isPatient && <Link className="button button-secondary" to="/equipo/pacientes">Volver a pacientes</Link>}</>

  return <>
    <PageHeading eyebrow={isPatient ? 'TU RECUPERACIÓN' : 'EXPEDIENTE DE ATENCIÓN'} title={isPatient ? 'Mi proceso' : 'Proceso del paciente'} description={isPatient ? 'Sigue tus sesiones, próximas citas y avances.' : 'Consulta los planes y la continuidad de atención.'}
      action={!isPatient && <Link className="button button-secondary" to="/equipo/pacientes">← Volver a pacientes</Link>} />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}

    <section className="card process-header">
      <span className="process-avatar">{getInitials(patient.full_name)}</span>
      <div className="process-info"><h2>{patient.full_name}</h2><p>Cédula {patient.document_number || 'sin registrar'} · {patient.phone || 'Sin teléfono registrado'} · Paciente desde {formatDate(patient.created_at)}</p>{patient.archived_at && <span className="status-badge cancelled">Archivado</span>}</div>
      {canManagePatientRecord && <button className="button button-secondary" type="button" onClick={() => setEditingPatient((editing) => !editing)}>{editingPatient ? 'Cerrar edición' : 'Editar datos'}</button>}
      {canManagePatientRecord && <button className="button button-danger" type="button" onClick={() => void togglePatientArchive()} disabled={busy}>{patient.archived_at ? 'Restaurar paciente' : 'Archivar paciente'}</button>}
      {!isPatient && canCreatePlan && !patient.archived_at && <button className="button button-primary" type="button" onClick={() => setShowPlanForm((open) => !open)}>{showPlanForm ? 'Cerrar' : '+ Crear plan'}</button>}
    </section>

    {editingPatient && canManagePatientRecord && <section className="card card-pad">
      <div className="card-title-row"><div><p className="card-kicker">DATOS DEL EXPEDIENTE</p><h2>Editar paciente</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void submitPatientUpdate(event)}>
        <label className="field">Nombre completo<input value={editFullName} onChange={(event) => setEditFullName(event.target.value)} required maxLength={160} /></label>
        <label className="field">Cédula<input inputMode="numeric" pattern="[0-9 .-]{5,20}" value={editDocumentNumber} onChange={(event) => setEditDocumentNumber(event.target.value)} required maxLength={20} /></label>
        <label className="field">Celular<input type="tel" inputMode="tel" value={editPhone} onChange={(event) => setEditPhone(event.target.value)} maxLength={40} /></label>
        <label className="field">Fecha de nacimiento<input type="date" value={editBirthDate} onChange={(event) => setEditBirthDate(event.target.value)} max={localDateInputValue()} /></label>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Guardando…' : 'Guardar cambios'}</button></div>
      </form>
    </section>}

    {!isPatient && <section className="card card-pad assignment-section">
      <div className="card-title-row"><div><p className="card-kicker">EQUIPO DE ATENCIÓN</p><h2>Fisioterapeutas asignados</h2></div></div>
      {assignedTherapistIds.length === 0 ? <p className="slot-note">No hay profesionales asignados. Un administrador puede asignarlos para habilitar el seguimiento clínico.</p> : <div className="assignment-list">{assignedTherapistIds.map((id) => <div className="assignment-chip" key={id}><span>{therapists.find((therapist) => therapist.therapist_id === id)?.full_name ?? 'Fisioterapeuta'}</span>{canManageAssignments && <button className="icon-plain" type="button" onClick={() => void removeAssignment(id)} aria-label="Retirar asignación">×</button>}</div>)}</div>}
      {canManageAssignments && <div className="assignment-add-row"><label className="field">Asignar profesional<select value={assignedTherapistId} onChange={(event) => setAssignedTherapistId(event.target.value)}><option value="">Selecciona un fisioterapeuta</option>{therapists.filter((therapist) => !assignedTherapistIds.includes(therapist.therapist_id)).map((therapist) => <option key={therapist.therapist_id} value={therapist.therapist_id}>{therapist.full_name}</option>)}</select></label><button className="button button-secondary" type="button" disabled={!assignedTherapistId} onClick={() => void addAssignment()}>Asignar</button></div>}
    </section>}

    {showPlanForm && <section className="card card-pad">
      <div className="card-title-row"><div><p className="card-kicker">PLAN DE ATENCIÓN</p><h2>Nuevo paquete de sesiones</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void submitPlan(event)}>
        <label className="field">Nombre del plan<input value={planTitle} onChange={(event) => setPlanTitle(event.target.value)} placeholder="Ej. Rehabilitación de rodilla" maxLength={160} required /></label>
        <label className="field">Sesiones incluidas<input type="number" min={1} max={500} value={sessionCount} onChange={(event) => setSessionCount(Number(event.target.value))} required /></label>
        <label className="field">Fisioterapeuta<select value={therapistId} onChange={(event) => setTherapistId(event.target.value)}><option value="">Sin asignar</option>{therapists.map((therapist) => <option key={therapist.therapist_id} value={therapist.therapist_id}>{therapist.full_name}</option>)}</select></label>
        <label className="field">Fecha de inicio<input type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} required /></label>
        <label className="field">Fecha de cierre (opcional)<input type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} min={startsOn} /></label>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Creando…' : 'Crear plan'}</button></div>
      </form>
    </section>}

    <div className="metric-grid process-metrics">
      <MetricCard label="Planes activos" value={String(plans.length)} detail="Planes en el expediente" icon="✳" />
      <MetricCard label="Sesiones completadas" value={String(completedSessions)} detail={`De ${sessions.length} sesiones registradas`} icon="✓" tone="blue" />
      <MetricCard label="Próximas citas" value={String(appointments.filter((item) => ['pending', 'confirmed'].includes(item.status)).length)} detail="Pendientes o confirmadas" icon="◷" tone="gold" />
      <MetricCard label="Sesiones por completar" value={String(sessions.filter((item) => item.status === 'planned' || item.status === 'booked').length)} detail="Según los planes actuales" icon="↗" tone="lilac" />
    </div>

    <section className="card card-pad">
      <div className="card-title-row"><div><p className="card-kicker">CONTINUIDAD</p><h2>Planes de tratamiento</h2></div></div>
      {plans.length === 0 ? <div className="empty-state">Aún no hay planes asociados a este paciente.</div> : <div className="plans-list">{plans.map((plan) => {
        const planSessions = sessions.filter((session) => session.plan_id === plan.id)
        const completed = planSessions.filter((session) => session.status === 'completed').length
        return <article className="plan-row" key={plan.id}>
          <div className="plan-row-head"><div><b>{plan.title}</b><small>Desde {formatDate(plan.starts_on)}{plan.ends_on ? ` · Hasta ${formatDate(plan.ends_on)}` : ''}</small></div><span className="plan-count">{completed}/{plan.prescribed_sessions}</span></div>
          <ProgressBar value={completed} max={plan.prescribed_sessions} label={`Progreso de ${plan.title}`} />
          <div className="session-grid">{planSessions.map((session) => <div className={`session-card session-${session.status}`} key={session.id}><span>Sesión {session.session_number}</span><b>{sessionLabels[session.status]}</b>{session.completed_at && <small>{formatDate(session.completed_at)}</small>}</div>)}</div>
        </article>
      })}</div>}
    </section>

    {isPatient && <section className="dashboard-layout patient-process-layout">
      <div className="card card-pad">
        <div className="card-title-row"><div><p className="card-kicker">TU AGENDA</p><h2>Próximas citas</h2></div></div>
        {appointments.filter((item) => ['pending', 'confirmed'].includes(item.status)).length === 0 ? <div className="empty-state">No tienes próximas citas. <Link className="quiet-link" to="/reservar">Reserva una sesión →</Link></div> : appointments.filter((item) => ['pending', 'confirmed'].includes(item.status)).map((item) => <article className="patient-appointment-row" key={item.id}><b>{formatDateTime(item.starts_at)}</b><span>{item.therapist_name}</span><small>{item.reason || statusLabels[item.status]}</small></article>)}
      </div>
      <div className="card card-pad">
        <div className="card-title-row"><div><p className="card-kicker">CUÉNTANOS</p><h2>Califica una sesión</h2></div></div>
        {unreviewedAppointments.length === 0 ? <div className="empty-state">Cuando completes una sesión podrás dejar tu calificación.</div> : <form className="review-form" onSubmit={(event) => void submitReview(event)}>
          <label className="field">Sesión completada<select value={selectedAppointment} onChange={(event) => setSelectedAppointment(event.target.value)} required><option value="">Selecciona una cita</option>{unreviewedAppointments.map((item) => <option key={item.id} value={item.id}>{formatDateTime(item.starts_at)} · {item.therapist_name}</option>)}</select></label>
          <div className="field"><span>Tu calificación</span><div className="rating-row" role="radiogroup" aria-label="Calificación de una a cinco estrellas">{[1, 2, 3, 4, 5].map((value) => <button className={`rating-button${rating >= value ? ' selected' : ''}`} key={value} type="button" onClick={() => setRating(value)} aria-label={`${value} estrellas`} aria-pressed={rating === value}>★</button>)}</div></div>
          <label className="field">Comentario (opcional)<textarea value={reviewComment} onChange={(event) => setReviewComment(event.target.value)} maxLength={2000} /></label>
          <button className="button button-primary" type="submit" disabled={busy || !selectedAppointment}>{busy ? 'Enviando…' : 'Enviar calificación'}</button>
        </form>}
        {reviews.length > 0 && <p className="field-hint">Has compartido {reviews.length} {reviews.length === 1 ? 'calificación' : 'calificaciones'}.</p>}
      </div>
    </section>}
  </>
}

const sessionLabels: Record<TreatmentSessionRecord['status'], string> = {
  planned: 'Disponible',
  booked: 'Reservada',
  completed: 'Completada',
  missed: 'No asistió',
  cancelled: 'Cancelada',
}

const statusLabels: Record<AppointmentItem['status'], string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  in_progress: 'En curso',
  completed: 'Completada',
  cancelled: 'Cancelada',
  no_show: 'No asistió',
}
