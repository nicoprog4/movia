import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

export function PasswordUpdatePage() {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSuccess('')
    if (!supabase) {
      setError('No hay conexión con Supabase. Revisa la configuración del proyecto.')
      return
    }
    if (password.length < 12) {
      setError('La contraseña debe tener al menos 12 caracteres.')
      return
    }
    if (password !== confirmation) {
      setError('Las contraseñas no coinciden.')
      return
    }

    setBusy(true)
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password })
      if (updateError) throw updateError
      setSuccess('Contraseña actualizada. Ya puedes entrar con tu nueva contraseña.')
      setPassword('')
      setConfirmation('')
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'No se pudo actualizar la contraseña.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="patient-access">
    <section className="patient-access-card card card-pad">
      <Link className="booking-brand patient-access-brand" to="/login"><span className="brand-mark"><span /><span /><span /><span /></span><span><b>movia</b><small>FISIOTERAPIA</small></span></Link>
      <p className="page-overline">SEGURIDAD DE TU CUENTA</p>
      <h1>Actualiza tu contraseña</h1>
      <p className="auth-description">Elige una contraseña única de al menos 12 caracteres.</p>
      {error && <div className="page-alert" role="alert">{error}</div>}
      {success && <div className="page-success" role="status">{success} <Link to="/login">Ir a iniciar sesión</Link></div>}
      <form className="form-grid password-update-form" onSubmit={(event) => void submit(event)}>
        <label className="field">Nueva contraseña<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={12} maxLength={128} required /></label>
        <label className="field">Repite la contraseña<input type="password" autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} minLength={12} maxLength={128} required /></label>
        <button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Actualizando…' : 'Guardar contraseña'}</button>
      </form>
      <div className="patient-access-links"><Link to="/login">Volver a iniciar sesión</Link></div>
    </section>
  </main>
}
