import { useCallback, useEffect, useState } from 'react'
import { PageHeading } from '../../components/common/PageHeading'
import { formatDateTime } from '../../lib/format'
import { useAuth } from '../auth/AuthProvider'
import { listAuditEvents } from './auditService'
import type { AuditEventRecord } from './auditService'

const entityLabels: Record<string, string> = {
  appointment: 'Cita',
  clinical_note: 'Historia clínica',
  finance_entry: 'Movimiento financiero',
  patient: 'Paciente',
  patient_therapist: 'Asignación profesional',
  availability: 'Disponibilidad',
  treatment_plan: 'Plan de sesiones',
  patient_consent: 'Consentimiento',
  staff_access: 'Acceso de personal',
}

const actionLabels: Record<string, string> = {
  created: 'Creó',
  updated: 'Actualizó',
  archived: 'Archivó',
  restored: 'Restauró',
  status_changed: 'Cambió el estado de',
  insert: 'Agregó',
  delete: 'Retiró',
  consent_accepted: 'Registró consentimiento de',
}

function eventDetail(event: AuditEventRecord) {
  if (event.entity === 'staff_access') {
    if (typeof event.details.role === 'string') {
      return event.details.role === 'auxiliary' ? 'Auxiliar' : 'Fisioterapeuta'
    }
    if (typeof event.details.active === 'boolean') {
      return event.details.active ? 'Acceso reactivado' : 'Acceso desactivado'
    }
  }
  if (event.action === 'status_changed') {
    const from = typeof event.details.from === 'string' ? event.details.from : '—'
    const to = typeof event.details.to === 'string' ? event.details.to : '—'
    return `${from} → ${to}`
  }
  if (typeof event.details.amount_cop === 'number') {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(event.details.amount_cop)
  }
  return event.entity_id ? `Registro ${event.entity_id.slice(0, 8)}` : 'Registro del consultorio'
}

export function AuditPage() {
  const { profile } = useAuth()
  const [events, setEvents] = useState<AuditEventRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    if (!profile) return
    setEvents(await listAuditEvents(profile.clinic_id))
  }, [profile])

  useEffect(() => {
    let active = true
    setLoading(true)
    void load().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar la actividad.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [load])

  return <>
    <PageHeading eyebrow="CONTROL DEL CONSULTORIO" title="Registro de actividad" description="Consulta los cambios recientes de citas, pacientes, disponibilidad y atención." action={<button className="button button-secondary" type="button" onClick={() => void load()}>Actualizar</button>} />
    {message && <div className="page-alert" role="alert">{message}</div>}
    <section className="card">
      {loading ? <div className="empty-state">Cargando actividad…</div> : events.length === 0
        ? <div className="empty-state">Todavía no hay eventos registrados.</div>
        : <div className="table-wrap"><table className="data-table"><thead><tr><th>FECHA Y HORA</th><th>USUARIO</th><th>ACCIÓN</th><th>DETALLE</th></tr></thead><tbody>
          {events.map((event) => <tr key={event.id}>
            <td>{formatDateTime(event.created_at)}</td>
            <td>{event.actor_name}</td>
            <td>{actionLabels[event.action] ?? event.action} {entityLabels[event.entity] ?? event.entity}</td>
            <td>{eventDetail(event)}</td>
          </tr>)}
        </tbody></table></div>}
    </section>
    <p className="field-hint">Se muestran hasta 100 cambios recientes. Este registro no incluye las veces que se consultaron historias clínicas.</p>
  </>
}
