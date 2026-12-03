import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { useAuth } from './AuthProvider'

export function LoginPage() {
  const { user, signIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to="/equipo" replace />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setNotice('')
    setBusy(true)
    try {
      await signIn(email.trim(), password)
      navigate('/equipo', { replace: true })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No fue posible iniciar sesión.')
    } finally {
      setBusy(false)
    }
  }

  async function requestPasswordReset() {
    setMessage('')
    setNotice('')
    if (!email.trim()) {
      setMessage('Escribe tu correo para enviarte el enlace de recuperación.')
      return
    }
    if (!supabase) {
      setMessage('Configura Supabase para recuperar la contraseña.')
      return
    }
    setBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/establecer-contrasena`,
      })
      if (error) throw error
      setNotice('Si la cuenta existe, recibirás un correo con un enlace para cambiar la contraseña.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'No se pudo enviar el enlace de recuperación.')
    } finally {
      setBusy(false)
    }
  }

  return <AuthFrame>
    <div className="auth-card">
      <Brand />
      <p className="auth-eyebrow">TU CONSULTORIO, EN EQUILIBRIO</p>
      <h1>Qué bueno tenerte<br />de vuelta.</h1>
      <p className="auth-description">Acceso exclusivo para administración, fisioterapeutas y auxiliares.</p>
      {!isSupabaseConfigured && <div className="setup-notice" role="status"><b>Falta conectar la base de datos.</b><span>Crea tu proyecto Supabase y configura <code>.env.local</code>. La guía está en README.md.</span></div>}
      {message && <div className="form-alert" role="alert">{message}</div>}
      <form className="auth-form" onSubmit={submit}>
        <label>Correo electrónico<input type="email" autoComplete="username" placeholder="nombre@consultorio.com" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={!isSupabaseConfigured} /></label>
        <label>Contraseña<input type="password" autoComplete="current-password" placeholder="Tu contraseña" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={!isSupabaseConfigured} /></label>
        <button className="auth-link forgot-link" type="button" onClick={() => void requestPasswordReset()} disabled={busy || !isSupabaseConfigured}>¿Olvidaste tu contraseña?</button>
        <button className="auth-submit" type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? 'Ingresando…' : 'Ingresar a mi espacio'}</button>
      </form>
      {notice && <div className="success-panel" role="status">{notice}</div>}
      <p className="auth-switch">¿Eres paciente nuevo? <Link to="/reservar">Agenda sin crear una cuenta</Link></p>
      <p className="auth-switch">¿Ya tienes un expediente? <Link to="/paciente/acceso">Accede con tu cédula y código al celular</Link></p>
      <p className="auth-privacy">Tus datos clínicos se protegen con acceso por rol.</p>
    </div>
  </AuthFrame>
}

function AuthFrame({ children }: { children: ReactNode }) {
  return <main className="auth-layout"><section className="auth-story"><Brand /><div className="story-copy"><span>FISIOTERAPIA · CUIDADO CERCANO</span><h2>Tu bienestar<br />también se <em>organiza.</em></h2><p>Un acompañamiento más simple y humano, en cada paso de tu recuperación.</p><div className="story-orbit"><div className="orbit-circle orbit-one" /><div className="orbit-circle orbit-two" /><div className="orbit-center">✳</div><div className="orbit-note">MOVIMIENTO<br />CON PROPÓSITO</div></div></div><div className="story-foot"><span>© {new Date().getFullYear()} Movia</span><span>Un consultorio en movimiento</span></div></section><section className="auth-side">{children}</section></main>
}

function Brand() {
  return <Link className="auth-brand" to="/reservar"><span className="brand-mark"><span /><span /><span /><span /></span><span><b>movia</b><small>FISIOTERAPIA</small></span></Link>
}
