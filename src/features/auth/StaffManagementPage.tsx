import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { PageHeading } from '../../components/common/PageHeading'
import { useAuth } from './AuthProvider'
import { manageStaff } from './staffService'
import type { StaffMember, StaffRole } from './staffService'

const roleLabels: Record<StaffRole, string> = {
  auxiliary: 'Auxiliar',
  physiotherapist: 'Fisioterapeuta',
}

export function StaffManagementPage() {
  const { profile } = useAuth()
  const [members, setMembers] = useState<StaffMember[]>([])
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRole>('physiotherapist')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState('')

  const reload = useCallback(async () => {
    if (!profile) return
    const result = await manageStaff({ action: 'list', clinicId: profile.clinic_id })
    setMembers(result.members ?? [])
  }, [profile])

  useEffect(() => {
    let active = true
    setLoading(true)
    void reload().catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : 'No se pudo cargar el equipo.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [reload])

  async function createMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await manageStaff({
        action: 'create',
        clinicId: profile.clinic_id,
        fullName,
        email,
        password,
        role,
      })
      setFullName('')
      setEmail('')
      setPassword('')
      setSuccess(`Cuenta creada para ${email.trim()}. Comparte la contraseña temporal por un canal seguro y pídele cambiarla al ingresar.`)
      await reload()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo crear la cuenta.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleMember(member: StaffMember) {
    if (!profile) return
    const nextActive = !member.active
    const confirmed = window.confirm(nextActive
      ? `¿Reactivar el acceso de ${member.full_name}?`
      : `¿Desactivar el acceso de ${member.full_name}? Su expediente y actividad se conservarán.`)
    if (!confirmed) return
    setBusy(true)
    setMessage('')
    setSuccess('')
    try {
      await manageStaff({
        action: 'set-active',
        clinicId: profile.clinic_id,
        userId: member.user_id,
        active: nextActive,
      })
      setSuccess(`Acceso ${nextActive ? 'reactivado' : 'desactivado'} para ${member.full_name}.`)
      await reload()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo cambiar el acceso.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <PageHeading eyebrow="ADMINISTRACIÓN DEL CONSULTORIO" title="Equipo y accesos" description="Crea cuentas para auxiliares y fisioterapeutas y conserva el historial al desactivar un acceso." />
    {message && <div className="page-alert" role="alert">{message}</div>}
    {success && <div className="page-success" role="status">{success}</div>}
    <section className="card card-pad staff-create-card">
      <div className="card-title-row"><div><p className="card-kicker">NUEVO ACCESO</p><h2>Agregar al equipo</h2></div></div>
      <form className="form-grid" onSubmit={(event) => void createMember(event)}>
        <label className="field">Nombre completo<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required minLength={2} maxLength={160} /></label>
        <label className="field">Correo de acceso<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} /></label>
        <label className="field">Rol<select value={role} onChange={(event) => setRole(event.target.value === 'auxiliary' ? 'auxiliary' : 'physiotherapist')}><option value="physiotherapist">Fisioterapeuta</option><option value="auxiliary">Auxiliar</option></select></label>
        <label className="field">Contraseña temporal<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={12} maxLength={128} /></label>
        <p className="field-hint">Usa al menos 12 caracteres. No reutilices contraseñas y compártela con la persona por un canal privado.</p>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Creando cuenta…' : 'Crear acceso'}</button></div>
      </form>
    </section>

    <section className="card">
      <div className="search-toolbar"><div><p className="card-kicker">PERSONAL DEL CONSULTORIO</p><h2>Accesos registrados</h2></div><span className="field-hint">{members.length} cuentas</span></div>
      {loading ? <div className="empty-state">Cargando equipo…</div> : members.length === 0 ? <div className="empty-state">Aún no hay auxiliares ni fisioterapeutas. Agrégalos con el formulario.</div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>PERSONA</th><th>ROL</th><th>ESTADO</th><th>ACCESO</th></tr></thead><tbody>
        {members.map((member) => <tr key={member.user_id}>
          <td><span className="staff-person"><b>{member.full_name || 'Sin nombre'}</b><small>{member.email}</small></span></td>
          <td>{roleLabels[member.role]}</td>
          <td><span className={`status-badge ${member.active ? 'confirmed' : 'cancelled'}`}>{member.active ? 'Activo' : 'Inactivo'}</span></td>
          <td><button className={`button ${member.active ? 'button-danger' : 'button-secondary'}`} type="button" disabled={busy} onClick={() => void toggleMember(member)}>{member.active ? 'Desactivar' : 'Reactivar'}</button></td>
        </tr>)}
      </tbody></table></div>}
    </section>
  </>
}
