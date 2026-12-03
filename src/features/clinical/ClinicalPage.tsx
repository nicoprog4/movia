import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { PageHeading } from '../../components/common/PageHeading'
import { formatDateTime } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { listAppointments } from '../appointments/appointmentService'
import type { AppointmentItem } from '../appointments/appointment.types'
import { createClinicalNote, listClinicalNotes } from './clinicalService'
import type { ClinicalNoteRecord } from './clinicalService'
import { listPatients } from '../patients/patientService'
import type { PatientRecord } from '../patients/patientService'

export function ClinicalPage() {
  const { profile } = useAuth()
  const [patients, setPatients] = useState<PatientRecord[]>([])
  const [appointments, setAppointments] = useState<AppointmentItem[]>([])
  const [notes, setNotes] = useState<ClinicalNoteRecord[]>([])
  const [patientId, setPatientId] = useState('')
  const [appointmentId, setAppointmentId] = useState('')
  const [reason, setReason] = useState('')
  const [observations, setObservations] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const isAuxiliary = profile?.role === 'auxiliary'
  const isAdmin = profile?.role === 'admin'
  const canRecordNote = profile?.role === 'auxiliary' || profile?.role === 'physiotherapist'
  const patientAppointments = useMemo(() => appointments.filter((appointment) => appointment.patient_id === patientId), [appointments, patientId])
  const patientsById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient.full_name])), [patients])

  const loadData = useCallback(async () => {
    if (!profile) return
    const [patientRows, appointmentRows, noteRows] = await Promise.all([
      listPatients(profile.clinic_id),
      listAppointments(profile.clinic_id),
      isAuxiliary ? Promise.resolve([]) : listClinicalNotes(profile.clinic_id),
    ])
    setPatients(patientRows)
    setAppointments(appointmentRows)
    setNotes(noteRows)
  }, [isAuxiliary, profile])

  useEffect(() => {
    let active = true
    setLoading(true)
    void loadData().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar el espacio clínico.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [loadData])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || !patientId) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await createClinicalNote({
        clinicId: profile.clinic_id,
        patientId,
        appointmentId: appointmentId || undefined,
        reason,
        observations,
        recommendations,
      })
      setReason('')
      setObservations('')
      setRecommendations('')
      setAppointmentId('')
      setSuccess('Nota clínica registrada en el expediente.')
      if (!isAuxiliary) await loadData()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo guardar la nota clínica.')
    } finally {
      setBusy(false)
    }
  }

  if (!profile) return null

  return <>
    <PageHeading eyebrow="REGISTRO DE ATENCIÓN" title="Historias clínicas" description="Registra notas estructuradas y consulta únicamente la información permitida para tu rol." />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}
    {isAuxiliary && <div className="privacy-notice"><b>Privacidad clínica</b><span>Como auxiliar puedes registrar una nota en el expediente, pero la lectura de notas está restringida. El personal clínico asignado conserva el acceso de seguimiento.</span></div>}
    {isAdmin && <div className="privacy-notice"><b>Supervisión administrativa</b><span>Puedes consultar las notas y el historial de atención. Las notas registradas se conservan con su autoría; las correcciones deben agregarse como una nueva anotación, no sobrescribir la original.</span></div>}

    {canRecordNote && <section className="card card-pad">
      <div className="card-title-row"><div><p className="card-kicker">NUEVA NOTA</p><h2>Registrar atención</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void submit(event)}>
        <label className="field">Paciente
          <select value={patientId} onChange={(event) => { setPatientId(event.target.value); setAppointmentId('') }} required>
            <option value="">Selecciona un paciente</option>
            {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.full_name}</option>)}
          </select>
        </label>
        <label className="field">Cita relacionada (opcional)
          <select value={appointmentId} onChange={(event) => setAppointmentId(event.target.value)} disabled={!patientId}>
            <option value="">Sin cita asociada</option>
            {patientAppointments.map((appointment) => <option key={appointment.id} value={appointment.id}>{formatDateTime(appointment.starts_at)} · {appointment.status}</option>)}
          </select>
        </label>
        <label className="field form-span">Motivo de atención<input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} required /></label>
        <label className="field form-span">Observaciones<textarea value={observations} onChange={(event) => setObservations(event.target.value)} maxLength={12000} required /></label>
        <label className="field form-span">Recomendaciones<textarea value={recommendations} onChange={(event) => setRecommendations(event.target.value)} maxLength={6000} /></label>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy || loading || !patientId}>{busy ? 'Guardando…' : 'Guardar nota clínica'}</button></div>
      </form>
    </section>}

    {!isAuxiliary && <section className="card card-pad clinical-notes-section">
      <div className="card-title-row"><div><p className="card-kicker">SEGUIMIENTO</p><h2>Notas recientes</h2></div></div>
      {loading ? <div className="empty-state">Cargando notas clínicas…</div> : notes.length === 0 ? <div className="empty-state">No hay notas clínicas registradas para tu ámbito de atención.</div> : notes.map((note) => <article className="note-card card" key={note.id}>
        <div className="note-card-header"><b>{patientsById.get(note.patient_id) ?? 'Paciente'}</b><small>{formatDateTime(note.created_at)}</small></div>
        <p><strong>{note.reason}</strong></p><p>{note.observations}</p>
        {note.recommendations && <p><strong>Recomendaciones:</strong> {note.recommendations}</p>}
      </article>)}
    </section>}
  </>
}
